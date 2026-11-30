import { expect, test, type Page } from "@playwright/test";

/**
 * The /authorize review in the request-sentence design: each request kind with its details
 * hidden and shown, at phone and desktop widths.
 */

const SECRET = "kqnceEMgrNQM_xi06oQXjA3cJHX_RQmw1BY6JE1bse8";
const PUBLIC_KEY = "tkrq8zmwb8a3m9k15csu3q17qmfgqnp9dskbrg9uq1rydpyxp7qy";
const STORAGE_ROOT = "pubky-passport/local-identities/v1";
const COLUMN = 375;
const TRUST =
  "Make sure you trust this service, browser, or device before authorizing with your pubky.";
const ENCRYPTION =
  "Removing access later will not take back shared encryption keys. A shared key also covers content added later.";
const LONG_PATH = "/pub/pubky.app/very/long/nested/path/that/does/not/fit/in/one/row/file.json";

function authorizeUrl(caps: string, { encrypted = false } = {}): string {
  const request = new URL(encrypted ? "pubkyauth://signin_grant" : "pubkyauth://signin");
  request.searchParams.set("caps", caps);
  request.searchParams.set("relay", "https://relay.client.example/inbox");
  if (encrypted) {
    request.searchParams.set("cid", "client.example");
    request.searchParams.set("cpk", "5jsjx1o6fzu6aeeo697r3i5rx15zq41kikcye8wtwdqm4nb4tryo");
    request.searchParams.set("af", "v1");
    request.searchParams.set("epk", SECRET);
  } else {
    request.searchParams.set("secret", SECRET);
  }
  request.searchParams.set("x-cancel", "https://client.example/cancel");
  return `/authorize#d=${encodeURIComponent(`${request.href}&x-source=Client`)}`;
}

const KINDS = [
  {
    name: "identity only",
    url: authorizeUrl(""),
    summary: "A service wants to verify your pubky identity.",
    cards: ["Identity verification"],
    warning: `${TRUST} Authorizing proves you control this pubky. It does not grant access to your data.`,
  },
  {
    name: "data",
    url: authorizeUrl("/pub/pubky.app/:rw,/pub/paykit/:rw"),
    summary: "A service is requesting permission to read and edit your pubky.app and paykit data.",
    cards: ["Requested permissions"],
    warning: TRUST,
  },
  {
    name: "data and encrypted data",
    url: authorizeUrl("/pub/pubky.app/:rw,/priv/pubky.app/:rwe,/pub/paykit/:rw", {
      encrypted: true,
    }),
    summary:
      "A service is requesting permission to read and edit your pubky.app and paykit data, including private and encrypted data.",
    cards: ["Requested permissions", "Encrypted data"],
    warning: `${TRUST} ${ENCRYPTION}`,
  },
  {
    name: "many paths",
    url: authorizeUrl(
      [
        "/pub/pubky.app/:rw",
        "/pub/social/v1/:rw",
        "/priv/pubky.app/:rwe",
        "/pub/paykit/:rw",
        "/pub/chat/:r",
        "/priv/notes/v1/:e",
        `${LONG_PATH}:r`,
        "/pub/files/:w",
        "/pub/calendar/:rw",
      ].join(","),
      { encrypted: true },
    ),
    summary:
      "A service is requesting permission to read and edit your pubky.app, social, paykit, chat, notes, files and calendar data, including private and encrypted data.",
    cards: ["Requested permissions", "Encrypted data"],
    warning: `${TRUST} ${ENCRYPTION}`,
  },
] as const;

const VIEWPORTS = [
  { width: 375, height: 812 },
  { width: 390, height: 844 },
  { width: 1280, height: 800 },
];

async function seedIdentity(page: Page) {
  await page.addInitScript(
    ({ publicKey, root }) => {
      localStorage.setItem(
        `${root}/identity/${publicKey}`,
        JSON.stringify({
          v: 1,
          publicKeyZ32: publicKey,
          secretKey: "AQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQE",
          googleAccount: {
            googleSubject: "google-satoshi",
            email: "satoshi@example.com",
            name: "Satoshi Nakamoto",
            pictureUrl: null,
          },
        }),
      );
      localStorage.setItem(`${root}/active`, publicKey);
    },
    { publicKey: PUBLIC_KEY, root: STORAGE_ROOT },
  );
}

/** Nothing in `<main>` is wider than its 24px-padded column and the page never scrolls sideways. */
async function expectInColumn(page: Page) {
  const main = page.getByRole("main");
  await page.evaluate(async () => document.fonts.ready);
  const overflow = await main.evaluate((element) => {
    const box = element.getBoundingClientRect();
    const style = getComputedStyle(element);
    const left = box.left + parseFloat(style.paddingLeft) - 0.5;
    const right = box.right - parseFloat(style.paddingRight) + 0.5;
    return Array.from(element.querySelectorAll("*"))
      .filter((child) => {
        const rect = child.getBoundingClientRect();
        return rect.width > 0 && (rect.left < left || rect.right > right);
      })
      .map((child) => child.outerHTML.slice(0, 80));
  });
  expect(overflow).toEqual([]);
  expect((await main.boundingBox())?.width ?? 0).toBeLessThanOrEqual(COLUMN);
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(
    await page.evaluate(() => innerWidth),
  );
}

for (const viewport of VIEWPORTS) {
  test.describe(`${viewport.width}px`, () => {
    test.use({ viewport });

    for (const kind of KINDS) {
      test(`${kind.name}: the sentence first, the details on request`, async ({ page }) => {
        await seedIdentity(page);
        await page.goto(kind.url);

        await expect(page.getByRole("heading", { name: "Sign in to Client" })).toBeVisible();
        await expect(page.getByTestId("authorization-summary")).toHaveText(kind.summary);
        await expect(page.getByText(kind.warning, { exact: true })).toBeVisible();
        const show = page.getByRole("button", { name: "Show Details", exact: true });
        await expect(show).toHaveAttribute("aria-expanded", "false");
        for (const card of kind.cards) {
          await expect(page.getByRole("region", { name: card })).toHaveCount(0);
        }
        await expect(page.getByRole("button", { name: "Authorize", exact: true })).toBeEnabled();
        await expectInColumn(page);

        await show.click();

        const hide = page.getByRole("button", { name: "Hide Details", exact: true });
        await expect(hide).toHaveAttribute("aria-expanded", "true");
        await expect(page.getByTestId("authorization-summary")).toHaveCount(0);
        for (const card of kind.cards) {
          await expect(page.getByRole("region", { name: card })).toBeVisible();
        }
        await expect(page.getByText(kind.warning, { exact: true })).toBeVisible();
        // Mock order: cards, warning, identity card, then the buttons.
        const warningBox = await page.getByText(kind.warning, { exact: true }).boundingBox();
        const cardBox = await page.getByRole("region", { name: kind.cards[0] }).boundingBox();
        const identityBox = await page
          .getByRole("region", { name: "Signing identity" })
          .boundingBox();
        const hideBox = await hide.boundingBox();
        expect(cardBox && warningBox && identityBox && hideBox).toBeTruthy();
        if (cardBox && warningBox && identityBox && hideBox) {
          expect(warningBox.y).toBeGreaterThan(cardBox.y + cardBox.height);
          expect(identityBox.y).toBeGreaterThan(warningBox.y + warningBox.height);
          expect(hideBox.y).toBeGreaterThan(identityBox.y + identityBox.height);
        }
        await expectInColumn(page);

        await hide.click();
        await expect(page.getByTestId("authorization-summary")).toHaveText(kind.summary);
      });
    }
  });
}

test("rows show read, write and encryption as active or dim icons", async ({ page }) => {
  await seedIdentity(page);
  await page.goto(
    authorizeUrl("/pub/pubky.app/:rw,/priv/pubky.app/:rwe,/pub/chat/:r,/priv/keys/:e", {
      encrypted: true,
    }),
  );
  await page.getByRole("button", { name: "Show Details", exact: true }).click();
  const card = page.getByRole("region", { name: "Requested permissions" });
  const states = await card
    .getByRole("listitem")
    .evaluateAll((rows) =>
      rows.map((row) =>
        ["read", "write", "encrypt"]
          .map((kind) =>
            row.querySelector(`[data-access="${kind}"]`)?.getAttribute("data-active") === "true"
              ? kind[0]
              : "-",
          )
          .join(""),
      ),
    );
  expect(states).toEqual(["rw-", "rwe", "r--", "--e"]);
  const [active, dim] = await Promise.all([
    card
      .locator('[data-access="read"]')
      .first()
      .evaluate((icon) => getComputedStyle(icon).color),
    card
      .locator('[data-access="encrypt"]')
      .first()
      .evaluate((icon) => getComputedStyle(icon).color),
  ]);
  expect(active).not.toBe(dim);

  // Declining the key dims that row's lock.
  await page
    .getByRole("switch", { name: "Allow access to encrypted data in /priv/pubky.app/" })
    .click();
  await expect(
    card.getByRole("listitem").nth(1).locator('[data-access="encrypt"]'),
  ).toHaveAttribute("data-active", "false");
});

test("a long request shows four rows, Show all lists every row, and long paths wrap there", async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await seedIdentity(page);
  await page.goto(KINDS[3].url);
  await page.getByRole("button", { name: "Show Details", exact: true }).click();
  const card = page.getByRole("region", { name: "Requested permissions" });
  await expect(card.getByRole("listitem")).toHaveCount(4);

  await card.getByRole("button", { name: "Show all (9)" }).click();

  const dialog = page.getByRole("dialog", { name: "Requested permissions" });
  await expect(dialog).toBeVisible();
  await expect(dialog.getByRole("listitem")).toHaveCount(9);
  const longPath = dialog.getByText(LONG_PATH, { exact: true });
  await expect(longPath).toBeVisible();
  const { height, lineHeight } = await longPath.evaluate((element) => ({
    height: element.getBoundingClientRect().height,
    lineHeight: parseFloat(getComputedStyle(element).lineHeight),
  }));
  expect(height).toBeGreaterThan(lineHeight * 1.5);
  // A bottom sheet the width of a phone, like the authorized apps list.
  expect((await dialog.boundingBox())?.width ?? Infinity).toBeLessThanOrEqual(390);
  await dialog.getByRole("button", { name: "Done" }).click();
  await expect(dialog).toHaveCount(0);
});

test("a path cut off with an ellipsis offers its full text", async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 812 });
  await seedIdentity(page);
  await page.goto(authorizeUrl(`/pub/pubky.app/:rw,${LONG_PATH}:r`));
  await page.getByRole("button", { name: "Show Details", exact: true }).click();
  const card = page.getByRole("region", { name: "Requested permissions" });
  const path = card.getByText(LONG_PATH, { exact: true });
  await expect(path).toHaveAttribute("title", LONG_PATH);
  expect(await path.evaluate((element) => element.scrollWidth > element.clientWidth)).toBe(true);

  await card.getByRole("button", { name: "Show full paths" }).click();
  await expect(
    page.getByRole("dialog", { name: "Requested permissions" }).getByText(LONG_PATH),
  ).toBeVisible();
});

test("details stay open and keep the encryption choice across Switch", async ({ page }) => {
  await seedIdentity(page);
  await page.goto(KINDS[2].url);
  await page.getByRole("button", { name: "Show Details", exact: true }).click();
  const key = page.getByRole("switch", {
    name: "Allow access to encrypted data in /priv/pubky.app/",
  });
  await key.click();
  await expect(key).not.toBeChecked();

  await page.getByRole("button", { name: "Switch", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Switch identity." })).toBeVisible();
  await page.getByRole("button", { name: "Back", exact: true }).click();

  await expect(page.getByRole("button", { name: "Hide Details", exact: true })).toBeVisible();
  await expect(key).not.toBeChecked();
});
