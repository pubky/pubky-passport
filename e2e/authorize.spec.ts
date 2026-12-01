import { expect, test, type Page } from "@playwright/test";

import {
  everythingShown,
  expectAuthorizationReview,
  expectWholeRequesterInBand,
} from "./support/authorizationReview";

const SENSITIVE_SECRET = "kqnceEMgrNQM_xi06oQXjA3cJHX_RQmw1BY6JE1bse8";
const RELAY_ORIGIN = "https://relay.client.example";
const RELAY_PATH_CANARY = "private-inbox";
const CALLBACK_QUERY_CANARY = "session=sensitive";
const SOURCE_NAME = "Client App";
const GRANT_CLIENT_ID = "grant-client.example";
const GRANT_CLIENT_PUBLIC_KEY = "5jsjx1o6fzu6aeeo697r3i5rx15zq41kikcye8wtwdqm4nb4tryo";
const SENSITIVE_CANARIES = [
  SENSITIVE_SECRET,
  RELAY_PATH_CANARY,
  CALLBACK_QUERY_CANARY,
  GRANT_CLIENT_ID,
  GRANT_CLIENT_PUBLIC_KEY,
];
const LOCAL_IDENTITY_PUBLIC_KEY = "tkrq8zmwb8a3m9k15csu3q17qmfgqnp9dskbrg9uq1rydpyxp7qy";
const LOCAL_IDENTITY_STORAGE_KEY = `pubky-passport/local-identities/v1/identity/${LOCAL_IDENTITY_PUBLIC_KEY}`;
const LOCAL_IDENTITY_STORAGE_VALUE = JSON.stringify({
  v: 1,
  publicKeyZ32: LOCAL_IDENTITY_PUBLIC_KEY,
  secretKey: "AQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQE",
});
const LOCAL_IDENTITY_STORAGE = {
  [LOCAL_IDENTITY_STORAGE_KEY]: LOCAL_IDENTITY_STORAGE_VALUE,
  "pubky-passport/local-identities/v1/active": LOCAL_IDENTITY_PUBLIC_KEY,
};

test("shows manual authorization entry when no request was supplied", async ({ page }) => {
  await page.goto("/authorize");

  await expect(page.getByRole("heading", { name: "Authorize a service." })).toBeVisible();
  await expect(page.getByRole("textbox", { name: "Authorization link" })).toHaveValue("");
  await expect(page.getByRole("textbox", { name: "Authorization link" })).toHaveAttribute(
    "placeholder",
    "pubkyauth://",
  );
  await expect(page.getByRole("button", { name: "Continue" })).toBeDisabled();
});

test("shows identity setup context as the designed full-width accent band", async ({ page }) => {
  for (const viewport of [
    { width: 375, height: 812 },
    { width: 1280, height: 720 },
  ]) {
    await page.setViewportSize(viewport);
    await page.goto(authorizationUrl(authorizationRequest(`${RELAY_ORIGIN}/inbox`)));
    await expect(page.getByRole("button", { name: "Continue with Google" })).toBeVisible();

    const band = page.getByLabel("Signing in to client.example");
    const logo = page.getByRole("img", { name: "Pubky", exact: true });
    const main = page.locator("main");
    await expect(band).toBeVisible();
    await expect(band.locator("svg")).toHaveAttribute("viewBox", "0 0 24 24");
    await expect(band.locator("svg path")).toHaveAttribute(
      "d",
      "M15 3H19C19.5304 3 20.0391 3.21071 20.4142 3.58579C20.7893 3.96086 21 4.46957 21 5V19C21 19.5304 20.7893 20.0391 20.4142 20.4142C20.0391 20.7893 19.5304 21 19 21H15M10 7L15 12L10 17M15 12H3",
    );
    await page.evaluate(async () => document.fonts.ready);

    const [bandBox, logoBox, mainBox] = await Promise.all([
      band.boundingBox(),
      logo.boundingBox(),
      main.boundingBox(),
    ]);
    expect(bandBox).not.toBeNull();
    expect(logoBox).not.toBeNull();
    expect(mainBox).not.toBeNull();
    expectWithinOnePixel(bandBox?.x ?? -1, 0);
    expectWithinOnePixel(bandBox?.y ?? -1, 0);
    expectWithinOnePixel(bandBox?.width ?? -1, viewport.width);
    expectWithinOnePixel(bandBox?.height ?? -1, 34);
    expect(logoBox?.y).toBeGreaterThanOrEqual((bandBox?.y ?? 0) + (bandBox?.height ?? 0));
    expect(mainBox?.y).toBeGreaterThanOrEqual((logoBox?.y ?? 0) + (logoBox?.height ?? 0));
    expect(await band.evaluate((element) => getComputedStyle(element).borderRadius)).toBe("0px");
    expect(await band.evaluate((element) => getComputedStyle(element).color)).toBe(
      "rgb(200, 255, 0)",
    );
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(
      viewport.width,
    );
  }
});

for (const source of [null, SOURCE_NAME]) {
  test(`names the callback domain in the band ${source ? "with" : "without"} x-source`, async ({
    page,
  }) => {
    await installLocalIdentityFixture(page);
    await page.goto(
      authorizationUrl(authorizationRequest(`${RELAY_ORIGIN}/inbox`, "cookie", source)),
    );

    await expectAuthorizationReview(page, "client.example");
    // The band is the only line that names the requester.
    expect((await page.locator("body").innerText()).match(/client\.example/gu)).toHaveLength(1);
    await page.getByRole("button", { name: "Show Details", exact: true }).click();
    await expect(page.getByRole("region", { name: "Requested permissions" })).toBeVisible();
    expect((await page.locator("body").innerText()).match(/client\.example/gu)).toHaveLength(1);
  });
}

for (const spoof of [
  { case: "an ordinary name", source: SOURCE_NAME, callback: "client.example" },
  { case: "a trusted app's name", source: "Pubky App", callback: "evil.example" },
  { case: "a trusted app's domain", source: "pubky.app", callback: "evil.example" },
]) {
  test(`never shows x-source, only the domain of the return link: ${spoof.case}`, async ({
    page,
  }) => {
    await installLocalIdentityFixture(page);
    await page.goto(
      authorizationUrl(
        authorizationRequest(`${RELAY_ORIGIN}/inbox`, "cookie", spoof.source, spoof.callback),
      ),
    );

    await expectAuthorizationReview(page, spoof.callback);
    expect(await everythingShown(page)).not.toContain(spoof.source);

    await page.getByRole("button", { name: "Show Details", exact: true }).click();
    await expect(page.getByRole("region", { name: "Requested permissions" })).toBeVisible();
    await expectAuthorizationReview(page, spoof.callback);
    expect(await everythingShown(page)).not.toContain(spoof.source);

    await page.getByRole("button", { name: "Switch identity", exact: true }).click();
    await expect(page.getByRole("heading", { name: "Switch identity." })).toBeVisible();
    await expect(page.getByLabel(`Signing in to ${spoof.callback}`)).toBeVisible();
    expect(await everythingShown(page)).not.toContain(spoof.source);
  });
}

for (const source of [null, "Pubky App"]) {
  test(`a request without a return link says an app${source ? ", never its x-source name" : ""}`, async ({
    page,
  }) => {
    await installLocalIdentityFixture(page);
    await page.goto(
      authorizationUrl(authorizationRequest(`${RELAY_ORIGIN}/inbox`, "cookie", source, null)),
    );

    await expectAuthorizationReview(page, null);
    const band = page.getByLabel("Signing in to an app");
    expectWithinOnePixel((await band.boundingBox())?.height ?? -1, 34);
    await expect(page.getByTestId("authorization-summary")).toHaveText(
      "A service is requesting permission to read and edit your example.app data.",
    );
    if (source) expect(await everythingShown(page)).not.toContain(source);
    await page.getByRole("button", { name: "Show Details", exact: true }).click();
    await expect(page.getByRole("region", { name: "Requested permissions" })).toBeVisible();
    await expectAuthorizationReview(page, null);
    if (source) expect(await everythingShown(page)).not.toContain(source);
    await page.getByRole("button", { name: "Switch identity", exact: true }).click();
    await expect(page.getByRole("heading", { name: "Switch identity." })).toBeVisible();
    await expect(band).toBeVisible();
    if (source) expect(await everythingShown(page)).not.toContain(source);
  });
}

/** Long callback hosts, each with the narrowest tested width at which it fits on one line. */
const LONG_HOSTS = [
  {
    host: "an-extraordinarily-long-requester-subdomain-for-layout-testing.accounts.client.example",
    oneLineFrom: 768,
  },
  // A trusted name in front of someone else's domain: the end must be in view.
  { host: "pubky.app.signin-session-verify-0123456789.accounts.evil.example", oneLineFrom: 768 },
  // A trusted name at the end of someone else's label: the front must be in view.
  { host: "secure-signin-session-verify-0123456789-pubky.app", oneLineFrom: 768 },
  // One 63-character label of wide letters: no hyphen to wrap at.
  { host: `${"w".repeat(63)}.client.example`, oneLineFrom: 1280 },
  // Punycode stays punycode.
  {
    host: "xn--80ak6aa92e.xn--80ak6aa92e.xn--80ak6aa92e.xn--80ak6aa92e.example",
    oneLineFrom: 768,
  },
  // A trailing dot and a port.
  {
    host: "an-extraordinarily-long-requester-subdomain-for-layout-testing.client.example.:8443",
    oneLineFrom: 768,
  },
  { host: "[2001:db8:85a3:8d3:1319:8a2e:370:7348]:8443", oneLineFrom: 768 },
  // As long as a host name can be: it wraps in a wide tab too.
  {
    host: `${"a".repeat(63)}.${"b".repeat(63)}.${"c".repeat(63)}.${"d".repeat(53)}.example`,
    oneLineFrom: Infinity,
  },
  { host: "client.example", oneLineFrom: 0 },
];

for (const viewport of [
  { width: 320, height: 640 },
  { width: 390, height: 844 },
  { width: 768, height: 1024 },
  { width: 1280, height: 800 },
]) {
  test(`${viewport.width}px: the band shows a long callback domain whole, wrapped, and never a long x-source`, async ({
    page,
  }) => {
    const source =
      "Extraordinarily Long Requester Application Name For Layout Testing GmbH & Co. KG";
    await page.setViewportSize(viewport);
    await installLocalIdentityFixture(page);
    for (const { host, oneLineFrom } of LONG_HOSTS) {
      await page.goto("/");
      await page.goto(
        authorizationUrl(authorizationRequest(`${RELAY_ORIGIN}/inbox`, "cookie", source, host)),
      );

      await expectAuthorizationReview(page, host);
      expect(await everythingShown(page)).not.toContain(source);
      const band = page.getByLabel(`Signing in to ${host}`);
      expectWithinOnePixel((await band.boundingBox())?.width ?? -1, viewport.width);
      const { lines } = await expectWholeRequesterInBand(page, host);
      if (viewport.width >= oneLineFrom) {
        // A short host at every width, a long one in a wide tab: one line, the designed 34px.
        expect(lines).toBe(1);
        expectWithinOnePixel((await band.boundingBox())?.height ?? -1, 34);
      } else {
        expect(lines).toBeGreaterThan(1);
      }
      expect(await band.locator("[title]").count()).toBe(0);
    }
  });
}

test("the page follows the band as it wraps and unwraps, on setup and on the review", async ({
  page,
}) => {
  const host =
    "an-extraordinarily-long-requester-subdomain-for-layout-testing.accounts.client.example";
  const request = authorizationUrl(
    authorizationRequest(`${RELAY_ORIGIN}/inbox`, "cookie", null, host),
  );

  // First visit, no pubky yet: the setup screen under a wrapped band.
  await page.setViewportSize({ width: 320, height: 640 });
  await page.goto(request);
  await expect(page.getByRole("button", { name: "Continue with Google" })).toBeVisible();
  expect((await expectWholeRequesterInBand(page, host)).lines).toBeGreaterThan(1);

  await installLocalIdentityFixture(page);
  await page.goto("/");
  await page.goto(request);
  await expectAuthorizationReview(page, host);
  expect((await expectWholeRequesterInBand(page, host)).lines).toBeGreaterThan(1);
  const wrappedLogoTop = (await page.getByRole("img", { name: "Pubky", exact: true }).boundingBox())
    ?.y;

  await page.setViewportSize({ width: 1280, height: 800 });
  expect((await expectWholeRequesterInBand(page, host)).lines).toBe(1);

  await page.setViewportSize({ width: 320, height: 640 });
  expect((await expectWholeRequesterInBand(page, host)).lines).toBeGreaterThan(1);
  expect((await page.getByRole("img", { name: "Pubky", exact: true }).boundingBox())?.y).toBe(
    wrappedLogoTop,
  );

  // Details open, then the identity choice: the band and the page under it stay in step.
  await page.getByRole("button", { name: "Show Details", exact: true }).click();
  expect((await expectWholeRequesterInBand(page, host)).lines).toBeGreaterThan(1);
  await page.getByRole("button", { name: "Switch identity", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Switch identity." })).toBeVisible();
  expect((await expectWholeRequesterInBand(page, host)).lines).toBeGreaterThan(1);
});

// Someone else's host that ends in a trusted name: behind subdomains, which cost nothing, and as
// one long name of its own.
for (const host of [
  "account-signin-session-verify-0123456789-0123456789.x-pubky.app",
  "account-signin-session-verify-0123456789-0123456789-pubky.app",
]) {
  test(`no window width leaves the end of ${host} alone on the last line`, async ({ page }) => {
    await page.setViewportSize({ width: 280, height: 700 });
    await installLocalIdentityFixture(page);
    await page.goto(
      authorizationUrl(authorizationRequest(`${RELAY_ORIGIN}/inbox`, "cookie", null, host)),
    );
    await expectAuthorizationReview(page, host);
    await expect(page.getByLabel(`Signing in to ${host}`).locator("bdi > span")).toHaveText(
      host.slice(-24),
    );

    // Each width puts the end of the line somewhere else in the host.
    let movedDown = 0;
    for (let width = 280; width <= 440; width += 5) {
      await page.setViewportSize({ width, height: 700 });
      const shown = await expectWholeRequesterInBand(page, host);
      expect(shown.lines, `at ${width}px`).toBeGreaterThan(1);
      expect(shown.endLines, `at ${width}px`).toBe(1);
      expect(shown.lastLineLength, `at ${width}px`).toBeGreaterThanOrEqual(24);
      if (shown.endStartsLine) movedDown += 1;
    }
    // At some widths the line ended inside the host's end, and the end moved down whole.
    expect(movedDown).toBeGreaterThan(0);
  });
}

test("scrubs a valid request and renders only safe review data", async ({ page, request }) => {
  const url = authorizationUrl(
    authorizationRequest(`${RELAY_ORIGIN}/${RELAY_PATH_CANARY}?region=eu`),
  );
  await installLocalIdentityFixture(page);
  const leakMonitor = await installAuthorizationLeakMonitor(page);
  const baselineResponse = await request.get("/");
  await page.goto("/");
  const response = await page.goto(url);

  expect(response?.ok()).toBe(true);
  const rawInitialBody = await response?.text();
  expect(rawInitialBody).toBeDefined();
  for (const canary of SENSITIVE_CANARIES) expect(rawInitialBody).not.toContain(canary);
  const headers = response?.headers() ?? {};
  expect(headers["cache-control"]).toContain("no-store");
  expect(headers["referrer-policy"]).toBe("no-referrer");

  const policy = headers["content-security-policy"] ?? "";
  const baselineSources = new Set(
    cspSources(baselineResponse.headers()["content-security-policy"] ?? "", "connect-src"),
  );
  const authorizationSources = cspSources(policy, "connect-src");
  expect(baselineSources).toContain("https://homeserver.example");
  expect(authorizationSources.filter((source) => !baselineSources.has(source))).toEqual(["https:"]);
  expect(authorizationSources).not.toContain("https://client.example");
  expect(policy).not.toContain("/private-inbox");
  expect(policy).not.toContain(SENSITIVE_SECRET);

  await expect(page).toHaveURL(/\/authorize$/u);
  await expectAuthorizationReview(page, "client.example");
  expect(await everythingShown(page)).not.toContain(SOURCE_NAME);
  await expect(page.getByTestId("authorization-summary")).toHaveText(
    "A service is requesting permission to read and edit your example.app data.",
  );
  await page.getByRole("button", { name: "Show Details", exact: true }).click();
  await expect(page.getByText("/pub/example.app/", { exact: true })).toBeVisible();

  const renderedReview = await page.locator("main").innerHTML();
  for (const canary of SENSITIVE_CANARIES) expect(renderedReview).not.toContain(canary);
  expect(renderedReview).not.toContain("authorization-success");
  expect(await page.evaluate(() => window.location.search)).toBe("");
  expect(await page.evaluate(() => window.location.hash)).toBe("");
  await expect
    .poll(() =>
      page.evaluate(
        () =>
          (window as Window & { __passportHashAtFirstFrame?: string }).__passportHashAtFirstFrame,
      ),
    )
    .toBe("");
  const authorizationPersistence = await browserPersistenceSnapshot(page);
  expectAuthorizationPersistenceSafe(authorizationPersistence, LOCAL_IDENTITY_STORAGE);

  await page.goBack();
  await expect(page).toHaveURL(/\/$/u);
  await page.goForward();
  await expect(page).toHaveURL(/\/authorize$/u);
  expect(await page.evaluate(() => window.location.search)).toBe("");
  expect(await page.evaluate(() => window.location.hash)).toBe("");
  const restoredPersistence = await browserPersistenceSnapshot(page);
  expectAuthorizationPersistenceSafe(restoredPersistence, LOCAL_IDENTITY_STORAGE);
  await expectNoSensitiveBrowserLeaks(page, leakMonitor, [
    authorizationPersistence,
    restoredPersistence,
  ]);
});

test("rejects an unsafe relay without adding it to CSP", async ({ page }) => {
  const unsafeRelayOrigin = "http://unsafe-relay.client.example";
  const url = authorizationUrl(authorizationRequest(`${unsafeRelayOrigin}/private-inbox`));
  const leakMonitor = await installAuthorizationLeakMonitor(page);
  const response = await page.goto(url);

  expect(response?.ok()).toBe(true);
  const policy = response?.headers()["content-security-policy"] ?? "";
  expect(cspSources(policy, "connect-src")).not.toContain(unsafeRelayOrigin);

  await expect(page).toHaveURL(/\/authorize$/u);
  await expect(page.getByRole("heading", { name: "Invalid authorization request" })).toBeVisible();
  expect(await page.evaluate(() => window.location.search)).toBe("");
  expect(await page.evaluate(() => window.location.hash)).toBe("");
  const renderedState = await page.locator("main").innerHTML();
  for (const canary of SENSITIVE_CANARIES) expect(renderedState).not.toContain(canary);
  const persistence = await browserPersistenceSnapshot(page);
  expectAuthorizationPersistenceSafe(persistence);
  await expectNoSensitiveBrowserLeaks(page, leakMonitor, [persistence]);
});

test("reviews and scrubs a v0.10 grant authorization request", async ({ page }) => {
  const url = authorizationUrl(
    authorizationRequest(`${RELAY_ORIGIN}/${RELAY_PATH_CANARY}`, "grant"),
  );
  await installLocalIdentityFixture(page);
  const leakMonitor = await installAuthorizationLeakMonitor(page);

  const response = await page.goto(url);

  expect(response?.ok()).toBe(true);
  await expect(page).toHaveURL(/\/authorize$/u);
  await expectAuthorizationReview(page, "client.example");
  expect(await page.locator("main").innerHTML()).not.toContain(GRANT_CLIENT_PUBLIC_KEY);
  expect(await page.evaluate(() => window.location.search)).toBe("");
  expect(await page.evaluate(() => window.location.hash)).toBe("");
  const persistence = await browserPersistenceSnapshot(page);
  expectAuthorizationPersistenceSafe(persistence, LOCAL_IDENTITY_STORAGE);
  await expectNoSensitiveBrowserLeaks(page, leakMonitor, [persistence]);
});

for (const decline of ["none", "one", "all"] as const) {
  test(`sends an HPKE signed approval when ${decline} encryption scopes are declined`, async ({
    page,
  }) => {
    await installLocalIdentityFixture(page);
    await page.route(`${RELAY_ORIGIN}/**`, (route) =>
      route.fulfill({
        status: 200,
        body: "",
        headers: {
          "access-control-allow-origin": new URL(page.url()).origin,
          "access-control-allow-credentials": "true",
          "access-control-allow-methods": "POST, OPTIONS",
          "access-control-allow-headers": "content-type",
        },
      }),
    );
    // Keep unrelated background homeserver discovery off the network.
    await page.route("https://pkarr.*/**", (route) => route.fulfill({ status: 404 }));
    const request = new URL(authorizationRequest(`${RELAY_ORIGIN}/inbox`, "grant"));
    request.searchParams.delete("secret");
    request.searchParams.set("af", "v1");
    request.searchParams.set("epk", SENSITIVE_SECRET);
    request.searchParams.set("caps", "/priv/chat/v1/:rwe,/priv/notes/v1/:e");
    for (const parameter of ["x-success", "x-error", "x-cancel"]) {
      request.searchParams.delete(parameter);
    }
    await page.goto(authorizationUrl(request.href));

    await expect(page.getByTestId("authorization-summary")).toHaveText(
      "A service is requesting permission to read and edit your chat and notes data, including private and encrypted data.",
    );
    await page.getByRole("button", { name: "Show Details", exact: true }).click();
    const chat = page.getByRole("switch", {
      name: "Allow access to encrypted data in /priv/chat/v1/",
      exact: true,
    });
    const notes = page.getByRole("switch", {
      name: "Allow access to encrypted data in /priv/notes/v1/",
      exact: true,
    });
    await expect(chat).toBeChecked();
    await expect(notes).toBeChecked();
    await expect(
      page
        .getByRole("region", { name: "Requested permissions" })
        .getByRole("listitem")
        .filter({ hasText: "/priv/chat/v1/" }),
    ).toHaveText("/priv/chat/v1/: read, write, encrypted data");
    await expect(
      page.getByText(/Removing access later will not take back shared encryption keys\./u),
    ).toBeVisible();
    if (decline !== "none") await chat.click();
    if (decline === "all") await notes.click();
    if (decline !== "none") await expect(chat).not.toBeChecked();

    const approval = page.waitForRequest(
      (outgoing) =>
        outgoing.url().startsWith(`${RELAY_ORIGIN}/inbox/`) && outgoing.method() === "POST",
    );
    await page.getByRole("button", { name: "Authorize", exact: true }).click();
    const payload = (await approval).postDataBuffer();
    expect(payload?.subarray(0, 14).toString()).toBe("pubky-hpke-v1\0");
    await expect(page.getByRole("heading", { name: "Authorization complete." })).toBeVisible();
    await expect(page.getByTestId("authorization-summary")).toHaveText(
      // Declining both keys leaves only chat's storage; notes asked for nothing else.
      decline === "all"
        ? "You gave the service permission to read and edit your chat data, including private data."
        : "You gave the service permission to read and edit your chat and notes data, including private and encrypted data.",
    );
    await expect(page.getByText("Authorized with", { exact: false })).toBeAttached();
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(
      await page.evaluate(() => innerWidth),
    );
  });
}

test("rejects encryption scopes without signed approval before Google sign-in", async ({
  page,
}) => {
  const outgoing: string[] = [];
  page.on("request", (request) => outgoing.push(request.url()));
  const request = new URL(authorizationRequest(`${RELAY_ORIGIN}/inbox`, "grant"));
  request.searchParams.set("caps", "/priv/chat/v1/:rwe");
  await page.goto(authorizationUrl(request.href));

  await expect(page.getByRole("heading", { name: "Invalid authorization request" })).toBeVisible();
  expect(outgoing.some((url) => url.startsWith("https://accounts.google.com/"))).toBe(false);
});

test("manual entry reloads into fragment-backed capability review", async ({ page }) => {
  await installLocalIdentityFixture(page);
  await page.goto("/authorize");

  await page
    .getByRole("textbox", { name: "Authorization link" })
    .fill(authorizationRequest(`${RELAY_ORIGIN}/inbox`));
  await page.getByRole("button", { name: "Continue" }).click();

  await expectAuthorizationReview(page, "client.example");
  await expect(page).toHaveURL(/\/authorize$/u);
  expect(await page.evaluate(() => window.location.hash)).toBe("");
});

test("authorization keeps its mobile card and paired actions in wide tabs", async ({ page }) => {
  await installLocalIdentityFixture(page);
  for (const viewport of [
    { width: 375, height: 812 },
    { width: 1280, height: 800 },
  ]) {
    await page.setViewportSize(viewport);
    await page.goto(authorizationUrl(authorizationRequest(`${RELAY_ORIGIN}/inbox`)));
    await expectAuthorizationReview(page, "client.example");
    const boxes = await Promise.all(
      ["Manage", "Switch", "Show Details", "Cancel", "Authorize"].map((name) =>
        page.getByRole("button", { name, exact: true }).boundingBox(),
      ),
    );
    const [manage, switchIdentity, details, cancel, authorize] = boxes;
    if (!manage || !switchIdentity || !details || !cancel || !authorize) {
      throw new Error("Authorization action buttons must be visible");
    }
    expectWithinOnePixel(manage.y, switchIdentity.y);
    expectWithinOnePixel(manage.width, switchIdentity.width);
    expect(switchIdentity.x).toBeGreaterThan(manage.x + manage.width);
    // Show Details spans the column above Cancel | Authorize, which share one row.
    expect(details.y).toBeGreaterThanOrEqual(manage.y + manage.height);
    expectWithinOnePixel(details.x, cancel.x);
    expectWithinOnePixel(details.width, authorize.x + authorize.width - cancel.x);
    expectWithinOnePixel(cancel.y - (details.y + details.height), 16);
    expectWithinOnePixel(authorize.y, cancel.y);
    expectWithinOnePixel(authorize.width, cancel.width);
    expectWithinOnePixel(authorize.x - (cancel.x + cancel.width), 12);
    for (const box of [details, cancel, authorize]) expectWithinOnePixel(box.height, 60);
    expect(
      await page.locator("main").evaluate((element) => element.getBoundingClientRect().width),
    ).toBeLessThanOrEqual(375);
  }
});

test("authorization leaves popup and tab sizing to the browser", async ({ page, context }) => {
  await context.addInitScript(() => {
    const requests: number[][] = [];
    Object.defineProperty(window, "__passportResizeRequests", { value: requests });
    window.resizeTo = (width, height) => {
      requests.push([width, height]);
      throw new DOMException("Resizing is unavailable", "NotAllowedError");
    };
  });
  await page.goto("/authorize");
  await expect(page.getByRole("heading", { name: "Authorize a service." })).toBeVisible();
  const resizeRequests = (target: Page) =>
    target.evaluate(
      () => (window as Window & { __passportResizeRequests?: number[][] }).__passportResizeRequests,
    );
  expect(await resizeRequests(page)).toEqual([]);
  const popupPromise = page.waitForEvent("popup");
  await page.evaluate(() => window.open("/authorize", "default-size-test", "popup"));
  const popup = await popupPromise;
  await expect(popup.getByRole("heading", { name: "Authorize a service." })).toBeVisible();
  expect(await resizeRequests(popup)).toEqual([]);
  await popup.close();
});

test("Manage and Backup return to the original authorization request", async ({ page }) => {
  await installLocalIdentityFixture(page);
  await page.goto(authorizationUrl(authorizationRequest(`${RELAY_ORIGIN}/inbox`)));
  await expectAuthorizationReview(page, "client.example");
  // Manage sits on the full card; the details show the mini card, which only switches.
  await page.getByRole("button", { name: "Show Details", exact: true }).click();
  await expect(page.getByRole("button", { name: "Manage", exact: true })).toHaveCount(0);
  await page.getByRole("button", { name: "Hide Details", exact: true }).click();
  await page.getByRole("button", { name: "Manage", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Manage identity." })).toBeVisible();
  await page.getByRole("button", { name: "Backup", exact: true }).click();
  await expect(page.getByLabel("Enter strong password")).toBeVisible();
  await page.getByRole("button", { name: "Back", exact: true }).click();
  await page.getByRole("button", { name: "Back", exact: true }).click();
  await expectAuthorizationReview(page, "client.example");
  await expect(page.getByRole("button", { name: "Show Details", exact: true })).toBeVisible();
  await expect(page.getByTestId("authorization-summary")).toHaveText(
    "A service is requesting permission to read and edit your example.app data.",
  );
  await expect(page.getByRole("button", { name: "Authorize", exact: true })).toBeEnabled();
  await expect(page).toHaveURL(/\/authorize$/u);
});

test("Switch from the details returns to the original request with the details still open", async ({
  page,
}) => {
  await installLocalIdentityFixture(page);
  await page.goto(authorizationUrl(authorizationRequest(`${RELAY_ORIGIN}/inbox`)));
  await expectAuthorizationReview(page, "client.example");
  await page.getByRole("button", { name: "Show Details", exact: true }).click();
  await page.getByRole("button", { name: "Switch identity", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Switch identity." })).toBeVisible();
  await page.getByRole("button", { name: "Back", exact: true }).click();
  await expectAuthorizationReview(page, "client.example");
  // The details the user opened are still open.
  await expect(page.getByRole("button", { name: "Hide Details", exact: true })).toBeVisible();
  await expect(page.getByText("/pub/example.app/", { exact: true })).toBeVisible();
  await expect(page.getByRole("button", { name: "Authorize", exact: true })).toBeEnabled();
  await expect(page).toHaveURL(/\/authorize$/u);
});

test("falls back to the cancel callback when the opener does not acknowledge", async ({ page }) => {
  await page.context().route("https://client.example/**", (route) =>
    route.fulfill({
      body: "<!doctype html><title>Returned</title><h1>Returned to app</h1>",
      contentType: "text/html",
    }),
  );
  await page.goto("/");
  await page.evaluate((entries) => {
    for (const [key, value] of entries) window.localStorage.setItem(key, value);
  }, Object.entries(LOCAL_IDENTITY_STORAGE));
  const popupPromise = page.waitForEvent("popup");
  await page.evaluate(
    (url) => {
      window.open(url, "pubky-passport", "popup,width=480,height=760");
    },
    authorizationUrl(authorizationRequest(`${RELAY_ORIGIN}/inbox`)),
  );
  const popup = await popupPromise;

  await popup.getByRole("button", { name: "Cancel" }).click();

  await expect(popup).toHaveURL(/https:\/\/client\.example\/authorization-cancel/u);
  await expect(popup.getByRole("heading", { name: "Returned to app" })).toBeVisible();
});

test("notifies the callback-origin opener and closes after acknowledgement", async ({ page }) => {
  await page.goto("/");
  const passportOrigin = new URL(page.url()).origin;
  await page.evaluate((entries) => {
    for (const [key, value] of entries) window.localStorage.setItem(key, value);
  }, Object.entries(LOCAL_IDENTITY_STORAGE));
  await page.context().route("https://client.example/**", (route) =>
    route.fulfill({
      body: "<!doctype html><title>Client integration</title><h1>Client integration</h1>",
      contentType: "text/html",
    }),
  );
  await page.goto("https://client.example/integration");
  await page.evaluate((trustedPassportOrigin) => {
    window.addEventListener("message", (event) => {
      const message = event.data as Record<string, unknown>;
      if (
        event.origin !== trustedPassportOrigin ||
        message.type !== "pubky-passport.authorization-outcome" ||
        message.version !== 1 ||
        typeof message.messageId !== "string"
      )
        return;
      (event.source as Window | null)?.postMessage(
        {
          type: "pubky-passport.authorization-outcome-ack",
          version: 1,
          messageId: message.messageId,
        },
        trustedPassportOrigin,
      );
      Object.defineProperty(window, "__passportOutcome", { value: message.outcome });
    });
  }, passportOrigin);
  const popupPromise = page.waitForEvent("popup");
  const popupUrl = new URL(
    authorizationUrl(authorizationRequest(`${RELAY_ORIGIN}/inbox`)),
    passportOrigin,
  ).href;
  await page.evaluate((url) => {
    window.open(url, "pubky-passport-ack", "popup,width=480,height=760");
  }, popupUrl);
  const popup = await popupPromise;

  await popup.getByRole("button", { name: "Cancel" }).click();

  await expect.poll(() => popup.isClosed()).toBe(true);
  expect(
    await page.evaluate(
      () => (window as Window & { __passportOutcome?: string }).__passportOutcome,
    ),
  ).toBe("cancel");
});

test("uses the cancel callback for direct navigation without an opener", async ({ page }) => {
  await page.route("https://client.example/**", (route) =>
    route.fulfill({
      body: "<!doctype html><title>Returned</title><h1>Returned to app</h1>",
      contentType: "text/html",
    }),
  );
  await installLocalIdentityFixture(page);
  await page.goto(authorizationUrl(authorizationRequest(`${RELAY_ORIGIN}/inbox`)));

  await page.getByRole("button", { name: "Cancel" }).click();

  await expect(page).toHaveURL(/https:\/\/client\.example\/authorization-cancel/u);
  await expect(page.getByRole("heading", { name: "Returned to app" })).toBeVisible();
});

/** `callbackHost: null` builds a request without a return link. */
function authorizationRequest(
  relay: string,
  authenticationMethod: "cookie" | "grant" = "cookie",
  source: string | null = SOURCE_NAME,
  callbackHost: string | null = "client.example",
): string {
  const request = new URL(
    `pubkyauth://${authenticationMethod === "grant" ? "signin_grant" : "signin"}`,
  );
  request.searchParams.set("caps", "/pub/example.app/:rw");
  request.searchParams.set("relay", relay);
  request.searchParams.set("secret", SENSITIVE_SECRET);
  if (authenticationMethod === "grant") {
    request.searchParams.set("cid", GRANT_CLIENT_ID);
    request.searchParams.set("cpk", GRANT_CLIENT_PUBLIC_KEY);
  }
  if (callbackHost !== null) {
    for (const outcome of ["success", "error", "cancel"]) {
      request.searchParams.set(
        `x-${outcome}`,
        `https://${callbackHost}/authorization-${outcome}?${CALLBACK_QUERY_CANARY}`,
      );
    }
  }
  return source === null ? request.href : `${request.href}&x-source=${encodeURIComponent(source)}`;
}

function authorizationUrl(request: string): string {
  return `/authorize#d=${encodeURIComponent(request)}`;
}

function expectWithinOnePixel(actual: number, expected: number) {
  expect(Math.abs(actual - expected)).toBeLessThanOrEqual(1);
}

function cspSources(policy: string, directiveName: string): string[] {
  const directive = policy
    .split(";")
    .find((candidate) => candidate.trimStart().startsWith(`${directiveName} `));
  return directive?.trim().split(/\s+/u).slice(1) ?? [];
}

async function browserPersistenceSnapshot(page: Page) {
  return page.evaluate(async () => {
    const storageEntries = (storage: Storage) =>
      Array.from({ length: storage.length }, (_, index) => storage.key(index))
        .filter((key): key is string => key !== null)
        .map((key) => [key, storage.getItem(key)]);

    return {
      localStorage: Object.fromEntries(storageEntries(window.localStorage)),
      sessionStorage: Object.fromEntries(storageEntries(window.sessionStorage)),
      cookies: document.cookie,
      historyState: window.history.state,
      writes:
        (window as Window & { __passportPersistenceWrites?: string[] })
          .__passportPersistenceWrites ?? [],
      indexedDatabases:
        typeof indexedDB.databases === "function"
          ? (await indexedDB.databases()).map(({ name, version }) => ({ name, version }))
          : [],
      caches: "caches" in window ? await caches.keys() : [],
    };
  });
}

type BrowserPersistenceSnapshot = Awaited<ReturnType<typeof browserPersistenceSnapshot>>;

type AuthorizationLeakMonitor = {
  browserLeaks: string[];
};

async function installAuthorizationLeakMonitor(page: Page): Promise<AuthorizationLeakMonitor> {
  const browserLeaks: string[] = [];
  await installPersistenceObserver(page);
  await page.addInitScript(() => {
    requestAnimationFrame(() => {
      Object.defineProperty(window, "__passportHashAtFirstFrame", {
        configurable: true,
        value: window.location.hash,
      });
    });
  });
  page.on("console", (message) => browserLeaks.push(message.text()));
  page.on("request", (outgoing) => {
    browserLeaks.push(
      `${outgoing.url()}\n${outgoing.postData() ?? ""}\n${outgoing.headers().referer ?? ""}`,
    );
  });
  return { browserLeaks };
}

async function expectNoSensitiveBrowserLeaks(
  page: Page,
  monitor: AuthorizationLeakMonitor,
  persistence: BrowserPersistenceSnapshot[],
): Promise<void> {
  const observedBrowserData = JSON.stringify({
    browserLeaks: monitor.browserLeaks,
    persistence,
    cookies: await page.context().cookies(),
  });
  for (const canary of SENSITIVE_CANARIES) expect(observedBrowserData).not.toContain(canary);
}

function expectAuthorizationPersistenceSafe(
  snapshot: BrowserPersistenceSnapshot,
  expectedLocalStorage: Record<string, string> = {},
): void {
  expect(snapshot.localStorage).toEqual(expectedLocalStorage);
  expect(snapshot.sessionStorage).toEqual({});
  expect(snapshot.cookies).toBe("");
  for (const canary of SENSITIVE_CANARIES) {
    expect(JSON.stringify(snapshot.historyState)).not.toContain(canary);
  }
  expect(snapshot.writes).toEqual([]);
  expect(snapshot.indexedDatabases).toEqual([]);
  expect(snapshot.caches).toEqual([]);
}

async function installLocalIdentityFixture(page: Page): Promise<void> {
  await page.addInitScript((entries) => {
    for (const [key, value] of entries) window.localStorage.setItem(key, value);
  }, Object.entries(LOCAL_IDENTITY_STORAGE));
}

async function installPersistenceObserver(page: Page): Promise<void> {
  await page.addInitScript(() => {
    const writes: string[] = [];
    Object.defineProperty(window, "__passportPersistenceWrites", { value: writes });
    const serialize = (value: unknown): string => {
      try {
        return JSON.stringify(value) ?? String(value);
      } catch {
        return String(value);
      }
    };

    const setItem = Storage.prototype.setItem;
    Storage.prototype.setItem = function observedSetItem(key: string, value: string): void {
      writes.push(`storage:${key}:${value}`);
      setItem.call(this, key, value);
    };

    const databaseFactory = indexedDB as IDBFactory & { open: IDBFactory["open"] };
    const openDatabase = (name: string, version?: number) =>
      version === undefined
        ? IDBFactory.prototype.open.call(databaseFactory, name)
        : IDBFactory.prototype.open.call(databaseFactory, name, version);
    databaseFactory.open = ((name: string, version?: number) => {
      writes.push(`indexedDB:${name}:${version ?? "default"}`);
      return version === undefined ? openDatabase(name) : openDatabase(name, version);
    }) as IDBFactory["open"];

    const addRecord = IDBObjectStore.prototype.add;
    IDBObjectStore.prototype.add = function observedAdd(
      this: IDBObjectStore,
      value: unknown,
      key?: IDBValidKey,
    ) {
      writes.push(`indexedDB-add:${serialize(value)}:${serialize(key)}`);
      return key === undefined ? addRecord.call(this, value) : addRecord.call(this, value, key);
    } as IDBObjectStore["add"];

    const putRecord = IDBObjectStore.prototype.put;
    IDBObjectStore.prototype.put = function observedPut(
      this: IDBObjectStore,
      value: unknown,
      key?: IDBValidKey,
    ) {
      writes.push(`indexedDB-put:${serialize(value)}:${serialize(key)}`);
      return key === undefined ? putRecord.call(this, value) : putRecord.call(this, value, key);
    } as IDBObjectStore["put"];

    if ("caches" in window) {
      const cacheStorage = caches as CacheStorage & { open: CacheStorage["open"] };
      const openCache = (name: string) => CacheStorage.prototype.open.call(cacheStorage, name);
      cacheStorage.open = (async (name: string) => {
        writes.push(`cache:${name}`);
        return openCache(name);
      }) as CacheStorage["open"];

      const requestLabel = (request: RequestInfo | URL): string =>
        request instanceof Request ? request.url : String(request);
      const addToCache = Cache.prototype.add;
      Cache.prototype.add = function observedCacheAdd(this: Cache, request: RequestInfo | URL) {
        writes.push(`cache-add:${requestLabel(request)}`);
        return addToCache.call(this, request);
      } as Cache["add"];

      const addAllToCache = Cache.prototype.addAll;
      Cache.prototype.addAll = function observedCacheAddAll(
        this: Cache,
        requests: Iterable<RequestInfo>,
      ) {
        const requestList = Array.from(requests);
        writes.push(`cache-add-all:${requestList.map(requestLabel).join(",")}`);
        return addAllToCache.call(this, requestList);
      } as Cache["addAll"];

      const putInCache = Cache.prototype.put;
      Cache.prototype.put = function observedCachePut(
        this: Cache,
        request: RequestInfo | URL,
        response: Response,
      ) {
        writes.push(`cache-put:${requestLabel(request)}`);
        void response
          .clone()
          .text()
          .then((body) => writes.push(`cache-response:${body}`));
        return putInCache.call(this, request, response);
      } as Cache["put"];
    }
  });
}
