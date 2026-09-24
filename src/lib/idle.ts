/** Idle-timeout policy, kept free of React so it can be unit tested. */

/** Sign out after this long with no interaction. */
export const IDLE_LIMIT_MS = 12 * 60 * 1000;
/** Warn this long before it happens, so nothing is lost mid-typing. */
export const WARN_BEFORE_MS = 60 * 1000;
/** How often the timer re-checks. */
export const CHECK_EVERY_MS = 5_000;
/** Shared across tabs: using the app in one tab keeps the others alive. */
export const IDLE_STORAGE_KEY = "mydebts:last-activity";

export type IdleAction = "none" | "warn" | "sign-out";

/** What should happen after being idle for `idleFor` ms. */
export function idleState(
  idleFor: number,
  limit: number = IDLE_LIMIT_MS,
  warnBefore: number = WARN_BEFORE_MS,
): { action: IdleAction; secondsLeft: number | null } {
  if (idleFor >= limit) return { action: "sign-out", secondsLeft: 0 };
  if (idleFor >= limit - warnBefore) {
    return { action: "warn", secondsLeft: Math.max(1, Math.ceil((limit - idleFor) / 1000)) };
  }
  return { action: "none", secondsLeft: null };
}
