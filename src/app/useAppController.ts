import { useEffect, useMemo, useState } from "react";
import { mockNowIso, views, type ViewId } from "../data/mockupData";
import { useWellsController } from "../features/wells/useWellsController";
import { useAuthSession } from "./useAuthSession";
import { useDashboardData } from "./useDashboardData";
import { useOfflineState } from "../offline/state";
import { useOfflineCopy } from "../offline/prepare";
import { isFirebaseConfigured } from "../services/firebaseAuth";
import { readWellsRoute } from "../features/wells/wellsNavigation";

export function useAppController() {
  const [activeView, setActiveView] = useState<ViewId>(() => {
    if (readWellsRoute(window.location.hash)) return "wells";
    const view = new URLSearchParams(window.location.search).get("view");
    return view === "forum" || view === "snow" ? view : "overview";
  });
  useEffect(() => {
    const url = new URL(window.location.href);
    if (activeView === "forum" || activeView === "snow") url.searchParams.set("view", activeView);
    else url.searchParams.delete("view");
    if (activeView === "snow") url.searchParams.delete("tab");
    // Well screens live in the hash (#pozo=ID); other views drop it.
    if (activeView !== "wells" && readWellsRoute(url.hash)) url.hash = "";
    window.history.replaceState(window.history.state, "", url);
  }, [activeView]);
  useEffect(() => {
    // Back/forward or a pasted #pozo=ID link returns to the wells view.
    const openWellsFromUrl = () => {
      if (readWellsRoute(window.location.hash)) setActiveView("wells");
    };
    window.addEventListener("popstate", openWellsFromUrl);
    window.addEventListener("hashchange", openWellsFromUrl);
    return () => {
      window.removeEventListener("popstate", openWellsFromUrl);
      window.removeEventListener("hashchange", openWellsFromUrl);
    };
  }, []);
  const [appScreen, setAppScreen] = useState<"dashboard" | "login">("dashboard");
  const auth = useAuthSession();
  const offline = useOfflineState();
  const [offlineMenuOpen, setOfflineMenuOpen] = useState(false);
  const readOnly = !offline.online || !auth.authIdToken;
  const canManageUsers = auth.authPermissions.includes("users:manage") && !readOnly;
  const canDownloadEt = auth.authPermissions.includes("et:download");
  const signedIn = auth.authReady && auth.isLoggedIn && Boolean(auth.authUid);
  useOfflineCopy(signedIn, offlineMenuOpen);
  const hasAuthenticatedApiSession = signedIn && (offline.online
    ? Boolean(auth.authIdToken)
    : Boolean(offline.lastSync));
  const canViewCommunity =
    hasAuthenticatedApiSession &&
    ["cas_user", "technical_admin", "general_admin"].includes(auth.authRole);
  const visibleActiveView =
    (activeView === "forum" || activeView === "tutorials") && !canViewCommunity
      ? "overview"
      : activeView;
  const dashboardNow = useMemo(() => {
    const timestamp = auth.authUid ? Date.now() : new Date(mockNowIso).getTime();
    return new Date(timestamp);
  }, [auth.authUid]);

  const wells = useWellsController({
    authIdToken: auth.authIdToken,
    authUid: auth.authUid,
    hasAuthenticatedApiSession,
    now: dashboardNow,
  });
  const dashboard = useDashboardData({
    authIdToken: auth.authIdToken,
    hasAuthenticatedApiSession,
    now: dashboardNow,
    wells: wells.wells,
  });

  const availableViews = useMemo(
    () =>
      views.filter(
        (view) =>
          (view.id !== "admin" || canManageUsers) &&
          ((view.id !== "forum" && view.id !== "tutorials") ||
            canViewCommunity) &&
          (view.id !== "wells" ||
            !hasAuthenticatedApiSession ||
            auth.authRole !== "public_user"),
      ),
    [auth.authRole, canManageUsers, canViewCommunity, hasAuthenticatedApiSession],
  );

  useEffect(() => {
    const cannotOpenAdmin = activeView === "admin" && !canManageUsers;
    const cannotOpenWells =
      activeView === "wells" &&
      hasAuthenticatedApiSession &&
      auth.authRole === "public_user";
    const cannotOpenCommunity =
      (activeView === "forum" || activeView === "tutorials") &&
      !canViewCommunity &&
      (!auth.isLoggedIn || Boolean(auth.authIdToken));
    if (cannotOpenAdmin || cannotOpenWells || cannotOpenCommunity) {
      setActiveView("overview");
    }
  }, [
    activeView,
    auth.authIdToken,
    auth.authRole,
    auth.isLoggedIn,
    canManageUsers,
    canViewCommunity,
    hasAuthenticatedApiSession,
  ]);

  const finishLogin = () => {
    // Keep a shared well link (#pozo=ID) across the sign-in.
    setActiveView(readWellsRoute(window.location.hash) ? "wells" : "overview");
    setAppScreen("dashboard");
  };
  const handleGoogleLogin = async () => {
    await auth.loginWithGoogle();
    finishLogin();
  };
  const handleEmailPasswordLogin = async (email: string, password: string) => {
    await auth.loginWithEmailPassword(email, password);
    finishLogin();
  };
  const handleLogout = async () => {
    await auth.logout();
    setOfflineMenuOpen(false);
    setActiveView("overview");
    setAppScreen("dashboard");
  };

  return {
    activeView: visibleActiveView,
    authReady: auth.authReady,
    readOnly,
    offlineAccessUnavailable: isFirebaseConfigured && !offline.online && (!signedIn || offline.copyChecked && !offline.lastSync),
    offlineCopyLoading: isFirebaseConfigured && !offline.online && signedIn && !offline.copyChecked,
    offlineMenuOpen,
    setOfflineMenuOpen,
    appScreen,
    authIdToken: auth.authIdToken,
    authRole: auth.authRole,
    authUid: auth.authUid,
    authUserName: auth.authUserName,
    availableViews,
    canDownloadEt,
    canManageUsers,
    dashboardNow,
    ...dashboard,
    handleEmailPasswordLogin,
    handleGoogleLogin,
    handleLogout,
    handleOpenLogin: () => setAppScreen("login"),
    handleOpenView: (view: ViewId) => {
      // "Pozos" in the menu always leads back to the well selection.
      if (view === "wells" && activeView === "wells" && window.location.hash !== "#pozos") {
        const url = new URL(window.location.href);
        url.hash = "#pozos";
        const depth = Number(window.history.state?.wellsDepth ?? 0);
        window.history.pushState({ ...window.history.state, wellsDepth: depth + 1 }, "", url);
        window.dispatchEvent(new PopStateEvent("popstate", { state: window.history.state }));
      }
      setActiveView(view);
    },
    hasAuthenticatedApiSession,
    isLoggedIn: auth.isLoggedIn,
    setAppScreen,
    ...wells,
  };
}
