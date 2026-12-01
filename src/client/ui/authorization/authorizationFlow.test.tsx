/** @vitest-environment jsdom */

import { Result } from "better-result";
import { act, cleanup, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { StrictMode, type ReactNode } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type { PassportAuthorizationViewState } from "@/client/logic/authorization/flow/PassportAuthorizationController";
import type { PubkyPublicIdentity } from "@/client/logic/pubky/pubkyIdentityKey";
import type { LocalIdentityCatalog } from "@/client/logic/local-identity/localIdentityModels";
import {
  resumeGoogleRedirect,
  setGoogleRedirectRequest,
} from "@/client/logic/google-identity/gia/googleRedirectBootstrap";
import { GOOGLE_REDIRECT_STORAGE_KEY } from "@/libs/authorization/googleRedirectConstants";
import type { PassportCollaborators } from "@/client/ui/passportCollaborators";
import {
  fakeAppleIdentityController,
  TEST_APPLE_CONFIGURATION,
} from "@test-utils/fakeAppleIdentityController";
import {
  mockGoogleIdentityController,
  type MockGoogleIdentityController,
} from "@test-utils/mockGoogleIdentityController";
import { fakeLocalIdentityController } from "@test-utils/fakeLocalIdentityController";
import { fakePassportAuthorizationController } from "@test-utils/fakePassportAuthorizationController";
import { withPassportTestProviders } from "@test-utils/googleIdentityConfiguration";
import { AppleIdentityConfigurationProvider } from "@/client/ui/appleIdentityConfiguration";
import { AuthorizationFlow } from "./authorizationFlow";

const MOCKS = {
  approve: vi.fn(),
  authorizationListener: null as null | (() => void),
  authorizationState: undefined as PassportAuthorizationViewState | undefined,
  cancel: vi.fn(),
  catalog: undefined as LocalIdentityCatalog | undefined,
  catalogListener: undefined as (() => void) | undefined,
  dispose: vi.fn(),
  remove: vi.fn(),
  attach: vi.fn(),
  detach: vi.fn(),
  createRecoveryFile: vi.fn(),
  createMigration: vi.fn(),
  select: vi.fn(),
  createAuthorizationController: vi.fn(),
};

function IdentitySetupStub({
  forAuthorization,
  onBack,
  onComplete,
}: {
  forAuthorization?: boolean | undefined;
  onBack?: (() => void) | undefined;
  onComplete: () => void;
}) {
  return (
    <main>
      <h1>Add identity</h1>
      {forAuthorization ? <p>Authorization identity setup</p> : null}
      <button
        onClick={() => {
          MOCKS.catalogListener?.();
          onComplete();
        }}
        type="button"
      >
        Complete identity setup
      </button>
      {onBack ? (
        <button onClick={onBack} type="button">
          Back
        </button>
      ) : null}
    </main>
  );
}

function authorizationCollaborators() {
  return {
    createAuthorizationController: () => {
      MOCKS.createAuthorizationController();
      return fakePassportAuthorizationController(
        {
          get current() {
            return MOCKS.authorizationState;
          },
          get listener() {
            return MOCKS.authorizationListener ?? undefined;
          },
          set listener(listener) {
            MOCKS.authorizationListener = listener ?? null;
          },
        },
        {
          approve: MOCKS.approve,
          cancel: MOCKS.cancel,
          dispose: MOCKS.dispose,
        },
      );
    },
    createLocalIdentityController: () =>
      fakeLocalIdentityController(
        {
          get catalog() {
            return MOCKS.catalog;
          },
          set catalog(catalog) {
            MOCKS.catalog = catalog;
          },
          get listener() {
            return MOCKS.catalogListener;
          },
          set listener(listener) {
            MOCKS.catalogListener = listener;
          },
        },
        {
          selectIdentity: MOCKS.select,
          removeIdentity: MOCKS.remove,
          createRecoveryFile: MOCKS.createRecoveryFile,
          createPubkyRingMigration: MOCKS.createMigration,
        },
      ),
  };
}

function wrapFlow(children: ReactNode) {
  return withPassportTestProviders(children, {
    ...authorizationCollaborators(),
    createGoogleIdentityController: () =>
      mockGoogleIdentityController({ attachIdentity: MOCKS.attach, detachIdentity: MOCKS.detach }),
    IdentitySetup: IdentitySetupStub,
  });
}

const REVIEW = {
  authenticationMethod: "cookie",
  capabilities: [
    { path: "/pub/requesting.app/", read: true, write: true, encrypt: false, scope: "specific" },
    { path: "/pub/paykit/", read: true, write: false, encrypt: false, scope: "specific" },
  ],
  callbackHost: "requesting.app",
} as const;

const FIRST = {
  publicIdentity: { publicKeyZ32: "first-public-key" },
  googleAccount: {
    email: "first@example.com",
    googleSubject: "google-first",
    name: "First User",
    pictureUrl: null,
  },
};
const SECOND = {
  publicIdentity: { publicKeyZ32: "second-public-key" },
  googleAccount: {
    email: "second@example.com",
    googleSubject: "google-second",
    name: "Second User",
    pictureUrl: null,
  },
};

const ENCRYPTED_REVIEW = {
  ...REVIEW,
  authenticationMethod: "grant",
  capabilities: [
    { path: "/priv/chat/", read: true, write: true, encrypt: true, scope: "specific" },
    { path: "/priv/notes/", read: true, write: true, encrypt: true, scope: "specific" },
  ],
} as const;

function removeMockIdentity(publicKeyZ32: string) {
  if (!MOCKS.catalog) return Result.err({ code: "storage_unavailable" as const });
  const identities = MOCKS.catalog.identities.filter(
    (identity) => identity.publicIdentity.publicKeyZ32 !== publicKeyZ32,
  );
  MOCKS.catalog = {
    activePublicKeyZ32: identities[0]?.publicIdentity.publicKeyZ32 ?? null,
    identities,
  };
  MOCKS.catalogListener?.();
  return Result.ok();
}

describe("AuthorizationFlow", () => {
  beforeEach(() => {
    MOCKS.authorizationState = { status: "review", review: REVIEW };
    MOCKS.catalog = {
      activePublicKeyZ32: FIRST.publicIdentity.publicKeyZ32,
      identities: [FIRST, SECOND],
    };
    MOCKS.approve.mockResolvedValue({ status: "granting", review: REVIEW });
    MOCKS.cancel.mockResolvedValue({ status: "cancelled" });
    MOCKS.remove.mockImplementation(removeMockIdentity);
    MOCKS.detach.mockImplementation(async (identity: PubkyPublicIdentity) =>
      removeMockIdentity(identity.publicKeyZ32),
    );
    MOCKS.createRecoveryFile.mockResolvedValue(
      Result.err({ code: "recovery_file_failed" as const }),
    );
    MOCKS.createMigration.mockResolvedValue(Result.err({ code: "invalid_identity" as const }));
    MOCKS.select.mockImplementation((publicKeyZ32: string) => {
      if (!MOCKS.catalog) return Result.err({ code: "storage_unavailable" as const });
      MOCKS.catalog = { ...MOCKS.catalog, activePublicKeyZ32: publicKeyZ32 };
      MOCKS.catalogListener?.();
      return Result.ok();
    });
  });

  afterEach(async () => {
    cleanup();
    window.dispatchEvent(new PageTransitionEvent("pagehide"));
    await Promise.resolve();
    vi.clearAllMocks();
    MOCKS.authorizationListener = null;
    MOCKS.catalogListener = undefined;
  });

  const renderFlow = () => render(wrapFlow(<AuthorizationFlow />));

  it("preserves encryption choices when switching identities", async () => {
    const user = userEvent.setup();
    MOCKS.authorizationState = { status: "review", review: ENCRYPTED_REVIEW };
    renderFlow();
    await user.click(
      await screen.findByRole("checkbox", { name: "Encrypt and decrypt content /priv/chat/" }),
    );
    await user.click(screen.getByRole("button", { name: "Switch" }));
    await user.click(screen.getByRole("button", { name: /Second User/u }));

    expect(
      screen.getByRole("checkbox", { name: "Encrypt and decrypt content /priv/chat/" }),
    ).not.toBeChecked();
    expect(
      screen.getByRole("checkbox", { name: "Encrypt and decrypt content /priv/notes/" }),
    ).toBeChecked();
    await user.click(screen.getByRole("button", { name: "Authorize" }));
    expect(MOCKS.approve).toHaveBeenCalledExactlyOnceWith(SECOND.publicIdentity.publicKeyZ32, [
      "/priv/chat/",
    ]);
  });

  it("shows the requested permissions and active identity", async () => {
    renderFlow();

    expect(
      await screen.findByRole("heading", { name: "Sign in to requesting.app" }),
    ).toBeInTheDocument();
    const band = screen.getByLabelText("Signing in to requesting.app");
    expect(band).toHaveAttribute("data-passport-context-band", "");
    expect(band).toHaveClass(
      "absolute",
      "inset-x-0",
      "top-0",
      "h-[var(--passport-context-band-height)]",
      "border-brand/20",
      "bg-brand/10",
      "text-brand",
    );
    const signInIcon = band.querySelector("svg");
    expect(signInIcon).toHaveAttribute("viewBox", "0 0 24 24");
    expect(signInIcon?.querySelector("path")).toHaveAttribute(
      "d",
      "M15 3H19C19.5304 3 20.0391 3.21071 20.4142 3.58579C20.7893 3.96086 21 4.46957 21 5V19C21 19.5304 20.7893 20.0391 20.4142 20.4142C20.0391 20.7893 19.5304 21 19 21H15M10 7L15 12L10 17M15 12H3",
    );
    expect(screen.getAllByLabelText("Signing in to requesting.app")).toHaveLength(1);
    expect(screen.getByText("/pub/requesting.app/")).toBeInTheDocument();
    expect(screen.getByText("Read,write").parentElement).toHaveClass("min-h-5", "items-center");
    expect(screen.getByText("First User")).toBeInTheDocument();
    expect(
      screen.getByText(
        "Make sure you trust this service, browser, or device before authorizing with your pubky.",
        { exact: false },
      ),
    ).toBeInTheDocument();
    expect(
      screen.getByText(/allow requesting\.app to read and update your data/u),
    ).toBeInTheDocument();
    expect(MOCKS.createAuthorizationController).toHaveBeenCalledWith();
    expect(screen.getByRole("button", { name: "Cancel" }).closest(".grid")).toHaveClass("mt-auto");
  });

  it("shows the validated callback host for a grant request", async () => {
    MOCKS.authorizationState = {
      status: "review",
      review: {
        ...REVIEW,
        authenticationMethod: "grant",
        callbackHost: "trusted.example",
      },
    };

    renderFlow();

    expect(
      await screen.findByRole("heading", { name: "Sign in to trusted.example" }),
    ).toBeInTheDocument();
    expect(
      screen.getByText(/allow trusted\.example to read and update your data/u),
    ).toBeInTheDocument();
  });

  it("uses x-source for the title and the validated callback host for the context band", async () => {
    MOCKS.authorizationState = {
      status: "review",
      review: {
        ...REVIEW,
        requesterName: "Trusted App",
        callbackHost: "trusted.example",
      },
    };

    renderFlow();

    expect(
      await screen.findByRole("heading", { name: "Sign in to Trusted App" }),
    ).toBeInTheDocument();
    expect(screen.getByLabelText("Signing in to trusted.example")).toBeInTheDocument();
    expect(screen.getByText(/allow Trusted App to read and update your data/u)).toBeInTheDocument();
    expect(screen.queryByLabelText("Signing in to Trusted App")).not.toBeInTheDocument();
  });

  it("scales a callback host to the largest font size that fits", () => {
    const callbackHost = "gillohner.github.io";
    const clientWidth = vi
      .spyOn(HTMLElement.prototype, "clientWidth", "get")
      .mockImplementation(function (this: HTMLElement) {
        return this.tagName === "SPAN" && this.textContent === callbackHost ? 300 : 0;
      });
    const scrollWidth = vi
      .spyOn(HTMLElement.prototype, "scrollWidth", "get")
      .mockImplementation(function (this: HTMLElement) {
        return this.tagName === "BDI" && this.textContent === callbackHost ? 400 : 0;
      });
    const computedStyle = vi
      .spyOn(window, "getComputedStyle")
      .mockReturnValue({ fontSize: "48px" } as CSSStyleDeclaration);

    try {
      MOCKS.authorizationState = {
        status: "review",
        review: { ...REVIEW, callbackHost },
      };

      renderFlow();

      const domain = document.querySelector<HTMLElement>("h1 bdi");
      expect(domain).not.toBeNull();
      if (!domain) throw new Error("Missing fitted requester");
      expect(domain.style.fontSize).toBe("36px");
      expect(domain.style.whiteSpace).toBe("nowrap");
      expect(domain).toHaveTextContent(callbackHost);
    } finally {
      clientWidth.mockRestore();
      scrollWidth.mockRestore();
      computedStyle.mockRestore();
    }
  });

  it("fits the requester against the width of its accent line", () => {
    const callbackHost = "gillohner.github.io";
    const clientWidth = vi
      .spyOn(HTMLElement.prototype, "clientWidth", "get")
      .mockImplementation(function (this: HTMLElement) {
        return this.tagName === "SPAN" && this.querySelector("bdi") ? 300 : 0;
      });
    const scrollWidth = vi
      .spyOn(HTMLElement.prototype, "scrollWidth", "get")
      .mockImplementation(function (this: HTMLElement) {
        return this.tagName === "BDI" && this.textContent === callbackHost ? 400 : 0;
      });
    const computedStyle = vi
      .spyOn(window, "getComputedStyle")
      .mockImplementation(() => ({ display: "block", fontSize: "48px" }) as CSSStyleDeclaration);

    try {
      MOCKS.authorizationState = {
        status: "review",
        review: { ...REVIEW, callbackHost },
      };

      renderFlow();

      const domain = document.querySelector<HTMLElement>("h1 bdi");
      expect(domain).not.toBeNull();
      if (!domain) throw new Error("Missing fitted requester");
      expect(domain.style.fontSize).toBe("36px");
      expect(domain.style.whiteSpace).toBe("nowrap");
    } finally {
      clientWidth.mockRestore();
      scrollWidth.mockRestore();
      computedStyle.mockRestore();
    }
  });

  it("wraps rather than shrinking a callback host below the readable minimum", () => {
    const callbackHost =
      "an-extremely-long-callback-host-that-cannot-fit-at-a-readable-size.requesting.example";
    const clientWidth = vi
      .spyOn(HTMLElement.prototype, "clientWidth", "get")
      .mockImplementation(function (this: HTMLElement) {
        return this.tagName === "SPAN" && this.textContent === callbackHost ? 300 : 0;
      });
    const scrollWidth = vi
      .spyOn(HTMLElement.prototype, "scrollWidth", "get")
      .mockImplementation(function (this: HTMLElement) {
        return this.tagName === "BDI" && this.textContent === callbackHost ? 600 : 0;
      });
    const computedStyle = vi
      .spyOn(window, "getComputedStyle")
      .mockReturnValue({ fontSize: "48px" } as CSSStyleDeclaration);

    try {
      MOCKS.authorizationState = {
        status: "review",
        review: { ...REVIEW, callbackHost },
      };

      renderFlow();

      const domain = document.querySelector<HTMLElement>("h1 bdi");
      expect(domain).not.toBeNull();
      if (!domain) throw new Error("Missing fitted requester");
      expect(domain).toHaveClass("break-words");
      expect(domain.style.fontSize).toBe("32px");
      expect(domain.style.whiteSpace).toBe("normal");
      expect(domain).toHaveTextContent(callbackHost);
    } finally {
      clientWidth.mockRestore();
      scrollWidth.mockRestore();
      computedStyle.mockRestore();
    }
  });

  it("warns when a request includes broad access", async () => {
    MOCKS.authorizationState = {
      status: "review",
      review: {
        ...REVIEW,
        capabilities: [{ path: "/", read: true, write: true, encrypt: false, scope: "broad" }],
      },
    };

    renderFlow();

    expect(await screen.findByRole("alert")).toHaveTextContent(/broad access/u);
  });

  it("lists permissions in the requested order", async () => {
    MOCKS.authorizationState = {
      status: "review",
      review: {
        ...REVIEW,
        capabilities: [
          {
            path: "/pub/ordinary.app/",
            read: true,
            write: false,
            encrypt: false,
            scope: "specific",
          },
          { path: "/pub/", read: true, write: false, encrypt: false, scope: "broad" },
          { path: "/priv/vault/", read: false, write: true, encrypt: false, scope: "specific" },
          { path: "/", read: true, write: false, encrypt: false, scope: "broad" },
        ],
      },
    };

    renderFlow();

    const permissionHeading = await screen.findByRole("heading", {
      name: "Requested permissions",
    });
    const permissionSection = permissionHeading.closest("section");
    expect(permissionHeading).toHaveClass("leading-5");
    expect(permissionSection).toHaveClass("p-[15px]");
    expect(
      Array.from(permissionSection?.querySelectorAll("bdi") ?? [], (path) => path.textContent),
    ).toEqual(["/pub/ordinary.app/", "/pub/", "/priv/vault/", "/"]);
  });

  it.each([
    [
      { path: "/pub/app/", read: true, write: false, encrypt: false, scope: "specific" as const },
      /allow requesting\.app to read your data/u,
    ],
    [
      { path: "/pub/app/", read: false, write: true, encrypt: false, scope: "specific" as const },
      /allow requesting\.app to update your data/u,
    ],
  ])("describes the requested actions accurately", async (capability, expectedText) => {
    MOCKS.authorizationState = {
      status: "review",
      review: { ...REVIEW, capabilities: [capability] },
    };

    renderFlow();

    expect(await screen.findByText(expectedText)).toBeInTheDocument();
  });

  it("states when sign-in requests no data access", async () => {
    MOCKS.authorizationState = {
      status: "review",
      review: { ...REVIEW, capabilities: [] },
    };

    renderFlow();

    expect(await screen.findByText(/does not ask for data access/u)).toBeInTheDocument();
    expect(screen.getByText("No data permissions requested.")).toBeInTheDocument();
  });

  it("uses a neutral requester label when no callback host exists", async () => {
    const reviewWithoutCallback = {
      authenticationMethod: REVIEW.authenticationMethod,
      capabilities: REVIEW.capabilities,
    };
    MOCKS.authorizationState = { status: "review", review: reviewWithoutCallback };

    renderFlow();

    expect(
      await screen.findByRole("heading", { name: "Sign in to this service" }),
    ).toBeInTheDocument();
    expect(
      screen.getByText(/allow this service to read and update your data/u),
    ).toBeInTheDocument();
    expect(document.querySelector("[data-passport-context-band]")).not.toBeInTheDocument();
  });

  it("uses x-source for the title but requires a callback origin for the band", async () => {
    MOCKS.authorizationState = {
      status: "review",
      review: {
        authenticationMethod: REVIEW.authenticationMethod,
        capabilities: REVIEW.capabilities,
        requesterName: "Source Only App",
      },
    };

    renderFlow();

    expect(
      await screen.findByRole("heading", { name: "Sign in to Source Only App" }),
    ).toBeInTheDocument();
    expect(document.querySelector("[data-passport-context-band]")).not.toBeInTheDocument();
  });

  it("uses a neutral progress label while completing the callback", async () => {
    MOCKS.authorizationState = { status: "completing", review: REVIEW };

    renderFlow();

    expect(await screen.findByRole("button", { name: "Completing…" })).toBeDisabled();
    expect(screen.getByLabelText("Signing in to requesting.app")).toBeInTheDocument();
  });

  it("shows manual entry only when no authorization request was supplied", async () => {
    MOCKS.authorizationState = { status: "manual-entry" };
    renderFlow();

    expect(
      await screen.findByRole("heading", { name: "Authorize a service." }),
    ).toBeInTheDocument();
    expect(
      screen.queryByRole("heading", { name: "Invalid authorization request" }),
    ).not.toBeInTheDocument();
  });

  it("does not silently turn a malformed authorization request into manual entry", async () => {
    MOCKS.authorizationState = { status: "invalid" };
    renderFlow();

    expect(
      await screen.findByRole("heading", { name: "Invalid authorization request" }),
    ).toBeInTheDocument();
    expect(screen.queryByRole("heading", { name: "Authorize a service." })).not.toBeInTheDocument();
  });

  it("switches the active identity without losing the authorization review", async () => {
    const user = userEvent.setup();
    renderFlow();
    await screen.findByRole("heading", { name: "Sign in to requesting.app" });

    await user.click(screen.getByRole("button", { name: "Switch" }));
    expect(screen.getByRole("heading", { name: "Switch identity." })).toBeInTheDocument();
    expect(screen.getAllByLabelText("Signing in to requesting.app")).toHaveLength(1);
    expect(screen.getByRole("button", { name: /use other identity/iu })).toBeInTheDocument();
    expect(screen.getByText("second@example.com")).toHaveClass("lowercase");
    await user.click(screen.getByRole("button", { name: /Second User/iu }));

    await waitFor(() => expect(screen.getByText("Second User")).toBeInTheDocument());
    expect(MOCKS.select).toHaveBeenCalledWith(SECOND.publicIdentity.publicKeyZ32);
    expect(screen.getByRole("heading", { name: "Sign in to requesting.app" })).toBeInTheDocument();
    expect(screen.getByText("seco...-key")).toHaveClass("uppercase");
  });

  it("preserves encryption choices through management and backup", async () => {
    const user = userEvent.setup();
    MOCKS.authorizationState = { status: "review", review: ENCRYPTED_REVIEW };
    renderFlow();
    await user.click(
      screen.getByRole("checkbox", { name: "Encrypt and decrypt content /priv/chat/" }),
    );
    await user.click(screen.getByRole("button", { name: "Manage" }));
    await user.click(screen.getByRole("button", { name: "Backup" }));
    expect(screen.getByRole("heading", { name: "Encrypted backup." })).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Back" }));
    await user.click(screen.getByRole("button", { name: "Back" }));

    expect(
      screen.getByRole("checkbox", { name: "Encrypt and decrypt content /priv/chat/" }),
    ).not.toBeChecked();
    expect(
      screen.getByRole("checkbox", { name: "Encrypt and decrypt content /priv/notes/" }),
    ).toBeChecked();
    expect(MOCKS.approve).not.toHaveBeenCalled();
    expect(MOCKS.cancel).not.toHaveBeenCalled();
    await user.click(screen.getByRole("button", { name: "Authorize" }));
    expect(MOCKS.approve).toHaveBeenCalledExactlyOnceWith(FIRST.publicIdentity.publicKeyZ32, [
      "/priv/chat/",
    ]);
  });

  it("preserves the pending request through management and backup", async () => {
    const user = userEvent.setup();
    renderFlow();
    await user.click(screen.getByRole("button", { name: "Manage" }));

    expect(screen.getByRole("heading", { name: "Manage identity." })).toBeInTheDocument();
    expect(screen.getByLabelText("Signing in to requesting.app")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Authorize" })).not.toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Backup" }));
    expect(screen.getByRole("heading", { name: "Encrypted backup." })).toBeInTheDocument();
    await user.type(screen.getByLabelText("Enter strong password"), "a strong backup password");
    await user.click(screen.getByRole("button", { name: "Download backup" }));
    expect(MOCKS.createRecoveryFile).toHaveBeenCalledWith(
      FIRST.publicIdentity.publicKeyZ32,
      "a strong backup password",
    );
    await user.click(screen.getByRole("button", { name: "Back" }));
    await user.click(screen.getByRole("button", { name: "Back" }));

    expect(screen.getByRole("heading", { name: "Sign in to requesting.app" })).toBeInTheDocument();
    expect(MOCKS.authorizationState).toEqual({ status: "review", review: REVIEW });
    expect(MOCKS.cancel).not.toHaveBeenCalled();
    expect(MOCKS.approve).not.toHaveBeenCalled();
    expect(MOCKS.dispose).not.toHaveBeenCalled();
    await user.click(screen.getByRole("button", { name: "Authorize" }));
    expect(MOCKS.approve).toHaveBeenCalledExactlyOnceWith(FIRST.publicIdentity.publicKeyZ32);
  });

  it("pins keychain export to the managed identity and returns to the pending request", async () => {
    const user = userEvent.setup();
    renderFlow();
    await user.click(await screen.findByRole("button", { name: "Manage" }));
    await user.click(screen.getByRole("button", { name: "Keychain" }));
    expect(screen.getByRole("heading", { name: "Migrate to keychain." })).toBeInTheDocument();
    act(() => {
      if (MOCKS.catalog)
        MOCKS.catalog = {
          ...MOCKS.catalog,
          activePublicKeyZ32: SECOND.publicIdentity.publicKeyZ32,
        };
      MOCKS.catalogListener?.();
    });
    await user.click(screen.getByRole("button", { name: "Show QR" }));
    expect(MOCKS.createMigration).toHaveBeenCalledExactlyOnceWith(
      FIRST.publicIdentity.publicKeyZ32,
    );
    await user.click(screen.getByRole("button", { name: "Back" }));
    expect(screen.getByText("first@example.com")).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Back" }));
    expect(screen.getByRole("heading", { name: "Sign in to requesting.app" })).toBeInTheDocument();
    expect(screen.getByText("Second User")).toBeInTheDocument();
    expect(MOCKS.approve).not.toHaveBeenCalled();
    expect(MOCKS.cancel).not.toHaveBeenCalled();
  });

  it("returns to selection after logout and preserves the pending request", async () => {
    const user = userEvent.setup();
    renderFlow();
    await user.click(screen.getByRole("button", { name: "Manage" }));
    await user.click(screen.getByRole("button", { name: "Log out" }));

    expect(MOCKS.remove).toHaveBeenCalledExactlyOnceWith(FIRST.publicIdentity.publicKeyZ32);
    expect(screen.getByRole("heading", { name: "Switch identity." })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Authorize" })).not.toBeInTheDocument();
    expect(MOCKS.cancel).not.toHaveBeenCalled();
    expect(MOCKS.approve).not.toHaveBeenCalled();
    await user.click(screen.getByRole("button", { name: /Second User/u }));
    await user.click(screen.getByRole("button", { name: "Cancel" }));
    expect(MOCKS.cancel).toHaveBeenCalledOnce();
    expect(MOCKS.approve).not.toHaveBeenCalled();
  });

  it("returns to setup after logging out the last identity without cancelling the request", async () => {
    const user = userEvent.setup();
    MOCKS.catalog = { activePublicKeyZ32: FIRST.publicIdentity.publicKeyZ32, identities: [FIRST] };
    renderFlow();
    await user.click(await screen.findByRole("button", { name: "Manage" }));
    await user.click(screen.getByRole("button", { name: "Log out" }));

    expect(screen.getByRole("heading", { name: "Add identity" })).toBeInTheDocument();
    expect(screen.getByLabelText("Signing in to requesting.app")).toBeInTheDocument();
    expect(MOCKS.approve).not.toHaveBeenCalled();
    expect(MOCKS.cancel).not.toHaveBeenCalled();
    await user.click(screen.getByRole("button", { name: "Back" }));
    expect(MOCKS.cancel).toHaveBeenCalledOnce();
  });

  it("keeps management open when logout fails", async () => {
    const user = userEvent.setup();
    MOCKS.remove.mockReturnValue(Result.err({ code: "storage_unavailable" as const }));
    renderFlow();
    await user.click(await screen.findByRole("button", { name: "Manage" }));
    await user.click(screen.getByRole("button", { name: "Log out" }));

    expect(screen.getByRole("heading", { name: "Manage identity." })).toBeInTheDocument();
    expect(screen.getByText("Could not log out. Please try again.")).toBeInTheDocument();
    expect(MOCKS.catalog?.identities).toContain(FIRST);
    expect(MOCKS.cancel).not.toHaveBeenCalled();
    expect(MOCKS.approve).not.toHaveBeenCalled();
  });

  it.each([false, true])(
    "keeps detachment completion until Done, last identity: %s",
    async (lastIdentity) => {
      const user = userEvent.setup();
      if (lastIdentity)
        MOCKS.catalog = {
          activePublicKeyZ32: FIRST.publicIdentity.publicKeyZ32,
          identities: [FIRST],
        };
      renderFlow();
      await user.click(await screen.findByRole("button", { name: "Manage" }));
      await user.click(screen.getByRole("button", { name: "Detach from Google" }));
      expect(screen.getByRole("heading", { name: "Backup your pubky first." })).toBeInTheDocument();
      await user.click(screen.getByRole("button", { name: "I backed up my pubky" }));
      await user.click(screen.getByRole("button", { name: "Remove Google Access" }));
      await user.type(screen.getByRole("textbox"), "DETACH");
      await user.click(screen.getByRole("button", { name: "Confirm detachment" }));

      expect(
        await screen.findByRole("heading", { name: "Detached from Google." }),
      ).toBeInTheDocument();
      expect(MOCKS.detach).toHaveBeenCalledExactlyOnceWith(
        FIRST.publicIdentity,
        FIRST.googleAccount.googleSubject,
      );
      expect(screen.queryByRole("heading", { name: "Add identity" })).not.toBeInTheDocument();
      expect(screen.queryByRole("heading", { name: "Switch identity." })).not.toBeInTheDocument();
      expect(screen.getByLabelText("Signing in to requesting.app")).toBeInTheDocument();
      expect(MOCKS.approve).not.toHaveBeenCalled();
      expect(MOCKS.cancel).not.toHaveBeenCalled();
      await user.click(screen.getByRole("button", { name: "Done" }));
      expect(
        screen.getByRole("heading", { name: lastIdentity ? "Add identity" : "Switch identity." }),
      ).toBeInTheDocument();
      expect(MOCKS.approve).not.toHaveBeenCalled();
    },
  );

  it("attaches a browser-only identity and returns to Manage without authorizing", async () => {
    const user = userEvent.setup();
    const browserOnly = { publicIdentity: { publicKeyZ32: "browser-only-key" } };
    MOCKS.catalog = {
      activePublicKeyZ32: browserOnly.publicIdentity.publicKeyZ32,
      identities: [browserOnly, SECOND],
    };
    MOCKS.attach.mockImplementation(async (publicIdentity: PubkyPublicIdentity) => {
      // As in the real flow, the catalog then lists the account with the identity.
      MOCKS.catalog = {
        activePublicKeyZ32: publicIdentity.publicKeyZ32,
        identities: [{ publicIdentity, googleAccount: FIRST.googleAccount }, SECOND],
      };
      MOCKS.catalogListener?.();
      return Result.ok({
        attachment: "created" as const,
        googleAccount: FIRST.googleAccount,
        publicIdentity,
        visibleRecoveryCopyStatus: "created" as const,
      });
    });
    renderFlow();

    await user.click(await screen.findByRole("button", { name: "Manage" }));
    await user.click(screen.getByRole("button", { name: "Connect Google" }));
    expect(screen.getByRole("heading", { name: "Connect an account." })).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Continue with Google" }));

    expect(
      await screen.findByRole("heading", { name: "Connected to Google." }),
    ).toBeInTheDocument();
    expect(MOCKS.attach).toHaveBeenCalledExactlyOnceWith(browserOnly.publicIdentity);
    expect(screen.getByLabelText("Signing in to requesting.app")).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Done" }));

    expect(screen.getByRole("heading", { name: "Manage identity." })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Detach from Google" })).toBeInTheDocument();
    expect(screen.getByLabelText("Signing in to requesting.app")).toBeInTheDocument();
    expect(MOCKS.approve).not.toHaveBeenCalled();
    expect(MOCKS.cancel).not.toHaveBeenCalled();
  });

  it("adds an identity through the normal sign-in flow without losing the review", async () => {
    const user = userEvent.setup();
    renderFlow();
    await screen.findByRole("heading", { name: "Sign in to requesting.app" });

    await user.click(screen.getByRole("button", { name: "Switch" }));
    await user.click(screen.getByRole("button", { name: /use other identity/iu }));

    expect(screen.getByRole("heading", { name: "Add identity" })).toBeInTheDocument();
    expect(screen.getByText("Authorization identity setup")).toBeInTheDocument();
    expect(screen.getAllByLabelText("Signing in to requesting.app")).toHaveLength(1);
    await user.click(screen.getByRole("button", { name: "Complete identity setup" }));
    expect(screen.getByRole("heading", { name: "Sign in to requesting.app" })).toBeInTheDocument();
  });

  it("opens Google identity setup immediately when no local identity exists", async () => {
    MOCKS.catalog = { activePublicKeyZ32: null, identities: [] };
    renderFlow();

    expect(await screen.findByRole("heading", { name: "Add identity" })).toBeInTheDocument();
    expect(screen.getByLabelText("Signing in to requesting.app")).toBeInTheDocument();
    expect(screen.queryByText("No local identity available")).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Switch" })).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Back" })).toBeInTheDocument();
  });

  it("does not show a setup band when the request has no callback host", async () => {
    MOCKS.authorizationState = {
      status: "review",
      review: {
        authenticationMethod: REVIEW.authenticationMethod,
        capabilities: REVIEW.capabilities,
      },
    };
    MOCKS.catalog = { activePublicKeyZ32: null, identities: [] };

    renderFlow();

    expect(await screen.findByRole("heading", { name: "Add identity" })).toBeInTheDocument();
    expect(document.querySelector("[data-passport-context-band]")).not.toBeInTheDocument();
  });

  it("waits for explicit completion after the first identity enters the catalog", async () => {
    const user = userEvent.setup();
    MOCKS.catalog = { activePublicKeyZ32: null, identities: [] };
    renderFlow();
    await screen.findByRole("heading", { name: "Add identity" });

    MOCKS.catalog = { activePublicKeyZ32: FIRST.publicIdentity.publicKeyZ32, identities: [FIRST] };
    act(() => {
      MOCKS.catalogListener?.();
    });

    expect(screen.getByRole("heading", { name: "Add identity" })).toBeInTheDocument();
    expect(
      screen.queryByRole("heading", { name: "Sign in to requesting.app" }),
    ).not.toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "Complete identity setup" }));
    expect(screen.getByRole("heading", { name: "Sign in to requesting.app" })).toBeInTheDocument();
  });

  it("lets the person choose when the last identity is removed during the request", async () => {
    const user = userEvent.setup();
    renderFlow();
    await screen.findByRole("heading", { name: "Sign in to requesting.app" });

    // Removed here in Manage identity, or in another tab.
    MOCKS.catalog = { activePublicKeyZ32: null, identities: [] };
    act(() => {
      MOCKS.catalogListener?.();
    });

    expect(screen.getByRole("heading", { name: "Add identity" })).toBeInTheDocument();
    // Not the variant that sends the tab to Google by itself.
    expect(screen.queryByText("Authorization identity setup")).not.toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Back" }));
    expect(MOCKS.cancel).toHaveBeenCalledOnce();
  });

  describe("on the page Google returned to", () => {
    const REQUEST_URL =
      "pubkyauth://signin?caps=/pub/example.app/:rw&relay=https://relay.example/inbox&secret=kqnceEMgrNQM_xi06oQXjA3cJHX_RQmw1BY6JE1bse8";
    const navigate = vi.fn();

    beforeEach(() => {
      const browserWindow = window;
      browserWindow.sessionStorage.setItem(
        GOOGLE_REDIRECT_STORAGE_KEY,
        JSON.stringify({
          version: 1,
          requestUrl: REQUEST_URL,
          state: `redirect.${"s".repeat(43)}`,
          nonce: "n".repeat(43),
          expiresAt: Date.now() + 60_000,
          operation: "establish",
          allowWithoutVisibleBackup: false,
        }),
      );
      expect(resumeGoogleRedirect(browserWindow)?.status).toBe("valid");
      // Navigation is the browser boundary; everything else is the real window.
      vi.stubGlobal(
        "window",
        new Proxy(browserWindow, {
          get(target, property) {
            if (property === "location")
              return Object.assign(new URL(target.location.href), { replace: navigate });
            return Reflect.get(target, property, target) as unknown;
          },
        }),
      );
    });

    afterEach(() => {
      vi.unstubAllGlobals();
      setGoogleRedirectRequest({ status: "empty" }, window);
      navigate.mockReset();
    });

    it("resumes the setup even when this browser already has identities", async () => {
      renderFlow();

      expect(await screen.findByRole("heading", { name: "Add identity" })).toBeInTheDocument();
      expect(screen.getByText("Authorization identity setup")).toBeInTheDocument();
      expect(screen.queryByRole("button", { name: "Authorize" })).not.toBeInTheDocument();
    });

    it("Back returns to the review when this browser already has identities", async () => {
      const user = userEvent.setup();
      renderFlow();

      await user.click(await screen.findByRole("button", { name: "Back" }));

      expect(navigate).toHaveBeenCalledExactlyOnceWith(
        `/authorize#d=${encodeURIComponent(REQUEST_URL)}`,
      );
      expect(MOCKS.cancel).not.toHaveBeenCalled();
    });

    it("Back ends the request when this browser has no identity", async () => {
      const user = userEvent.setup();
      MOCKS.catalog = { activePublicKeyZ32: null, identities: [] };
      renderFlow();

      await user.click(await screen.findByRole("button", { name: "Back" }));

      expect(MOCKS.cancel).toHaveBeenCalledOnce();
      expect(navigate).not.toHaveBeenCalled();
    });
  });

  it("cancels authorization from first-identity setup", async () => {
    const user = userEvent.setup();
    MOCKS.catalog = { activePublicKeyZ32: null, identities: [] };
    renderFlow();

    await user.click(await screen.findByRole("button", { name: "Back" }));

    expect(MOCKS.cancel).toHaveBeenCalledOnce();
  });

  describe.each([
    { apple: "off", configuration: null },
    { apple: "on", configuration: TEST_APPLE_CONFIGURATION },
  ] as const)(
    "with the real sign-in screens and Apple login $apple",
    ({ apple, configuration }) => {
      function renderSignIn(
        establishIdentity: MockGoogleIdentityController["establishIdentity"] = vi.fn(
          () => new Promise<never>(() => undefined),
        ),
      ) {
        const appleController = fakeAppleIdentityController().controller;
        const createGoogleIdentityController = vi.fn<
          PassportCollaborators["createGoogleIdentityController"]
        >(() => mockGoogleIdentityController({ establishIdentity }));
        render(
          <StrictMode>
            <AppleIdentityConfigurationProvider apple={configuration}>
              {withPassportTestProviders(<AuthorizationFlow />, {
                ...authorizationCollaborators(),
                createGoogleIdentityController,
                createAppleIdentityController: () => appleController,
              })}
            </AppleIdentityConfigurationProvider>
          </StrictMode>,
        );
        return { appleController, createGoogleIdentityController, establishIdentity };
      }

      async function expectProviderChoice() {
        const google = await screen.findByRole("button", { name: "Continue with Google" });
        expect(screen.getByRole("button", { name: "Continue with Apple" })).toBeInTheDocument();
        expect(screen.getByRole("button", { name: "Import it" })).toBeInTheDocument();
        expect(
          screen.queryByRole("heading", { name: "Requesting Google access." }),
        ).not.toBeInTheDocument();
        return google;
      }

      /** With only Google there is nothing to choose: one same-tab sign-in starts by itself. */
      async function expectGoogleStartedInTheSameTab({
        createGoogleIdentityController,
        establishIdentity,
      }: ReturnType<typeof renderSignIn>) {
        expect(
          await screen.findByRole("heading", { name: "Requesting Google access." }),
        ).toBeInTheDocument();
        await waitFor(() => expect(establishIdentity).toHaveBeenCalledOnce());
        // StrictMode's second mount and later renders must not start another navigation.
        await act(async () => {
          await new Promise((resolve) => setTimeout(resolve, 0));
        });
        expect(establishIdentity).toHaveBeenCalledOnce();
        expect(createGoogleIdentityController).toHaveBeenCalledExactlyOnceWith(
          expect.any(String),
          expect.any(String),
          true,
        );
        expect(screen.queryByRole("button", { name: "Continue with Google" })).toBeNull();
        expect(screen.queryByRole("button", { name: "Import it" })).toBeNull();
      }

      if (apple === "off") {
        it("goes straight to Google in the same tab on first-identity setup", async () => {
          MOCKS.catalog = { activePublicKeyZ32: null, identities: [] };
          const signIn = renderSignIn();

          await expectGoogleStartedInTheSameTab(signIn);
          expect(signIn.appleController.continueWithApple).not.toHaveBeenCalled();
        });

        it("goes straight to Google in the same tab from Use other identity", async () => {
          const user = userEvent.setup();
          const signIn = renderSignIn();
          await screen.findByRole("heading", { name: "Sign in to requesting.app" });
          expect(signIn.establishIdentity).not.toHaveBeenCalled();
          await user.click(screen.getByRole("button", { name: "Switch" }));
          expect(signIn.establishIdentity).not.toHaveBeenCalled();
          await user.click(screen.getByRole("button", { name: /use other identity/iu }));

          await expectGoogleStartedInTheSameTab(signIn);
        });

        it("shows Google and the import link, and waits for a click, when the last identity is removed during the request", async () => {
          const user = userEvent.setup();
          const { createGoogleIdentityController, establishIdentity } = renderSignIn();
          await screen.findByRole("heading", { name: "Sign in to requesting.app" });

          MOCKS.catalog = { activePublicKeyZ32: null, identities: [] };
          act(() => {
            MOCKS.catalogListener?.();
          });

          const google = await screen.findByRole("button", { name: "Continue with Google" });
          expect(screen.getByRole("button", { name: "Import it" })).toBeInTheDocument();
          await act(async () => {
            await new Promise((resolve) => setTimeout(resolve, 0));
          });
          expect(establishIdentity).not.toHaveBeenCalled();
          expect(createGoogleIdentityController).not.toHaveBeenCalled();

          await waitFor(() => expect(google).toBeEnabled());
          await user.click(google);
          expect(establishIdentity).toHaveBeenCalledOnce();
          // From the click it is the popup, as on Passport's own pages.
          expect(createGoogleIdentityController).toHaveBeenCalledExactlyOnceWith(
            expect.any(String),
            expect.any(String),
            false,
          );
        });
        return;
      }

      it("shows the provider choice and import link on first-identity setup", async () => {
        const user = userEvent.setup();
        MOCKS.catalog = { activePublicKeyZ32: null, identities: [] };
        const { appleController, createGoogleIdentityController, establishIdentity } =
          renderSignIn();

        await expectProviderChoice();
        await act(async () => {
          await new Promise((resolve) => setTimeout(resolve, 0));
        });
        expect(establishIdentity).not.toHaveBeenCalled();
        expect(createGoogleIdentityController).not.toHaveBeenCalled();
        expect(appleController.continueWithApple).not.toHaveBeenCalled();

        await user.click(screen.getByRole("button", { name: "Import it" }));
        expect(await screen.findByRole("heading", { name: "Import pubky." })).toBeInTheDocument();
        expect(establishIdentity).not.toHaveBeenCalled();
      });

      it("goes back from a Google error to the choice without cancelling the request", async () => {
        const user = userEvent.setup();
        MOCKS.catalog = { activePublicKeyZ32: null, identities: [] };
        const establishIdentity = vi.fn(async () => Result.err({ code: "signin_failed" as const }));
        renderSignIn(establishIdentity);

        const google = await expectProviderChoice();
        await waitFor(() => expect(google).toBeEnabled());
        await user.click(google);
        expect(
          await screen.findByRole("heading", { name: "Setup interrupted." }),
        ).toBeInTheDocument();
        await user.click(
          within(screen.getByRole("group", { name: "Error actions" })).getByRole("button", {
            name: "Back",
          }),
        );

        await expectProviderChoice();
        expect(establishIdentity).toHaveBeenCalledOnce();
        expect(MOCKS.cancel).not.toHaveBeenCalled();
      });

      it("shows the same choice from Use other identity and opens Google as a popup only on the click", async () => {
        const user = userEvent.setup();
        const { createGoogleIdentityController, establishIdentity } = renderSignIn();
        await screen.findByRole("heading", { name: "Sign in to requesting.app" });
        await user.click(screen.getByRole("button", { name: "Switch" }));
        await user.click(screen.getByRole("button", { name: /use other identity/iu }));

        const google = await expectProviderChoice();
        expect(establishIdentity).not.toHaveBeenCalled();
        await waitFor(() => expect(google).toBeEnabled());
        await user.click(google);
        expect(establishIdentity).toHaveBeenCalledOnce();
        // No same-tab transport while Apple login is on: Google stays a popup from the click.
        expect(createGoogleIdentityController).toHaveBeenCalledExactlyOnceWith(
          expect.any(String),
          expect.any(String),
          false,
        );
      });
    },
  );

  it("cancels authorization when leaving an unavailable identity catalog", async () => {
    const user = userEvent.setup();
    MOCKS.catalog = undefined;
    renderFlow();

    expect(screen.getByLabelText("Signing in to requesting.app")).toBeInTheDocument();
    await user.click(await screen.findByRole("button", { name: "Back" }));

    expect(MOCKS.cancel).toHaveBeenCalledOnce();
    expect(MOCKS.approve).not.toHaveBeenCalled();
  });

  it("opens the identity a request names, even when another one is active", async () => {
    const user = userEvent.setup();
    MOCKS.authorizationState = {
      status: "review",
      review: { ...REVIEW, expectedSigner: SECOND.publicIdentity.publicKeyZ32 },
    };
    renderFlow();

    expect(
      await screen.findByText("requesting.app asked to sign in as Second User (seco...-key)"),
    ).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Switch" })).not.toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Authorize" }));

    expect(MOCKS.approve).toHaveBeenCalledExactlyOnceWith(SECOND.publicIdentity.publicKeyZ32);
    expect(MOCKS.select).not.toHaveBeenCalled();
  });

  it("refuses a request for a pubky this Passport does not hold", async () => {
    const user = userEvent.setup();
    MOCKS.authorizationState = {
      status: "review",
      review: { ...REVIEW, expectedSigner: "8um71us3fyw6h8wbcxb5ar3rwusy1a6u49956ikzojg3gcwd1dty" },
    };
    renderFlow();

    expect(await screen.findByRole("alert")).toHaveTextContent(
      "This request is for 8um7...1dty, which isn't in this Passport.",
    );
    await user.click(screen.getByRole("button", { name: "Authorize" }));
    expect(MOCKS.approve).not.toHaveBeenCalled();
  });

  it("explains an approval the SDK refused for another pubky", async () => {
    MOCKS.authorizationState = {
      status: "failed",
      expectedSigner: "8um71us3fyw6h8wbcxb5ar3rwusy1a6u49956ikzojg3gcwd1dty",
    };
    renderFlow();

    expect(
      await screen.findByText("This request is for 8um7...1dty. Approve it with that pubky."),
    ).toBeInTheDocument();
  });

  it("authorizes with the selected identity", async () => {
    const user = userEvent.setup();
    renderFlow();
    await screen.findByRole("heading", { name: "Sign in to requesting.app" });

    await user.click(screen.getByRole("button", { name: "Authorize" }));

    expect(MOCKS.approve).toHaveBeenCalledWith(FIRST.publicIdentity.publicKeyZ32);
  });

  it("lets a Google identity approve storage while declining the scope's encryption key", async () => {
    const user = userEvent.setup();
    MOCKS.authorizationState = {
      status: "review",
      review: {
        ...REVIEW,
        capabilities: [
          { path: "/priv/chat/v1/", read: true, write: true, encrypt: true, scope: "specific" },
        ],
      },
    };
    renderFlow();

    await user.click(
      await screen.findByRole("checkbox", { name: "Encrypt and decrypt content /priv/chat/v1/" }),
    );
    expect(screen.getByText("Read,write")).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Authorize" }));

    expect(MOCKS.approve).toHaveBeenCalledWith(FIRST.publicIdentity.publicKeyZ32, [
      "/priv/chat/v1/",
    ]);
  });

  it("approves requested encryption keys unless the user declines them", async () => {
    const user = userEvent.setup();
    MOCKS.authorizationState = {
      status: "review",
      review: {
        ...REVIEW,
        capabilities: [
          { path: "/pub/chat/", read: false, write: false, encrypt: true, scope: "specific" },
        ],
      },
    };
    renderFlow();

    expect(
      await screen.findByRole("checkbox", { name: "Encrypt and decrypt content /pub/chat/" }),
    ).toBeChecked();
    expect(screen.queryByText("Read")).not.toBeInTheDocument();
    await user.dblClick(screen.getByRole("button", { name: "Authorize" }));

    expect(MOCKS.approve).toHaveBeenCalledExactlyOnceWith(FIRST.publicIdentity.publicKeyZ32);
  });

  it("survives StrictMode replay and keeps the request until the page is left", async () => {
    const rendered = render(<StrictMode>{wrapFlow(<AuthorizationFlow />)}</StrictMode>);
    await screen.findByRole("heading", { name: "Sign in to requesting.app" });
    await Promise.resolve();
    expect(MOCKS.dispose).not.toHaveBeenCalled();

    rendered.unmount();
    expect(MOCKS.dispose).not.toHaveBeenCalled();

    window.dispatchEvent(new PageTransitionEvent("pagehide"));
    await waitFor(() => expect(MOCKS.dispose).toHaveBeenCalledOnce());
  });

  it.each([
    [
      "approved",
      "Authorization complete.",
      "Continue",
      "You can return to the app or device where you started.",
    ],
    ["cancelled", "Authorization cancelled.", "Back", "No authorization was granted."],
    [
      "failed",
      "Authorization failed.",
      "Back",
      "Passport could not authorize this request with the selected identity.",
    ],
  ] as const)(
    "renders the safe local %s terminal state",
    async (status, heading, action, message) => {
      MOCKS.authorizationState = { status };
      renderFlow();

      expect(await screen.findByRole("heading", { name: heading })).toBeInTheDocument();
      expect(screen.getByText(message)).toBeInTheDocument();
      expect(screen.getByRole("button", { name: action })).toBeInTheDocument();
    },
  );
});
