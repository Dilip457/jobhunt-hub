#!/usr/bin/env python3
"""
agent.py — Run the full scrape on the user's own machine (residential IP).

Why: LinkedIn/company pages work from the cloud, but Naukri, Indeed and Foundit
block datacenter IPs and need a real browser from a normal connection. This
agent runs locally, so those sources work, and it does not care *when* the PC is
on: a scheduled task runs it every few minutes and it refreshes automatically
whenever the published data has gone stale (catch-up).

Usage (normally via automation\\run-agent.ps1 from Task Scheduler):

    python automation/agent.py
    python automation/agent.py --force            # scrape all roles now
    python automation/agent.py --roles genai      # just one role
    python automation/agent.py --dry-run          # show the plan, do nothing
"""

from __future__ import annotations

import argparse
import glob
import json
import os
import shutil
import subprocess
import sys
import time
from datetime import datetime, timezone
from typing import Dict, List, Optional

from roles import ROLES
from tracks import TRACKS_FILE, parse_paused

LOCK_STALE_MINUTES = 240
# Seconds before a git call is abandoned, so a stalled fetch or a credential
# prompt cannot hold the agent lock forever. Generous because a first vendor
# clone includes its jobs.db.
GIT_TIMEOUT = 600


def iso_now() -> str:
    return datetime.now(timezone.utc).isoformat(timespec="seconds")


def parse_stamp(value: object) -> Optional[datetime]:
    """An ISO timestamp as an aware datetime (naive values are taken as UTC)."""
    if not value:
        return None
    try:
        when = datetime.fromisoformat(str(value).strip().replace("Z", "+00:00"))
    except ValueError:
        return None
    return when if when.tzinfo else when.replace(tzinfo=timezone.utc)


def oldest_role_age_hours(manifest: Dict, paused: tuple = ()) -> Optional[float]:
    """Age in hours of the stalest role in a manifest, or None if no role has a time.

    The oldest role decides: a one-role refresh must not make every other
    role look fresh. Timestamps are compared as datetimes, not strings, so
    "+05:30" (PC) and "+00:00" (CI) values order correctly. Paused roles are
    stale on purpose and are left out.
    """
    stamps = [
        when
        for when in (
            parse_stamp(item.get("generated_at"))
            for slug, item in (manifest.get("roles") or {}).items()
            if slug not in paused
        )
        if when
    ]
    if not stamps:
        return None
    return (datetime.now(timezone.utc) - min(stamps)).total_seconds() / 3600.0


def log(message: str) -> None:
    print(f"[{iso_now()}] {message}", flush=True)


def git_env() -> Dict[str, str]:
    # Fail instead of waiting for a username/password nobody will type.
    # GIT_TERMINAL_PROMPT covers the console prompt; GCM_INTERACTIVE stops
    # Git Credential Manager's sign-in window on Windows.
    return {**os.environ, "GIT_TERMINAL_PROMPT": "0", "GCM_INTERACTIVE": "never"}


def run(cmd: List[str], cwd: str, check: bool = False) -> int:
    log("$ " + " ".join(cmd))
    is_git = bool(cmd) and cmd[0] == "git"
    try:
        result = subprocess.run(
            cmd,
            cwd=cwd,
            timeout=GIT_TIMEOUT if is_git else None,
            env=git_env() if is_git else None,
        )
        return result.returncode
    except FileNotFoundError as exc:
        log(f"command not found: {exc}")
        return 127
    except subprocess.TimeoutExpired:
        log(f"timed out after {GIT_TIMEOUT}s")
        return 124


def read_profile(portal: str, role: str) -> Dict:
    path = os.path.join(portal, "profiles", f"{role}.json")
    with open(path, encoding="utf-8-sig") as handle:
        return json.load(handle)


def show_data_file(portal: str, name: str) -> Optional[str]:
    """Text of <name> on origin/data (after a fetch), or None when unreadable."""
    try:
        # Explicit UTF-8: the Windows default code page mangles or drops it.
        result = subprocess.run(
            ["git", "show", f"origin/data:{name}"],
            cwd=portal,
            capture_output=True,
            encoding="utf-8",
            errors="replace",
            timeout=GIT_TIMEOUT,
            env=git_env(),
        )
    except (OSError, subprocess.SubprocessError) as exc:
        log(f"could not read the published {name}: {exc}")
        return None
    if result.returncode != 0 or not result.stdout:
        return None
    return result.stdout


def published_age_hours(portal: str, paused: tuple = ()) -> Optional[float]:
    """Age in hours of the oldest published (not paused) role data, read from origin/data."""
    text = show_data_file(portal, "manifest.json")
    if text is None:
        return None
    try:
        manifest = json.loads(text)
    except json.JSONDecodeError:
        return None

    return oldest_role_age_hours(manifest, paused) if isinstance(manifest, dict) else None


def clear_role_artifacts(artifacts: str, role: str) -> List[str]:
    """Delete artifacts/<role>.* left by an earlier run; returns what was removed.

    publish.py publishes every artifacts/<role>*.json it finds and stamps it
    as seen today, so a leftover file from a role that crashed or was not
    run this time would be republished as fresh data.
    """
    removed = []
    for path in sorted(glob.glob(os.path.join(artifacts, f"{role}.*"))):
        if os.path.isfile(path):
            os.remove(path)
            removed.append(path)
    return removed


def venv_python(venv_dir: str, role: str) -> str:
    windows = os.path.join(venv_dir, role, "Scripts", "python.exe")
    posix = os.path.join(venv_dir, role, "bin", "python")
    return windows if os.path.exists(windows) else posix


def main() -> int:
    parser = argparse.ArgumentParser(description="Local job-hunt scrape agent")
    here = os.path.dirname(os.path.abspath(__file__))
    parser.add_argument("--portal-dir", default=os.path.dirname(here))
    parser.add_argument("--vendor-dir", default=None)
    parser.add_argument("--venv-dir", default=None)
    parser.add_argument("--roles", default=None, help="Comma-separated roles to force")
    parser.add_argument("--force", action="store_true")
    parser.add_argument("--max-age-hours", type=float, default=18.0)
    parser.add_argument("--min-gap-hours", type=float, default=4.0)
    parser.add_argument("--retention-days", type=int, default=21)
    parser.add_argument("--no-publish", action="store_true")
    parser.add_argument("--dry-run", action="store_true")
    args = parser.parse_args()

    portal = os.path.abspath(args.portal_dir)
    vendor_dir = os.path.abspath(args.vendor_dir or os.path.join(portal, "vendor"))
    venv_dir = os.path.abspath(args.venv_dir or os.path.join(vendor_dir, "venvs"))
    artifacts = os.path.join(portal, "artifacts")
    state_path = os.path.join(vendor_dir, "agent-state.json")
    lock_path = os.path.join(vendor_dir, "agent.lock")

    if not os.path.isdir(os.path.join(portal, "automation")):
        log(f"portal dir does not look right: {portal}")
        return 2

    os.makedirs(vendor_dir, exist_ok=True)

    # ── Single-instance lock ────────────────────────────────────────────────
    if os.path.exists(lock_path):
        age_min = (time.time() - os.path.getmtime(lock_path)) / 60
        if age_min < LOCK_STALE_MINUTES:
            log(f"another run is in progress (lock age {age_min:.0f}m); exiting")
            return 0
        log(f"stale lock ({age_min:.0f}m); removing")
        os.remove(lock_path)

    # ── Decide which roles need refreshing ──────────────────────────────────
    # Paused role tracks (the owner's switch on the site, see tracks.py) are
    # skipped unless named with --roles.
    run(["git", "fetch", "origin", "data"], cwd=portal)
    paused = parse_paused(show_data_file(portal, TRACKS_FILE))
    active = [role for role in ROLES if role not in paused]
    if paused:
        log(f"paused role tracks: {', '.join(paused)}")
    age_hours = published_age_hours(portal, paused)
    last_run = None
    if os.path.exists(state_path):
        try:
            with open(state_path, encoding="utf-8") as handle:
                last_run = json.load(handle).get("last_run")
        except Exception:
            last_run = None

    last_run_age = None
    last_run_at = parse_stamp(last_run)
    if last_run_at:
        last_run_age = (datetime.now(timezone.utc) - last_run_at).total_seconds() / 3600.0

    log(
        f"oldest published role: "
        f"{'unknown' if age_hours is None else f'{age_hours:.1f}h'}; "
        f"last local run: {'never' if last_run_age is None else f'{last_run_age:.1f}h ago'}"
    )

    requested = [r.strip() for r in (args.roles or "").split(",") if r.strip()]
    if requested:
        roles = [r for r in requested if r in ROLES]
        reason = "explicit --roles"
    elif args.force:
        roles = active
        reason = "--force"
    elif age_hours is None or age_hours > args.max_age_hours:
        if last_run_age is not None and last_run_age < args.min_gap_hours:
            log(f"data is stale but last run was {last_run_age:.1f}h ago; waiting")
            return 0
        roles = active
        reason = f"stale (>{args.max_age_hours}h)"
    else:
        log("data is fresh; nothing to do")
        return 0

    log(f"will scrape {roles} because {reason}")

    def role_command(role: str) -> List[str]:
        python = venv_python(venv_dir, role)
        if not os.path.exists(python):
            python = sys.executable
        return [
            python,
            os.path.join("automation", "run_source.py"),
            "--role", role,
            "--profile", os.path.join("profiles", f"{role}.json"),
            "--repo-dir", os.path.join(vendor_dir, role),
            "--out", os.path.join("artifacts", f"{role}.json"),
            "--no-validate",
            "--parallel-sources", "4",
            "--parallel-portals", "4",
        ]

    if args.dry_run:
        for role in roles:
            log("would run: " + " ".join(role_command(role)))
        if not args.no_publish:
            log(
                "would publish: "
                + " ".join([sys.executable, os.path.join("automation", "publish.py"),
                            "--artifacts", "artifacts", "--branch", "data"])
            )
        return 0

    with open(lock_path, "w", encoding="utf-8") as handle:
        handle.write(iso_now())

    publish_code = 0

    try:
        os.makedirs(artifacts, exist_ok=True)

        # Clear every role, not only the ones scraped now: publish would pick
        # up any leftover artifact and present it as today's data.
        try:
            for role in ROLES:
                for path in clear_role_artifacts(artifacts, role):
                    log(f"removed stale artifact {os.path.relpath(path, portal)}")
        except OSError as exc:
            log(f"could not clear old artifacts ({exc}); not scraping or publishing")
            return 1

        for role in roles:
            profile = read_profile(portal, role)
            repo = profile.get("repo")
            repo_dir = os.path.join(vendor_dir, role)

            if not os.path.isdir(repo_dir):
                if not repo:
                    log(f"{role}: no repo in profile; skipping")
                    continue
                log(f"{role}: cloning {repo}")
                if run(["git", "clone", "--depth", "1", f"https://github.com/{repo}.git", repo_dir], cwd=portal):
                    # A failed or timed-out clone can leave a partial folder
                    # that later runs would try to pull; remove it so the next
                    # run clones again.
                    shutil.rmtree(repo_dir, ignore_errors=True)
                    log(f"{role}: clone failed; skipping")
                    continue
            else:
                run(["git", "-C", repo_dir, "pull", "--ff-only", "--quiet"], cwd=portal)

            python = venv_python(venv_dir, role)
            if not os.path.exists(python):
                log(f"{role}: venv not found; using current interpreter (run install-agent.ps1 for a proper setup)")

            run(role_command(role), cwd=portal)

        if not args.no_publish:
            publish_code = run(
                [
                    sys.executable,
                    os.path.join("automation", "publish.py"),
                    "--artifacts", "artifacts",
                    "--branch", "data",
                    "--retention-days", str(args.retention_days),
                ],
                cwd=portal,
            )
            if publish_code != 0:
                log(f"publish failed (exit {publish_code}); the published data was not changed")
    finally:
        if os.path.exists(lock_path):
            os.remove(lock_path)
        os.makedirs(vendor_dir, exist_ok=True)
        with open(state_path, "w", encoding="utf-8") as handle:
            json.dump({"last_run": iso_now(), "roles": roles}, handle, indent=2)

    log("done")
    return 1 if publish_code else 0


if __name__ == "__main__":
    raise SystemExit(main())
