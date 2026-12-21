"use client";

import { useEffect, useSyncExternalStore } from "react";
import { DEFAULT_PAUSED } from "./roles";
import { normalisePaused, samePaused } from "./tracks";
import type { RoleSlug, TracksResponse } from "./types";

/**
 * The paused role tracks in the browser, shared by the intro gates, the role
 * cards, the dashboard tabs and the owner's switch.
 *
 * The first paint uses the defaults (the same on the server, so hydration
 * matches); /api/tracks then confirms. After the owner saves the switch, the
 * workflow takes about a minute to write tracks.json, so this browser keeps
 * the saved choice ("pending") until the server agrees or it expires.
 */
export interface TracksSnapshot {
  paused: RoleSlug[];
  /** False until the server (or the owner's own save) has answered. */
  confirmed: boolean;
}

const PENDING_STORAGE = "jobhunt.tracksPending";
/** Long enough for a queued tracks.yml run; after that the server is trusted. */
export const PENDING_MS = 10 * 60_000;

const initial: TracksSnapshot = { paused: [...DEFAULT_PAUSED], confirmed: false };
let snapshot: TracksSnapshot = initial;
let request: Promise<void> | null = null;
const listeners = new Set<() => void>();

function emit(next: TracksSnapshot) {
  snapshot = next;
  listeners.forEach((listener) => listener());
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

interface Pending {
  paused: RoleSlug[];
  at: number;
}

function readPending(): Pending | null {
  try {
    const raw = window.localStorage.getItem(PENDING_STORAGE);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<Pending>;
    if (!Array.isArray(parsed.paused) || typeof parsed.at !== "number") return null;
    if (Date.now() - parsed.at > PENDING_MS) return null;
    return { paused: normalisePaused(parsed.paused), at: parsed.at };
  } catch {
    return null;
  }
}

function writePending(pending: Pending | null) {
  try {
    if (pending) window.localStorage.setItem(PENDING_STORAGE, JSON.stringify(pending));
    else window.localStorage.removeItem(PENDING_STORAGE);
  } catch {
    /* storage can be unavailable (private mode) */
  }
}

/** Merge the server's answer with a save this browser made moments ago. */
export function resolvePaused(server: RoleSlug[], pending: Pending | null): { paused: RoleSlug[]; keepPending: boolean } {
  if (!pending || samePaused(pending.paused, server)) return { paused: server, keepPending: false };
  return { paused: pending.paused, keepPending: true };
}

/** Ask the server. `headers` carries the refresh key for an uncached read. */
export function loadTracks(options: { fresh?: boolean; headers?: Record<string, string> } = {}): Promise<void> {
  if (request && !options.fresh) return request;
  const url = options.fresh ? `/api/tracks?fresh=${Date.now()}` : "/api/tracks";
  request = fetch(url, { headers: options.headers, cache: options.fresh ? "no-store" : "default" })
    .then((response) => (response.ok ? (response.json() as Promise<TracksResponse>) : Promise.reject()))
    .then((data) => {
      const { paused, keepPending } = resolvePaused(normalisePaused(data.paused ?? []), readPending());
      if (!keepPending) writePending(null);
      emit({ paused, confirmed: true });
    })
    .catch(() => {
      // Keep what is shown; a pending save still applies in this browser.
      const pending = readPending();
      emit({ paused: pending ? pending.paused : snapshot.paused, confirmed: Boolean(pending) || snapshot.confirmed });
      request = null;
    });
  return request;
}

/** The owner's switch was accepted: show the new state here at once. */
export function applySavedTracks(paused: RoleSlug[]) {
  const normalised = normalisePaused(paused);
  writePending({ paused: normalised, at: Date.now() });
  emit({ paused: normalised, confirmed: true });
}

export function useTracks(): TracksSnapshot {
  const value = useSyncExternalStore(subscribe, () => snapshot, () => initial);
  useEffect(() => {
    void loadTracks();
  }, []);
  return value;
}
