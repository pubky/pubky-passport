# Integrating with Pubky Passport

Pubky Passport approves authorization requests created by the Pubky SDK. Your app creates a
request, opens Passport, and waits for the SDK to receive the approval through the relay.

Most apps should use [`@pubky/passport-auth`](../packages/passport-auth/README.md), which does all
of this for you. The protocol underneath is under
[Advanced: custom integrations](#advanced-custom-integrations).

> Authenticate the user only after the Pubky SDK returns a `Session`. Passport callbacks and
> messages describe the UI outcome; they are not credentials.

## Sign in with `@pubky/passport-auth`

The package opens the popup, checks and acknowledges Passport's messages, polls the relay, and
returns the SDK `Session`. It has no UI; your app draws its own button.

```bash
pnpm add @pubky/passport-auth @synonymdev/pubky
```

```ts
import { Pubky } from "@synonymdev/pubky";
import { createPassportAuth } from "@pubky/passport-auth";

const passport = createPassportAuth({
  pubky: new Pubky(),
  capabilities: "/pub/example.app/:rw",
  clientId: "example.app",
  callbackUrl: "/passport/return",
});

button.addEventListener("click", async () => {
  const result = await passport.signIn(); // call it straight from the click
  if (result.ok) useSession(result.session);
  else if (result.reason === "popup-blocked") askToClickAgain();
});
```

`signIn()` never rejects. It resolves with `{ ok: true, session }` or `{ ok: false, reason }`, where
`reason` is `popup-blocked`, `cancelled`, `rejected` (Passport could not approve), `popup-closed`,
`timeout`, `aborted` or `failed` (SDK or relay error, with `error`). A blocked popup starts
nothing: ask the person to click again. While an attempt is pending, `signIn()` focuses the popup
and returns the same promise; `passport.state` and `passport.subscribe()` let you disable the
button meanwhile.

Serve a callback page at `callbackUrl` (same origin as your page, HTTPS) that calls
`handlePassportReturn()` from `@pubky/passport-auth/return` and shows a link back to your app.
Without `callbackUrl`, Passport shows its own result screen and the attempt ends when the popup
closes. Any `e` action in `capabilities` switches the request to signed approval
(see [Scoped encryption consent](#scoped-encryption-consent)).

The [package README](../packages/passport-auth/README.md) lists every option and result.
[Browser requirements](#browser-requirements) apply to your page either way.

## Flow

```mermaid
sequenceDiagram
    participant App as Your app (Pubky SDK)
    participant Passport as Passport popup
    participant Relay as HTTP relay
    participant Homeserver

    App->>App: startGrantAuthFlow()
    App->>Passport: open /authorize with the authorization URL in the fragment
    Note over Passport: The user reviews the request
    Passport->>Relay: encrypted approval (approve only)
    Passport-->>App: outcome message (reachable opener only)
    App-->>Passport: acknowledgement
    Note over Passport: Closes after an acknowledgement,<br/>otherwise navigates to your callback
    Relay-->>App: approval
    App->>Homeserver: exchange the grant
    Homeserver-->>App: Session
```

1. Your app starts a grant auth flow and receives `flow.authorizationUrl`.
2. Your app opens Passport with that URL in the fragment of `/authorize`.
3. The user approves or cancels in Passport. On approval, Passport posts the encrypted approval to
   the relay before it reports the outcome to your app.
4. The SDK receives the approval, exchanges it with the homeserver, and returns a `Session`.

Legacy authorization URLs contain a relay secret. Signed-approval URLs carry an HPKE recipient
public key instead. Keep authorization URLs in the browser, encode them exactly once, and never
log them or send them to analytics.

## What happens in Passport

Your app does not choose how the person signs in to Passport; it only opens `/authorize`. What
the person sees depends on what this browser already has:

- **An identity in this browser:** Passport goes straight to the review of your request. The
  identity card offers **Switch** (other identities in this browser, or **Use other identity**)
  and **Manage**.
- **No identity, Apple login off:** Passport goes straight to Google, in the same tab or popup
  it was opened in, and returns to your request afterwards. There is no choice screen and no
  second popup. Importing a pubky is offered on Passport's start page, not here.
- **No identity, Apple login on:** Passport shows **Quick access.** with
  **Continue with Google**, **Continue with Apple** and **Already have a pubky? Import it**, and
  starts only what the person clicks. Google then opens in a popup from that click.

Either way the person ends on the review of your request and approves with an explicit click.

### How Passport keeps the identity

The Pubky secret key is created in the browser, registered with a homeserver, and kept in the
browser's local storage. The provider account only identifies the person and stores an encrypted
backup; it never sees the key.

| Step              | Google                                                         | Apple                                                                                    |
| ----------------- | -------------------------------------------------------------- | ---------------------------------------------------------------------------------------- |
| Sign-in           | Google's sign-in page, which also asks for Drive access        | **Continue with Apple**, then iCloud in the same window; a second click if handoff fails |
| Encrypted backup  | `passport.json` in the app-data area of Google Drive           | One `PassportFile` record in the private iCloud database (CloudKit), per origin          |
| Visible copy      | Optional, in a "Pubky Passport" Drive folder                   | None; the person can download a recovery file                                            |
| Wrapping key from | Passport's server, for a valid Google ID token                 | Passport's server, for a valid Apple ID token                                            |
| Signup            | Homegate verifies the Google ID token and issues a signup code | Homegate verifies the Apple ID token and issues a signup code                            |

The file is encrypted with AES-256-GCM in the browser. Passport's server derives the wrapping key
with HKDF from its own secret and the verified account (`<provider>:<issuer>\n<subject>`) and
never sees the file. Unlocking needs both the file, which only the provider account can fetch,
and the wrapping key, which only Passport's server can derive after that account signs in. So
Passport alone cannot unlock the file, and the provider never holds the wrapping key; the provider
is still trusted, since it could sign in as the person and get both. On a new device, the same account restores the same identity.

None of this reaches your app: you get a Pubky `Session` for the identity the person approved,
not a Google or Apple account.

## Scoped encryption consent

Storage access and encryption keys are separate permissions:

| Action | What the app receives                                  |
| ------ | ------------------------------------------------------ |
| `r`    | Permission to read stored content; no encryption key.  |
| `w`    | Permission to write stored content; no encryption key. |
| `e`    | The scope's encryption key; no storage access.         |

For example, `/priv/chat/v1/:rwe` requests storage access and keys, while `/pub/chat/:e` requests
only keys. Passport shows **Encrypt and decrypt content** separately for each requested scope.
Users can uncheck it while keeping that scope's read/write access. A directory key also derives
keys below that directory, so declining a nested scope also declines any requested covering
directory keys. Sharing a key cannot be undone by revoking storage access; it also permits
decrypting future content encrypted with the same key.

Apps requesting keys must use an SDK with signed approval and HPKE support.
`@pubky/passport-auth` sets this for you when any capability has an `e` action; a custom
integration passes it itself:

```ts
const flow = await pubky.startGrantAuthFlow("/priv/chat/v1/:rwe", AuthFlowKind.signin(), {
  clientId: CLIENT_ID,
  approvalFormat: "signedApprovalV1",
});
```

The SDK generates an `af=v1` request with an ephemeral recipient public key (`epk`), retaining the
private key inside the pending flow. Passport uses the SDK to sign the approved capabilities and
key bundle, then HPKE-encrypt that approval to the requesting app. Passport passes the original
validated URL and the approved capabilities separately; the URL, `af=v1`, `epk`, client identity,
and relay channel remain unchanged.
Even if every key is declined, the response remains a signed approval with an empty key bundle;
there is no fallback to a bare grant. Declining an `e`-only request can therefore approve an empty
capability set.

The requesting SDK decrypts and verifies the approval, checks that its capabilities are within
the original request, and exchanges its signed grant with the homeserver. Apps must inspect the
returned session's approved capabilities and `session.grant?.encryptionKeys.scopes` before
assuming storage or keys were granted. Handle missing keys as a user choice, rather than
silently requesting them again. Free any SDK handles obtained while inspecting the session.

Passport currently supports `signin` and `signin_grant`; `signup_grant` remains unsupported.
Malformed requests, `e` without `af=v1`, missing or invalid `epk`, and mixed `secret`/`epk`
transports fail closed. Google identity setup restores or creates the signing identity first;
the same scope review and signed approval then run on `/authorize`.

Passport pins the official [`@synonymdev/pubky` `0.16.1` release](https://www.npmjs.com/package/@synonymdev/pubky/v/0.16.1),
which adds a public selective-approval API alongside scoped keys, signed approvals, and HPKE.
After review, Passport calls `signer.approveAuthWithCapabilities(originalUrl, approvedCapabilities)`.
For example, declining encryption on `/priv/chat/v1/:rwe` passes `/priv/chat/v1/:rw` as the second
argument while retaining the original request URL. An empty string explicitly approves no
capabilities. Passport no longer rewrites the URL or calls the approve-all method for this flow.

The SDK checks that every approved scope and action is covered by the original request before
posting to the relay, and derives keys only for approved `e` scopes. The requesting SDK also
verifies the approval against its original request. See the
[released selective-approval contract](https://github.com/pubky/pubky-homeserver/blob/v0.16.1/docs/scoped-encryption-keys.md#select-capabilities-on-the-signing-device)
and [JavaScript signer binding](https://github.com/pubky/pubky-homeserver/blob/v0.16.1/pubky-sdk/bindings/js/src/actors/signer.rs).

Upgrade homeservers before signers, then apps; older homeservers reject grants containing `e`.
The release's [scoped encryption documentation](https://github.com/pubky/pubky-homeserver/blob/v0.16.1/docs/scoped-encryption-keys.md)
defines the protocol and key derivation. The `0.16.1` SDK also bounds received relay bodies to
1 MiB before decryption; this is separate from a relay's configured upload limit.

## Browser requirements

`@pubky/passport-auth` handles the first three points; the rest are your page's settings.

- Build the Passport URL as `/authorize#d=${encodeURIComponent(flow.authorizationUrl)}`. Passport
  rejects requests that carry a query string.
- Leave out `xSource`. Passport doesn't display it: it names the requester by the callback host.
- Open the popup without `noopener` or `noreferrer`, otherwise Passport cannot message your page.
- `Cross-Origin-Opener-Policy: same-origin` on your page severs the popup: `window.opener` becomes
  `null` in Passport and your `popup` reference reports `closed`. Use `same-origin-allow-popups`
  if you need COOP.
- Allow the HTTP relay, the pkarr relays, and the homeservers the SDK contacts in your CSP
  `connect-src`.
- Do not embed Passport in an iframe; it sends `frame-ancestors 'none'`.

## Popup layout and identity management

Open Passport with `popup` and no explicit width or height to use the browser’s default window
size, as `@pubky/passport-auth` does. Passport does not resize its window. Opening apps may choose their own dimensions;
authorization review adapts to the available viewport.

The signing identity card offers **Manage** and **Switch**. Manage opens identity details and
Backup, Keychain, Log out, and Detach (from Google or Apple) actions inside the pending authorization.
Back returns to the original review with its encryption choices preserved, without approving the app. Logging out removes the local
identity and returns to identity selection or setup. Switch lists the identities in this browser
and **Use other identity**, which shows the same provider choice as a first sign-in.

## Integration checklist

Test at least these cases before shipping. `@pubky/passport-auth` has a test for each, so with the
package check them once in your app:

- Approval returns a `Session`, and the popup closes.
- A `success` message alone does not sign the user in.
- `error` and `cancel` end the attempt without a session.
- Closing the popup ends the attempt.
- A blocked popup fails immediately with a clear message.
- Without an acknowledgement, the callback page closes the popup; `error` and `cancel` end the
  attempt, `success` keeps waiting for the `Session`.
- Messages from other origins or windows are ignored.
- The deadline ends the attempt and frees the flow.
- A second click during a pending attempt does not start a second one.

## Advanced: custom integrations

Use this when you cannot use `@pubky/passport-auth`, for example in another language or with a
same-tab flow. It is the protocol the package implements.

### Popup sign-in

Install the SDK:

```bash
pnpm add @synonymdev/pubky
```

Call `signInWithPassport()` directly from a click or tap handler, and run one attempt at a time,
for example by disabling the button while an attempt is pending. The popup opens before the first
`await`, otherwise the browser may block it.

```ts
import { AuthFlowKind, Pubky, type GrantAuthFlow, type Session } from "@synonymdev/pubky";

const PASSPORT_ORIGIN = "https://passport.pubky.app";
const CAPABILITIES = "/pub/example.app/:rw";
const CLIENT_ID = "example.app";
const CALLBACK_PATH = "/auth/passport/return";
export const CALLBACK_MESSAGE = "example.app.passport-return";
const TIMEOUT_MS = 5 * 60_000;
const POLL_INTERVAL_MS = 250;

const pubky = new Pubky();

type Outcome = "success" | "error" | "cancel";

export async function signInWithPassport(): Promise<Session> {
  const popup = window.open("about:blank", `pubky-passport-${crypto.randomUUID()}`, "popup");
  if (!popup) throw new Error("Passport popup was blocked");

  let outcome: Outcome | undefined;
  const onMessage = (event: MessageEvent<unknown>) => {
    const received = readOutcome(event, popup);
    if (received) outcome = received;
  };
  window.addEventListener("message", onMessage);

  try {
    const flow = await pubky.startGrantAuthFlow(CAPABILITIES, AuthFlowKind.signin(), {
      clientId: CLIENT_ID,
      xCallback: {
        xSuccess: callbackUrl("success"),
        xError: callbackUrl("error"),
        xCancel: callbackUrl("cancel"),
      },
    });
    popup.location.replace(
      `${PASSPORT_ORIGIN}/authorize#d=${encodeURIComponent(flow.authorizationUrl)}`,
    );

    return await waitForSession(flow, () => {
      if (outcome === "cancel") return "Passport authorization was cancelled";
      if (outcome === "error") return "Passport could not approve the request";
      // After a `success` message Passport closes the popup itself; keep polling for the relay.
      if (popup.closed && outcome !== "success") return "Passport popup was closed";
      return undefined;
    });
  } finally {
    window.removeEventListener("message", onMessage);
    closePopup(popup);
  }
}

/**
 * Polls until a session arrives, the deadline passes, or `interruption()` returns a reason.
 * `awaitApproval()` cannot be interrupted, so popup attempts poll with `tryPollOnce()` instead.
 */
async function waitForSession(
  flow: GrantAuthFlow,
  interruption: () => string | undefined,
): Promise<Session> {
  try {
    const deadline = Date.now() + TIMEOUT_MS;
    while (Date.now() < deadline) {
      const reason = interruption();
      if (reason) throw new Error(reason);

      const session = await flow.tryPollOnce();
      if (session) return session;
      await new Promise((resolve) => setTimeout(resolve, POLL_INTERVAL_MS));
    }
    throw new Error("Passport authorization timed out");
  } finally {
    flow.free(); // No call is in flight here.
  }
}

/** Returns the outcome carried by a message from this attempt's popup; acknowledges Passport's. */
function readOutcome(event: MessageEvent<unknown>, popup: Window): Outcome | undefined {
  const data = event.data;
  if (event.source !== popup || !isRecord(data) || !isOutcome(data.outcome)) return undefined;

  if (
    event.origin === PASSPORT_ORIGIN &&
    data.type === "pubky-passport.authorization-outcome" &&
    data.version === 1 &&
    typeof data.messageId === "string"
  ) {
    // Acknowledge so Passport closes the popup instead of navigating it to the callback.
    popup.postMessage(
      { type: "pubky-passport.authorization-outcome-ack", version: 1, messageId: data.messageId },
      PASSPORT_ORIGIN,
    );
    return data.outcome;
  }

  // Sent by the callback page when Passport fell back to navigation. Checked even when Passport
  // shares your page's origin.
  if (event.origin === window.location.origin && data.type === CALLBACK_MESSAGE) {
    return data.outcome;
  }
  return undefined;
}

function callbackUrl(outcome: Outcome): string {
  const url = new URL(CALLBACK_PATH, window.location.origin);
  url.searchParams.set("outcome", outcome);
  return url.href;
}

function closePopup(popup: Window): void {
  try {
    if (!popup.closed) popup.close();
  } catch {
    // Closing a cross-origin popup is best effort.
  }
}

export function isOutcome(value: unknown): value is Outcome {
  return value === "success" || value === "error" || value === "cancel";
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}
```

Replace `CAPABILITIES` and `CLIENT_ID` with values belonging to your app, and request only the
access you need. Save the returned session with `pubky.browserSessionStore.save(session)` if it
must survive a page reload.

#### Ending an attempt

`flow.awaitApproval()` blocks until the relay delivers an approval. It cannot be interrupted, and a
flow must not be freed while one of its calls is pending, so a popup attempt polls with
`flow.tryPollOnce()` instead and decides between polls:

| Signal                          | Meaning                                                   | What the example does                     |
| ------------------------------- | --------------------------------------------------------- | ----------------------------------------- |
| SDK returns a `Session`         | The user is authenticated                                 | Returns it and closes the popup           |
| `success` message               | The approval reached the relay; Passport closes the popup | Keeps polling until the `Session` arrives |
| `error` or `cancel` message     | Passport could not approve, or the user declined          | Ends the attempt                          |
| Popup closed without an outcome | The user abandoned the attempt                            | Ends the attempt                          |
| SDK throws                      | Relay, network, or approval failure                       | Ends the attempt                          |
| Deadline passed                 | The user never finished                                   | Ends the attempt                          |

Every ending frees the flow, removes the message listener, and closes the popup if it is still
open. Never reuse a flow after its attempt ended; start a fresh one to retry.

### Callback page

Passport navigates the popup to your callback when it cannot deliver the outcome message: the
popup has no opener, the callback origin differs from your page's origin, or your page did not
acknowledge within three seconds. The callback page forwards the outcome to the opener and closes
the popup, reusing `CALLBACK_MESSAGE` and `isOutcome()` from the module above:

```ts
// Served at CALLBACK_PATH. The query string is an untrusted hint; it never signs the user in.
const outcome = new URLSearchParams(window.location.search).get("outcome");
const opener: Window | null = window.opener;

if (isOutcome(outcome) && opener && !opener.closed) {
  opener.postMessage({ type: CALLBACK_MESSAGE, outcome }, window.location.origin);
  window.close();
}
```

Always render a visible link back to your app, because the page may open without an opener. If
the page needs authenticated state, resume the SDK flow and wait for a `Session`.

Callbacks are optional. When present, they must be HTTPS and share one origin, otherwise Passport
rejects the whole request; omit them while developing over plain HTTP. Without callbacks, Passport
shows its own result screen in the popup, and your app learns about a cancellation only when the
popup is closed or the deadline passes.

### Outcome messages

When the popup's opener is reachable and your callbacks share its origin, Passport first posts:

```ts
type PassportOutcomeMessage = {
  type: "pubky-passport.authorization-outcome";
  version: 1;
  outcome: "success" | "error" | "cancel";
  messageId: string;
};
```

Verify `event.origin` against the exact Passport origin, confirm `event.source` is the popup of
the current attempt, and validate every field. Then acknowledge with the same `messageId`:

```ts
type PassportOutcomeAcknowledgement = {
  type: "pubky-passport.authorization-outcome-ack";
  version: 1;
  messageId: string;
};
```

Use the exact Passport origin as `targetOrigin`, never `"*"`. Passport waits up to three seconds
for the acknowledgement. Once acknowledged, it closes the popup; without an acknowledgement, it
navigates the popup to the matching callback.

A `success` message means the approval reached the relay; keep waiting for the SDK. `error` and
`cancel` end the attempt. None of these messages authenticate the user.

### Same-tab navigation

Your app opens Passport without naming a provider. During authorization, when an identity must
be created or restored and Google is the only provider (Apple login off), Passport starts Google
automatically in the current Passport tab or window, including when Passport itself was opened as
a popup; there is no Google button to click and no nested Google popup. **Use other identity** on
the review does the same. If the last identity is removed while your request is open, Passport
shows **Continue with Google** and the import link and waits for the click; Google then opens in
a popup, as it does where Apple login is on. There, Passport first shows
**Continue with Google**, **Continue with Apple** and the import link, and starts only what the
person clicks; Google opens in a popup from that click and Passport stays on `/authorize`.
Apple's two steps normally reuse one window opened from the Continue with Apple click. If that
window closes before handoff, the second-step screen explains iCloud and offers Continue with
Apple again. Existing local identities still go straight to capability review; signing in with a
provider does not grant app permissions without that review. Passport's own pages (start page,
Add identity, Connect Google, Detach) always open Google in a popup from a click.

The same-tab Google round trip uses the existing origin-root callback URI. Passport temporarily
saves the validated Pubky request, OAuth state/nonce, and continuation in `sessionStorage`. That
saved attempt is accepted for five minutes and only once, and it is removed the next time the tab
loads Passport's `/` or `/authorize`, used or not. Google tokens stay only in memory, and the
response fragment is scrubbed before hydration. After identity setup, Passport returns to
`/authorize#d=…` for the existing scrubbed review and relay approval. Missing, expired, or blocked
storage fails closed. A denial or failure at Google shows a screen with a retry and never sends
the person back to Google by itself. Back there returns through the original cancel callback, or
to the review when this browser already has an identity. Reloading after the callback has been
consumed requires starting authorization again.

Passport also works without a popup. Before navigating the current page to Passport, save the
pending flow with `flow.saveLocal()` in `sessionStorage`. Passport returns by navigating to your
callback because there is no opener. On the callback page, resume with
`pubky.resumeGrantAuthFlow(savedState)` when the outcome hint is `success`, wait for the
`Session` with the same polling loop, and delete the saved state as soon as the flow completes or
is abandoned. Never use `localStorage`: the saved state contains either the relay secret or HPKE recipient private key, plus
Proof-of-Possession key material.

For automated checks and a real-session browser harness, see
[Testing scoped authorization](testing-scoped-authorization.md).
