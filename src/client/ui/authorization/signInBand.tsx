import { useLayoutEffect, useRef, type RefObject } from "react";

import { LogInIcon } from "@/client/ui/shared/icons";

/** The header and the loading screens read the band's height from this property on `<body>`. */
const BAND_HEIGHT_PROPERTY = "--passport-context-band-height";

/**
 * The end of a host that no line break enters: longer than a name worth imitating, short enough
 * to fit on one line of a phone.
 */
const UNBROKEN_END = 24;

/**
 * The one line that names who asks. `requester` is the host of the request's validated return
 * link; a request without a return link has none, and the band then says "an app". The app's own
 * `x-source` name is never shown here or anywhere else.
 *
 * The host is always shown whole, and the band grows with it. A host that does not fit after
 * "Signing in to" moves to its own line in one piece. A host longer than a line wraps where the
 * line ends, not at a hyphen, and its last characters stay in one piece. So whatever a requester
 * puts in front, the last line shows more than a trusted name: "...x-" then "pubky.app" alone
 * cannot happen.
 */
function SignInBand({ requester }: { requester?: string | undefined }) {
  const bandRef = useRef<HTMLElement>(null);
  usePublishedHeight(bandRef);

  // The line height is a number (16px at this text size), so it grows where the browser enforces
  // a larger minimum font size and wrapped lines never overlap.
  return (
    <aside
      aria-label={`Signing in to ${requester || "an app"}`}
      className="absolute inset-x-0 top-0 z-20 flex min-h-[34px] w-full items-start gap-1 border-b border-brand/20 bg-brand/10 px-6 py-[8.5px] text-xs leading-[1.3334] font-medium text-brand md:px-10"
      data-passport-context-band=""
      ref={bandRef}
    >
      <LogInIcon />
      <span className="min-w-0">
        Signing in to{" "}
        {requester ? (
          <bdi className="inline-block max-w-full font-bold [line-break:anywhere] [overflow-wrap:anywhere]">
            {requester.slice(0, -UNBROKEN_END)}
            <span className="inline-block max-w-full">{requester.slice(-UNBROKEN_END)}</span>
          </bdi>
        ) : (
          "an app"
        )}
      </span>
    </aside>
  );
}

/**
 * Publishes the band's measured height, so the page below starts under a band that wrapped. The
 * style sheet's one-line height stands until the first measurement and after the band is gone.
 */
function usePublishedHeight(bandRef: RefObject<HTMLElement | null>) {
  useLayoutEffect(() => {
    const band = bandRef.current;
    if (!band) return;
    const { style } = document.body;
    const publish = () => {
      style.setProperty(BAND_HEIGHT_PROPERTY, `${band.getBoundingClientRect().height}px`);
    };
    publish();
    const resizeObserver =
      typeof ResizeObserver === "undefined" ? undefined : new ResizeObserver(publish);
    resizeObserver?.observe(band);
    return () => {
      resizeObserver?.disconnect();
      style.removeProperty(BAND_HEIGHT_PROPERTY);
    };
  }, [bandRef]);
}

export { SignInBand };
