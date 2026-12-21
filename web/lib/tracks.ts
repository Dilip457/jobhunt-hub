/**
 * Paused role tracks, shared by the API route and the browser (no Node
 * imports). The owner pauses a track with the hidden switch (Alt+Shift+T);
 * a paused track is not scraped and its gate, card and tab are hidden.
 */
import { DEFAULT_PAUSED, ROLES } from "./roles";
import { isRoleSlug, type RoleMeta, type RoleSlug } from "./types";

/** Known slugs only, once each, in the site's role order. */
export function normalisePaused(values: readonly unknown[]): RoleSlug[] {
  const wanted = new Set(
    values.filter((value): value is string => typeof value === "string").map((value) => value.trim().toLowerCase()),
  );
  return ROLES.map((role) => role.slug).filter((slug) => wanted.has(slug));
}

/**
 * Paused roles from tracks.json. A missing or malformed file gives the
 * defaults, the same rule as automation/tracks.py, so the site and the
 * workflow never disagree about a role.
 */
export function pausedFromFile(file: unknown): { paused: RoleSlug[]; saved: boolean } {
  if (file && typeof file === "object" && Array.isArray((file as { paused?: unknown }).paused)) {
    return { paused: normalisePaused((file as { paused: unknown[] }).paused), saved: true };
  }
  return { paused: [...DEFAULT_PAUSED], saved: false };
}

/** A POST body's list, or null when it is not a list of known role slugs. */
export function parsePausedBody(body: unknown): RoleSlug[] | null {
  const list = (body as { paused?: unknown } | null)?.paused;
  if (!Array.isArray(list) || list.length > ROLES.length * 2) return null;
  if (!list.every((value) => typeof value === "string" && isRoleSlug(value))) return null;
  return normalisePaused(list);
}

/** The workflow input: "uiux,sde", or "none" when every track is live. */
export function pausedInput(paused: readonly RoleSlug[]): string {
  return paused.length ? normalisePaused(paused).join(",") : "none";
}

export function activeRoles(paused: readonly RoleSlug[]): RoleMeta[] {
  return ROLES.filter((role) => !paused.includes(role.slug));
}

export function samePaused(a: readonly RoleSlug[], b: readonly RoleSlug[]): boolean {
  const left = normalisePaused(a);
  const right = normalisePaused(b);
  return left.length === right.length && left.every((slug, index) => slug === right[index]);
}
