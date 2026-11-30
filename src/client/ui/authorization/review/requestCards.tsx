import { type ReactNode, type RefObject, useLayoutEffect, useRef, useState } from "react";

import {
  type ConsentCapability,
  isBroadScope,
} from "@/client/logic/authorization/request/capabilityConsent";
import {
  EyeIcon,
  FolderIcon,
  LockIcon,
  PencilIcon,
  UserCheckIcon,
  XIcon,
} from "@/client/ui/shared/icons";
import { AUTHORIZED_APP_DIALOG_CLASS_NAME } from "@/client/ui/identity-dashboard/management/authorized-apps/authorizedAppDialog";
import { cn } from "@/client/ui/shared/mergeClassNames";
import { Button } from "@/client/ui/shared/primitives/button";
import { Dialog } from "@/client/ui/shared/primitives/dialog";
import { IconButton } from "@/client/ui/shared/primitives/iconButton";

/** Up to this many rows show in the card; a longer request shows one row less plus "Show all". */
const INLINE_CAPABILITY_LIMIT = 5;

/**
 * Which items of a long list stay inline: the `limit` riskiest, still in request order (ties
 * keep request order). The app chooses the order, so it must not be able to push its widest
 * grant behind "Show all".
 */
function riskiestIndexes<T>(items: readonly T[], risk: (item: T) => number, limit: number) {
  return items
    .map((item, index) => ({ index, risk: risk(item) }))
    .sort((a, b) => b.risk - a.risk || a.index - b.index)
    .slice(0, limit)
    .map(({ index }) => index)
    .sort((a, b) => a - b);
}

/** Broad scopes first, then encryption keys, write access and private data. */
function capabilityRisk({ encrypt, path, write }: ConsentCapability): number {
  return (
    (isBroadScope(path) ? 8 : 0) +
    (encrypt ? 4 : 0) +
    (write ? 2 : 0) +
    (path.startsWith("/priv/") ? 1 : 0)
  );
}

const CARD_CLASS_NAME =
  "flex flex-col gap-2 rounded-[12px] border border-border bg-popover p-4 shadow-xl";
const CARD_LABEL_CLASS_NAME =
  "text-xs font-medium uppercase leading-5 tracking-[0.1em] text-muted-foreground";

function RequestCard({
  children,
  className,
  labelledBy,
}: {
  children: ReactNode;
  className?: string;
  labelledBy: string;
}) {
  return (
    <section aria-labelledby={labelledBy} className={cn(CARD_CLASS_NAME, className)}>
      {children}
    </section>
  );
}

/** The FOLDER / PERMISSIONS card: one row per requested capability, in request order. */
function CapabilityCard({ capabilities }: { capabilities: readonly ConsentCapability[] }) {
  const [showAll, setShowAll] = useState(false);
  const listRef = useRef<HTMLUListElement>(null);
  const truncated = useTruncatedPaths(listRef, capabilities);
  const hiddenCount =
    capabilities.length > INLINE_CAPABILITY_LIMIT
      ? capabilities.length - (INLINE_CAPABILITY_LIMIT - 1)
      : 0;
  const inline =
    hiddenCount > 0
      ? riskiestIndexes(capabilities, capabilityRisk, INLINE_CAPABILITY_LIMIT - 1)
      : capabilities.map((_, index) => index);

  return (
    <RequestCard labelledBy="authorization-permissions-heading">
      <h2 className="sr-only" id="authorization-permissions-heading">
        Requested permissions
      </h2>
      <div aria-hidden="true" className={cn(CARD_LABEL_CLASS_NAME, "flex justify-between gap-4")}>
        <span>Folder</span>
        <span>Permissions</span>
      </div>
      <ul className="flex flex-col gap-2" ref={listRef}>
        {inline.map((index) => {
          const capability = capabilities[index];
          return capability ? (
            <CapabilityRow capability={capability} key={`${capability.path}:${index}`} />
          ) : null;
        })}
      </ul>
      {hiddenCount > 0 || truncated ? (
        <button
          aria-haspopup="dialog"
          className="cursor-pointer self-start text-sm font-medium leading-5 text-brand underline-offset-4 outline-none hover:underline focus-visible:underline"
          onClick={() => setShowAll(true)}
          type="button"
        >
          {hiddenCount > 0 ? `Show all (${capabilities.length})` : "Show full paths"}
        </button>
      ) : null}
      {showAll ? (
        <Dialog
          aria-labelledby="all-permissions-title"
          className={AUTHORIZED_APP_DIALOG_CLASS_NAME}
          onOpenChange={(open) => {
            if (!open) setShowAll(false);
          }}
          open
        >
          <IconButton
            aria-label="Close"
            className="absolute right-[15px] top-[15px]"
            onClick={() => setShowAll(false)}
            type="button"
            variant="secondary"
          >
            <XIcon className="opacity-70" />
          </IconButton>
          <div className="flex max-h-[calc(100dvh-6rem)] flex-col gap-6">
            <h2 className="pr-10 text-xl font-bold leading-7" id="all-permissions-title">
              Requested permissions
            </h2>
            <div className="flex min-h-0 flex-col gap-2">
              <div
                aria-hidden="true"
                className={cn(CARD_LABEL_CLASS_NAME, "flex justify-between gap-4")}
              >
                <span>Folder</span>
                <span>Permissions</span>
              </div>
              <ul className="-m-1 flex max-h-[60dvh] min-h-0 flex-col gap-2 overflow-y-auto p-1">
                {capabilities.map((capability, index) => (
                  <CapabilityRow capability={capability} key={`${capability.path}:${index}`} wrap />
                ))}
              </ul>
            </div>
            <Button
              className="w-full"
              onClick={() => setShowAll(false)}
              size="lg"
              variant="outline"
            >
              Done
            </Button>
          </div>
        </Dialog>
      ) : null}
    </RequestCard>
  );
}

function CapabilityRow({
  capability,
  wrap = false,
}: {
  capability: ConsentCapability;
  /** Wrap long paths instead of cutting them off (the full list). */
  wrap?: boolean;
}) {
  const access = [
    capability.read ? "read" : undefined,
    capability.write ? "write" : undefined,
    capability.encrypt ? "encrypted data" : undefined,
  ].filter((label) => label !== undefined);
  return (
    <li className={cn("flex min-h-5 gap-2", wrap ? "items-start" : "items-center")}>
      <span className="flex h-5 shrink-0 items-center">
        <FolderIcon />
      </span>
      <bdi
        className={cn(
          "min-w-0 flex-1 text-sm font-medium leading-5 text-foreground",
          wrap ? "overflow-hidden break-all" : "truncate",
        )}
        data-capability-path=""
        dir="ltr"
        title={capability.path}
      >
        {capability.path}
      </bdi>
      <span className="sr-only">
        {access.length > 0 ? `: ${access.join(", ")}` : ": no access"}
      </span>
      <span aria-hidden="true" className="flex h-5 shrink-0 items-center gap-3">
        <AccessIcon active={capability.read} kind="read" label="read access">
          <EyeIcon />
        </AccessIcon>
        <AccessIcon active={capability.write} kind="write" label="write access">
          <PencilIcon />
        </AccessIcon>
        <AccessIcon active={capability.encrypt} kind="encrypt" label="access to encrypted data">
          <LockIcon />
        </AccessIcon>
      </span>
    </li>
  );
}

function AccessIcon({
  active,
  children,
  kind,
  label,
}: {
  active: boolean;
  children: ReactNode;
  kind: "read" | "write" | "encrypt";
  label: string;
}) {
  return (
    <span
      className={cn("flex", active ? "text-foreground" : "text-muted-foreground/70")}
      data-access={kind}
      data-active={active ? "true" : "false"}
      title={active ? `${label.charAt(0).toUpperCase()}${label.slice(1)}` : `No ${label}`}
    >
      {children}
    </span>
  );
}

/** Whether any path in the list is cut off with an ellipsis at the current width. */
function useTruncatedPaths(
  listRef: RefObject<HTMLUListElement | null>,
  capabilities: readonly ConsentCapability[],
): boolean {
  const [truncated, setTruncated] = useState(false);
  useLayoutEffect(() => {
    const list = listRef.current;
    if (!list) return;
    const measure = () => {
      const paths = list.querySelectorAll<HTMLElement>("[data-capability-path]");
      setTruncated(Array.from(paths).some((path) => path.scrollWidth > path.clientWidth + 1));
    };
    measure();
    const resizeObserver =
      typeof ResizeObserver === "undefined" ? undefined : new ResizeObserver(measure);
    resizeObserver?.observe(list);
    let active = true;
    void document.fonts?.ready.then(() => {
      if (active) measure();
    });
    return () => {
      active = false;
      resizeObserver?.disconnect();
    };
  }, [listRef, capabilities]);
  return truncated;
}

/** Ring's card for a request with no data permissions: approval only proves the pubky. */
function IdentityVerificationCard() {
  return (
    <RequestCard labelledBy="authorization-identity-verification-heading">
      <h2 className={CARD_LABEL_CLASS_NAME} id="authorization-identity-verification-heading">
        Identity verification
      </h2>
      <p className="flex min-h-5 items-center gap-2 text-sm font-medium leading-5 text-foreground">
        <UserCheckIcon />
        Prove you control this pubky
      </p>
    </RequestCard>
  );
}

export {
  CARD_LABEL_CLASS_NAME,
  CapabilityCard,
  IdentityVerificationCard,
  RequestCard,
  riskiestIndexes,
};
