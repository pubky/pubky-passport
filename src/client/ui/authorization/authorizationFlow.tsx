"use client";

import Image from "next/image";
import { Result } from "better-result";
import { useState } from "react";
import { preload } from "react-dom";

import type { PassportAuthorizationViewState } from "@/client/logic/authorization/flow/PassportAuthorizationController";
import {
  type ConsentCapability,
  withDeclinedEncryption,
} from "@/client/logic/authorization/request/capabilityConsent";
import {
  identityProfile,
  type LocalIdentityCatalog,
  type IdentityProviderAccount,
  type LocalIdentityMetadata,
} from "@/client/logic/local-identity/localIdentityModels";
import { IdentityManagement } from "@/client/ui/identity-dashboard/management/identityManagement";
import { AttachProviderFlow } from "@/client/ui/identity-dashboard/management/attach-provider/attachProviderFlow";
import { DetachFromProviderFlow } from "@/client/ui/identity-dashboard/management/detach-provider/detachFromProviderFlow";
import { RecoveryFileDownload } from "@/client/ui/identity-dashboard/management/recovery-file/recoveryFileDownload";
import { MigrateToPubkyRing } from "@/client/ui/identity-dashboard/management/migrate-to-pubky-ring/migrateToPubkyRing";
import { IdentitySelectionFlow } from "@/client/ui/identity-catalog/selection/identitySelectionFlow";
import {
  useIdentityCatalog,
  type IdentityCatalogActions,
} from "@/client/ui/identity-catalog/useIdentityCatalog";
import { IdentityEstablishmentFlow } from "@/client/ui/onboarding/identityEstablishmentFlow";
import { shortPublicKey } from "@/client/ui/shared/formatPublicKey";
import { ArrowRightIcon } from "@/client/ui/shared/icons";
import { BackButton } from "@/client/ui/shared/backButton";
import { PassportNavigation } from "@/client/ui/shared/passportNavigation";
import { PassportScreen } from "@/client/ui/shared/passportScreen";
import { LoadingScreen } from "@/client/ui/shared/loadingScreen";
import { Avatar } from "@/client/ui/shared/primitives/avatar";
import { Button } from "@/client/ui/shared/primitives/button";
import { DisplayHeading, LeadText } from "@/client/ui/shared/primitives/typography";
import { usePassportCollaborators } from "@/client/ui/passportCollaborators";
import { SignInBand } from "./signInBand";
import { AuthorizationReview } from "./review/authorizationReview";
import { AuthorizationSummary } from "./review/authorizationSummary";
import { InvalidAuthorization } from "./invalidAuthorization";
import { ManualAuthorization } from "./manual-entry/manualAuthorization";
import { usePassportAuthorization, type AuthorizationController } from "./usePassportAuthorization";

const AUTHORIZATION_LOADING_HEIGHT =
  "min-h-[calc(100svh-var(--passport-header-height)-var(--passport-context-band-height))]";

/** What the user approved, kept for the screen shown when the app cannot be reached. */
type ApprovalRecord = Readonly<{
  capabilities: readonly ConsentCapability[];
  identity: LocalIdentityMetadata;
}>;

function AuthorizationFlow() {
  const { controller: passportAuthorizationController, state: authorization } =
    usePassportAuthorization();
  const [approval, setApproval] = useState<ApprovalRecord>();

  if (!passportAuthorizationController || !authorization) {
    return <LoadingScreen className={AUTHORIZATION_LOADING_HEIGHT} label="Loading authorization" />;
  }

  if (authorization.status === "completing") {
    preload("/illustrations/checkmark.png", { as: "image" });
  }

  switch (authorization.status) {
    case "manual-entry":
      return <ManualAuthorization onBack={goHome} />;
    case "invalid":
      return <InvalidAuthorization onBack={goHome} />;
    case "failed":
      return (
        <PassportScreen className="gap-6">
          <DisplayHeading accent="failed." aria-label="Authorization failed.">
            Authorization
          </DisplayHeading>
          <LeadText>
            {authorization.expectedSigner
              ? `This request is for ${shortPublicKey(authorization.expectedSigner)}. Approve it with that pubky.`
              : "Passport could not authorize this request with the selected identity."}
          </LeadText>
          <PassportNavigation back={<BackButton onClick={goHome} />} />
        </PassportScreen>
      );
    case "approved":
      return <AuthorizationTerminal approval={approval} outcome="approved" />;
    case "cancelled":
      return <AuthorizationTerminal outcome="cancelled" />;
    case "review":
    case "preparing":
    case "granting":
    case "completing":
      return (
        <>
          {authorization.review.callbackHost ? (
            <SignInBand requester={authorization.review.callbackHost} />
          ) : null}
          <AuthorizationWithIdentity
            authorization={authorization}
            onApprove={setApproval}
            passportAuthorizationController={passportAuthorizationController}
          />
        </>
      );
  }
}

type ActiveAuthorization = Extract<
  PassportAuthorizationViewState,
  { status: "review" | "preparing" | "granting" | "completing" }
>;

/** `first-identity-setup` stays until the setup screen reports completion, not when the catalog fills. */
type AuthorizationIdentityView =
  | { view: "first-identity-setup" | "review" | "identity-selection" }
  | {
      view: "manage-identity" | "attach-to-provider" | "recovery-file" | "migrate-to-pubky-ring";
      publicKeyZ32: string;
    }
  | {
      view: "detach-from-provider";
      account: IdentityProviderAccount;
      identity: LocalIdentityMetadata;
    };

function AuthorizationWithIdentity({
  authorization,
  onApprove,
  passportAuthorizationController,
}: {
  authorization: ActiveAuthorization;
  onApprove: (approval: ApprovalRecord) => void;
  passportAuthorizationController: AuthorizationController;
}) {
  const identityCatalog = useIdentityCatalog();

  switch (identityCatalog.status) {
    case "loading":
      return <LoadingScreen className={AUTHORIZATION_LOADING_HEIGHT} label="Loading identities" />;
    case "unavailable":
      return (
        <PassportScreen className="gap-6">
          <DisplayHeading accent="unavailable." aria-label="Identities unavailable.">
            Identities
          </DisplayHeading>
          <LeadText>Passport could not read identities stored on this device.</LeadText>
          <PassportNavigation
            back={
              <BackButton
                onClick={() => {
                  void passportAuthorizationController.cancel();
                }}
              />
            }
          />
        </PassportScreen>
      );
    case "ready":
      return (
        <ReadyAuthorizationWithIdentity
          actions={identityCatalog.actions}
          authorization={authorization}
          catalog={identityCatalog.catalog}
          onApprove={onApprove}
          passportAuthorizationController={passportAuthorizationController}
        />
      );
  }
}

function ReadyAuthorizationWithIdentity({
  actions,
  authorization,
  catalog,
  onApprove,
  passportAuthorizationController,
}: {
  actions: IdentityCatalogActions;
  authorization: ActiveAuthorization;
  catalog: LocalIdentityCatalog;
  onApprove: (approval: ApprovalRecord) => void;
  passportAuthorizationController: AuthorizationController;
}) {
  const { IdentitySetup } = usePassportCollaborators();
  const Setup = IdentitySetup ?? IdentityEstablishmentFlow;
  const [navigation, setNavigation] = useState<AuthorizationIdentityView>(() => ({
    view: catalog.identities.length === 0 ? "first-identity-setup" : "review",
  }));
  // Consent belongs to the pending request, including while switching or managing identities.
  const [declinedEncryptionPaths, setDeclinedEncryptionPaths] = useState<readonly string[]>([]);
  const [detailsShown, setDetailsShown] = useState(false);
  const state = resolveAuthorizationIdentityView(navigation, catalog);

  if (state.view === "first-identity-setup") {
    return (
      <Setup
        onBack={() => {
          void passportAuthorizationController.cancel();
        }}
        onComplete={() => setNavigation({ view: "review" })}
      />
    );
  }

  if (state.view === "identity-selection") {
    return (
      <IdentitySelectionFlow
        catalog={catalog}
        forAuthorization
        onBack={() => setNavigation({ view: "review" })}
        onIdentitySelected={() => setNavigation({ view: "review" })}
        selectIdentity={actions.selectIdentity}
      />
    );
  }

  if (state.view === "manage-identity") {
    const identity = catalog.identities.find(
      (candidate) => candidate.publicIdentity.publicKeyZ32 === state.publicKeyZ32,
    );
    if (!identity) return null;
    const publicKeyZ32 = identity.publicIdentity.publicKeyZ32;
    return (
      <IdentityManagement
        identity={identity}
        listAuthorizedApps={() => actions.listAuthorizedApps(publicKeyZ32)}
        onAttachToProvider={() => setNavigation({ view: "attach-to-provider", publicKeyZ32 })}
        onBack={() =>
          setNavigation((current) =>
            current.view === "identity-selection" ? current : { view: "review" },
          )
        }
        onDetachFromProvider={(account) => {
          setNavigation({ view: "detach-from-provider", account, identity });
        }}
        onDownloadRecoveryFile={() => setNavigation({ view: "recovery-file", publicKeyZ32 })}
        onRemoveLocalIdentity={() => {
          const removed = actions.removeIdentity(publicKeyZ32);
          if (Result.isOk(removed)) setNavigation({ view: "identity-selection" });
          return removed;
        }}
        onMigrateToKeychain={() => setNavigation({ view: "migrate-to-pubky-ring", publicKeyZ32 })}
        republishHomeserver={() => actions.republishHomeserver(publicKeyZ32)}
        resolveHomeserver={actions.resolveHomeserver}
        revokeAuthorizedApp={(grantId) => actions.revokeAuthorizedApp(publicKeyZ32, grantId)}
      />
    );
  }

  if (state.view === "attach-to-provider") {
    const identity = catalog.identities.find(
      (candidate) => candidate.publicIdentity.publicKeyZ32 === state.publicKeyZ32,
    );
    if (!identity) return null;
    const back = () => setNavigation({ view: "manage-identity", publicKeyZ32: state.publicKeyZ32 });
    return <AttachProviderFlow identity={identity} onBack={back} onDone={back} />;
  }

  if (state.view === "recovery-file") {
    return (
      <RecoveryFileDownload
        createRecoveryFile={actions.createRecoveryFile}
        publicKeyZ32={state.publicKeyZ32}
        onBack={() => setNavigation({ view: "manage-identity", publicKeyZ32: state.publicKeyZ32 })}
      />
    );
  }

  if (state.view === "migrate-to-pubky-ring") {
    return (
      <MigrateToPubkyRing
        createMigration={() => actions.createMigration(state.publicKeyZ32)}
        navigationAction="back"
        onBack={() => setNavigation({ view: "manage-identity", publicKeyZ32: state.publicKeyZ32 })}
      />
    );
  }

  if (state.view === "detach-from-provider") {
    return (
      <DetachFromProviderFlow
        account={state.account}
        createRecoveryFile={actions.createRecoveryFile}
        createMigration={() => actions.createMigration(state.identity.publicIdentity.publicKeyZ32)}
        identity={state.identity}
        onBack={() =>
          setNavigation({
            view: "manage-identity",
            publicKeyZ32: state.identity.publicIdentity.publicKeyZ32,
          })
        }
        onDone={() => setNavigation({ view: "identity-selection" })}
      />
    );
  }

  // A request that names its pubky (`spk`) opens that identity when Passport holds it.
  const expectedSigner = authorization.review.expectedSigner;
  const activeIdentity =
    (expectedSigner &&
      catalog.identities.find(
        (identity) => identity.publicIdentity.publicKeyZ32 === expectedSigner,
      )) ||
    catalog.identities.find(
      (identity) => identity.publicIdentity.publicKeyZ32 === catalog.activePublicKeyZ32,
    );
  return (
    <AuthorizationReview
      details={{ shown: detailsShown, onChange: setDetailsShown }}
      encryptionConsent={{
        declinedPaths: declinedEncryptionPaths,
        onChange: setDeclinedEncryptionPaths,
      }}
      identity={activeIdentity}
      onAuthorize={(declinedEncryptionPaths) => {
        if (activeIdentity) {
          onApprove({
            capabilities: withDeclinedEncryption(
              authorization.review.capabilities,
              declinedEncryptionPaths,
            ),
            identity: activeIdentity,
          });
          if (declinedEncryptionPaths.length > 0) {
            void passportAuthorizationController.approve(
              activeIdentity.publicIdentity.publicKeyZ32,
              declinedEncryptionPaths,
            );
          } else {
            void passportAuthorizationController.approve(
              activeIdentity.publicIdentity.publicKeyZ32,
            );
          }
        }
      }}
      onCancel={() => {
        void passportAuthorizationController.cancel();
      }}
      onManage={() => {
        if (activeIdentity) {
          setNavigation({
            view: "manage-identity",
            publicKeyZ32: activeIdentity.publicIdentity.publicKeyZ32,
          });
        }
      }}
      onSwitch={() => setNavigation({ view: "identity-selection" })}
      phase={authorization.status}
      review={authorization.review}
    />
  );
}

function resolveAuthorizationIdentityView(
  navigation: AuthorizationIdentityView,
  catalog: LocalIdentityCatalog,
): AuthorizationIdentityView {
  // Detachment retains its pinned identity until its own completion screen is dismissed.
  if (navigation.view === "detach-from-provider") return navigation;
  if (catalog.identities.length === 0) return { view: "first-identity-setup" };
  if (
    "publicKeyZ32" in navigation &&
    !catalog.identities.some(
      (identity) => identity.publicIdentity.publicKeyZ32 === navigation.publicKeyZ32,
    )
  ) {
    return { view: "identity-selection" };
  }
  return navigation;
}

function AuthorizationTerminal({
  approval,
  outcome,
}: {
  approval?: ApprovalRecord | undefined;
  outcome: "approved" | "cancelled";
}) {
  const approved = outcome === "approved";
  return (
    <PassportScreen className="gap-6">
      <DisplayHeading
        accent={approved ? "complete." : "cancelled."}
        aria-label={approved ? "Authorization complete." : "Authorization cancelled."}
      >
        Authorization
      </DisplayHeading>
      <LeadText>
        {approved
          ? "You can return to the app or device where you started."
          : "No authorization was granted."}
      </LeadText>
      {approved && approval ? (
        <AuthorizationSummary capabilities={approval.capabilities} granted />
      ) : null}
      {approved ? (
        <div className="flex flex-col items-center gap-6">
          <Image
            alt=""
            aria-hidden="true"
            className="mx-auto size-50"
            height={200}
            src="/illustrations/checkmark.png"
            width={200}
          />
          {approval ? <AuthorizedPubkyChip identity={approval.identity} /> : null}
        </div>
      ) : null}
      {approved ? (
        <PassportNavigation
          confirm={
            <Button className="w-full" onClick={goHome} size="lg" type="button">
              <ArrowRightIcon />
              Continue
            </Button>
          }
        />
      ) : (
        <PassportNavigation back={<BackButton onClick={goHome} />} />
      )}
    </PassportScreen>
  );
}

/** Ring's pubky chip under the check: which pubky approved the request. */
function AuthorizedPubkyChip({ identity }: { identity: LocalIdentityMetadata }) {
  const profile = identityProfile(identity);
  const name = profile.name ?? "Your Pubky";
  const publicKey = shortPublicKey(identity.publicIdentity.publicKeyZ32);
  return (
    <p className="flex max-w-full items-center gap-2 rounded-full bg-card py-1 pl-1 pr-3 text-sm font-bold leading-5">
      <span className="sr-only">Authorized with </span>
      <Avatar
        className="size-6 text-[10px]"
        fallback={name}
        size="sm"
        src={profile.pictureUrl ?? undefined}
      />
      <span className="min-w-0 truncate">{name}</span>
      <span className="shrink-0 text-xs font-medium uppercase tracking-[0.1em] text-muted-foreground">
        {publicKey}
      </span>
    </p>
  );
}

function goHome() {
  window.location.replace("/");
}

export { AuthorizationFlow };
