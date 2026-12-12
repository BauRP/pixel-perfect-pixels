/** Only leave the Safe as a whole; opening another private folder must not
 * lock an already authorized session. Paths contain no secrets in logs. */
export function isSafeRoute(pathname: string): boolean {
  return pathname === "/safe" || pathname.startsWith("/safe/");
}

export function shouldLockSafeOnNavigation(previous: string, next: string): boolean {
  return isSafeRoute(previous) && !isSafeRoute(next);
}
