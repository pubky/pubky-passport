import type { ReactNode } from "react";

import { KeyRoundIcon, SquareUserRoundIcon } from "@/client/ui/shared/icons";
import { Avatar } from "@/client/ui/shared/primitives/avatar";
import { Button } from "@/client/ui/shared/primitives/button";

/**
 * The slim pubky pill of the details view: avatar, name and short key on one 40px line. Its only
 * action is the Switch of the full card, here an icon named after the screen it opens; leave
 * `onSwitch` out when the request names its pubky.
 */
function MiniPubkyCard({
  identity,
  onSwitch,
  switchDisabled = false,
}: {
  identity?:
    | {
        avatarSrc?: string | undefined;
        badge?: ReactNode | undefined;
        name: string;
        publicKey: string;
      }
    | undefined;
  onSwitch?: (() => void) | undefined;
  switchDisabled?: boolean;
}) {
  return (
    <div
      className={
        onSwitch
          ? "flex h-10 items-center gap-2 rounded-full bg-card pl-2 pr-1"
          : "flex h-10 items-center gap-2 rounded-full bg-card pl-2 pr-4"
      }
    >
      {identity ? (
        <>
          <span className="relative flex shrink-0">
            <Avatar
              className="size-6 text-[10px]"
              fallback={identity.name}
              size="sm"
              src={identity.avatarSrc}
            />
            {identity.badge ? (
              <span className="absolute -bottom-0.5 -right-0.5 flex size-3 items-center justify-center drop-shadow-xl [&>svg]:size-3">
                {identity.badge}
              </span>
            ) : null}
          </span>
          <strong className="min-w-0 flex-1 truncate leading-6">{identity.name}</strong>
          <span className="flex shrink-0 items-center gap-1 text-sm font-medium leading-5 text-muted-foreground">
            <KeyRoundIcon />
            {identity.publicKey}
          </span>
        </>
      ) : (
        <span className="min-w-0 flex-1 truncate pl-2 text-sm font-medium text-muted-foreground">
          No local identity available
        </span>
      )}
      {onSwitch ? (
        <Button
          aria-label="Switch identity"
          className="size-8 p-0"
          disabled={switchDisabled}
          onClick={onSwitch}
          size="sm"
          title="Switch identity"
          type="button"
          variant="secondary"
        >
          <SquareUserRoundIcon />
        </Button>
      ) : null}
    </div>
  );
}

export { MiniPubkyCard };
