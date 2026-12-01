/** @vitest-environment jsdom */

import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { SignInBand } from "./signInBand";

const BAND_HEIGHT = "--passport-context-band-height";

describe("SignInBand", () => {
  afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it("puts the host right after Signing in to, in one line of text that can wrap", () => {
    render(<SignInBand requester="signin.accounts.client.example:8443" />);

    const band = screen.getByLabelText("Signing in to signin.accounts.client.example:8443");
    expect(band).toHaveTextContent(/^Signing in to signin\.accounts\.client\.example:8443$/u);
    // A line height that grows with the text, so wrapped lines never overlap.
    expect(band).toHaveClass("min-h-[34px]", "items-start", "py-[8.5px]", "leading-[1.3334]");
    expect(band.className).not.toMatch(/(^| )h-|justify-between|truncate|nowrap/u);
    const host = band.querySelector("bdi");
    // One piece that moves to its own line before it is split, then split where the line ends.
    expect(host).toHaveClass(
      "inline-block",
      "max-w-full",
      "font-bold",
      "[line-break:anywhere]",
      "[overflow-wrap:anywhere]",
    );
    expect(host?.textContent).toBe("signin.accounts.client.example:8443");
    // Its last 24 characters are one piece inside it: a line break never enters them.
    expect(host?.childNodes).toHaveLength(2);
    expect(host?.firstChild?.nodeValue).toBe("signin.acco");
    expect(host?.lastElementChild).toHaveClass("inline-block", "max-w-full");
    expect(host?.lastElementChild?.textContent).toBe("unts.client.example:8443");
    expect(band.innerHTML).not.toMatch(/truncate|nowrap|overflow-hidden|line-clamp/u);
    // The words and the host share one inline run: no flex gap can open between them.
    const line = host?.parentElement;
    expect(line?.tagName).toBe("SPAN");
    expect(line?.className).not.toMatch(/flex|grid|justify/u);
    expect(line?.children).toHaveLength(1);
    expect(line?.textContent).toBe("Signing in to signin.accounts.client.example:8443");
  });

  it.each([
    ["pubky.app", "pubky.app"],
    ["accounts.client.example", "accounts.client.example"],
    // Someone else's name that ends in a trusted one, behind free subdomains, as one long name,
    // under a two-part suffix, and after an empty name: the trusted part never stands alone.
    ["padding.padding.padding.x-pubky.app", "ding.padding.x-pubky.app"],
    ["padding-padding-padding-x-pubky.app", "ding-padding-x-pubky.app"],
    ["padding.padding.padding.x-pubky.app.br", "g.padding.x-pubky.app.br"],
    ["padding.padding.padding.x-..pubky.app", "ng.padding.x-..pubky.app"],
    ["an-extraordinarily-long-requester.client.example.:8443", "ter.client.example.:8443"],
    ["[2001:db8:85a3:8d3:1319:8a2e:370:7348]:8443", "1319:8a2e:370:7348]:8443"],
  ])("keeps the end of %s in one piece", (host, end) => {
    render(<SignInBand requester={host} />);

    const shown = screen.getByLabelText(`Signing in to ${host}`).querySelector("bdi");
    expect(shown?.textContent).toBe(host);
    expect(shown?.children).toHaveLength(1);
    expect(shown?.lastElementChild?.textContent).toBe(end);
    expect(end.length).toBe(Math.min(24, host.length));
  });

  it("says an app without a requester", () => {
    render(<SignInBand />);

    const band = screen.getByLabelText("Signing in to an app");
    expect(band).toHaveTextContent(/^Signing in to an app$/u);
    expect(band.querySelector("bdi")).toBeNull();
  });

  it("publishes its measured height, follows a resize, and takes it back when it leaves", () => {
    let height = 34;
    vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockImplementation(
      () => ({ height }) as DOMRect,
    );
    const observers: { callback: () => void; observed: Element[]; disconnected: boolean }[] = [];
    vi.stubGlobal(
      "ResizeObserver",
      class {
        private readonly record;
        constructor(callback: () => void) {
          this.record = { callback, observed: [] as Element[], disconnected: false };
          observers.push(this.record);
        }
        observe(element: Element) {
          this.record.observed.push(element);
        }
        disconnect() {
          this.record.disconnected = true;
        }
      },
    );

    const { unmount } = render(<SignInBand requester="client.example" />);

    const band = screen.getByLabelText("Signing in to client.example");
    expect(document.body.style.getPropertyValue(BAND_HEIGHT)).toBe("34px");
    expect(observers).toHaveLength(1);
    expect(observers[0]?.observed).toEqual([band]);

    // The host wrapped onto a second line.
    height = 50;
    observers[0]?.callback();
    expect(document.body.style.getPropertyValue(BAND_HEIGHT)).toBe("50px");

    unmount();
    expect(observers[0]?.disconnected).toBe(true);
    expect(document.body.style.getPropertyValue(BAND_HEIGHT)).toBe("");
  });

  it("publishes its height once where the browser has no ResizeObserver", () => {
    vi.stubGlobal("ResizeObserver", undefined);
    vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockImplementation(
      () => ({ height: 66 }) as DOMRect,
    );

    const { unmount } = render(<SignInBand requester="client.example" />);

    expect(document.body.style.getPropertyValue(BAND_HEIGHT)).toBe("66px");
    unmount();
    expect(document.body.style.getPropertyValue(BAND_HEIGHT)).toBe("");
  });
});
