import { useLayoutEffect, useMemo, useRef, useState } from "react";

import {
  scopeCoversPath,
  withDeclinedEncryption,
} from "@/client/logic/authorization/request/capabilityConsent";
import type { AuthorizationRequestReview } from "@/client/logic/authorization/request/ValidatedPubkyAuthRequest";
import {
  identityProfile,
  type LocalIdentityMetadata,
} from "@/client/logic/local-identity/localIdentityModels";
import { AppleLogo } from "@/client/ui/shared/brand/appleLogo";
import { GoogleLogo } from "@/client/ui/shared/brand/googleLogo";
import { shortPublicKey } from "@/client/ui/shared/formatPublicKey";
import {
  CheckIcon,
  EyeOffIcon,
  ListIcon,
  SettingsIcon,
  SquareUserRoundIcon,
  XIcon,
} from "@/client/ui/shared/icons";
import { IdentitySummary } from "@/client/ui/shared/identitySummary";
import { PassportNavigation } from "@/client/ui/shared/passportNavigation";
import { PassportScreen } from "@/client/ui/shared/passportScreen";
import { Button } from "@/client/ui/shared/primitives/button";
import { DisplayHeading } from "@/client/ui/shared/primitives/typography";
import { AuthorizationSummary } from "./authorizationSummary";
import { EncryptedDataCard } from "./encryptedDataCard";
import { CapabilityCard, IdentityVerificationCard } from "./requestCards";

function AuthorizationReview({
  details,
  encryptionConsent,
  identity,
  onAuthorize,
  onCancel,
  onManage,
  onSwitch,
  phase,
  review,
}: {
  /** Lets the flow keep the details open while the user switches or manages identities. */
  details?: { shown: boolean; onChange: (shown: boolean) => void };
  encryptionConsent?: {
    declinedPaths: readonly string[];
    onChange: (declinedPaths: readonly string[]) => void;
  };
  identity?: LocalIdentityMetadata | undefined;
  onAuthorize: (declinedEncryptionPaths: readonly string[]) => void;
  onCancel: () => void;
  onManage: () => void;
  onSwitch: () => void;
  phase: "review" | "preparing" | "granting" | "completing";
  review: AuthorizationRequestReview;
}) {
  const [localDeclinedPaths, setLocalDeclinedPaths] = useState<readonly string[]>([]);
  const declinedEncryptionPaths = encryptionConsent?.declinedPaths ?? localDeclinedPaths;
  const [localDetailsShown, setLocalDetailsShown] = useState(false);
  const detailsShown = details?.shown ?? localDetailsShown;
  const setDetailsShown = details?.onChange ?? setLocalDetailsShown;
  const [submitted, setSubmitted] = useState(false);
  const approvalStarted = useRef(false);
  const busy = phase !== "review" || submitted;
  const encryptionPaths = [
    ...new Set(
      review.capabilities.filter((capability) => capability.encrypt).map(({ path }) => path),
    ),
  ];
  const approvedCapabilities = useMemo(
    () => withDeclinedEncryption(review.capabilities, declinedEncryptionPaths),
    [review.capabilities, declinedEncryptionPaths],
  );
  const hasSelectedEncryption = approvedCapabilities.some((capability) => capability.encrypt);
  const hasOverlappingEncryption = encryptionPaths.some((path) =>
    encryptionPaths.some((other) => other !== path && scopeCoversPath(path, other)),
  );
  const hasBroadAccess = review.capabilities.some((capability) => capability.scope === "broad");
  const identityOnly = review.capabilities.length === 0;
  const profile = identityProfile(identity);
  const identityName = profile.name ?? "Your Pubky";
  const providerBadge = identity?.googleAccount ? (
    <GoogleLogo />
  ) : identity?.appleAccount ? (
    <AppleLogo />
  ) : undefined;
  const requester = review.requesterName ?? review.callbackHost ?? "this service";
  // `spk`: the app chose the pubky. Approval uses that pubky or nothing, and the SDK signer
  // refuses any other key.
  const expectedSigner = review.expectedSigner;
  const isExpectedIdentity =
    expectedSigner !== undefined && identity?.publicIdentity.publicKeyZ32 === expectedSigner;
  const canAuthorize = identity !== undefined && (!expectedSigner || isExpectedIdentity);
  const appName = review.requesterName ?? review.callbackHost ?? "This app";
  const grantsData = approvedCapabilities.some(
    (capability) => capability.read || capability.write || capability.encrypt,
  );
  const trustWarning = !grantsData
    ? `${TRUST_WARNING} Authorizing proves you control this pubky. It does not grant access to your data.`
    : hasSelectedEncryption
      ? `${TRUST_WARNING} ${ENCRYPTION_WARNING}`
      : TRUST_WARNING;

  const setEncryptionAllowed = (path: string, allowed: boolean) => {
    if (busy || approvalStarted.current) return;
    const next = allowed
      ? declinedEncryptionPaths.filter((other) => !scopeCoversPath(path, other))
      : encryptionPaths.filter(
          (other) => declinedEncryptionPaths.includes(other) || scopeCoversPath(other, path),
        );
    if (encryptionConsent) encryptionConsent.onChange(next);
    else setLocalDeclinedPaths(next);
  };

  return (
    <PassportScreen>
      <div className="flex flex-1 flex-col gap-6">
        <DisplayHeading
          accent={<FittedRequester>{requester}</FittedRequester>}
          aria-label={`Sign in to ${requester}`}
        >
          Sign in to
        </DisplayHeading>
        {expectedSigner && isExpectedIdentity ? (
          <div className="flex flex-col gap-1 rounded-2xl border border-brand/30 bg-brand/10 p-4 text-sm leading-5">
            <strong className="font-bold text-foreground">
              {profile.name
                ? `${appName} asked to sign in as ${profile.name} (${shortPublicKey(expectedSigner)})`
                : `${appName} asked to sign in as ${shortPublicKey(expectedSigner)}`}
            </strong>
            <span className="font-medium text-muted-foreground">
              The app chose this pubky. To use a different one, start a new sign-in from the app.
            </span>
          </div>
        ) : null}
        {expectedSigner && !isExpectedIdentity ? (
          <p
            className="rounded-2xl border border-destructive/30 bg-destructive/10 p-4 text-sm font-medium leading-5 text-foreground"
            role="alert"
          >
            This request is for {shortPublicKey(expectedSigner)}, which isn&apos;t in this Passport.
          </p>
        ) : null}
        {hasBroadAccess ? (
          <p
            className="rounded-2xl border border-destructive/30 bg-destructive/10 p-4 text-sm font-medium leading-5 text-foreground"
            role="alert"
          >
            This request includes broad access that is not limited to one app namespace.
          </p>
        ) : null}
        <div className="flex flex-col gap-8" id="authorization-request">
          {detailsShown ? (
            <div className="flex flex-col gap-6">
              {identityOnly ? (
                <IdentityVerificationCard />
              ) : (
                <CapabilityCard capabilities={approvedCapabilities} />
              )}
              {encryptionPaths.length > 0 ? (
                <EncryptedDataCard
                  declinedPaths={declinedEncryptionPaths}
                  describedBy="authorization-trust-warning"
                  disabled={busy}
                  hasOverlap={hasOverlappingEncryption}
                  onAllowedChange={setEncryptionAllowed}
                  paths={encryptionPaths}
                />
              ) : null}
              <p className={WARNING_CLASS_NAME} id="authorization-trust-warning">
                {trustWarning}
              </p>
            </div>
          ) : (
            <div className="flex flex-col gap-4">
              <AuthorizationSummary capabilities={approvedCapabilities} />
              <p className={WARNING_CLASS_NAME}>{trustWarning}</p>
            </div>
          )}
          <section
            aria-labelledby="authorization-identity-heading"
            className="flex flex-col gap-3 rounded-2xl bg-card p-4"
          >
            <h2 className="sr-only" id="authorization-identity-heading">
              Signing identity
            </h2>
            <div className="flex min-h-10 items-center gap-2">
              {identity ? (
                <IdentitySummary
                  avatarSrc={profile.pictureUrl ?? undefined}
                  badge={providerBadge}
                  detail={shortPublicKey(identity.publicIdentity.publicKeyZ32)}
                  detailClassName="uppercase"
                  name={identityName}
                />
              ) : (
                <span className="min-w-0 flex-1 text-sm font-medium text-muted-foreground">
                  No local identity available
                </span>
              )}
            </div>
            <div
              className={isExpectedIdentity ? "grid grid-cols-1 gap-2" : "grid grid-cols-2 gap-2"}
            >
              <Button
                className="min-w-0"
                disabled={busy || !identity}
                onClick={onManage}
                size="sm"
                type="button"
                variant="secondary"
              >
                <SettingsIcon />
                Manage
              </Button>
              {isExpectedIdentity ? null : (
                <Button
                  className="min-w-0"
                  disabled={busy}
                  onClick={onSwitch}
                  size="sm"
                  type="button"
                  variant="secondary"
                >
                  <SquareUserRoundIcon />
                  Switch
                </Button>
              )}
            </div>
          </section>
        </div>
        {phase === "granting" ? (
          <p aria-live="polite" className="text-sm font-medium leading-5 text-muted-foreground">
            The grant is being committed and can no longer be cancelled.
          </p>
        ) : null}
        <div className="mt-auto flex flex-col gap-4">
          <Button
            aria-controls="authorization-request"
            aria-expanded={detailsShown}
            className="w-full"
            onClick={() => setDetailsShown(!detailsShown)}
            size="lg"
            type="button"
            variant="secondary"
          >
            {detailsShown ? <EyeOffIcon /> : <ListIcon />}
            {detailsShown ? "Hide Details" : "Show Details"}
          </Button>
          <PassportNavigation
            back={
              <Button
                className="w-full"
                disabled={busy}
                onClick={onCancel}
                size="lg"
                type="button"
                variant="outline"
              >
                <XIcon />
                Cancel
              </Button>
            }
            className="grid-cols-2 gap-3"
            confirm={
              <Button
                className="w-full"
                disabled={busy || !canAuthorize}
                onClick={() => {
                  if (busy || approvalStarted.current || !canAuthorize) return;
                  approvalStarted.current = true;
                  setSubmitted(true);
                  onAuthorize(
                    encryptionPaths.filter((path) => declinedEncryptionPaths.includes(path)),
                  );
                }}
                size="lg"
                type="button"
              >
                <CheckIcon />
                <span aria-live="polite">{authorizationButtonLabel(phase)}</span>
              </Button>
            }
          />
        </div>
      </div>
    </PassportScreen>
  );
}

const TRUST_WARNING =
  "Make sure you trust this service, browser, or device before authorizing with your pubky.";
const ENCRYPTION_WARNING =
  "Removing access later will not take back shared encryption keys. A shared key also covers content added later.";
const WARNING_CLASS_NAME = "text-sm font-medium leading-5 text-muted-foreground opacity-80";

const MINIMUM_REQUESTER_FONT_SIZE_PX = 32;

function FittedRequester({ children }: { children: string }) {
  const requesterRef = useRef<HTMLElement>(null);

  useLayoutEffect(() => {
    const requester = requesterRef.current;
    const container = requester?.parentElement ?? null;
    if (!requester || !container) return;

    const fit = () => {
      requester.style.removeProperty("font-size");
      requester.style.whiteSpace = "nowrap";

      const availableWidth = container.clientWidth;
      // With wrapping off, `scrollWidth` is the single-line text width.
      const requiredWidth = requester.scrollWidth;
      if (availableWidth <= 0 || requiredWidth <= availableWidth) return;

      const baseFontSize = Number.parseFloat(window.getComputedStyle(requester).fontSize);
      if (!Number.isFinite(baseFontSize)) return;

      const fittedFontSize = (baseFontSize * availableWidth) / requiredWidth;
      requester.style.fontSize = `${Math.max(MINIMUM_REQUESTER_FONT_SIZE_PX, fittedFontSize)}px`;
      if (fittedFontSize < MINIMUM_REQUESTER_FONT_SIZE_PX) requester.style.whiteSpace = "normal";
    };

    fit();

    const resizeObserver =
      typeof ResizeObserver === "undefined" ? undefined : new ResizeObserver(fit);
    resizeObserver?.observe(container);
    let active = true;
    void document.fonts?.ready.then(() => {
      if (active) fit();
    });

    return () => {
      active = false;
      resizeObserver?.disconnect();
    };
  }, [children]);

  return (
    <bdi className="block break-words" ref={requesterRef}>
      {children}
    </bdi>
  );
}

function authorizationButtonLabel(
  phase: "review" | "preparing" | "granting" | "completing",
): string {
  if (phase === "preparing") return "Preparing…";
  if (phase === "granting") return "Granting access…";
  if (phase === "completing") return "Completing…";
  return "Authorize";
}

export { AuthorizationReview };
