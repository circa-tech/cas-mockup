import { lazy, Suspense } from "react";
import {
  Droplets,
  MessagesSquare,
  Gauge,
  LogIn,
  LogOut,
  ShieldCheck,
  Snowflake,
  Thermometer,
  CirclePlay,
  UserRound,
  Waves,
} from "lucide-react";
import { RemoteDataState } from "./components/RemoteDataState";
import { useAppController } from "./app/useAppController";
import { OfflineBanner, OfflineCopyControls, OfflineCopyUnavailable, UpdateBanner } from "./components/OfflineBanner";

const ForumView = lazy(() =>
  import("./features/forum/ForumView").then((module) => ({ default: module.ForumView })),
);
const AdminView = lazy(() =>
  import("./features/admin/AdminView").then((module) => ({ default: module.AdminView })),
);
const EtrView = lazy(() =>
  import("./features/etr/EtrView").then((module) => ({ default: module.EtrView })),
);
const LoginView = lazy(() =>
  import("./features/auth/LoginView").then((module) => ({ default: module.LoginView })),
);
const RegistrationView = lazy(() =>
  import("./features/auth/RegistrationView").then((module) => ({ default: module.RegistrationView })),
);
const MeteoView = lazy(() =>
  import("./features/meteo/MeteoView").then((module) => ({ default: module.MeteoView })),
);
const OverviewView = lazy(() =>
  import("./features/overview/OverviewView").then((module) => ({
    default: module.OverviewView,
  })),
);
const SnowView = lazy(() =>
  import("./features/snow/SnowView").then((module) => ({ default: module.SnowView })),
);
const WellsView = lazy(() =>
  import("./features/wells/WellsView").then((module) => ({ default: module.WellsView })),
);
const TutorialsView = lazy(() =>
  import("./features/tutorials/TutorialsView").then((module) => ({
    default: module.TutorialsView,
  })),
);

const navIconMap = {
  overview: Gauge,
  etr: Droplets,
  snow: Snowflake,
  wells: Waves,
  meteo: Thermometer,
  admin: ShieldCheck,
  tutorials: CirclePlay,
  forum: MessagesSquare,
} as const;

export default function App() {
  const app = useAppController();
  const registrationToken = new URLSearchParams(window.location.hash.slice(1)).get("registro");
  if (!app.authReady) return <RemoteDataState className="route-loading-state" title="Restaurando sesión" message="Iniciando la plataforma." />;
  if (registrationToken) {
    const clearRegistrationUrl = () => {
      const url = new URL(window.location.href);
      url.hash = "";
      window.history.replaceState(window.history.state, "", url);
    };
    return (
      <Suspense fallback={<RemoteDataState title="Cargando registro" />}>
        <RegistrationView token={registrationToken}
          onComplete={async (email, password) => {
            await app.handleEmailPasswordLogin(email, password);
            clearRegistrationUrl();
          }}
          onLogin={() => {
            clearRegistrationUrl();
            app.setAppScreen("login");
          }}
        />
      </Suspense>
    );
  }
  if (app.offlineCopyLoading) return <RemoteDataState className="route-loading-state" title="Comprobando la copia guardada" />;
  if (app.offlineAccessUnavailable) return <OfflineCopyUnavailable />;

  if (app.appScreen === "login") {
    return (
      <Suspense
        fallback={
          <RemoteDataState
            className="route-loading-state"
            message="Preparando formulario de acceso."
            title="Cargando acceso"
          />
        }
      >
        <LoginView
          onBack={app.leaveLogin}
          onGoogleLogin={app.handleGoogleLogin}
          onEmailPasswordLogin={app.handleEmailPasswordLogin}
        />
      </Suspense>
    );
  }

  return (
    <div className="page-shell">
      <header className="site-header">
        <div className="site-brand">
          <div className="site-brand-icon" aria-hidden="true">
            <Droplets size={16} />
          </div>
          <div>
            <h1>Agua con Dato</h1>
            <p>
              {app.canViewWells ? "Nieve, cultivos, pozos y clima" : "Nieve, cultivos y clima"} del Valle de Copiapó
            </p>
          </div>
        </div>

        <div className="site-header-actions">
          <nav className="top-nav" aria-label="Views">
            {app.availableViews.map((view) => {
              const Icon = navIconMap[view.id];
              return (
                <button
                  key={view.id}
                  type="button"
                  className={view.id === app.activeView ? "is-active" : ""}
                  onClick={() => app.handleOpenView(view.id)}
                >
                  <Icon className="nav-icon" size={14} />
                  {view.label}
                </button>
              );
            })}
          </nav>

          <div className="auth-controls">
            {app.isLoggedIn ? (
              <>
                {app.authUid ? (
                  <details className="auth-user-menu">
                    <summary className="auth-user-chip">
                      <UserRound size={13} />
                      {app.authUserName}
                      {app.authRole === "general_admin" && <span className="auth-role-dot">Admin</span>}
                    </summary>
                    <div className="auth-user-menu-panel">
                      <button
                        type="button"
                        className="auth-action-btn"
                        onClick={() => app.setOfflineMenuOpen(!app.offlineMenuOpen)}
                        aria-expanded={app.offlineMenuOpen}
                        aria-controls="offline-copy-controls"
                      >
                        Datos sin conexión
                      </button>
                      {app.offlineMenuOpen && <OfflineCopyControls />}
                    </div>
                  </details>
                ) : null}
                <button type="button" className="auth-action-btn" onClick={app.handleLogout}>
                  <LogOut size={13} />
                  Cerrar sesión
                </button>
              </>
            ) : (
              <button
                type="button"
                className="auth-action-btn auth-login-btn"
                onClick={app.handleOpenLogin}
              >
                <LogIn size={13} />
                Iniciar sesión
              </button>
            )}
          </div>
        </div>
      </header>

      <main className="content-shell">
        <UpdateBanner />
        <OfflineBanner />
        <Suspense
          fallback={
            <RemoteDataState
              className="route-loading-state"
              message="Descargando los recursos de esta sección."
              title="Cargando módulo"
            />
          }
        >
          {app.activeView === "overview" && (
            <OverviewView
              canViewWells={app.canViewWells}
              cards={app.overviewCards}
              etrErrorMessage={app.etrErrorMessage}
              etrStatus={app.etrStatus}
              etrSeries={app.etrOverviewSeries}
              meteoErrorMessage={app.meteoErrorMessage}
              meteoStatus={app.meteoStatus}
              onOpenView={app.handleOpenView}
              snowErrorMessage={app.snowErrorMessage}
              snowStatus={app.snowStatus}
              snowSeries={app.snowOverviewSeriesForSummary}
              stations={app.stations}
              wellsErrorMessage={app.wellsErrorMessage}
              wellsStatus={app.wellsStatus}
              wells={app.wells}
            />
          )}
          {app.activeView === "etr" && (
            <EtrView
              authIdToken={app.authIdToken}
              canDownloadImages={app.canDownloadEt}
              canViewKcLai={app.authRole === "general_admin"}
              isLoggedIn={app.hasAuthenticatedApiSession}
              onLogin={app.handleOpenLogin}
            />
          )}
          {app.activeView === "snow" && (
            <SnowView
              authIdToken={app.authIdToken}
              isLoggedIn={app.hasAuthenticatedApiSession}
            />
          )}
          {app.activeView === "wells" && (
            <WellsView
              authIdToken={app.authIdToken}
              authUid={app.authUid}
              canAddMeasurements={!app.readOnly && app.wellsCapabilities.canAddMeasurements}
              canCreateWells={!app.readOnly && app.wellsCapabilities.canCreateWells}
              canDeleteWells={!app.readOnly && app.wellsCapabilities.canDeleteWells}
              canManageWells={!app.readOnly && app.wellsCapabilities.canManageWells}
              canManageCas={!app.readOnly && app.wellsCapabilities.canManageCas}
              isLoggedIn={app.hasAuthenticatedApiSession}
              now={app.dashboardNow}
              onWellRegistryChange={app.handleWellRegistryChange}
              onWellRegistryDelete={app.handleWellRegistryDelete}
              onWellRegistrySubmit={app.handleWellRegistrySubmit}
              onWellRegistryUpdate={app.handleWellRegistryUpdate}
              onWellMeasurementChange={app.handleWellMeasurementChange}
              onWellMeasurementValidationClear={app.clearWellMeasurementValidation}
              wellMeasurementValidationReport={app.wellMeasurementValidationReport}
              wellMeasurementOverwrite={app.wellMeasurementOverwrite}
              onWellMeasurementOverwriteConfirm={app.confirmWellMeasurementOverwrite}
              onWellMeasurementExcelUpload={app.handleWellMeasurementExcelUpload}
              onWellMeasurementSubmit={app.handleWellMeasurementSubmit}
              onSelectWell={app.setSelectedWellId}
              selectedWellId={app.selectedWellId}
              status={app.wellsStatus}
              errorMessage={app.wellsErrorMessage}
              wellMeasurementExcelMessage={app.wellMeasurementExcelMessage}
              wellMeasurementExcelStatus={app.wellMeasurementExcelStatus}
              wellMeasurementForm={app.wellMeasurementForm}
              wellMeasurementMessage={app.wellMeasurementMessage}
              wellMeasurementStatus={app.wellMeasurementStatus}
              wellCreationConnectionMessage={app.wellCreationConnectionMessage}
              wellRegistryEntries={app.wellRegistryEntries}
              wellRegistryForm={app.wellRegistryForm}
              wellRegistryMessage={app.wellRegistryMessage}
              wellRegistryStatus={app.wellRegistryStatus}
              wells={app.wells}
            />
          )}
          {app.activeView === "meteo" && (
            <MeteoView
              isLoggedIn={app.hasAuthenticatedApiSession}
              now={app.dashboardNow}
              onSelectStation={app.setSelectedStationId}
              onRetry={app.retryMeteo}
              selectedStationId={app.selectedStationId}
              stations={app.stations}
              status={app.meteoStatus}
            />
          )}
          {app.activeView === "admin" && app.canManageUsers && (
            <AdminView authIdToken={app.authIdToken} currentUserUid={app.authUid} authRole={app.authRole} />
          )}
          {app.activeView === "forum" && <ForumView authIdToken={app.authIdToken} authUid={app.authUid} onLogin={app.handleOpenLogin} />}
          {app.activeView === "tutorials" && <TutorialsView />}
        </Suspense>
      </main>
    </div>
  );
}
