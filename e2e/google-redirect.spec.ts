import { expect, test, type BrowserContext, type Page } from "@playwright/test";

import { APPLE_PORT } from "../playwright.config";

const STORAGE_KEY = "pubky-passport/google-redirect/v1";
const SECRET = "kqnceEMgrNQM_xi06oQXjA3cJHX_RQmw1BY6JE1bse8";
const REQUEST = `pubkyauth://signin?caps=/pub/example.app/:rw&relay=https://relay.client.example/inbox&secret=${SECRET}&x-source=Client&x-cancel=https%3A%2F%2Fclient.example%2Fcancel`;
const ENTRY = `/authorize#d=${encodeURIComponent(REQUEST)}`;
const APPLE_ORIGIN = `http://127.0.0.1:${APPLE_PORT}`;
const IDENTITY_ROOT = "pubky-passport/local-identities/v1";
const IDENTITY_KEY = "tkrq8zmwb8a3m9k15csu3q17qmfgqnp9dskbrg9uq1rydpyxp7qy";

/** Puts one Google-backed identity in this browser before the page's own scripts run. */
async function seedIdentity(page: Page) {
  await page.addInitScript(
    ({ root, key }) => {
      localStorage.setItem(
        `${root}/identity/${key}`,
        JSON.stringify({
          v: 1,
          publicKeyZ32: key,
          googleAccount: {
            googleSubject: "google-e2e",
            email: "google-user@example.com",
            name: "Google User",
            pictureUrl: null,
          },
          secretKey: "AQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQE",
        }),
      );
      localStorage.setItem(`${root}/active`, key);
    },
    { root: IDENTITY_ROOT, key: IDENTITY_KEY },
  );
}

const signedRequest = new URL(REQUEST);
signedRequest.hostname = "signin_grant";
signedRequest.searchParams.delete("secret");
signedRequest.searchParams.set("cid", "example.app");
signedRequest.searchParams.set("cpk", "5jsjx1o6fzu6aeeo697r3i5rx15zq41kikcye8wtwdqm4nb4tryo");
signedRequest.searchParams.set("caps", "/priv/chat/v1/:rwe");
signedRequest.searchParams.set("af", "v1");
signedRequest.searchParams.set("epk", SECRET);
const SIGNED_ENTRY = `/authorize#d=${encodeURIComponent(signedRequest.href)}`;

async function google(
  context: BrowserContext,
  options: { denied?: boolean; wrongState?: boolean } = {},
) {
  // Each request also records where Google sent the tab back to, tokens included.
  const requests: (URL & { returnedTo?: string })[] = [];
  await context.route("https://accounts.google.com/o/oauth2/v2/auth**", async (route) => {
    const request: URL & { returnedTo?: string } = new URL(route.request().url());
    requests.push(request);
    const response = new URL(request.searchParams.get("redirect_uri")!);
    const claims = Buffer.from(
      JSON.stringify({ sub: "google-redirect-user", nonce: request.searchParams.get("nonce") }),
    ).toString("base64url");
    response.hash = new URLSearchParams({
      state: options.wrongState ? "wrong" : request.searchParams.get("state")!,
      ...(options.denied
        ? { error: "access_denied" }
        : {
            access_token: "redirect-access-canary",
            id_token: `header.${claims}.signature`,
            scope: "openid email profile https://www.googleapis.com/auth/drive.appdata",
            expires_in: "3600",
          }),
    }).toString();
    request.returnedTo = response.href;
    await route.fulfill({
      contentType: "text/html",
      body: `<!doctype html><script>location.replace(${JSON.stringify(response.href)})</script>`,
    });
  });
  await context.route("https://openidconnect.googleapis.com/v1/userinfo", (route) =>
    route.fulfill({
      json: { sub: "google-redirect-user", email: "test@example.com", name: "Test" },
    }),
  );
  await context.route("https://www.googleapis.com/drive/v3/files**", (route) =>
    route.fulfill({ json: { files: [] } }),
  );
  await context.route("https://client.example/cancel", (route) =>
    route.fulfill({ contentType: "text/html", body: "Cancelled" }),
  );
  return requests;
}

for (const [format, entry] of [
  ["legacy", ENTRY],
  ["signed encryption", SIGNED_ENTRY],
] as const) {
  test(`automatically signs in in the same tab and restores the ${format} request`, async ({
    context,
    page,
  }) => {
    const requests = await google(context);
    // Prove the flow works even when window.open is unavailable.
    await page.addInitScript(() => {
      window.open = () => {
        throw new Error("No popups allowed");
      };
    });
    await page.goto(entry);
    await expect(page.getByRole("heading", { name: "Drive access optional." })).toBeVisible();
    await expect(page.getByLabel("Signing in to client.example")).toBeVisible();
    expect(requests).toHaveLength(1);
    expect(context.pages()).toHaveLength(1);
    expect(requests[0]!.href).not.toContain(SECRET);
    expect(new URL(page.url()).hash).toBe("");
    expect(await page.evaluate((key) => sessionStorage.getItem(key), STORAGE_KEY)).toBeNull();
    const storage = await page.evaluate(() =>
      JSON.stringify([localStorage, sessionStorage, history.state]),
    );
    expect(storage).not.toContain("redirect-access-canary");
    expect(storage).not.toContain(SECRET);
    await page.getByRole("button", { name: "Back", exact: true }).click();
    await expect(page).toHaveURL("https://client.example/cancel");
  });
}

test("Google cancellation stays retryable without an automatic redirect loop", async ({
  context,
  page,
}, testInfo) => {
  const requests = await google(context, { denied: true });
  await page.goto(ENTRY);
  await expect(page.getByRole("button", { name: "Continue with Google" })).toBeVisible();
  const retry = page.getByRole("button", { name: "Continue with Google" });
  expect((await retry.boundingBox())!.width).toBeGreaterThanOrEqual(300);
  expect(
    await retry
      .locator("span")
      .first()
      .evaluate((title) => Number.parseFloat(getComputedStyle(title).fontSize)),
  ).toBe(14);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  await page.screenshot({ path: testInfo.outputPath("google-retry.png"), fullPage: true });
  expect(requests).toHaveLength(1);
  expect(context.pages()).toHaveLength(1);
  await page.getByRole("button", { name: "Continue with Google" }).click();
  await expect.poll(() => requests.length).toBe(2);
  await expect(page.getByRole("button", { name: "Continue with Google" })).toBeVisible();
  expect(requests[0]!.searchParams.get("state")).not.toBe(requests[1]!.searchParams.get("state"));
  await page.getByRole("button", { name: "Back", exact: true }).click();
  await expect(page).toHaveURL("https://client.example/cancel");
});

test("rejects a mismatched OAuth state without calling Google UserInfo", async ({
  context,
  page,
}) => {
  await google(context, { wrongState: true });
  const profileRequests: string[] = [];
  page.on("request", (request) => {
    if (request.url().includes("/v1/userinfo")) profileRequests.push(request.url());
  });
  await page.goto(ENTRY);
  await expect(page.getByRole("button", { name: "Continue with Google" })).toBeVisible();
  expect(profileRequests).toEqual([]);
  expect(await page.evaluate((key) => sessionStorage.getItem(key), STORAGE_KEY)).toBeNull();
});

test("blocked session storage produces a retryable error without leaving Passport", async ({
  context,
  page,
}) => {
  const requests = await google(context);
  await page.addInitScript(() => {
    Object.defineProperty(window, "sessionStorage", {
      get() {
        throw new Error("Storage blocked");
      },
    });
  });
  await page.goto(ENTRY);
  await expect(page.getByRole("button", { name: "Continue with Google" })).toBeVisible();
  expect(requests).toHaveLength(0);
  expect(new URL(page.url()).pathname).toBe("/authorize");
});

test("a single Passport popup navigates through Google without a nested popup", async ({
  context,
  page,
}) => {
  await google(context);
  await page.goto("/");
  const popupPromise = page.waitForEvent("popup");
  // The initial popup is the client's responsibility; Passport opens no further windows.
  await page.evaluate((entry) => {
    const button = document.createElement("button");
    button.textContent = "Open Passport";
    button.onclick = () => window.open(entry, "passport", "popup,width=520,height=760");
    document.body.append(button);
  }, ENTRY);
  await page.getByRole("button", { name: "Open Passport" }).click();
  const popup = await popupPromise;
  await expect(popup.getByRole("heading", { name: "Drive access optional." })).toBeVisible();
  expect(context.pages()).toHaveLength(2);
  await popup.getByRole("button", { name: "Back", exact: true }).click();
  await expect(popup).toHaveURL("https://client.example/cancel");
});

test("two sign-ins in the same tab retain each request's callback", async ({ context, page }) => {
  const requests = await google(context);
  await context.route("https://second.client.example/cancel", (route) =>
    route.fulfill({ body: "Cancelled second request" }),
  );
  for (const host of ["client.example", "second.client.example"]) {
    const request = REQUEST.replace("https%3A%2F%2Fclient.example", `https%3A%2F%2F${host}`);
    await page.goto(`/authorize#d=${encodeURIComponent(request)}`);
    await expect(page.getByRole("heading", { name: "Drive access optional." })).toBeVisible();
    await expect(page.getByLabel(`Signing in to ${host}`)).toBeVisible();
    await page.getByRole("button", { name: "Back", exact: true }).click();
    await expect(page).toHaveURL(`https://${host}/cancel`);
  }
  expect(requests).toHaveLength(2);
  expect(requests[0]!.searchParams.get("state")).not.toBe(requests[1]!.searchParams.get("state"));
});

for (const popup of [false, true]) {
  test(`lost Google continuation shows restart instructions (popup: ${popup})`, async ({
    context,
    page,
  }) => {
    await google(context);
    await context.addInitScript((key) => {
      if (location.pathname === "/" && location.hash.includes("access_token="))
        sessionStorage.removeItem(key);
    }, STORAGE_KEY);
    let callbackPage = page;
    if (popup) {
      await page.goto("/");
      const opened = page.waitForEvent("popup");
      await page.evaluate((entry) => window.open(entry, "passport"), ENTRY);
      callbackPage = await opened;
    } else await page.goto(ENTRY);
    await expect(callbackPage.getByRole("heading", { name: "Sign-in interrupted" })).toBeVisible();
    await expect(callbackPage.getByText(/Return to the app where you started/)).toBeVisible();
    await expect(callbackPage.getByRole("button", { name: "Go to Passport home" })).toBeVisible();
    expect(new URL(callbackPage.url()).hash).toBe("");
    expect(
      await callbackPage.evaluate(() =>
        JSON.stringify([localStorage, sessionStorage, history.state]),
      ),
    ).not.toContain("redirect-access-canary");
    await expect(callbackPage.getByRole("button", { name: "Authorize", exact: true })).toHaveCount(
      0,
    );
  });
}

test("a replayed Google return is refused once its attempt was used", async ({ context, page }) => {
  const requests = await google(context);
  const profileRequests: string[] = [];
  page.on("request", (request) => {
    if (request.url().includes("/v1/userinfo")) profileRequests.push(request.url());
  });
  await page.goto(ENTRY);
  await expect(page.getByRole("heading", { name: "Drive access optional." })).toBeVisible();
  expect(profileRequests).toHaveLength(1);

  // Back to Google's page, or the same link opened again, delivers the same fragment once more.
  await page.goto("about:blank");
  await page.goto(requests[0]!.returnedTo!);
  await expect(page.getByRole("heading", { name: "Sign-in interrupted" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Go to Passport home" })).toBeVisible();
  expect(new URL(page.url()).hash).toBe("");
  expect(requests).toHaveLength(1);
  expect(profileRequests).toHaveLength(1);
  expect(
    await page.evaluate(() => JSON.stringify([localStorage, sessionStorage, history.state])),
  ).not.toContain("redirect-access-canary");
});

for (const [apple, origin] of [
  ["off", ""],
  ["on", APPLE_ORIGIN],
] as const) {
  test(`a forged Google return with nothing pending signs nobody in (Apple ${apple})`, async ({
    context,
    page,
  }) => {
    const requests = await google(context);
    const profileRequests: string[] = [];
    page.on("request", (request) => {
      if (request.url().includes("/v1/userinfo")) profileRequests.push(request.url());
    });
    const forged = new URLSearchParams({
      state: `redirect.${"A".repeat(43)}`,
      access_token: "forged-access-canary",
      id_token: `header.${Buffer.from(JSON.stringify({ sub: "attacker", nonce: "B".repeat(43) })).toString("base64url")}.signature`,
      scope: "openid email profile https://www.googleapis.com/auth/drive.appdata",
      expires_in: "3600",
    });
    await page.goto(`${origin}/#${forged.toString()}`);

    await expect(page.getByRole("heading", { name: "Sign-in interrupted" })).toBeVisible();
    await expect(page.getByRole("button", { name: "Authorize", exact: true })).toHaveCount(0);
    expect(new URL(page.url()).hash).toBe("");
    expect(requests).toHaveLength(0);
    expect(profileRequests).toEqual([]);
    expect(
      await page.evaluate(() =>
        JSON.stringify([localStorage, sessionStorage, history.state, location.href]),
      ),
    ).not.toContain("forged-access-canary");

    await page.getByRole("button", { name: "Go to Passport home" }).click();
    await expect(page.getByRole("button", { name: "Continue with Google" })).toBeVisible();
    expect(requests).toHaveLength(0);
  });
}

test("with Apple login on, /authorize shows the choice and never sends this tab to Google", async ({
  context,
  page,
}) => {
  const requests = await google(context);
  await page.goto(`${APPLE_ORIGIN}${ENTRY}`);

  await expect(page.getByRole("button", { name: "Continue with Apple" })).toBeVisible();
  const continueWithGoogle = page.getByRole("button", { name: "Continue with Google" });
  await expect(continueWithGoogle).toBeEnabled();
  expect(requests).toHaveLength(0);

  const popup = page.waitForEvent("popup");
  await continueWithGoogle.click();
  await popup;
  await expect(page.getByRole("heading", { name: "Drive access optional." })).toBeVisible();
  expect(page.url()).toBe(`${APPLE_ORIGIN}/authorize`);
  expect(requests).toHaveLength(1);
  // The popup transport: no same-tab marker in the state and nothing saved for a return.
  expect(requests[0]!.searchParams.get("state")).not.toMatch(/^redirect\./u);
  expect(await page.evaluate((key) => sessionStorage.getItem(key), STORAGE_KEY)).toBeNull();
});

test("Back after a refused Google trip from Use other identity returns to the review", async ({
  context,
  page,
}) => {
  const requests = await google(context, { denied: true });
  await seedIdentity(page);
  await page.goto(ENTRY);
  await page.getByRole("button", { name: "Switch" }).click();
  await page.getByRole("button", { name: "Use other identity" }).click();

  await expect(page.getByRole("heading", { name: /^Google access\s*denied\.$/u })).toBeVisible();
  expect(new URL(page.url()).pathname).toBe("/");
  expect(requests).toHaveLength(1);
  await page.getByRole("button", { name: "Back", exact: true }).click();

  // The request is still open, on the identity this browser already had.
  await expect(page.getByRole("button", { name: "Authorize", exact: true })).toBeVisible();
  await expect(page.getByText("Google User")).toBeVisible();
  await expect(page.getByLabel("Signing in to client.example")).toBeVisible();
  expect(new URL(page.url()).pathname).toBe("/authorize");
  expect(new URL(page.url()).hash).toBe("");
  expect(requests).toHaveLength(1);
});

test("removing the last identity during a request shows the choice instead of going to Google", async ({
  context,
  page,
}) => {
  const requests = await google(context);
  await seedIdentity(page);
  await page.goto(ENTRY);
  await expect(page.getByRole("button", { name: "Authorize", exact: true })).toBeVisible();

  // Another tab removes it; this tab must not leave for Google with nobody looking at it.
  const other = await context.newPage();
  await other.goto("/terms-of-service");
  await other.evaluate((root) => {
    for (const key of Object.keys(localStorage)) {
      if (key.startsWith(root)) localStorage.removeItem(key);
    }
  }, IDENTITY_ROOT);

  await expect(page.getByRole("button", { name: "Continue with Google" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Import it" })).toBeVisible();
  await expect(page.getByLabel("Signing in to client.example")).toBeVisible();
  expect(new URL(page.url()).pathname).toBe("/authorize");
  expect(requests).toHaveLength(0);
});
