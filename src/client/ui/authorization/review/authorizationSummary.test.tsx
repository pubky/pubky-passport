/** @vitest-environment jsdom */

import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";

import { AuthorizationSummary, summarizeAuthorization } from "./authorizationSummary";

const cap = (path: string, actions: string) => ({
  path,
  read: actions.includes("r"),
  write: actions.includes("w"),
  encrypt: actions.includes("e"),
});

function sentence(capabilities: ReturnType<typeof cap>[], granted = false): string {
  render(<AuthorizationSummary capabilities={capabilities} granted={granted} />);
  const text = screen.getByTestId("authorization-summary").textContent ?? "";
  cleanup();
  return text;
}

function boldNames(capabilities: ReturnType<typeof cap>[]): string[] {
  render(<AuthorizationSummary capabilities={capabilities} />);
  const names = Array.from(
    screen.getByTestId("authorization-summary").querySelectorAll("strong"),
    (strong) => strong.textContent ?? "",
  );
  cleanup();
  return names;
}

afterEach(cleanup);

describe("AuthorizationSummary", () => {
  it("asks only to verify the pubky when nothing is requested", () => {
    expect(sentence([])).toBe("A service wants to verify your pubky identity.");
    expect(sentence([], true)).toBe(
      "You gave the service permission to verify your pubky identity.",
    );
    expect(summarizeAuthorization([])).toEqual({ kind: "identity" });
  });

  it("treats capabilities with no action left (declined keys) as identity only", () => {
    expect(sentence([cap("/priv/chat/", "")])).toBe(
      "A service wants to verify your pubky identity.",
    );
  });

  it.each([
    ["rw", "read and edit"],
    ["r", "read"],
    ["w", "edit"],
  ])("names the %s action as %s", (actions, verb) => {
    expect(sentence([cap("/pub/pubky.app/", actions)])).toBe(
      `A service is requesting permission to ${verb} your pubky.app data.`,
    );
  });

  it("names every storage action any capability asks for, so it never understates", () => {
    expect(sentence([cap("/pub/pubky.app/", "r"), cap("/priv/wallet/", "w")])).toBe(
      "A service is requesting permission to read and edit your pubky.app and wallet data, including private data.",
    );
    expect(sentence([cap("/pub/pubky.app/", "rw"), cap("/priv/notes/", "e")])).toBe(
      "A service is requesting permission to read and edit your pubky.app and notes data, including encrypted data.",
    );
  });

  it("counts a key as read next to write access, since the key decrypts what the app fetches", () => {
    expect(sentence([cap("/pub/a/", "we")])).toBe(
      "A service is requesting permission to read and edit your a data, including encrypted data.",
    );
    expect(sentence([cap("/pub/a/", "w"), cap("/pub/b/", "e")])).toBe(
      "A service is requesting permission to read and edit your a and b data, including encrypted data.",
    );
  });

  it("says encrypt and decrypt for a request that only asks for encryption keys", () => {
    expect(sentence([cap("/priv/notes/", "e")])).toBe(
      "A service is requesting permission to encrypt and decrypt your notes data.",
    );
    expect(sentence([cap("/priv/notes/", "e")], true)).toBe(
      "You gave the service permission to encrypt and decrypt your notes data.",
    );
  });

  it("adds encrypted data for any encryption key", () => {
    expect(
      sentence([
        cap("/pub/pubky.app/", "rw"),
        cap("/pub/social/v1/", "rw"),
        cap("/priv/pubky.app/", "rwe"),
        cap("/pub/paykit/", "rw"),
      ]),
    ).toBe(
      "A service is requesting permission to read and edit your pubky.app, social and paykit data, including private and encrypted data.",
    );
    expect(sentence([cap("/priv/pubky.app/", "rwe")], true)).toBe(
      "You gave the service permission to read and edit your pubky.app data, including private and encrypted data.",
    );
    expect(boldNames([cap("/priv/pubky.app/", "rwe"), cap("/pub/paykit/", "rw")])).toEqual([
      "pubky.app",
      "paykit",
      "private",
      "encrypted",
    ]);
  });

  it("names one app for its public and private folders and its subfolders", () => {
    expect(
      sentence([
        cap("/pub/pubky.app/", "rw"),
        cap("/priv/pubky.app/", "rw"),
        cap("/pub/pubky.app/posts/", "rw"),
      ]),
    ).toBe(
      "A service is requesting permission to read and edit your pubky.app data, including private data.",
    );
  });

  it("names every app, however many there are, in request order", () => {
    const many = ["pubky.app", "paykit", "chat", "notes", "files"].map((name) =>
      cap(`/pub/${name}/`, "r"),
    );
    expect(sentence(many)).toBe(
      "A service is requesting permission to read your pubky.app, paykit, chat, notes and files data.",
    );
    expect(boldNames(many)).toEqual(["pubky.app", "paykit", "chat", "notes", "files"]);
  });

  it("shows a folder whose name is not a plain app name as its whole path", () => {
    expect(sentence([cap("/pub/profile. Nothing else will be shared, only your/", "rw")])).toBe(
      "A service is requesting permission to read and edit your /pub/profile. Nothing else will be shared, only your/ data.",
    );
    expect(sentence([cap("/pub/x\u0336\u0336\u0336/", "r")])).toBe(
      "A service is requesting permission to read your /pub/x\u0336\u0336\u0336/ data.",
    );
    expect(sentence([cap("/pub/my_app-2~beta/", "r")])).toBe(
      "A service is requesting permission to read your my_app-2~beta data.",
    );
  });

  it("shows any path outside an app folder in full", () => {
    expect(sentence([cap("/pub/", "r")])).toBe(
      "A service is requesting permission to read your /pub/ data.",
    );
    expect(sentence([cap("/pub/notes.txt", "w"), cap("/custom/area/", "w")])).toBe(
      "A service is requesting permission to edit your /pub/notes.txt and /custom/area/ data.",
    );
  });

  it("says all your data for the root", () => {
    expect(sentence([cap("/", "rwe"), cap("/pub/pubky.app/", "r")])).toBe(
      "A service is requesting permission to read and edit all your data, including encrypted data.",
    );
  });

  it("isolates each data name so right-to-left names cannot reorder the sentence", () => {
    render(<AuthorizationSummary capabilities={[cap("/pub/مرحبا/", "r")]} />);
    const name = screen.getByText("مرحبا");
    expect(name.tagName).toBe("BDI");
    expect(name).toHaveAttribute("dir", "ltr");
  });
});
