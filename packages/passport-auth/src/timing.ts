// Internal timing; not part of the public exports (package.json "exports").
/** How often a closed popup is checked for. Two checks in a row confirm it. */
export const POPUP_CHECK_INTERVAL_MS = 500;
export const POPUP_CLOSED_CONFIRMATIONS = 2;
/** Pause between relay polls. */
export const POLL_INTERVAL_MS = 250;
/**
 * After `success` the popup closes and the Session should follow within seconds. A forged or lost
 * `success` must not keep the attempt pending until the deadline.
 */
export const SUCCESS_GRACE_MS = 30_000;
/** Network or relay errors in a row that a poll retries (with backoff) before ending as `failed`. */
export const MAX_POLL_RETRIES = 3;
