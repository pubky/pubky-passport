/** @vitest-environment jsdom */

import { cleanup, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";

import type { AuthorizationRequestReview } from "@/client/logic/authorization/request/ValidatedPubkyAuthRequest";
import { AuthorizationReview } from "./authorizationReview";

const IDENTITY = { publicIdentity: { publicKeyZ32: "public-key" } };
const CHAT = {
  path: "/priv/chat/v1/",
  read: true,
  write: true,
  encrypt: true,
  scope: "specific",
} as const;
const PUBLIC_KEYS = {
  path: "/pub/chat/",
  read: false,
  write: false,
  encrypt: true,
  scope: "specific",
} as const;

function props(capabilities: AuthorizationRequestReview["capabilities"]) {
  return {
    identity: IDENTITY,
    onAuthorize: vi.fn(),
    onCancel: vi.fn(),
    onManage: vi.fn(),
    onSwitch: vi.fn(),
    phase: "review" as const,
    review: {
      authenticationMethod: "grant" as const,
      callbackHost: "chat.example",
      capabilities,
    },
  };
}

afterEach(cleanup);

type User = ReturnType<typeof userEvent.setup>;

async function showDetails(user: User) {
  await user.click(screen.getByRole("button", { name: "Show Details" }));
}

const allowSwitch = (path: string) =>
  screen.getByRole("switch", { name: `Allow access to encrypted data in ${path}` });

/** The read / write / encrypt icon states of one FOLDER row, e.g. "rw-". */
function rowAccess(path: string): string {
  const card = screen.getByRole("region", { name: "Requested permissions" });
  const row = within(card).getByTitle(path).closest("li");
  if (!row) throw new Error(`no row for ${path}`);
  return (["read", "write", "encrypt"] as const)
    .map((kind) => {
      const icon = row.querySelector(`[data-access="${kind}"]`);
      return icon?.getAttribute("data-active") === "true" ? kind[0] : "-";
    })
    .join("");
}

const ENCRYPTION_WARNING =
  "Make sure you trust this service, browser, or device before authorizing with your pubky. Removing access later will not take back shared encryption keys. A shared key also covers content added later.";
const TRUST_WARNING =
  "Make sure you trust this service, browser, or device before authorizing with your pubky.";

describe("AuthorizationReview encryption consent", () => {
  it("shows separate encryption switches for each requested scope and warns that keys stay shared", async () => {
    const user = userEvent.setup();
    render(<AuthorizationReview {...props([CHAT, PUBLIC_KEYS])} />);

    expect(screen.getByTestId("authorization-summary")).toHaveTextContent(
      "A service is requesting permission to read and edit your chat data, including private and encrypted data.",
    );
    expect(screen.getByText(ENCRYPTION_WARNING)).toBeInTheDocument();
    expect(screen.queryByRole("switch")).not.toBeInTheDocument();

    await showDetails(user);

    expect(screen.getAllByRole("switch")).toHaveLength(2);
    expect(allowSwitch("/priv/chat/v1/")).toBeChecked();
    expect(allowSwitch("/pub/chat/")).toBeChecked();
    expect(rowAccess("/priv/chat/v1/")).toBe("rwe");
    expect(rowAccess("/pub/chat/")).toBe("--e");
    expect(screen.getByText(ENCRYPTION_WARNING)).toHaveAttribute(
      "id",
      "authorization-trust-warning",
    );
    expect(allowSwitch("/pub/chat/")).toHaveAttribute(
      "aria-describedby",
      "authorization-trust-warning",
    );
  });

  it("declines encryption without changing storage and sends only the declined paths", async () => {
    const user = userEvent.setup();
    const reviewProps = props([CHAT, PUBLIC_KEYS]);
    render(<AuthorizationReview {...reviewProps} />);
    await showDetails(user);

    await user.click(allowSwitch("/priv/chat/v1/"));

    expect(allowSwitch("/priv/chat/v1/")).not.toBeChecked();
    expect(rowAccess("/priv/chat/v1/")).toBe("rw-");
    expect(allowSwitch("/pub/chat/")).toBeChecked();
    expect(rowAccess("/pub/chat/")).toBe("--e");
    await user.dblClick(screen.getByRole("button", { name: "Authorize" }));

    expect(reviewProps.onAuthorize).toHaveBeenCalledExactlyOnceWith(["/priv/chat/v1/"]);
    expect(screen.getByRole("button", { name: "Authorize" })).toBeDisabled();
    for (const toggle of screen.getAllByRole("switch")) expect(toggle).toBeDisabled();
  });

  it("allows an encryption-only request to be approved with no keys or storage", async () => {
    const user = userEvent.setup();
    const reviewProps = props([PUBLIC_KEYS]);
    render(<AuthorizationReview {...reviewProps} />);
    await showDetails(user);

    await user.click(allowSwitch("/pub/chat/"));

    expect(rowAccess("/pub/chat/")).toBe("---");
    expect(
      within(screen.getByRole("region", { name: "Requested permissions" }))
        .getByText("/pub/chat/")
        .closest("li"),
    ).toHaveTextContent("/pub/chat/: no access");
    await user.click(screen.getByRole("button", { name: "Hide Details" }));
    expect(screen.getByTestId("authorization-summary")).toHaveTextContent(
      "A service wants to verify your pubky identity.",
    );
    expect(screen.queryByText(ENCRYPTION_WARNING)).not.toBeInTheDocument();
    expect(
      screen.getByText(
        `${TRUST_WARNING} Authorizing proves you control this pubky. It does not grant access to your data.`,
      ),
    ).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Authorize" }));

    expect(reviewProps.onAuthorize).toHaveBeenCalledWith(["/pub/chat/"]);
  });

  it.each(["preparing", "granting", "completing"] as const)(
    "locks encryption choices during %s",
    async (phase) => {
      const user = userEvent.setup();
      const reviewProps = props([CHAT]);
      render(<AuthorizationReview {...reviewProps} phase={phase} />);
      await showDetails(user);

      const toggle = allowSwitch("/priv/chat/v1/");
      expect(toggle).toBeDisabled();
      await user.click(toggle);
      expect(toggle).toBeChecked();
      expect(reviewProps.onAuthorize).not.toHaveBeenCalled();
    },
  );

  it("does not imply storage read and write share encryption keys", async () => {
    const user = userEvent.setup();
    render(<AuthorizationReview {...props([{ ...CHAT, encrypt: false }])} />);

    expect(screen.getByTestId("authorization-summary")).toHaveTextContent(
      "A service is requesting permission to read and edit your chat data, including private data.",
    );
    await showDetails(user);
    expect(rowAccess("/priv/chat/v1/")).toBe("rw-");
    expect(screen.queryByRole("switch")).not.toBeInTheDocument();
    expect(screen.queryByRole("region", { name: "Encrypted data" })).not.toBeInTheDocument();
    expect(screen.queryByText(/encrypt/iu)).not.toBeInTheDocument();
  });

  it("keeps an identity-only request usable and says it grants no data", async () => {
    const user = userEvent.setup();
    const reviewProps = props([]);
    render(<AuthorizationReview {...reviewProps} />);

    expect(screen.getByTestId("authorization-summary")).toHaveTextContent(
      "A service wants to verify your pubky identity.",
    );
    await showDetails(user);
    expect(screen.getByRole("region", { name: "Identity verification" })).toHaveTextContent(
      "Prove you control this pubky",
    );
    expect(screen.queryByRole("region", { name: "Requested permissions" })).not.toBeInTheDocument();
    expect(
      screen.getByText(
        `${TRUST_WARNING} Authorizing proves you control this pubky. It does not grant access to your data.`,
      ),
    ).toBeInTheDocument();
    expect(screen.queryByRole("switch")).not.toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Authorize" }));

    expect(reviewProps.onAuthorize).toHaveBeenCalledWith([]);
  });

  it("uses one consent choice for duplicate encryption scopes", async () => {
    const user = userEvent.setup();
    const reviewProps = props([CHAT, { ...CHAT, write: false }]);
    render(<AuthorizationReview {...reviewProps} />);
    await showDetails(user);

    expect(screen.getAllByRole("switch")).toHaveLength(1);
    expect(screen.getByText("Allow access to encrypted data")).toBeInTheDocument();
    await user.click(screen.getByRole("switch"));
    await user.click(screen.getByRole("button", { name: "Authorize" }));

    expect(reviewProps.onAuthorize).toHaveBeenCalledWith(["/priv/chat/v1/"]);
  });

  it("declines covering folder keys when a nested scope is declined", async () => {
    const user = userEvent.setup();
    const reviewProps = props([
      { ...PUBLIC_KEYS, path: "/pub/" },
      PUBLIC_KEYS,
      { ...PUBLIC_KEYS, path: "/pub/other/" },
    ]);
    render(<AuthorizationReview {...reviewProps} />);
    await showDetails(user);
    const parent = allowSwitch("/pub/");
    const child = allowSwitch("/pub/chat/");
    const sibling = allowSwitch("/pub/other/");

    await user.click(child);

    expect(child).not.toBeChecked();
    expect(parent).not.toBeChecked();
    expect(sibling).toBeChecked();
    expect(rowAccess("/pub/")).toBe("---");
    expect(rowAccess("/pub/other/")).toBe("--e");
    expect(screen.getByText(/A folder key also covers its contents/u)).toBeInTheDocument();
    await user.click(parent);
    expect(parent).toBeChecked();
    expect(child).toBeChecked();
    await user.click(child);
    await user.click(screen.getByRole("button", { name: "Authorize" }));

    expect(reviewProps.onAuthorize).toHaveBeenCalledWith(["/pub/", "/pub/chat/"]);
  });

  it("can share a narrower key while declining only its parent", async () => {
    const user = userEvent.setup();
    const reviewProps = props([{ ...PUBLIC_KEYS, path: "/" }, PUBLIC_KEYS]);
    render(<AuthorizationReview {...reviewProps} />);
    await showDetails(user);

    await user.click(allowSwitch("/"));

    expect(allowSwitch("/pub/chat/")).toBeChecked();
    await user.click(screen.getByRole("button", { name: "Authorize" }));
    expect(reviewProps.onAuthorize).toHaveBeenCalledWith(["/"]);
  });

  it("does not treat a file scope as covering a similarly named path", async () => {
    const user = userEvent.setup();
    render(
      <AuthorizationReview
        {...props([
          { ...PUBLIC_KEYS, path: "/pub/chat/item" },
          { ...PUBLIC_KEYS, path: "/pub/chat/items" },
        ])}
      />,
    );
    await showDetails(user);

    await user.click(allowSwitch("/pub/chat/items"));

    expect(allowSwitch("/pub/chat/item")).toBeChecked();
    expect(screen.queryByText(/A folder key also covers/u)).not.toBeInTheDocument();
  });

  it("keeps choices made in details when they are hidden again", async () => {
    const user = userEvent.setup();
    const reviewProps = props([CHAT, PUBLIC_KEYS]);
    render(<AuthorizationReview {...reviewProps} />);
    await showDetails(user);
    await user.click(allowSwitch("/pub/chat/"));
    await user.click(screen.getByRole("button", { name: "Hide Details" }));
    await showDetails(user);

    expect(allowSwitch("/pub/chat/")).not.toBeChecked();
    await user.click(screen.getByRole("button", { name: "Authorize" }));
    expect(reviewProps.onAuthorize).toHaveBeenCalledWith(["/pub/chat/"]);
  });
});

const app = (path: string, actions: string) =>
  ({
    path,
    read: actions.includes("r"),
    write: actions.includes("w"),
    encrypt: actions.includes("e"),
    scope: "specific",
  }) as const;

describe("AuthorizationReview details", () => {
  it("hides the permissions until Show Details and hides them again with Hide Details", async () => {
    const user = userEvent.setup();
    render(<AuthorizationReview {...props([app("/pub/pubky.app/", "rw")])} />);
    const toggle = screen.getByRole("button", { name: "Show Details" });

    expect(toggle).toHaveAttribute("aria-expanded", "false");
    expect(toggle).toHaveAttribute("aria-controls", "authorization-request");
    expect(screen.queryByRole("region", { name: "Requested permissions" })).not.toBeInTheDocument();
    // The trust warning shows with the details hidden too.
    expect(screen.getByText(TRUST_WARNING)).toBeInTheDocument();

    await user.click(toggle);

    const hide = screen.getByRole("button", { name: "Hide Details" });
    expect(hide).toHaveAttribute("aria-expanded", "true");
    expect(screen.getByRole("region", { name: "Requested permissions" })).toBeInTheDocument();
    expect(screen.queryByTestId("authorization-summary")).not.toBeInTheDocument();
    expect(screen.getByText(TRUST_WARNING)).toHaveAttribute("id", "authorization-trust-warning");

    await user.click(hide);
    expect(screen.getByTestId("authorization-summary")).toBeInTheDocument();
    expect(screen.queryByRole("region", { name: "Requested permissions" })).not.toBeInTheDocument();
  });

  it("lets the flow own the details state", async () => {
    const user = userEvent.setup();
    const onChange = vi.fn();
    const rendered = render(
      <AuthorizationReview
        {...props([app("/pub/pubky.app/", "rw")])}
        details={{ shown: false, onChange }}
      />,
    );
    await user.click(screen.getByRole("button", { name: "Show Details" }));
    expect(onChange).toHaveBeenCalledExactlyOnceWith(true);
    expect(screen.queryByRole("region", { name: "Requested permissions" })).not.toBeInTheDocument();

    rendered.rerender(
      <AuthorizationReview
        {...props([app("/pub/pubky.app/", "rw")])}
        details={{ shown: true, onChange }}
      />,
    );
    expect(screen.getByRole("region", { name: "Requested permissions" })).toBeInTheDocument();
  });

  it("keeps the details toggle usable while the approval runs", async () => {
    const user = userEvent.setup();
    render(<AuthorizationReview {...props([app("/pub/pubky.app/", "rw")])} phase="granting" />);
    await showDetails(user);
    expect(screen.getByRole("region", { name: "Requested permissions" })).toBeInTheDocument();
  });

  it("marks each action icon active or dim and names the access for screen readers", async () => {
    const user = userEvent.setup();
    render(
      <AuthorizationReview
        {...props([
          app("/pub/read.app/", "r"),
          app("/pub/write.app/", "w"),
          app("/priv/all.app/", "rwe"),
        ])}
      />,
    );
    await showDetails(user);

    expect(rowAccess("/pub/read.app/")).toBe("r--");
    expect(rowAccess("/pub/write.app/")).toBe("-w-");
    expect(rowAccess("/priv/all.app/")).toBe("rwe");
    const row = screen.getByTitle("/pub/write.app/").closest("li");
    expect(row).toHaveTextContent("/pub/write.app/: write");
    expect(row?.querySelector('[data-access="read"]')).toHaveClass("text-muted-foreground/70");
    expect(row?.querySelector('[data-access="read"]')).toHaveAttribute("title", "No read access");
    expect(row?.querySelector('[data-access="write"]')).toHaveAttribute("title", "Write access");
    expect(row?.querySelector('[data-access="write"]')).toHaveClass("text-foreground");
    expect(screen.getByTitle("/priv/all.app/").closest("li")).toHaveTextContent(
      "/priv/all.app/: read, write, encrypted data",
    );
  });

  it("lists rows in request order, duplicates included, with paths isolated left to right", async () => {
    const user = userEvent.setup();
    render(
      <AuthorizationReview
        {...props([
          app("/pub/zeta.app/", "r"),
          app("/pub/alpha.app/", "rw"),
          app("/pub/zeta.app/", "w"),
          app("/pub/مرحبا/", "r"),
        ])}
      />,
    );
    await showDetails(user);
    const card = screen.getByRole("region", { name: "Requested permissions" });
    const paths = Array.from(card.querySelectorAll("bdi"));

    expect(paths.map((path) => path.textContent)).toEqual([
      "/pub/zeta.app/",
      "/pub/alpha.app/",
      "/pub/zeta.app/",
      "/pub/مرحبا/",
    ]);
    for (const path of paths) expect(path).toHaveAttribute("dir", "ltr");
  });

  it("shows five rows inline, and four plus Show all for a longer request", async () => {
    const user = userEvent.setup();
    const five = ["a", "b", "c", "d", "e"].map((name) => app(`/pub/${name}.app/`, "r"));
    const rendered = render(<AuthorizationReview {...props(five)} />);
    await showDetails(user);
    expect(
      within(screen.getByRole("region", { name: "Requested permissions" })).getAllByRole(
        "listitem",
      ),
    ).toHaveLength(5);
    expect(screen.queryByRole("button", { name: /Show all/u })).not.toBeInTheDocument();
    rendered.unmount();

    const nine = [...five, ...["f", "g", "h", "i"].map((name) => app(`/pub/${name}.app/`, "w"))];
    render(<AuthorizationReview {...props(nine)} />);
    await showDetails(user);
    const card = screen.getByRole("region", { name: "Requested permissions" });
    expect(within(card).getAllByRole("listitem")).toHaveLength(4);
    expect(within(card).queryByText("/pub/e.app/")).not.toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "Show all (9)" }));

    const dialog = screen.getByRole("dialog", { name: "Requested permissions" });
    const rows = within(dialog).getAllByRole("listitem");
    expect(rows).toHaveLength(9);
    expect(rows[8]).toHaveTextContent("/pub/i.app/: write");
    expect(within(dialog).getByText("/pub/i.app/")).toHaveClass("break-all");
    await user.click(within(dialog).getByRole("button", { name: "Done" }));
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  });

  it("keeps the riskiest rows of a long request in the card, in request order", async () => {
    const user = userEvent.setup();
    render(
      <AuthorizationReview
        {...props([
          ...["a", "b", "c", "d", "e"].map((name) => app(`/pub/${name}.app/`, "r")),
          app("/priv/wallet/", "rwe"),
          app("/pub/f.app/", "w"),
          app("/priv/diary/", "r"),
        ])}
      />,
    );
    await showDetails(user);
    const card = screen.getByRole("region", { name: "Requested permissions" });

    expect(
      within(card)
        .getAllByRole("listitem")
        .map((row) => row.querySelector("bdi")?.textContent),
    ).toEqual(["/pub/a.app/", "/priv/wallet/", "/pub/f.app/", "/priv/diary/"]);
    expect(within(card).getByRole("button", { name: "Show all (8)" })).toBeInTheDocument();
  });

  it("never leaves a broad scope behind Show all, wherever the app puts it", async () => {
    const user = userEvent.setup();
    render(
      <AuthorizationReview
        {...props([
          ...["a", "b", "c", "d"].map((name) => app(`/priv/${name}/`, "we")),
          app("/pub/e/", "r"),
          { ...app("/", "rw"), scope: "broad" as const },
        ])}
      />,
    );
    await showDetails(user);
    const card = screen.getByRole("region", { name: "Requested permissions" });
    const inline = within(card)
      .getAllByRole("listitem")
      .map((row) => row.querySelector("bdi")?.textContent);

    expect(inline).toHaveLength(4);
    expect(inline.at(-1)).toBe("/");
    const keys = screen.getByRole("region", { name: "Encrypted data" });
    expect(within(keys).getAllByRole("switch")).toHaveLength(4);
  });

  it("keeps broad and folder keys among the inline switches", async () => {
    const user = userEvent.setup();
    render(
      <AuthorizationReview
        {...props([
          app("/priv/a.json", "e"),
          app("/priv/b.json", "e"),
          app("/priv/c.json", "e"),
          app("/priv/d/", "e"),
          { ...app("/priv/", "e"), scope: "broad" as const },
        ])}
      />,
    );
    await showDetails(user);
    const card = screen.getByRole("region", { name: "Encrypted data" });

    expect(
      within(card)
        .getAllByRole("switch")
        .map((toggle) => toggle.getAttribute("aria-label")),
    ).toEqual([
      "Allow access to encrypted data in /priv/a.json",
      "Allow access to encrypted data in /priv/d/",
      "Allow access to encrypted data in /priv/",
    ]);
    await user.click(within(card).getByRole("button", { name: "Show all (5)" }));
    expect(
      within(screen.getByRole("dialog", { name: "Encrypted data" })).getByText(
        /A folder key also covers its contents/u,
      ),
    ).toBeInTheDocument();
  });

  it("names the path of a single encryption key and lists many behind Show all", async () => {
    const user = userEvent.setup();
    const rendered = render(<AuthorizationReview {...props([CHAT])} />);
    await showDetails(user);
    const single = screen.getByRole("region", { name: "Encrypted data" });
    expect(within(single).getByText("/priv/chat/v1/")).toHaveAttribute("dir", "ltr");
    rendered.unmount();

    const keys = ["a", "b", "c", "d", "e"].map((name) => app(`/priv/${name}/`, "e"));
    const reviewProps = props(keys);
    render(<AuthorizationReview {...reviewProps} />);
    await showDetails(user);
    const card = screen.getByRole("region", { name: "Encrypted data" });
    expect(within(card).getAllByRole("switch")).toHaveLength(3);

    await user.click(within(card).getByRole("button", { name: "Show all (5)" }));
    const dialog = screen.getByRole("dialog", { name: "Encrypted data" });
    expect(within(dialog).getAllByRole("switch")).toHaveLength(5);
    await user.click(
      within(dialog).getByRole("switch", { name: "Allow access to encrypted data in /priv/e/" }),
    );
    await user.click(within(dialog).getByRole("button", { name: "Done" }));
    expect(rowAccess("/priv/e/")).toBe("---");
    await user.click(screen.getByRole("button", { name: "Authorize" }));
    expect(reviewProps.onAuthorize).toHaveBeenCalledWith(["/priv/e/"]);
  });

  it("keeps the broad-access alert visible with the details hidden", () => {
    render(<AuthorizationReview {...props([{ ...app("/", "rw"), scope: "broad" }])} />);

    expect(screen.getByRole("alert")).toHaveTextContent(
      "This request includes broad access that is not limited to one app namespace.",
    );
    expect(screen.getByTestId("authorization-summary")).toHaveTextContent(
      "A service is requesting permission to read and edit all your data.",
    );
  });
});

function identityActionProps() {
  return {
    identity: { publicIdentity: { publicKeyZ32: "identity-public-key" } },
    onAuthorize: vi.fn(),
    onCancel: vi.fn(),
    onManage: vi.fn(),
    onSwitch: vi.fn(),
    phase: "review" as const,
    review: {
      authenticationMethod: "cookie" as const,
      capabilities: [
        {
          path: "/pub/client.app/",
          read: true,
          write: true,
          encrypt: false,
          scope: "specific" as const,
        },
      ],
      callbackHost: "client.app",
    },
  };
}

describe("AuthorizationReview identity actions", () => {
  it("offers Manage and Switch as separate identity actions", async () => {
    const user = userEvent.setup();
    const reviewProps = identityActionProps();
    render(<AuthorizationReview {...reviewProps} />);
    await user.click(screen.getByRole("button", { name: "Manage" }));
    await user.click(screen.getByRole("button", { name: "Switch" }));

    expect(reviewProps.onManage).toHaveBeenCalledOnce();
    expect(reviewProps.onSwitch).toHaveBeenCalledOnce();
    expect(reviewProps.onAuthorize).not.toHaveBeenCalled();
    expect(reviewProps.onCancel).not.toHaveBeenCalled();
  });

  it.each(["preparing", "granting", "completing"] as const)(
    "locks identity actions during %s",
    (phase) => {
      render(<AuthorizationReview {...identityActionProps()} phase={phase} />);
      expect(screen.getByRole("button", { name: "Manage" })).toBeDisabled();
      expect(screen.getByRole("button", { name: "Switch" })).toBeDisabled();
    },
  );

  it("does not allow management without a local identity", () => {
    render(<AuthorizationReview {...identityActionProps()} identity={undefined} />);
    expect(screen.getByRole("button", { name: "Manage" })).toBeDisabled();
    expect(screen.getByRole("button", { name: "Authorize" })).toBeDisabled();
    expect(screen.getByRole("button", { name: "Switch" })).toBeEnabled();
  });
});

describe("AuthorizationReview with an expected signer (spk)", () => {
  const EXPECTED = "8um71us3fyw6h8wbcxb5ar3rwusy1a6u49956ikzojg3gcwd1dty";
  const named = (
    identity: { publicIdentity: { publicKeyZ32: string } },
    requesterName?: string,
  ) => {
    const base = props([]);
    return {
      ...base,
      identity: {
        ...identity,
        googleAccount: {
          email: "user@example.com",
          googleSubject: "google-user",
          name: "Alice",
          pictureUrl: null,
        },
      },
      review: {
        ...base.review,
        ...(requesterName ? { requesterName } : {}),
        expectedSigner: EXPECTED,
      },
    };
  };

  it("says the app chose the pubky and offers no switch", async () => {
    const user = userEvent.setup();
    const reviewProps = named({ publicIdentity: { publicKeyZ32: EXPECTED } }, "Chat");
    render(<AuthorizationReview {...reviewProps} />);

    expect(screen.getByText("Chat asked to sign in as Alice (8um7...1dty)")).toBeInTheDocument();
    expect(
      screen.getByText(
        "The app chose this pubky. To use a different one, start a new sign-in from the app.",
      ),
    ).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Switch" })).not.toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Authorize" }));
    expect(reviewProps.onAuthorize).toHaveBeenCalledExactlyOnceWith([]);
  });

  it("refuses before approval when the identity is another pubky", async () => {
    const user = userEvent.setup();
    const reviewProps = named(IDENTITY);
    render(<AuthorizationReview {...reviewProps} />);

    expect(screen.getByRole("alert")).toHaveTextContent(
      "This request is for 8um7...1dty, which isn't in this Passport.",
    );
    expect(screen.queryByText(/asked to sign in as/u)).not.toBeInTheDocument();
    const authorize = screen.getByRole("button", { name: "Authorize" });
    expect(authorize).toBeDisabled();
    await user.click(authorize);
    expect(reviewProps.onAuthorize).not.toHaveBeenCalled();
    expect(screen.getByRole("button", { name: "Switch" })).toBeEnabled();
  });

  it("shows no notice for a request that leaves the pubky to the user", () => {
    render(<AuthorizationReview {...props([])} />);

    expect(screen.queryByText(/asked to sign in as/u)).not.toBeInTheDocument();
    expect(screen.queryByText(/This request is for/u)).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Switch" })).toBeInTheDocument();
  });
});
