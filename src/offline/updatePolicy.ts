/** How often an open tab asks the server for a new app version. */
export const UPDATE_CHECK_INTERVAL_MS = 30 * 60 * 1000;
/** Returning to the tab checks again, but not more often than this. */
export const UPDATE_CHECK_MIN_GAP_MS = 5 * 60 * 1000;

type UpdatePolicyOptions = {
  /** Reloads the page on the new version. */
  apply: () => void;
  /** Shows that a new version is waiting. */
  announce: () => void;
  now?: () => number;
};

/**
 * Decides what to do when a new app version is found.
 *
 * Before the user clicks or types, reloading loses nothing, so a fresh visit
 * always opens the latest version. Once the user is working (for example,
 * filling in a workbook upload), the app never reloads on its own: it announces
 * the update and lets the user choose when.
 */
export function createUpdatePolicy({ apply, announce, now = Date.now }: UpdatePolicyOptions) {
  let interacted = false;
  let lastCheck = Number.NEGATIVE_INFINITY;
  return {
    markInteracted() {
      interacted = true;
    },
    onUpdateFound() {
      if (interacted) announce();
      else apply();
    },
    /** True when a check is due; records it as done. */
    shouldCheck(force = false) {
      const time = now();
      if (!force && time - lastCheck < UPDATE_CHECK_MIN_GAP_MS) return false;
      lastCheck = time;
      return true;
    },
  };
}
