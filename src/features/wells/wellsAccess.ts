export type WellsAccess = "loading" | "allowed" | "denied";

/**
 * Who gets the wells view. The API decides (`canViewWells`): it is false for a user
 * without wells. While the answer is unknown nothing about wells is offered; if it
 * fails, the view stays available so it can show the error (the API still filters).
 */
export function resolveWellsAccess({
  signedIn,
  hasSession,
  role,
  canViewWells,
  failed,
}: {
  signedIn: boolean;
  hasSession: boolean;
  role: string;
  /** undefined until the API (or the offline copy) answers. */
  canViewWells: boolean | undefined;
  failed: boolean;
}): WellsAccess {
  if (!signedIn || role === "public_user") return "denied";
  if (!hasSession) return "loading";
  if (canViewWells !== undefined) return canViewWells ? "allowed" : "denied";
  return failed ? "allowed" : "loading";
}
