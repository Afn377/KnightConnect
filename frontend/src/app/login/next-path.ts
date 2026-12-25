/**
 * The page to return to after signing in, or null unless `next` is a path on this site.
 * Anyone can put anything in `?next=`, so it must not be able to lead to another site.
 */
export function safeNextPath(next: string | null): string | null {
  if (!next || !next.startsWith("/") || next.startsWith("//") || next.includes("\\")) return null;
  try {
    // Any origin works here: only a path leaves this function.
    const base = "https://knightconnect.invalid";
    const url = new URL(next, base);
    // "/.//other.site" is on this origin, but its path would be read as an address on its own.
    if (url.origin !== base || url.pathname.startsWith("//")) return null;
    if (url.pathname === "/login" || url.pathname.startsWith("/login/")) return null;
    return url.pathname + url.search + url.hash;
  } catch {
    return null;
  }
}
