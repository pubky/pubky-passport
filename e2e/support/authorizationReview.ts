import { expect, type Page } from "@playwright/test";

/**
 * The /authorize review is on screen: its page heading (read by screen readers, it names no
 * requester), no "Sign in to" heading, and the band as the one line naming who asks. `requester`
 * is the callback domain, or `null` for a request without a return link ("an app").
 */
export async function expectAuthorizationReview(
  page: Page,
  requester: string | null = "client.example",
) {
  const heading = page.getByRole("heading", { level: 1 });
  await expect(heading).toHaveCount(1);
  await expect(heading).toHaveText("Authorization request");
  await expect(page.getByRole("heading", { name: /Sign in to/u })).toHaveCount(0);
  const band = page.getByLabel(`Signing in to ${requester ?? "an app"}`);
  await expect(band).toBeVisible();
  await expect(band).toHaveText(`Signing in to ${requester ?? "an app"}`);
  await expect(page.locator("[data-passport-context-band]")).toHaveCount(1);
  await expect(page.getByRole("button", { name: /^(Show|Hide) Details$/u })).toBeVisible();
}

/**
 * Every place a string could be shown: the visible text, the text of hidden elements, each
 * attribute value (labels, titles, alt text) and the document title. Script and style text is
 * left out: it is never shown.
 */
export async function everythingShown(page: Page): Promise<string> {
  return page.evaluate(() => {
    const body = document.body.cloneNode(true) as HTMLElement;
    for (const hidden of body.querySelectorAll("script, style")) hidden.remove();
    return [
      document.title,
      document.body.innerText,
      body.textContent ?? "",
      ...[body, ...body.querySelectorAll("*")].flatMap((element) =>
        Array.from(element.attributes).map((attribute) => attribute.value),
      ),
    ].join("\n");
  });
}

/**
 * The band shows the requester's whole host: every character is painted inside the band, none is
 * clipped or covered, and the page below starts under the band's real height. A host that takes
 * more than one line starts on a line of its own. A line break falls where the line is full or in
 * front of the host's end (its last 24 characters), which stays on one line unless it is wider
 * than a line. Returns how many lines the band's text and the host's end take, how many
 * characters the last line holds, and whether the end moved down to start a line.
 */
export async function expectWholeRequesterInBand(page: Page, requester: string) {
  const band = page.getByLabel(`Signing in to ${requester}`);
  const host = band.locator("bdi");
  await page.evaluate(async () => document.fonts.ready);
  // Two frames: a font swap or a resize has re-wrapped the band and published its height.
  await page.evaluate(
    () =>
      new Promise((resolve) => {
        requestAnimationFrame(() => requestAnimationFrame(resolve));
      }),
  );
  await expect(host).toHaveText(requester, { useInnerText: true });
  // WebKit's rendered text drops the space at a line end when the host starts the next line.
  await expect(band).toHaveText(
    new RegExp(`^Signing in to\\s?${requester.replace(/[.*+?^${}()|[\]\\]/gu, "\\$&")}$`, "u"),
    { useInnerText: true },
  );

  const measured = await host.evaluate((element) => {
    const bandElement = element.closest<HTMLElement>("[data-passport-context-band]");
    const line = element.parentElement;
    const end = element.lastElementChild;
    const header = document.querySelector("header");
    if (!bandElement || !line || !(end instanceof HTMLElement) || !header) {
      throw new Error("no band");
    }
    const bandBox = bandElement.getBoundingClientRect();
    const bandStyle = getComputedStyle(bandElement);
    const left = bandBox.left + parseFloat(bandStyle.paddingLeft) - 0.5;
    const right = bandBox.right - parseFloat(bandStyle.paddingRight) + 0.5;
    const outside: string[] = [];
    const covered: string[] = [];
    /** Per line of the host, top to bottom: its edges and the host characters it holds. */
    const hostLines: { top: number; left: number; right: number; first: number; last: number }[] =
      [];
    let endFirst = -1;
    let index = 0;
    const range = document.createRange();
    const texts = document.createTreeWalker(element, NodeFilter.SHOW_TEXT);
    for (let text = texts.nextNode(); text instanceof Text; text = texts.nextNode()) {
      if (endFirst < 0 && end.contains(text)) endFirst = index;
      for (let offset = 0; offset < text.length; offset += 1, index += 1) {
        range.setStart(text, offset);
        range.setEnd(text, offset + 1);
        const box = range.getBoundingClientRect();
        const at = `${index}:${text.data[offset]}`;
        const last = hostLines.at(-1);
        if (last && Math.abs(last.top - box.top) < 2) {
          last.right = box.right;
          last.last = index;
        } else {
          hostLines.push({
            top: box.top,
            left: box.left,
            right: box.right,
            first: index,
            last: index,
          });
        }
        if (
          box.width <= 0 ||
          box.height <= 0 ||
          box.left < left ||
          box.right > right ||
          box.top < bandBox.top - 0.5 ||
          box.bottom > bandBox.bottom + 0.5 ||
          box.right > innerWidth
        ) {
          outside.push(at);
        } else if (
          !element.contains(
            document.elementFromPoint(box.left + box.width / 2, box.top + box.height / 2),
          )
        ) {
          covered.push(at);
        }
      }
    }
    const styles = [bandElement, line, element, end].map((box) => getComputedStyle(box));
    return {
      outside,
      covered,
      hostLines,
      endFirst,
      textLeft: line.getBoundingClientRect().left,
      textRight: right,
      clipped: [bandElement, line, element, end]
        .filter((box) => box.scrollWidth > box.clientWidth || box.scrollHeight > box.clientHeight)
        .map((box) => box.tagName),
      cutting: styles.filter(
        (style) =>
          style.overflowX !== "visible" ||
          style.overflowY !== "visible" ||
          style.textOverflow !== "clip" ||
          style.whiteSpace !== "normal",
      ).length,
      // Painted in the band's green, at the band's size: not transparent, hidden or shrunk away.
      unpainted: styles.filter(
        (style) =>
          style.color !== "rgb(200, 255, 0)" ||
          style.opacity !== "1" ||
          style.visibility !== "visible" ||
          parseFloat(style.fontSize) < 12,
      ).length,
      textLines: Math.round(line.getBoundingClientRect().height / parseFloat(bandStyle.lineHeight)),
      bandHeight: bandBox.height,
      bandBottom: bandBox.bottom,
      published: getComputedStyle(document.body).getPropertyValue("--passport-context-band-height"),
      headerPaddingTop: parseFloat(getComputedStyle(header).paddingTop),
      pageWidth: document.documentElement.scrollWidth,
      viewportWidth: innerWidth,
    };
  });
  expect(measured.outside).toEqual([]);
  expect(measured.covered).toEqual([]);
  expect(measured.clipped).toEqual([]);
  expect(measured.cutting).toBe(0);
  expect(measured.unpainted).toBe(0);
  expect(measured.pageWidth).toBeLessThanOrEqual(measured.viewportWidth);

  const { hostLines, endFirst } = measured;
  expect(endFirst).toBe(Math.max(0, requester.length - 24));
  // Wider than a letter: a line that stops this far from the edge was broken on purpose.
  const LETTER = 16;
  if (hostLines.length > 1) {
    expect(hostLines[0]?.left ?? -1).toBeLessThanOrEqual(measured.textLeft + 0.5);
  }
  hostLines.slice(0, -1).forEach((hostLine, at) => {
    // The one break allowed before the edge: the host's end moved down in one piece.
    if (hostLines[at + 1]?.first === endFirst) return;
    expect(measured.textRight - hostLine.right).toBeLessThan(LETTER);
  });
  const endLines = hostLines.filter((hostLine) => hostLine.last >= endFirst);
  // An end on more than one line is wider than a line: it starts one, it shares none.
  if (endLines.length > 1) expect(endLines[0]?.first).toBe(endFirst);

  // One line is the designed 34px; each further line adds its 16px.
  expect(measured.textLines).toBeGreaterThanOrEqual(1);
  expect(Math.abs(measured.bandHeight - (34 + 16 * (measured.textLines - 1)))).toBeLessThanOrEqual(
    1,
  );
  // The page below follows the measured height: the logo and the screen start under the band.
  expect(Math.abs(parseFloat(measured.published) - measured.bandHeight)).toBeLessThanOrEqual(0.1);
  expect(Math.abs(measured.headerPaddingTop - measured.bandHeight)).toBeLessThanOrEqual(0.1);
  const [logoBox, mainBox] = await Promise.all([
    page.getByRole("img", { name: "Pubky", exact: true }).boundingBox(),
    page.locator("main").boundingBox(),
  ]);
  expect(logoBox?.y ?? -1).toBeGreaterThanOrEqual(measured.bandBottom);
  expect(mainBox?.y ?? -1).toBeGreaterThanOrEqual((logoBox?.y ?? 0) + (logoBox?.height ?? 0));
  return {
    lines: measured.textLines,
    endLines: endLines.length,
    lastLineLength: (hostLines.at(-1)?.last ?? -1) - (hostLines.at(-1)?.first ?? 0) + 1,
    endStartsLine: hostLines.length > 1 && endLines[0]?.first === endFirst,
  };
}
