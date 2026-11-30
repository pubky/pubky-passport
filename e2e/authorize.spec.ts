import { expect, test, type Page } from "@playwright/test";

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

test("falls back to the callback domain when x-source is absent", async ({ page }) => {
  await installLocalIdentityFixture(page);
  await page.goto(authorizationUrl(authorizationRequest(`${RELAY_ORIGIN}/inbox`, "cookie", null)));

  await expect(page.getByRole("heading", { name: "Sign in to client.example" })).toBeVisible();
  await expect(page.getByLabel("Signing in to client.example")).toBeVisible();
});

test("keeps a long requester name inside the viewport on desktop breakpoints", async ({ page }) => {
  const source = "Extraordinarily Long Requester Application Name For Layout Testing GmbH & Co. KG";
  await installLocalIdentityFixture(page);
  for (const viewport of [
    { width: 768, height: 1024 },
    { width: 1280, height: 800 },
  ]) {
    await page.setViewportSize(viewport);
    await page.goto(
      authorizationUrl(authorizationRequest(`${RELAY_ORIGIN}/inbox`, "cookie", source)),
    );

    await expect(page.getByRole("heading", { name: `Sign in to ${source}` })).toBeVisible();
    await page.evaluate(async () => document.fonts.ready);
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(
      viewport.width,
    );
  }
});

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
  await expect(page.getByRole("heading", { name: `Sign in to ${SOURCE_NAME}` })).toBeVisible();
  await expect(page.getByLabel("Signing in to client.example")).toBeVisible();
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
  await expect(page.getByRole("heading", { name: `Sign in to ${SOURCE_NAME}` })).toBeVisible();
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

  await expect(page.getByRole("heading", { name: `Sign in to ${SOURCE_NAME}` })).toBeVisible();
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
    await expect(page.getByRole("heading", { name: `Sign in to ${SOURCE_NAME}` })).toBeVisible();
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
  await expect(page.getByRole("heading", { name: `Sign in to ${SOURCE_NAME}` })).toBeVisible();
  await page.getByRole("button", { name: "Show Details", exact: true }).click();
  await page.getByRole("button", { name: "Manage", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Manage identity." })).toBeVisible();
  await page.getByRole("button", { name: "Backup", exact: true }).click();
  await expect(page.getByLabel("Enter strong password")).toBeVisible();
  await page.getByRole("button", { name: "Back", exact: true }).click();
  await page.getByRole("button", { name: "Back", exact: true }).click();
  await expect(page.getByRole("heading", { name: `Sign in to ${SOURCE_NAME}` })).toBeVisible();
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

function authorizationRequest(
  relay: string,
  authenticationMethod: "cookie" | "grant" = "cookie",
  source: string | null = SOURCE_NAME,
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
  request.searchParams.set(
    "x-success",
    `https://client.example/authorization-success?${CALLBACK_QUERY_CANARY}`,
  );
  request.searchParams.set(
    "x-error",
    `https://client.example/authorization-error?${CALLBACK_QUERY_CANARY}`,
  );
  request.searchParams.set(
    "x-cancel",
    `https://client.example/authorization-cancel?${CALLBACK_QUERY_CANARY}`,
  );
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
