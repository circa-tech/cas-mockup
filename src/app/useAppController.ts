import { useEffect, useMemo, useState } from "react";
import { views, type ViewId } from "../data/mockupData";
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
  // Summary, sector ET, snow and weather are public: visitors read them without a session.
  const canReadPublicData = auth.authReady && (offline.online || hasAuthenticatedApiSession);
  const dashboardNow = useMemo(() => new Date(), [auth.authUid]);

  const wells = useWellsController({
    authIdToken: auth.authIdToken,
    authRole: auth.authRole,
    authUid: auth.authUid,
    hasAuthenticatedApiSession,
    now: dashboardNow,
    signedIn,
  });
  const canViewWells = wells.wellsAccess === "allowed";
  const visibleActiveView =
    ((activeView === "forum" || activeView === "tutorials") && !canViewCommunity) ||
    (activeView === "wells" && wells.wellsAccess === "denied")
      ? "overview"
      : activeView;
  // Signed in but without wells: links to them are ignored. (Signed out: see below.)
  const ignoreWellLinks =
    auth.authReady && auth.isLoggedIn && wells.wellsAccess === "denied";
  useEffect(() => {
    // Back/forward or a pasted #pozo=ID link returns to the wells view.
    const openWellsFromUrl = () => {
      if (!readWellsRoute(window.location.hash)) return;
      if (!ignoreWellLinks) {
        setActiveView("wells");
        return;
      }
      const url = new URL(window.location.href);
      url.hash = "";
      window.history.replaceState(window.history.state, "", url);
    };
    window.addEventListener("popstate", openWellsFromUrl);
    window.addEventListener("hashchange", openWellsFromUrl);
    return () => {
      window.removeEventListener("popstate", openWellsFromUrl);
      window.removeEventListener("hashchange", openWellsFromUrl);
    };
  }, [ignoreWellLinks]);

  const dashboard = useDashboardData({
    authIdToken: auth.authIdToken,
    enabled: canReadPublicData,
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
          (view.id !== "wells" || canViewWells),
      ),
    [canManageUsers, canViewCommunity, canViewWells],
  );

  useEffect(() => {
    if (!auth.authReady) return;
    if (activeView === "wells" && !auth.isLoggedIn) {
      // A shared well link (#pozo=ID) asks to sign in and then opens the well.
      setAppScreen("login");
      return;
    }
    const cannotOpenAdmin = activeView === "admin" && !canManageUsers;
    const cannotOpenWells = activeView === "wells" && wells.wellsAccess === "denied";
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
    auth.authReady,
    auth.isLoggedIn,
    canManageUsers,
    canViewCommunity,
    wells.wellsAccess,
  ]);

  const finishLogin = () => {
    // Keep a shared well link (#pozo=ID) across the sign-in.
    setActiveView(readWellsRoute(window.location.hash) ? "wells" : "overview");
    setAppScreen("dashboard");
  };
  const leaveLogin = () => {
    if (activeView === "wells") setActiveView("overview");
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
    canViewWells,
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
    leaveLogin,
    setAppScreen,
    ...wells,
  };
}
