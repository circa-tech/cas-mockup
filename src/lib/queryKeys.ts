import { authQueryScope } from "./queryClient";

const scope = (idToken: string | null) =>
  authQueryScope(idToken);

export const queryKeys = {
  forum: {
    root: (token: string | null) => ["forum", scope(token)] as const,
    threads: (token: string | null, page: number) => ["forum", scope(token), "threads", page] as const,
    thread: (token: string | null, id: string | null) => ["forum", scope(token), "thread", id] as const,
    posts: (token: string | null, id: string | null, page: number) => ["forum", scope(token), "posts", id, page] as const,
  },
  admin: {
    roles: (token: string | null) => ["admin", scope(token), "roles"] as const,
    users: (token: string | null) => ["admin", scope(token), "users"] as const,
    dailyActivity: (token: string | null) => ["admin", scope(token), "daily-activity"] as const,
  },
  etr: {
    root: (token: string | null) => ["et-lat", scope(token)] as const,
    resource: (
      token: string | null,
      path: string,
      params: Record<string, unknown> = {},
    ) => ["et-lat", scope(token), path, params] as const,
  },
  meteo: {
    snapshot: (token: string | null) =>
      ["weather-stations", scope(token), "snapshot"] as const,
  },
  snow: {
    basins: (token: string | null) =>
      ["modis-snow", scope(token), "basins-geojson"] as const,
    coverage: (token: string | null) =>
      ["modis-snow", scope(token), "coverage-series"] as const,
    image: (token: string | null) =>
      ["modis-snow", scope(token), "latest-image"] as const,
  },
  wells: {
    casMemberships: (token: string | null, casId: string) =>
      ["wells", scope(token), "cas-memberships", casId] as const,
    casOrganizations: (token: string | null) =>
      ["wells", scope(token), "cas"] as const,
    myCasOrganizations: (token: string | null) =>
      ["wells", scope(token), "cas-mine"] as const,
    casUsers: (token: string | null) =>
      ["wells", scope(token), "cas-users"] as const,
    capabilities: (token: string | null) =>
      ["wells", scope(token), "admin-status"] as const,
    measurements: (token: string | null) =>
      ["wells", scope(token), "measurements"] as const,
    history: (
      token: string | null,
      wellId: string,
      range: { start_date?: string; end_date: string },
      resolution: string,
    ) => ["wells", scope(token), "history", wellId, range, resolution] as const,
    registry: (token: string | null, mine: boolean) =>
      ["wells", scope(token), mine ? "registry-mine" : "registry"] as const,
    measurementRecorders: (token: string | null) =>
      ["wells", scope(token), "measurement-recorders"] as const,
    photos: (token: string | null, wellId: string) =>
      ["wells", scope(token), "photos", wellId] as const,
    writable: (token: string | null) =>
      ["wells", scope(token), "writable"] as const,
    writers: (token: string | null, wellId: string) =>
      ["wells", scope(token), "writers", wellId] as const,
    writerCandidates: (token: string | null, wellId: string) =>
      ["wells", scope(token), "writer-candidates", wellId] as const,
  },
};
