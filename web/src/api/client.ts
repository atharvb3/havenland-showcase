import type { EditContext, SiteAction } from "../ai/siteEdit";
import type { Structures } from "../store/structures";
import type {
  AccountSettings,
  AccountUser,
  BuilderProfile,
  Constraints,
  Intake,
  LandSales,
  ParcelSearch,
  SalePage,
  Scout,
  Protected,
  Emergency,
  SavedSearch,
  SearchIn,
  BidIn,
  Project,
  BuildBoard,
  BuildStage,
  ChangeIn,
  ProjectIn,
  ListingDraft,
  ZoningAnswer,
  Report,
  ReportKind,
  ReportReason,
  Conversation,
  MessageOther,
  Thread,
  AgentProfile,
  DesignerProfile,
  SupplierProfile,
  MarketListing,
  MarketListingIn,
  Person,
  PublicProfile,
  WaterRights,
  WellsNearby,
  Zoning,
} from "./types";
import type { ScanRemoval } from "../scene/scanRemovals";
import type { BuildingPlan } from "../building/plan";
import type { Weather } from "../building/cooling";
import type {
  Block,
  Brief,
  ClientConfig,
  FieldName,
  FitReport,
  GeocodeResult,
  Google3dSession,
  Land,
  LandEdit,
  LandTrees,
  Layout,
  LayoutVersion,
  Rainfall,
  PlantList,
  GardenGuide,
  Staples,
  LidarRoof,
  StreetPhotos,
  Utilities,
  LayoutOwner,
  OffGrid,
  ParcelRecord,
  ParcelSlope,
  Sandbox,
  SceneSettings,
  Site,
  SiteFields,
  SiteUpdate,
  SoilMap,
  Sourced,
  SplatAsset,
} from "./types";

const BASE = "/api";

/** A failed API call, with the status and the server's `detail` (parsed when it's JSON). */
export class ApiError extends Error {
  constructor(
    message: string,
    readonly status: number,
    readonly detail: unknown,
  ) {
    super(message);
  }
}

/** API-relative paths ("/files/...") go through the dev proxy; full URLs pass through. */
export function apiUrl(path: string): string {
  return /^https?:\/\//.test(path) ? path : `${BASE}${path}`;
}

/** A query string from the set values ("" and undefined left out). */
function query(f: Record<string, string | number | boolean | undefined | null>): string {
  const q = new URLSearchParams();
  for (const [k, v] of Object.entries(f))
    if (v !== undefined && v !== null && v !== "") q.set(k, String(v));
  return q.toString();
}

/** A profile change: any of the name, type, and the type's profile and the public one. */
export interface ProfileUpdate {
  name?: string;
  role?: AccountUser["role"];
  builder?: BuilderProfile;
  agent?: AgentProfile;
  designer?: DesignerProfile;
  supplier?: SupplierProfile;
  public?: PublicProfile;
}

async function request<T>(path: string, init?: RequestInit): Promise<T> {
  const res = await fetch(apiUrl(path), {
    ...init,
    headers: { "Content-Type": "application/json", ...init?.headers },
  });
  if (!res.ok) {
    const text = await res.text().catch(() => "");
    let detail: unknown = text;
    try {
      detail = (JSON.parse(text) as { detail?: unknown }).detail ?? text;
    } catch {
      // not JSON
    }
    throw new ApiError(
      `${init?.method ?? "GET"} ${path} → ${res.status} ${text}`,
      res.status,
      detail,
    );
  }
  return (res.status === 204 ? undefined : res.json()) as Promise<T>;
}

const layoutPath = (o: LayoutOwner) =>
  o.kind === "site" ? `/sites/${o.id}/layout?frame=${o.frame}` : `/sandboxes/${o.id}/layout`;
const versionsPath = (o: LayoutOwner, id = "") =>
  o.kind === "site"
    ? `/sites/${o.id}/layout/versions${id && `/${id}`}?frame=${o.frame}`
    : `/sandboxes/${o.id}/layout/versions${id && `/${id}`}`;

/** Where site data comes from: an unsaved map point, or a saved site. */
export type DataTarget = { lat: number; lon: number; siteId?: string };

export const api = {
  listSplats: () => request<SplatAsset[]>("/assets/splats"),
  config: () => request<ClientConfig>("/config/client"),
  /** Start a Google 3D Tiles session (counted against the monthly cap); 429 once it's used. */
  google3dSession: () => request<Google3dSession>("/google/3dtiles/session", { method: "POST" }),
  /**
   * Elevation + aerial photo around a point: the parcel ("near", ±600 m) or a coarser ring out
   * toward the horizon ("mid" ±4.8 km, "far" ±24 km). The first call per place takes ~15-30 s.
   */
  land: (lat: number, lon: number, ring: "near" | "mid" | "far" = "near") =>
    request<Land>(`/land?lat=${lat}&lon=${lon}&ring=${ring}`),
  /** Each tree on the parcel, from the canopy height map (a few seconds the first time). */
  landTrees: (lat: number, lon: number) => request<LandTrees>(`/land/trees?lat=${lat}&lon=${lon}`),

  field: <K extends FieldName>(target: DataTarget, field: K, refresh = false) => {
    const q = refresh ? "?refresh=true" : "";
    return target.siteId
      ? request<SiteFields[K]>(`/sites/${target.siteId}/data/${field}${q}`)
      : request<SiteFields[K]>(
          `/data/${field}?lat=${target.lat}&lon=${target.lon}${refresh ? "&refresh=true" : ""}`,
        );
  },

  /** Fit checks for a saved site or any point (uses the cached site data). */
  fit: (target: DataTarget) =>
    request<FitReport>(
      target.siteId ? `/sites/${target.siteId}/fit` : `/fit?lat=${target.lat}&lon=${target.lon}`,
    ),
  /** Place search: an address, town, landmark, or "lat, lon". Search on Enter, not per key. */
  geocode: (q: string) => request<GeocodeResult>(`/geocode?q=${encodeURIComponent(q)}`),
  site: (id: string) => request<Site>(`/sites/${id}`),
  parcelSlope: (id: string) => request<ParcelSlope>(`/sites/${id}/parcel/slope`),
  /** SSURGO map units around a site (covering its parcel) or a point, with NRCS ratings. */
  soilMap: (target: DataTarget) =>
    request<SoilMap>(
      target.siteId
        ? `/sites/${target.siteId}/soils/map`
        : `/soils/map?lat=${target.lat}&lon=${target.lon}`,
    ),
  /** Every Site Card field at once (cached answers come back in milliseconds). */
  siteData: (id: string) => request<SiteFields>(`/sites/${id}/data`),
  listSites: () => request<Site[]>("/sites"),
  createSite: (body: { name: string; lat: number; lon: number }) =>
    request<Site>("/sites", { method: "POST", body: JSON.stringify(body) }),
  updateSite: (id: string, patch: SiteUpdate) =>
    request<Site>(`/sites/${id}`, { method: "PATCH", body: JSON.stringify(patch) }),
  deleteSite: (id: string) => request<void>(`/sites/${id}`, { method: "DELETE" }),
  /** The county's mapped parcel under (or nearest) a point, where a public service has it. */
  parcelAt: (lat: number, lon: number) =>
    request<ParcelRecord>(`/parcels/at?lat=${lat}&lon=${lon}`),
  /** Where County parcel works: one row per public parcel service. */
  parcelCoverage: () =>
    request<{ covers: string; state: string; country?: string; source: string }[]>(
      "/parcels/coverage",
    ),

  getLayout: (owner: LayoutOwner) => request<Layout>(layoutPath(owner)),
  saveLayout: (
    owner: LayoutOwner,
    body: {
      blocks: Block[];
      scene: SceneSettings;
      land_edits?: LandEdit[];
      scan_removals?: ScanRemoval[];
    },
  ) => request<Layout>(layoutPath(owner), { method: "PUT", body: JSON.stringify(body) }),
  listVersions: (owner: LayoutOwner) => request<LayoutVersion[]>(versionsPath(owner)),
  saveVersion: (owner: LayoutOwner, body: { name: string; layout: LayoutVersion["layout"] }) =>
    request<LayoutVersion>(versionsPath(owner), { method: "POST", body: JSON.stringify(body) }),
  deleteVersion: (owner: LayoutOwner, id: string) =>
    request<void>(versionsPath(owner, id), { method: "DELETE" }),

  listSandboxes: () => request<Sandbox[]>("/sandboxes"),
  createSandbox: (body: { name: string; plot?: string }) =>
    request<Sandbox>("/sandboxes", { method: "POST", body: JSON.stringify(body) }),
  updateSandbox: (id: string, patch: Partial<Pick<Sandbox, "name" | "plot">>) =>
    request<Sandbox>(`/sandboxes/${id}`, { method: "PATCH", body: JSON.stringify(patch) }),
  deleteSandbox: (id: string) => request<void>(`/sandboxes/${id}`, { method: "DELETE" }),
  /** Phase 5: a local-model brief; can take a minute on a large model. */
  brief: (siteId: string) => request<Brief>(`/sites/${siteId}/brief`, { method: "POST" }),
  /** Phase 7: the local model drafts a plan (or revises `current`); can take a minute or two. */
  generatePlan: (prompt: string, current?: BuildingPlan | null) =>
    request<{
      plan: BuildingPlan;
      model: string;
      attempts: number;
      notes: string[];
      /** What was asked but isn't drawn, or hand-placed openings a revision redrew. */
      notices?: string[];
    }>("/plans/generate", {
      method: "POST",
      body: JSON.stringify({ prompt, current: current ?? null }),
    }),
  /** Roads around a point as lines (OpenStreetMap), for lot frontage. */
  roads: (lat: number, lon: number, radiusM = 600) =>
    request<{ roads: { name: string | null; points: [number, number][] }[]; source: string }>(
      `/roads?lat=${lat}&lon=${lon}&radius_m=${radiusM}`,
    ),
  /** FEMA 100-year floodplain and USFWS wetland outlines around a point (US only). */
  /** Drillers' reports for the water wells around a point (state registries). */
  protectedAt: (lat: number, lon: number) => request<Protected>(`/protected?lat=${lat}&lon=${lon}`),
  waterRightsAt: (lat: number, lon: number) =>
    request<WaterRights>(`/water-rights?lat=${lat}&lon=${lon}`),
  emergencyAt: (lat: number, lon: number) => request<Emergency>(`/emergency?lat=${lat}&lon=${lon}`),
  wellsNearby: (lat: number, lon: number) =>
    request<WellsNearby>(`/wells/nearby?lat=${lat}&lon=${lon}`),
  /** The signed-in person, or null. */
  me: () => request<AccountUser | null>("/auth/me"),
  login: (email: string, password: string) =>
    request<AccountUser>("/auth/login", {
      method: "POST",
      body: JSON.stringify({ email, password }),
    }),
  signup: (b: { email: string; password: string; name: string; role: AccountUser["role"] }) =>
    request<AccountUser>("/auth/signup", { method: "POST", body: JSON.stringify(b) }),
  /** Email a password reset link (the same answer whether or not the email has an account). */
  askReset: (email: string) =>
    request<{ detail: string }>("/auth/reset", { method: "POST", body: JSON.stringify({ email }) }),
  /** A new password from the emailed link; signs in. */
  finishReset: (token: string, next: string) =>
    request<AccountUser>("/auth/reset/finish", {
      method: "POST",
      body: JSON.stringify({ token, new: next }),
    }),
  logout: () => fetch(apiUrl("/auth/logout"), { method: "POST" }).then(() => undefined),
  putSettings: (s: AccountSettings) =>
    request<AccountUser>("/me/settings", { method: "PUT", body: JSON.stringify(s) }),
  putProfile: (b: ProfileUpdate) =>
    request<AccountUser>("/me", { method: "PUT", body: JSON.stringify(b) }),
  recheckLicence: () => request<AccountUser>("/me/licence/check", { method: "POST" }),
  directory: (f: { type?: string; state?: string; q?: string; examples?: boolean }) =>
    request<Person[]>(`/directory?${query(f)}`),
  person: (id: string) => request<Person>(`/directory/${encodeURIComponent(id)}`),
  listings: (f: {
    kind?: string;
    state?: string;
    q?: string;
    min_price?: number;
    max_price?: number;
    lister?: string;
    include_closed?: boolean;
    examples?: boolean;
    scan?: boolean;
  }) => request<MarketListing[]>(`/listings?${query(f)}`),
  listing: (id: string) => request<MarketListing>(`/listings/${encodeURIComponent(id)}`),
  postListing: (b: MarketListingIn) =>
    request<MarketListing>("/listings", { method: "POST", body: JSON.stringify(b) }),
  putListing: (id: string, b: MarketListingIn) =>
    request<MarketListing>(`/listings/${encodeURIComponent(id)}`, {
      method: "PUT",
      body: JSON.stringify(b),
    }),
  inbox: () => request<Conversation[]>("/messages"),
  unread: () => request<{ unread: number }>("/messages/unread"),
  thread: (id: string) => request<Thread>(`/messages/${encodeURIComponent(id)}`),
  writeTo: (uid: string, body: string, listingId?: string | null) =>
    request<Thread>(`/messages/to/${encodeURIComponent(uid)}`, {
      method: "POST",
      body: JSON.stringify({ body, listing_id: listingId ?? null }),
    }),
  reply: (id: string, body: string) =>
    request<Thread>(`/messages/${encodeURIComponent(id)}`, {
      method: "POST",
      body: JSON.stringify({ body }),
    }),
  decline: (id: string) =>
    request<void>(`/messages/${encodeURIComponent(id)}/decline`, { method: "POST" }),
  block: (id: string) =>
    request<void>(`/messages/${encodeURIComponent(id)}/block`, { method: "POST" }),
  blocked: () => request<MessageOther[]>("/messages/blocked"),
  unblock: (uid: string) =>
    request<void>(`/messages/blocked/${encodeURIComponent(uid)}`, { method: "DELETE" }),
  deleteMessage: (cid: string, mid: string) =>
    request<void>(`/messages/${encodeURIComponent(cid)}/m/${encodeURIComponent(mid)}`, {
      method: "DELETE",
    }),
  deleteConversation: (cid: string) =>
    request<void>(`/messages/${encodeURIComponent(cid)}`, { method: "DELETE" }),
  report: (b: {
    kind: ReportKind;
    target_id: string;
    conversation_id?: string | null;
    reason: ReportReason;
    note?: string | null;
    block?: boolean;
  }) => request<{ id: string }>("/reports", { method: "POST", body: JSON.stringify(b) }),
  reportReasons: () => request<Record<ReportReason, string>>("/reports/reasons"),
  adminReports: (status: "open" | "resolved") =>
    request<Report[]>(`/admin/reports?status=${status}`),
  resolveReport: (id: string, resolution: string) =>
    request<Report>(`/admin/reports/${encodeURIComponent(id)}/resolve`, {
      method: "POST",
      body: JSON.stringify({ resolution }),
    }),
  draftListing: (b: {
    site_id: string;
    kind: string;
    price_usd?: number | null;
    acres?: number | null;
  }) => request<ListingDraft>("/listings/draft", { method: "POST", body: JSON.stringify(b) }),
  /** A listing photo's address (thumb: the small one). */
  photoUrl: (id: string, thumb = false) => apiUrl(`/listing-photos/${id}${thumb ? "_t" : ""}.jpg`),
  addListingPhoto: (lid: string, file: Blob) =>
    request<MarketListing>(`/listings/${encodeURIComponent(lid)}/photos`, {
      method: "POST",
      headers: { "Content-Type": file.type || "image/jpeg" },
      body: file,
    }),
  removeListingPhoto: (lid: string, pid: string) =>
    request<MarketListing>(`/listings/${encodeURIComponent(lid)}/photos/${pid}`, {
      method: "DELETE",
    }),
  coverListingPhoto: (lid: string, pid: string) =>
    request<MarketListing>(`/listings/${encodeURIComponent(lid)}/photos/${pid}/cover`, {
      method: "POST",
    }),
  board: (pid: string) => request<BuildBoard>(`/projects/${encodeURIComponent(pid)}/board`),
  settleBoard: (pid: string, b: { public?: boolean; finished?: boolean }) =>
    request<BuildBoard>(`/projects/${encodeURIComponent(pid)}/board`, {
      method: "PUT",
      body: JSON.stringify(b),
    }),
  addStage: (pid: string, title: string) =>
    request<BuildBoard>(`/projects/${encodeURIComponent(pid)}/board/stages`, {
      method: "POST",
      body: JSON.stringify({ title }),
    }),
  setStage: (
    pid: string,
    sid: string,
    b: { title?: string; status?: BuildStage["status"]; done_on?: string },
  ) =>
    request<BuildBoard>(`/projects/${encodeURIComponent(pid)}/board/stages/${sid}`, {
      method: "PUT",
      body: JSON.stringify(b),
    }),
  dropStage: (pid: string, sid: string) =>
    request<BuildBoard>(`/projects/${encodeURIComponent(pid)}/board/stages/${sid}`, {
      method: "DELETE",
    }),
  postUpdate: (pid: string, body: string, stageId: string | null) =>
    request<BuildBoard>(`/projects/${encodeURIComponent(pid)}/board/updates`, {
      method: "POST",
      body: JSON.stringify({ body, stage_id: stageId }),
    }),
  proposeChange: (pid: string, c: ChangeIn) =>
    request<BuildBoard>(`/projects/${encodeURIComponent(pid)}/board/changes`, {
      method: "POST",
      body: JSON.stringify(c),
    }),
  decideChange: (pid: string, cid: string, status: "accepted" | "declined" | "withdrawn") =>
    request<BuildBoard>(`/projects/${encodeURIComponent(pid)}/board/changes/${cid}`, {
      method: "PUT",
      body: JSON.stringify({ status }),
    }),
  recordUpdate: (pid: string, uid: string, on: boolean) =>
    request<BuildBoard>(`/projects/${encodeURIComponent(pid)}/board/updates/${uid}`, {
      method: "PUT",
      body: JSON.stringify({ on_record: on }),
    }),
  dropUpdate: (pid: string, uid: string) =>
    request<BuildBoard>(`/projects/${encodeURIComponent(pid)}/board/updates/${uid}`, {
      method: "DELETE",
    }),
  addUpdatePhoto: (pid: string, uid: string, file: Blob) =>
    request<BuildBoard>(`/projects/${encodeURIComponent(pid)}/board/updates/${uid}/photos`, {
      method: "POST",
      headers: { "Content-Type": file.type || "image/jpeg" },
      body: file,
    }),
  boardPhotoUrl: (pid: string, id: string, thumb = false) =>
    apiUrl(`/projects/${encodeURIComponent(pid)}/board/photos/${id}${thumb ? "_t" : ""}.jpg`),
  /** A listing's build record: the lister's public build boards for the same site. */
  listingRecord: (lid: string) =>
    request<BuildBoard[]>(`/listings/${encodeURIComponent(lid)}/record`),
  projects: (f: {
    status?: string;
    state?: string;
    q?: string;
    mine?: boolean;
    bidding?: boolean;
    taking?: string;
  }) => request<Project[]>(`/projects?${query(f)}`),
  project: (id: string) => request<Project>(`/projects/${encodeURIComponent(id)}`),
  postProject: (b: ProjectIn) =>
    request<Project>("/projects", { method: "POST", body: JSON.stringify(b) }),
  putProject: (id: string, b: ProjectIn) =>
    request<Project>(`/projects/${encodeURIComponent(id)}`, {
      method: "PUT",
      body: JSON.stringify(b),
    }),
  closeProject: (id: string) =>
    request<Project>(`/projects/${encodeURIComponent(id)}/close`, { method: "POST" }),
  bid: (id: string, b: BidIn) =>
    request<Project>(`/projects/${encodeURIComponent(id)}/bid`, {
      method: "POST",
      body: JSON.stringify(b),
    }),
  withdrawBid: (id: string) =>
    request<Project>(`/projects/${encodeURIComponent(id)}/bid/withdraw`, { method: "POST" }),
  answerBid: (id: string, bidId: string, accept: boolean) =>
    request<Project>(
      `/projects/${encodeURIComponent(id)}/bids/${bidId}/${accept ? "accept" : "decline"}`,
      { method: "POST" },
    ),
  savedListingIds: () => request<string[]>("/me/saved-listing-ids"),
  savedListings: () => request<MarketListing[]>("/me/saved-listings"),
  saveListing: (id: string) =>
    request<string[]>(`/listings/${encodeURIComponent(id)}/save`, { method: "PUT" }),
  unsaveListing: (id: string) =>
    request<string[]>(`/listings/${encodeURIComponent(id)}/save`, { method: "DELETE" }),
  searches: () => request<SavedSearch[]>("/me/searches"),
  addSearch: (f: SearchIn) =>
    request<SavedSearch[]>("/me/searches", { method: "POST", body: JSON.stringify(f) }),
  searchSeen: (id: string) => request<void>(`/me/searches/${id}/seen`, { method: "POST" }),
  dropSearch: (id: string) => request<void>(`/me/searches/${id}`, { method: "DELETE" }),
  deleteListing: (id: string) =>
    request<void>(`/listings/${encodeURIComponent(id)}`, { method: "DELETE" }),
  changePassword: (current: string, next: string) =>
    fetch(apiUrl("/me/password"), {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ current, new: next }),
    }).then(async (r) => {
      if (!r.ok) throw new Error((await r.json().catch(() => null))?.detail ?? `HTTP ${r.status}`);
    }),
  deleteAccount: () => fetch(apiUrl("/me"), { method: "DELETE" }).then(() => undefined),
  /** Arkansas state land for sale, statewide or one county (as COSL publishes it). */
  landSalesArkansas: (county?: string) =>
    request<LandSales>(
      `/land-sales/arkansas${county ? `?county=${encodeURIComponent(county)}` : ""}`,
    ),
  /** BLM competitive sales of public land (Federal Register notices). */
  landSalesBlm: () => request<LandSales>("/land-sales/blm"),
  /** Official pages that publish land for sale. */
  landSalesDirectory: () => request<SalePage[]>("/land-sales/directory"),
  /** Facts from pasted text: parcel numbers, acres, prices, addresses, legal description. */
  intakeText: (text: string) =>
    request<Intake>("/intake/text", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ text }),
    }),
  /** The same from a PDF (deed, plat notes, listing flyer, tax bill), sent as the body. */
  intakePdf: (file: Blob) =>
    request<Intake>("/intake/pdf", {
      method: "POST",
      headers: { "Content-Type": "application/pdf" },
      body: file,
    }),
  /** The same from a photo or scan of a document (read by the local vision model). */
  intakeImage: (file: Blob) =>
    request<Intake>("/intake/image", {
      method: "POST",
      headers: { "Content-Type": file.type || "image/jpeg" },
      body: file,
    }),
  /** A parcel by its number (APN, PIN, tax ID) in a state; the county's layers first if given. */
  parcelByNumber: (state: string, number: string, county?: string) =>
    request<ParcelSearch>(
      `/parcels/by-number?state=${state}&number=${encodeURIComponent(number)}${county ? `&county=${encodeURIComponent(county)}` : ""}`,
    ),
  /** Zoning at a point: the district and its cited rules, or why it's unknown. */
  zoning: (lat: number, lon: number) => request<Zoning>(`/zoning?lat=${lat}&lon=${lon}`),
  askZoning: (lat: number, lon: number, question: string) =>
    request<ZoningAnswer>("/zoning/ask", {
      method: "POST",
      body: JSON.stringify({ lat, lon, question }),
    }),
  /** Land scout layers across an area (west, south, east, north), up to 40 km a side. */
  scout: (box: [number, number, number, number]) =>
    request<Scout>(`/scout?west=${box[0]}&south=${box[1]}&east=${box[2]}&north=${box[3]}`),
  constraints: (lat: number, lon: number, radiusM = 300) =>
    request<Constraints>(`/constraints?lat=${lat}&lon=${lon}&radius_m=${radiusM}`),
  /** Design storm depths at a point (NOAA Atlas 14; US, where the atlas covers). */
  rainfall: (lat: number, lon: number) => request<Rainfall>(`/rainfall?lat=${lat}&lon=${lon}`),
  /** Keep a photo for a note on the site; the image goes as the body, its type as the header. */
  addPhoto: (siteId: string, file: Blob) =>
    request<{ url: string }>(`/sites/${siteId}/photos`, {
      method: "POST",
      body: file,
      headers: { "Content-Type": file.type || "image/jpeg" },
    }),
  /** Power lines round a point: HIFLD transmission lines and OpenStreetMap local lines. */
  /** Plants (USDA PLANTS) that suit a climate: its coldest night, frost-free days and rain. */
  plants: (q: {
    minTempF: number;
    frostFreeDays: number | null;
    precipIn: number | null;
    habit?: string;
    nativeOnly?: boolean;
  }) => {
    const p = new URLSearchParams({ min_temp_f: String(q.minTempF) });
    if (q.frostFreeDays != null) p.set("frost_free_days", String(q.frostFreeDays));
    if (q.precipIn != null) p.set("precip_in", q.precipIn.toFixed(2));
    if (q.habit) p.set("habit", q.habit);
    if (q.nativeOnly) p.set("native_only", "true");
    return request<PlantList>(`/plants?${p}`);
  },
  /** How much of each vegetable to plant per person (MU Extension G6201). */
  gardenGuide: () => request<GardenGuide>("/garden/guide"),
  staples: () => request<Staples>("/food/staples"),
  /** Street-level photos round a point, those facing it first (Mapillary; needs a token). */
  streetPhotos: (lat: number, lon: number) =>
    request<StreetPhotos>(`/street-photos?lat=${lat}&lon=${lon}`),
  /** A building's roof from the USGS lidar over its footprint ([lon, lat] ring). */
  lidarRoof: (footprint: [number, number][]) =>
    request<LidarRoof>("/lidar/roof", { method: "POST", body: JSON.stringify({ footprint }) }),
  utilities: (lat: number, lon: number, radiusM = 1500) =>
    request<Utilities>(`/utilities?lat=${lat}&lon=${lon}&radius_m=${radiusM}`),
  /** Existing buildings around a point: FEMA USA Structures footprints (US only). */
  structures: (lat: number, lon: number, radiusM = 300) =>
    request<Structures>(`/structures?lat=${lat}&lon=${lon}&radius_m=${radiusM}`),
  /** The AI site editor: a described change as the app's own edit actions, checked against
   * the layout it describes. The app carries them out (ai/siteEdit.ts). */
  siteEdit: (prompt: string, context: EditContext) =>
    request<{
      actions: SiteAction[];
      summary: string | null;
      model: string;
      attempts: number;
      notes: string[];
    }>("/site-edit", { method: "POST", body: JSON.stringify({ prompt, context }) }),
  /** The AI Architect: three different plans for one description (several minutes on CPU). */
  planOptions: (prompt: string) =>
    request<{
      options: { plan: BuildingPlan; idea: string | null }[];
      model: string;
      attempts: number;
      notes: string[];
      notices?: string[];
    }>("/plans/options", { method: "POST", body: JSON.stringify({ prompt }) }),
  /** PVWatts for the solar capacity placed in the layout. */
  solar: (siteId: string, kw: number) =>
    request<SiteFields["solar_10kw"]>(`/sites/${siteId}/solar?kw=${kw}`),
  /** PVWatts for panels flush on one roof face: its tilt and azimuth (° clockwise from north). */
  solarFace: (siteId: string, kw: number, tilt: number, azimuth: number) =>
    request<SiteFields["solar_10kw"]>(
      `/sites/${siteId}/solar?kw=${kw}&tilt=${tilt.toFixed(1)}&azimuth=${Math.round(azimuth) % 360}&roof=true`,
    ),
  /** The typical year hour by hour (outdoor temperature, beam and diffuse sun), for cooling loads. */
  siteWeather: (siteId: string) => request<Sourced<Weather | null>>(`/sites/${siteId}/weather`),
  /** Hourly solar per kW and a county home's hourly use, for battery and generator sizing. */
  offgrid: (siteId: string) => request<OffGrid>(`/sites/${siteId}/offgrid`),
};
