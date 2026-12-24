/**
 * Client half of the plan gate.
 *
 * The server side (checkProAccess in lib/subscription-check.ts) decides and
 * refuses; this decides what a Free-plan user SEES: the upgrade dialog with
 * the two plans side by side, not a red toast. A red toast reads as "something
 * broke, try again", and trying again will never clear this.
 *
 * Built like lib/profile-gate.ts, for the same reason: it has to be raisable
 * from many unrelated click and fetch handlers, and one window event is far
 * less churn than threading a callback down to each of them.
 *
 * No server-only imports: client components load this file.
 */

/** Window event the upgrade dialog (components/UpgradeDialog.tsx) listens for. */
export const PRO_REQUIRED_EVENT = "kruti:pro-required";

/**
 * Opens the upgrade dialog. `what` names the feature the user reached for,
 * e.g. openUpgradeDialog("Image generation") - the dialog says so in its first
 * line. Call it straight from a click on a paid control when the screen already
 * knows the account is on Free; no request needs to be made first.
 */
export function openUpgradeDialog(what?: string): void {
  if (typeof window === "undefined") return;
  window.dispatchEvent(new CustomEvent(PRO_REQUIRED_EVENT, { detail: { what: what ?? null } }));
}

/**
 * Opens the upgrade dialog if `payload` is a paid-feature refusal from the
 * server (a 403 JSON body or an NDJSON error event carrying
 * `proRequired: true`), and reports whether it did. Run an error payload
 * through this before showing anything red, next to raiseProfileGate().
 */
export function raiseProGate(payload: unknown, what?: string): boolean {
  if (typeof window === "undefined") return false;
  const p = payload as { proRequired?: boolean; code?: string } | null | undefined;
  if (!p || (p.proRequired !== true && p.code !== "PRO_REQUIRED")) return false;
  openUpgradeDialog(what);
  return true;
}
