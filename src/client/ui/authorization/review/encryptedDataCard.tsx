import { useState } from "react";

import { AUTHORIZED_APP_DIALOG_CLASS_NAME } from "@/client/ui/identity-dashboard/management/authorized-apps/authorizedAppDialog";
import { LockIcon, XIcon } from "@/client/ui/shared/icons";
import { Button } from "@/client/ui/shared/primitives/button";
import { Dialog } from "@/client/ui/shared/primitives/dialog";
import { IconButton } from "@/client/ui/shared/primitives/iconButton";
import { Switch } from "@/client/ui/shared/primitives/switch";
import { isBroadScope } from "@/client/logic/authorization/request/capabilityConsent";
import { CARD_LABEL_CLASS_NAME, RequestCard, riskiestIndexes } from "./requestCards";

/** Up to this many switches show in the card; more show one less plus "Show all". */
const INLINE_SWITCH_LIMIT = 4;

/**
 * The ENCRYPTED DATA card: one switch per requested encryption scope (Ring has one switch
 * for the whole request; Passport lets each scope be declined on its own).
 */
function EncryptedDataCard({
  declinedPaths,
  describedBy,
  disabled,
  hasOverlap,
  onAllowedChange,
  paths,
}: {
  declinedPaths: readonly string[];
  describedBy: string;
  disabled: boolean;
  hasOverlap: boolean;
  onAllowedChange: (path: string, allowed: boolean) => void;
  paths: readonly string[];
}) {
  const [showAll, setShowAll] = useState(false);
  // A broad key, then any folder key, can derive the most other keys: keep those inline.
  const inline =
    paths.length > INLINE_SWITCH_LIMIT
      ? riskiestIndexes(
          paths,
          (path) => (isBroadScope(path) ? 2 : 0) + (path.endsWith("/") ? 1 : 0),
          INLINE_SWITCH_LIMIT - 1,
        ).flatMap((index) => paths[index] ?? [])
      : paths;
  const row = (path: string) => (
    <li className="flex min-h-5 items-center gap-2" key={path}>
      <LockIcon />
      <bdi
        className="min-w-0 flex-1 overflow-hidden break-all text-sm font-medium leading-5 text-foreground"
        dir="ltr"
      >
        {path}
      </bdi>
      <Switch
        aria-describedby={describedBy}
        aria-label={`Allow access to encrypted data in ${path}`}
        checked={!declinedPaths.includes(path)}
        disabled={disabled}
        onCheckedChange={(allowed) => onAllowedChange(path, allowed)}
      />
    </li>
  );

  return (
    <RequestCard labelledBy="authorization-encrypted-data-heading">
      <h2 className={CARD_LABEL_CLASS_NAME} id="authorization-encrypted-data-heading">
        Encrypted data
      </h2>
      <p className="text-sm font-medium leading-5 text-foreground">
        Allow access to encrypted data
      </p>
      <ul className="flex flex-col gap-2">{inline.map(row)}</ul>
      {inline.length < paths.length ? (
        <button
          aria-haspopup="dialog"
          className="cursor-pointer self-start text-sm font-medium leading-5 text-brand underline-offset-4 outline-none hover:underline focus-visible:underline"
          onClick={() => setShowAll(true)}
          type="button"
        >
          Show all ({paths.length})
        </button>
      ) : null}
      {hasOverlap ? overlapNote : null}
      {showAll ? (
        <Dialog
          aria-labelledby="all-encrypted-data-title"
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
            <h2 className="pr-10 text-xl font-bold leading-7" id="all-encrypted-data-title">
              Encrypted data
            </h2>
            <ul className="-m-1 flex max-h-[60dvh] min-h-0 flex-col gap-2 overflow-y-auto p-1">
              {paths.map(row)}
            </ul>
            {hasOverlap ? overlapNote : null}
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

const overlapNote = (
  <p className="text-sm leading-5 text-muted-foreground">
    A folder key also covers its contents. Declining a nested scope also declines any requested
    folder keys that cover it. Selecting a folder key selects its nested scopes.
  </p>
);

export { EncryptedDataCard };
