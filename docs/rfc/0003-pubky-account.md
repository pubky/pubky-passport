# RFC 0003: Pubky Account

Status: **Draft**. This is the agreed direction for sign-in, sign-up and account management across Pubky apps. It replaces the earlier Passport RFCs and uses the new names below. Nothing here is built unless marked **Live**.

## In short

- **Pubky Account** is the one place where people sign in, sign up and manage their pubky, for every Pubky app. It is today's Passport, renamed.
- Inside, Pubky Account runs on two hosts from one codebase. The **signer** (`passport.pubky.app`) holds the key and runs the sign-in pop-up. **Account management** (`account.pubky.app`) handles profile, files and homeserver tools with a grant. No other site ever sees the key.
- **Pubky Suite** signs our own apps in with one approval (parent and child grants). It is today's "Pubky Accounts" prototype, renamed.
- **Homegate** is an optional front door in front of a homeserver. It checks new users (SMS, Lightning, Google, Apple, …) and hands out sign-up codes. Anyone can run one.
- Everything runs in the user's browser. Servers only see what their job needs.

## Names

The old names were confusing, so they changed:

- **Pubky Passport** → **Pubky Account** (the product people see).
  - Its signer part stays on `passport.pubky.app` for now. Alternative: `vault.account.pubky.app`. Existing keys and Google or Apple backups are tied to the address they were made on, so moving the signer needs a migration for current users.
  - Its management part is new, proposed at `account.pubky.app`.
- **Pubky Accounts** (the suite prototype) → **Pubky Suite**, proposed at `suite.pubky.app`. Alternative: `dashboard.pubky.app`.
- Older drafts said **Account Vault** (= the signer), **Accounts** (= account management) and **Dashboard** (= Suite).
- **Mobile Signer** = Pubky Ring or Bitkit.

All hostnames are open. This RFC uses the main choices: `passport.pubky.app`, `account.pubky.app` and `suite.pubky.app`.

## The pieces

```mermaid
flowchart LR
  ext[External app] -- sign in --> signer
  suiteapp[Suite app, e.g. pubky.app] -- log in --> suite[Pubky Suite<br/>parent grant]
  suite -- no parent grant yet --> signer
  subgraph acct[Pubky Account]
    signer[Signer<br/>passport.pubky.app<br/>key, sign-in pop-up, Homegate, approvals]
    mgmt[Account management<br/>account.pubky.app<br/>profile, files, homeserver tools]
    mgmt -- hidden bridge --> signer
  end
  signer --> sso[Google / Apple]
  signer --> hg[Homegate]
  signer --> hs[Homeserver]
  signer <--> ring[Ring / Bitkit]
  mgmt -- grant --> hs
  suite -- child grant --> mgmt
```

- **Signer** (`passport.pubky.app`): the key in browser storage, Google and Apple sign-in and backup, the whole sign-in and sign-up pop-up, the Homegate client, and every signature behind its own Authorize.
- **Account management** (`account.pubky.app`): your pubkys, profile, files, homeserver usage and authorized apps. It works with a `/pub/` + `/priv/` grant and never sees the key, the recovery phrase or a Google or Apple token. Actions that need the key (export, move to Ring, attach or detach Google or Apple, log out, later Move and Mirror) open a confirm page on the signer and come back.
- **Bridge:** a hidden signer page that only account management may frame. It returns public keys, storage use and the grant list, and signs account management's own grant. It has no buttons and never opens Google or Apple.
- **Pubky Suite** (`suite.pubky.app`): holds a parent grant for the user and signs child grants for our apps, so one approval covers all of them. A parent grant can't open storage sessions itself; it only signs children.
- **SDK:** apps add one sign-in button with `@pubky/passport-auth` (in review). It opens the signer in a pop-up. Apps never need the account management address.

## Rules every change must keep

1. **The key lives only on the signer host.** Browsers keep storage per host, so account management can't read it. A bug in account management gets at most a revocable `/pub/` + `/priv/` grant.
2. **The app's request goes straight to the signer.** If another site relayed it, that site could swap the request's keys (`cpk`, `epk`) for its own, and the signer would sign a grant under the app's ID that the relaying site can use. So the SDK opens `passport.pubky.app/authorize#d=<request>` directly.
3. **The homeserver choice is made on the signer.** The signer picks the Homegate, runs every verification method, receives `{ signupCode, homeserverPubky }`, shows the homeserver and signs up. Nothing else can send a new user to a homeserver they didn't choose.
4. **One Homegate client,** on the signer, for every method. The per-Homegate token binding (see Homegate) lives there too.
5. **Everything runs in the browser.** The only server steps are a Homegate's own checks and the backup key for Google and Apple. No other method may pass through a server: no Apple `form_post`, no CloudKit "URL Redirect".
6. **Links that carry data use the URL fragment** (`#…`), which browsers never send to a server.

## Sign-in screen

One screen on the signer, in Aldert's layout:

- Pubkys already in this browser come first.
- Then **Google, Apple, Pubky Ring and Bitkit** as equal choices.
- Then Import (recovery phrase or file) and Create a pubky.

The screen design is being finalised by design.

## Sign-in and sign-up flows

### External apps

```mermaid
sequenceDiagram
  autonumber
  participant App as External app
  participant R as HTTP relay
  participant S as Signer (passport.pubky.app)
  participant HG as Homegate
  participant HS as Homeserver
  participant M as Account management
  App->>R: wait on channel = hash("pubky-grant-relay-channel-v1" + epk)
  App->>S: pop-up /authorize#d=pubkyauth://signin_grant?caps,relay,cid,cpk,af=v1,epk
  Note over S: existing pubky: pick it, go to Authorize
  Note over S: new pubky: pick a Homegate, verify (SMS, Lightning, Google, Apple, invite)
  S->>HG: verification calls
  HG-->>S: { signupCode, homeserverPubky }
  Note over S: create key (or Ring sign-up QR), back up
  S->>HS: POST /signup?signup_token=..., publish pkarr record
  S->>M: profile step (new pubky, no profile yet)
  M->>S: bridge: account management's own grant (no click)
  M->>HS: write /pub/social/v1/profile.json
  M->>S: back to Authorize
  Note over S: user clicks Authorize
  S->>R: the app's grant, encrypted to the app's epk
  R-->>App: grant
  App->>HS: POST /auth/grant/session { grant, pop }
```

- The request carries `epk` only. A `secret` next to `epk` is rejected by both the SDK and Passport (`secret` is the older format, without `af=v1`).
- **Key in Ring:** Ring creates the key, signs up and approves the app from one QR code. Account management would need a second Ring approval to write the profile, so for Ring users of external apps the profile step is skipped and asked for the next time they open Pubky Account.

### Suite apps

```mermaid
sequenceDiagram
  autonumber
  participant PA as Suite app
  participant SU as Pubky Suite
  participant S as Signer
  participant M as Account management
  participant HS as Homeserver
  PA->>SU: /authorize?cid, caps, cpk, epk, state
  Note over SU: valid parent grant: skip to step 9
  SU->>S: /authorize#d=pubkyauth://parent_grant?caps=/pub/:rw,/priv/:rw, relay, cid, cpk, epk
  Note over S: sign in or sign up as above, user approves Suite (or in Ring)
  S-->>SU: parent grant, via relay
  SU->>HS: GET /pub/social/v1/profile.json (public)
  SU->>M: no profile: open the profile step
  M->>SU: request a child grant (caps /pub/social/v1/:rw)
  SU-->>M: child grant (#approval=...)
  M->>HS: POST /auth/grant/session, write profile.json
  M->>SU: done
  SU-->>PA: child grant for the app (#approval=...)
  PA->>HS: POST /auth/grant/session { parent, grant, pop }
```

One approval covers Suite, its profile step and every Suite app while the parent grant is valid.

## Profile

- **Who handles it:** account management sets it up after sign-up and edits it later.
- **Path:** `/pub/social/v1/profile.json` (pubky-social-specs 1.0). Today's pubky.app reads `/pub/pubky.app/profile.json`.
- **Exists?** Anyone can check with a public `GET`. If a profile exists, the step doesn't show.
- **Required:** an app can ask for `profile=required`. Then there is no skip, and the app only gets its grant after the profile exists.
- **How account management gets its grant:**
  - **Suite apps:** a child grant from Suite.
  - **External apps, key in the browser:** the signer signs it without a click.
  - **External apps, key in Ring:** the profile is skipped and asked for later, as above.

## Sign-in methods

- **Google:**
  - **Sign-in:** a pop-up from a click on the signer (`response_type=id_token token`, scopes `openid email profile drive.appdata drive.file`). The tokens come back in the URL fragment.
  - **Backup:** stored in the user's Drive app folder, read and written from the browser.
  - **Homegate:** for a new user, its sign-up check gets the ID token.
- **Apple:**
  - **Two Apple logins:** Sign in with Apple (pop-up, `response_mode=web_message`), then iCloud (a pop-up from a click). Apple's iCloud page closes itself after sign-in.
  - **Backup:** a record in the user's private iCloud database, read and written from the browser.
  - **Taps:** 4 on iPhone, which is the floor, because iOS closes the first window after its own sheet. 1 click on desktop.
- **SMS:** Homegate `send_code` / `validate_code` (its SMS provider sees the phone number).
- **Lightning:** pay a Homegate invoice, then wait for the code.
- **IP check:** Homegate checks the IP address.
- **Invite code:** sent straight to the homeserver at sign-up.
- **Pubky Ring / Bitkit:** a QR code on the signer. The phone holds the key, signs up and approves. The relay only carries encrypted data. Bitkit on iOS can't open sign-up links yet, so iPhone sign-ups go through Ring.
- **Recovery phrase or file:** browser only.

## Homegate

- **Modules:** one per method, each on only when configured. Google and Apple each have two switches: sign-up check and backup key.
- **Discovery (planned):** `GET /info` lists the homeserver, the methods that are on, their price and storage, the operator and terms links.
- **Backup key (planned):** moves from the signer's server into Homegate's Google and Apple modules, with the same derivation so existing backups still open. The signer then needs no server and can be hosted as static files.
- **Any Homegate (planned):** each Google or Apple token gets bound to one Homegate with a challenge in the `nonce`, so a Homegate can't replay it to another Homegate.
- **Accepts calls from any site.** Its Google module accepts one client ID today and needs a list; its Apple module already takes a list.

## What servers see

- **Our pages** (signer, account management, Suite): page loads only (IP, browser, time). After a Google or Apple sign-in, the referrer can show that the user came from Google or Apple, but not who.
- **Homegate:** what its method needs (phone number, payment, IP, or the Google or Apple ID token).
- **The backup key server** (the signer's server today, Homegate later): the Google or Apple ID token at sign-up and at each restore.
- **Suite:** its sign-in link puts the app's public request fields (app ID, caps, public keys) in the query, so the Suite host sees which app asks for what. Moving that into the fragment needs a change in the SDK.

## Self-hosting

- **The signer and account management:** one image with two hostnames (`VAULT_ORIGIN`, `ACCOUNT_ORIGIN`). Setting both to one host runs everything on one host without the split, for dev or a personal instance.
- **Without Google or Apple:** nothing to register. Any Homegate works for SMS, Lightning, IP and invite codes.
- **With Google or Apple:** the operator needs their own Google OAuth client, and an Apple Developer account with a Services ID and iCloud container. Their Homegate must accept those client IDs.
- **Backups stay with their instance:** a Google or Apple backup only opens through the instance and Homegate that made it. Recovery phrase, recovery file and Ring work anywhere.
- **Apps:** they keep one setting, the signer address. The SDK default is `passport.pubky.app`.

## What exists today

- **Live:**
  - **Passport:** sign-in with the key in the browser and an encrypted backup with Google or Apple, import, attach, authorized apps, export to Ring. One fixed Homegate per instance.
  - **Homegate:** SMS, Lightning, IP, Google and Apple checks, one homeserver each.
  - **Pubky Ring:** sign-up from a sign-up link.
- **Not yet:**
  - The Mobile Signer QR code, profiles and the Homegate picker (a v2 prototype has them).
  - The account management host, the bridge, Pubky Suite in production, parent grants in Ring, and an SDK release with delegated grants.

## Order of work

1. **Signer split in code:** move key code into its own folder, with lint and CI checks that keep account management from importing it. No change in behaviour.
2. **Host routing:** route the two hosts and set headers per host. One-host mode for dev.
3. **Bridge and signing rules:** the bridge, plus account management's own grant.
4. **Screens:** the new sign-in screen; the profile and management screens move to account management; confirm pages on the signer.
5. **Core features:** Mobile Signer QR, profile with `profile=required`, onboarding with the Homegate picker (needs `GET /info`).
6. **Homegate:** the backup key in its Google and Apple modules, then several Google client IDs and the nonce binding.
7. **Pubky Suite and Ring:** waits for the SDK release with delegated grants, a homeserver that enables them, and parent grants in Ring.
8. **pubky.app:** moves onto the SDK and drops its own sign-up and profile steps.

## Open questions

- **Hostnames:** signer on `passport.pubky.app` or `vault.account.pubky.app`; Suite on `suite.pubky.app` or `dashboard.pubky.app`.
- **Bridge in browsers:** needs a staging check in Chrome, Firefox, Safari (including private mode) and Brave.
- **Suite request fields:** whether to move them into the fragment.
- **Full-page redirects:** whether to add them for Google and Apple as an option for apps.

## Terms

- **Pubky Account:** the product for sign-in, sign-up and managing your pubky. It runs on two hosts:
  - **signer:** holds the key.
  - **account management:** works with a grant.
- **Pubky Suite:** signs our own apps in with parent and child grants.
- **Parent grant / child grant:** one approval that lets Suite act for the user, and the per-app grants Suite signs.
- **Grant:** a signed permission (paths and read, write, encryption keys) an app exchanges for a homeserver session.
- **Homegate:** the optional service in front of a homeserver that checks new users and hands out sign-up codes.
- **Backup key (wrapping key):** unlocks the encrypted backup. It is derived after checking the user's Google or Apple sign-in.
- **Mobile Signer:** Pubky Ring or Bitkit.
