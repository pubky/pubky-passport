/** A capability as shown on the review: one path with its requested actions. */
export type ConsentCapability = Readonly<{
  path: string;
  read: boolean;
  write: boolean;
  encrypt: boolean;
}>;

/** A directory key can derive every descendant's key; a file key covers only that file. */
export function scopeCoversPath(scope: string, path: string): boolean {
  return scope === path || (scope.endsWith("/") && path.startsWith(scope));
}

/**
 * The capabilities as they will be approved: an encryption key is dropped when the user
 * declined its path or any path inside it, because the folder key could derive that one.
 * Storage access (read/write) never changes.
 */
export function withDeclinedEncryption<T extends ConsentCapability>(
  capabilities: readonly T[],
  declinedEncryptionPaths: readonly string[],
): T[] {
  return capabilities.map((capability) =>
    capability.encrypt &&
    declinedEncryptionPaths.some((path) => scopeCoversPath(capability.path, path))
      ? { ...capability, encrypt: false }
      : capability,
  );
}
