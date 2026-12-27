/**
 * Wells screens live in the URL hash so the browser back button and shared
 * links work: `#pozos` (selection), `#pozo=ID` (well record),
 * `#pozos=medicion[&pozo=ID]` and `#pozos=administrar[&pozo=ID]`.
 */
export type WellsRoute =
  | { screen: "list" }
  | { screen: "detail"; wellId: string }
  | { screen: "measurement"; wellId: string | null }
  | { screen: "admin"; wellId: string | null };

const sectionScreens = {
  medicion: "measurement",
  administrar: "admin",
} as const;

/** Returns null when the hash does not belong to the wells view. */
export function readWellsRoute(hash: string): WellsRoute | null {
  const params = new URLSearchParams(hash.replace(/^#/, ""));
  const wellId = params.get("pozo")?.trim() || null;
  const section = params.get("pozos");
  if (section !== null && section in sectionScreens) {
    return { screen: sectionScreens[section as keyof typeof sectionScreens], wellId };
  }
  if (wellId) return { screen: "detail", wellId };
  if (section !== null) return { screen: "list" };
  return null;
}

export function wellsRouteHash(route: WellsRoute): string {
  const params = new URLSearchParams();
  if (route.screen === "measurement") params.set("pozos", "medicion");
  if (route.screen === "admin") params.set("pozos", "administrar");
  if (route.screen !== "list" && route.wellId) params.set("pozo", route.wellId);
  return route.screen === "list" ? "#pozos" : `#${params.toString()}`;
}

/** Where "← volver" leads when there is no in-app history entry to return to. */
export function parentWellsRoute(route: WellsRoute): WellsRoute {
  if ((route.screen === "measurement" || route.screen === "admin") && route.wellId) {
    return { screen: "detail", wellId: route.wellId };
  }
  return { screen: "list" };
}
