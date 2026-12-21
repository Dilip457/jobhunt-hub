export type RoleSlug = "genai" | "data" | "uiux" | "ba" | "sde" | "comms";

export const ROLE_SLUGS: RoleSlug[] = ["genai", "data", "uiux", "ba", "sde", "comms"];

export function isRoleSlug(value: string): value is RoleSlug {
  return (ROLE_SLUGS as string[]).includes(value);
}

export interface ScoreParts {
  role?: number;
  skill?: number;
  experience?: number;
  tool?: number;
  domain?: number;
}

export interface Job {
  id: string;
  title: string;
  company: string;
  location: string;
  url: string;
  apply_url?: string;
  source: string;
  posted_date: string | null;
  score: number;
  score_parts?: ScoreParts;
  experience_min?: number | null;
  experience_max?: number | null;
  /**
   * Where the experience came from: the board's field, the listing text, the
   * posting page, LinkedIn's seniority level, or only a fresher/intern title word.
   */
  experience_source?: "board" | "text" | "page" | "level" | "title" | null;
  /** LinkedIn's "Seniority level" label when the posting states no years. */
  experience_level?: string | null;
  snippet?: string;
  is_new?: boolean;
  first_seen?: string | null;
  /** Last day any scrape returned this job (set by publish.py). */
  last_seen?: string | null;
}

export interface RoleData {
  role: RoleSlug;
  generated_at: string;
  count: number;
  sources: Record<string, number>;
  jobs: Job[];
  demo?: boolean;
}

export interface ManifestRole {
  role: RoleSlug;
  count: number;
  generated_at: string;
  sources: Record<string, number>;
  demo?: boolean;
  status?: string;
}

export interface Manifest {
  generated_at: string;
  data_commit?: string;
  demo?: boolean;
  roles: Partial<Record<RoleSlug, ManifestRole>>;
}

/** Header the dashboard sends with the refresh key (see REFRESH_TOKEN). */
export const REFRESH_TOKEN_HEADER = "x-refresh-token";

/** Shown when a production deployment has no REFRESH_TOKEN (refresh fails closed). */
export const REFRESH_DISABLED_MESSAGE = "Refresh is disabled: REFRESH_TOKEN is not configured.";

export type RunState = "idle" | "queued" | "running" | "success" | "failed" | "cancelled";

export interface StatusResponse {
  configured: boolean;
  state: RunState;
  role: RoleSlug | null;
  message?: string;
  startedAt?: string;
  updatedAt?: string;
  lastRunAt?: string;
  runUrl?: string;
  canRefresh?: boolean;
  cooldownMinutesLeft?: number;
  /** True when the deployment requires a refresh key (REFRESH_TOKEN is set). */
  refreshProtected?: boolean;
  /** True when refresh is switched off: a production build without REFRESH_TOKEN. */
  refreshDisabled?: boolean;
  /**
   * True when the caller passed `since` and GitHub lists no run created after
   * it yet: the dispatched run is still being created, so state is "queued".
   */
  awaitingRun?: boolean;
  demo?: boolean;
}

/** Body of a 202 from POST /api/refresh. */
export interface RefreshAccepted {
  ok: true;
  role: RoleSlug | "all";
  state: "queued";
  /** Server time just before the dispatch; pass it to /api/status as `since`. */
  dispatchedAt: string;
}

/**
 * GET /api/tracks: the role tracks paused by the owner's hidden switch. A
 * paused role is not scraped and its gate, card and tab are hidden.
 * `saved` is false while tracks.json does not exist yet and the defaults
 * (pausedByDefault in lib/roles.ts) apply.
 */
export interface TracksResponse {
  paused: RoleSlug[];
  saved: boolean;
}

/** Body of a 202 from POST /api/tracks. */
export interface TracksAccepted {
  ok: true;
  paused: RoleSlug[];
  dispatchedAt: string;
}

export interface RoleMeta {
  slug: RoleSlug;
  label: string;
  shortLabel: string;
  fullLabel: string;
  description: string;
  accent: string;
  accentSoft: string;
  blurb: string;
  /**
   * Paused until the owner switches it on. Mirrors "paused": true in
   * profiles/<slug>.json (tests/test_roles_consistency.py checks it); only
   * used until tracks.json is first saved on the data branch.
   */
  pausedByDefault?: boolean;
}
