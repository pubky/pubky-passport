import { Fragment, type ReactNode } from "react";

import type { ConsentCapability } from "@/client/logic/authorization/request/capabilityConsent";
import { cn } from "@/client/ui/shared/mergeClassNames";

type SummaryAccess = "read" | "edit" | "read and edit" | "encrypt and decrypt";

type AuthorizationSummaryModel =
  | { kind: "identity" }
  | {
      kind: "data";
      access: SummaryAccess;
      data: { kind: "all" } | { kind: "scopes"; names: readonly string[] };
      /** Some capability shares an encryption key next to storage access. */
      encrypted: boolean;
      /** Some capability reads or writes under `/priv/`, which merges into the app's name. */
      private: boolean;
    };

/**
 * One plain sentence for what approval gives, as in Pubky Ring: the data by app namespace
 * (`/pub/<app>/…`, `/priv/<app>/…`) or by the path itself, every one named, and "including
 * private and encrypted data" for storage under `/priv/` and any encryption key. The verb covers every storage action any
 * capability asks for (it may overstate, never understate). Pass the capabilities as they
 * will be approved, after declined encryption keys are removed.
 */
function summarizeAuthorization(
  capabilities: readonly ConsentCapability[],
): AuthorizationSummaryModel {
  const active = capabilities.filter(
    (capability) => capability.read || capability.write || capability.encrypt,
  );
  if (active.length === 0) return { kind: "identity" };

  const hasStorage = active.some((capability) => capability.read || capability.write);
  const encrypted = active.some((capability) => capability.encrypt);
  // A shared key decrypts what the app can fetch, so next to storage access it counts as read.
  const canRead = active.some((capability) => capability.read || capability.encrypt);
  const canWrite = active.some((capability) => capability.write);
  const access: SummaryAccess = !hasStorage
    ? "encrypt and decrypt"
    : canRead && canWrite
      ? "read and edit"
      : canRead
        ? "read"
        : "edit";
  const names = [...new Set(active.map(({ path }) => dataScopeName(path)))];
  const all = names.includes("/");

  return {
    kind: "data",
    access,
    data: all ? { kind: "all" } : { kind: "scopes", names },
    encrypted: encrypted && hasStorage,
    private:
      !all &&
      active.some(
        (capability) =>
          capability.path.startsWith("/priv/") && (capability.read || capability.write),
      ),
  };
}

/** An app namespace is one plain name, like `pubky.app`; anything else shows as its path. */
const APP_NAMESPACE = /^\/(?:pub|priv)\/([\p{L}\p{N}._~-]+)\//u;

/** The app namespace of `/pub/<app>/…` or `/priv/<app>/…`; any other path stays whole. */
function dataScopeName(path: string): string {
  return APP_NAMESPACE.exec(path)?.[1] ?? path;
}

function AuthorizationSummary({
  capabilities,
  className,
  granted = false,
}: {
  capabilities: readonly ConsentCapability[];
  className?: string;
  /** Past tense for the screen after approval. */
  granted?: boolean;
}) {
  const summary = summarizeAuthorization(capabilities);
  return (
    <p
      className={cn(
        "overflow-hidden break-words text-base font-normal leading-6 text-foreground",
        className,
      )}
      data-testid="authorization-summary"
    >
      {summary.kind === "identity" ? (
        granted ? (
          "You gave the service permission to verify your pubky identity."
        ) : (
          "A service wants to verify your pubky identity."
        )
      ) : (
        <>
          {granted
            ? "You gave the service permission to "
            : "A service is requesting permission to "}
          {summary.access} <SummaryData data={summary.data} />
          {summary.private || summary.encrypted ? (
            <>
              , including {summary.private ? <strong className="font-bold">private</strong> : null}
              {summary.private && summary.encrypted ? " and " : null}
              {summary.encrypted ? <strong className="font-bold">encrypted</strong> : null} data
            </>
          ) : null}
          .
        </>
      )}
    </p>
  );
}

function SummaryData({
  data,
}: {
  data: Extract<AuthorizationSummaryModel, { kind: "data" }>["data"];
}) {
  if (data.kind === "all") return <>all your data</>;
  return <>your {joinList(data.names.map((name) => <ScopeName key={name} name={name} />))} data</>;
}

function ScopeName({ name }: { name: string }) {
  return (
    <strong className="font-bold">
      <bdi dir="ltr">{name}</bdi>
    </strong>
  );
}

/** "a", "a and b", "a, b and c". */
function joinList(items: readonly ReactNode[]): ReactNode {
  return items.map((item, index) => (
    <Fragment key={index}>
      {index === 0 ? null : index === items.length - 1 ? " and " : ", "}
      {item}
    </Fragment>
  ));
}

export { AuthorizationSummary, summarizeAuthorization };
export type { AuthorizationSummaryModel };
