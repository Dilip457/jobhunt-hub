"use client";

import { useCallback, useEffect, useRef, useState, type CSSProperties } from "react";
import { ROLES } from "@/lib/roles";
import { passwordError, type RefreshRejection } from "@/lib/refreshPrompt";
import { normalisePaused, samePaused } from "@/lib/tracks";
import { isOwnerShortcut } from "@/lib/shortcuts";
import { REFRESH_TOKEN_HEADER, type RoleSlug, type TracksAccepted } from "@/lib/types";
import { applySavedTracks, loadTracks, useTracks } from "@/lib/useTracks";
import { CloseIcon } from "./Icons";

/** What the owner is told after a save. Exported for tests. */
export function trackNotice(pausedCount: number, resumedLabels: string[]): string {
  const parts = ["Saved."];
  if (resumedLabels.length) {
    parts.push(
      `${resumedLabels.join(" and ")} ${resumedLabels.length === 1 ? "is" : "are"} back: scraping starts now (fresh jobs in about 15–25 minutes) and then runs daily.`,
    );
  }
  if (pausedCount) parts.push("Paused tracks are hidden and not scraped.");
  parts.push("Everyone sees the change within about a minute.");
  return parts.join(" ");
}

/** Shared with the refresh dialog: one password, remembered once. */
const REFRESH_KEY_STORAGE = "jobhunt.refreshKey";
const PASSWORD_ACCOUNT = "jobhunt-refresh";
/** Taps on a [data-owner-switch] element (the logo, the Live label) that open the panel. */
export const OWNER_TAPS = 5;
export const OWNER_TAP_WINDOW_MS = 2500;

function storedKey(): string {
  try {
    return window.localStorage.getItem(REFRESH_KEY_STORAGE) ?? "";
  } catch {
    return "";
  }
}

function storeKey(value: string, remember: boolean) {
  try {
    if (remember && value) window.localStorage.setItem(REFRESH_KEY_STORAGE, value);
    else if (!remember) window.localStorage.removeItem(REFRESH_KEY_STORAGE);
  } catch {
    /* storage can be unavailable (private mode) */
  }
}

/**
 * The owner's hidden on/off switch for each role track. Nothing on the page
 * shows it: Alt+Shift+T opens it (any keyboard layout, see lib/shortcuts.ts), or five quick taps on the JOBHUNT logo
 * (home page) or the Live label (jobs pages) on a phone. Saving needs the
 * refresh password (REFRESH_TOKEN), so finding the panel gives nobody else
 * anything.
 *
 * A paused track is not scraped by the daily workflow and its gate, card and
 * tab disappear; switching it on brings them back with its last published
 * jobs, and the next daily run refreshes it.
 */
export default function TrackSwitch() {
  const { paused } = useTracks();
  const [open, setOpen] = useState(false);
  // The owner's unsaved choice; null shows the live state, so a late server
  // answer updates the panel until the owner flips a switch.
  const [edited, setEdited] = useState<RoleSlug[] | null>(null);
  const draft = edited ?? paused;
  const [key, setKey] = useState("");
  const [remember, setRemember] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const taps = useRef<number[]>([]);
  const passwordRef = useRef<HTMLInputElement>(null);

  const openPanel = useCallback(() => {
    const remembered = storedKey();
    setKey(remembered);
    setRemember(Boolean(remembered));
    setError(null);
    setNotice(null);
    setEdited(null);
    setOpen(true);
    // With a remembered password, read the saved state past every cache.
    void loadTracks(remembered ? { fresh: true, headers: { [REFRESH_TOKEN_HEADER]: remembered } } : {});
  }, []);

  useEffect(() => {
    function onKeyDown(event: KeyboardEvent) {
      if (open && event.key === "Escape") {
        setOpen(false);
        return;
      }
      if (!isOwnerShortcut(event, "t")) return;
      event.preventDefault();
      openPanel();
    }

    function onClick(event: MouseEvent) {
      const target = event.target as Element | null;
      if (!target?.closest?.("[data-owner-switch]")) {
        taps.current = [];
        return;
      }
      const now = Date.now();
      taps.current = [...taps.current.filter((at) => now - at < OWNER_TAP_WINDOW_MS), now];
      if (taps.current.length >= OWNER_TAPS) {
        taps.current = [];
        openPanel();
      }
    }

    window.addEventListener("keydown", onKeyDown);
    document.addEventListener("click", onClick, true);
    return () => {
      window.removeEventListener("keydown", onKeyDown);
      document.removeEventListener("click", onClick, true);
    };
  }, [open, openPanel]);

  if (!open) return null;

  const changed = !samePaused(draft, paused);

  function toggle(slug: RoleSlug) {
    setNotice(null);
    setEdited(draft.includes(slug) ? draft.filter((item) => item !== slug) : normalisePaused([...draft, slug]));
  }

  async function save() {
    if (busy) return;
    setBusy(true);
    setError(null);
    setNotice(null);
    const sent = key.trim();
    try {
      const headers: Record<string, string> = { "Content-Type": "application/json" };
      if (sent) headers[REFRESH_TOKEN_HEADER] = sent;
      const response = await fetch("/api/tracks", {
        method: "POST",
        headers,
        body: JSON.stringify({ paused: draft }),
      });
      const payload = (await response.json().catch(() => ({}))) as RefreshRejection & Partial<TracksAccepted>;
      const wrong = passwordError(response.status, payload, Boolean(sent));
      if (wrong) {
        if (response.status === 401) storeKey("", false);
        setKey("");
        setError(wrong);
        passwordRef.current?.focus();
        return;
      }
      if (!response.ok || !payload.ok) {
        setError(payload.error ?? "Could not save the switch.");
        return;
      }
      storeKey(sent, remember);
      const saved = normalisePaused(payload.paused ?? draft);
      const resumed = ROLES.filter((role) => paused.includes(role.slug) && !saved.includes(role.slug));
      applySavedTracks(saved);
      setEdited(null);
      setNotice(trackNotice(saved.length, resumed.map((role) => role.label)));
    } catch {
      setError("Could not reach the site. Try again.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div
      className="modal-overlay"
      role="dialog"
      aria-modal="true"
      aria-labelledby="track-switch-title"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) setOpen(false);
      }}
    >
      <div className="modal track-switch">
        <button type="button" className="modal-close" onClick={() => setOpen(false)} aria-label="Close">
          <CloseIcon width={18} height={18} />
        </button>

        <div className="modal-head">
          <div>
            <h2 id="track-switch-title" className="modal-title">
              Role tracks
            </h2>
            <p className="modal-sub">
              A paused track is not scraped and is hidden from the site. Switch it on to bring its jobs back.
            </p>
          </div>
        </div>

        <form
          onSubmit={(event) => {
            event.preventDefault();
            void save();
          }}
        >
          <ul className="track-list">
            {ROLES.map((role) => {
              const live = !draft.includes(role.slug);
              return (
                <li key={role.slug} style={{ "--role-accent": role.accent } as CSSProperties}>
                  <span className="track-dot" aria-hidden />
                  <span className="track-name">
                    <strong>{role.fullLabel}</strong>
                    <span>{live ? "Live · scraped daily" : "Paused · hidden, not scraped"}</span>
                  </span>
                  <button
                    type="button"
                    role="switch"
                    aria-checked={live}
                    aria-label={`${role.fullLabel} track`}
                    className={`track-toggle ${live ? "is-on" : ""}`}
                    onClick={() => toggle(role.slug)}
                    disabled={busy}
                    data-sound="tab"
                  >
                    <span className="track-knob" />
                  </button>
                </li>
              );
            })}
          </ul>

          <input
            className="sr-only"
            type="text"
            name="username"
            autoComplete="username"
            value={PASSWORD_ACCOUNT}
            readOnly
            tabIndex={-1}
            aria-hidden="true"
          />
          <label className="refresh-key">
            <span>Password</span>
            <input
              ref={passwordRef}
              type="password"
              name="password"
              autoComplete="current-password"
              value={key}
              onChange={(event) => setKey(event.target.value)}
              aria-invalid={error ? true : undefined}
              aria-describedby="track-switch-error"
            />
          </label>
          <p id="track-switch-error" className="refresh-key-error" aria-live="assertive">
            {error}
          </p>
          <label className="refresh-remember">
            <input type="checkbox" checked={remember} onChange={(event) => setRemember(event.target.checked)} />
            <span>Remember on this device</span>
          </label>
          {notice ? (
            <p className="track-notice" role="status">
              {notice}
            </p>
          ) : null}

          <div className="modal-actions">
            <button type="button" className="ghost-btn" onClick={() => setOpen(false)}>
              {notice ? "Close" : "Cancel"}
            </button>
            <button type="submit" className="primary-btn" disabled={busy || !changed}>
              {busy ? "Saving…" : "Save"}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
