/**
 * Evaluate whether a browser mutation request comes from the configured app origin.
 * @param {{fetchSite: string | null, origin: string | null, appUrl: string | undefined}} input
 * @returns {403 | 503 | null}
 */
export function originPolicy(input) {
  if (input.fetchSite === "cross-site") return 403;
  if (!input.appUrl) return 503;
  if (!input.origin) return 403;

  try {
    const expected = new URL(input.appUrl).origin;
    const received = new URL(input.origin).origin;
    return received === expected ? null : 403;
  } catch {
    return 403;
  }
}
