import "server-only";

/**
 * Ideas is a test version: `IDEAS_USER_IDS` lists the user ids that get it
 * (comma-separated); `*` means everyone (for `.env.e2e` only). Unset or empty
 * means nobody. Read on each call so tests can stub it.
 */
export function ideasEnabledFor(userId: string): boolean {
  const raw = process.env.IDEAS_USER_IDS;
  if (!raw) return false;
  const ids = raw
    .split(",")
    .map((id) => id.trim())
    .filter(Boolean);
  return ids.includes("*") || ids.includes(userId);
}
