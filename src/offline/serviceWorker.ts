import { registerSW } from "virtual:pwa-register";
import { getOfflineState, updateOfflineState } from "./state";
import { createUpdatePolicy, UPDATE_CHECK_INTERVAL_MS } from "./updatePolicy";

let activateUpdate: ((reloadPage?: boolean) => Promise<void>) | undefined;
let reloadWhenActive = false;
export const updateOfflineShell = () => {
  // The plugin reloads only for updates it found at registration. An update found
  // later (periodic check, returning to the tab) activates without reloading, so the
  // page would keep running the old version: reload once the new worker takes over.
  reloadWhenActive = true;
  return activateUpdate?.(true);
};

export function registerOfflineShell() {
  if (!import.meta.env.PROD || !("serviceWorker" in navigator)) return;
  const controlled = () => updateOfflineState({ shellReady: Boolean(navigator.serviceWorker.controller) && !getOfflineState().shellUpdateAvailable });
  const policy = createUpdatePolicy({
    // registerSW returns activateUpdate after registering; wait a tick if it is not set yet.
    apply: () => setTimeout(() => void updateOfflineShell(), 0),
    announce: () => updateOfflineState({ shellReady: false, shellUpdateAvailable: true }),
  });
  const markInteracted = () => policy.markInteracted();
  window.addEventListener("pointerdown", markInteracted, { capture: true, once: true });
  window.addEventListener("keydown", markInteracted, { capture: true, once: true });
  navigator.serviceWorker.addEventListener("controllerchange", () => {
    controlled();
    if (reloadWhenActive) {
      reloadWhenActive = false;
      window.location.reload();
    }
  });
  activateUpdate = registerSW({
    immediate: true,
    onOfflineReady: controlled,
    onRegisteredSW: (_url, registration) => {
      controlled();
      if (registration) watchForUpdates(registration, policy.shouldCheck);
    },
    onNeedRefresh: () => policy.onUpdateFound(),
    onRegisterError: () => updateOfflineState({ shellReady: false }),
  });
}

/** The browser only looks for a new version on navigation; long-lived tabs ask periodically too. */
function watchForUpdates(registration: ServiceWorkerRegistration, shouldCheck: (force?: boolean) => boolean) {
  const check = (force = false) => {
    if (navigator.onLine && shouldCheck(force)) void registration.update().catch(() => undefined);
  };
  setInterval(() => check(true), UPDATE_CHECK_INTERVAL_MS);
  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "visible") check();
  });
}
