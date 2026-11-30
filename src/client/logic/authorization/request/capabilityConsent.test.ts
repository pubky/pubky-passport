import { describe, expect, it } from "vitest";

import { scopeCoversPath, withDeclinedEncryption } from "./capabilityConsent";

const cap = (path: string, encrypt = true) => ({ path, read: true, write: false, encrypt });

describe("scopeCoversPath", () => {
  it("covers the same path and, for a folder, everything inside it", () => {
    expect(scopeCoversPath("/pub/chat/", "/pub/chat/")).toBe(true);
    expect(scopeCoversPath("/pub/chat/", "/pub/chat/item")).toBe(true);
    expect(scopeCoversPath("/pub/chat/item", "/pub/chat/items")).toBe(false);
    expect(scopeCoversPath("/pub/chat", "/pub/chat/item")).toBe(false);
  });
});

describe("withDeclinedEncryption", () => {
  it("drops the key of a declined path and of every folder that covers it, keeping storage", () => {
    const approved = withDeclinedEncryption(
      [cap("/"), cap("/pub/"), cap("/pub/chat/"), cap("/pub/other/"), cap("/pub/plain/", false)],
      ["/pub/chat/"],
    );
    expect(approved.map(({ path, encrypt }) => `${path}:${encrypt}`)).toEqual([
      "/:false",
      "/pub/:false",
      "/pub/chat/:false",
      "/pub/other/:true",
      "/pub/plain/:false",
    ]);
    expect(approved.every((capability) => capability.read && !capability.write)).toBe(true);
  });

  it("returns the request unchanged when nothing is declined", () => {
    const request = [cap("/pub/chat/")];
    expect(withDeclinedEncryption(request, [])).toEqual(request);
  });
});
