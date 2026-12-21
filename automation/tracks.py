#!/usr/bin/env python3
"""tracks.py — which role tracks are paused.

A paused role is not scraped (no runner in the daily workflow) and the site
hides its gate, card and tab. Its last published jobs stay on the data branch,
so switching it back on brings the dashboard back at once; the next daily run
refreshes it.

The state is `tracks.json` on the `data` branch:

    {"paused": ["uiux", "sde"], "updated_at": "2026-12-21T10:00:00+00:00"}

When the file is missing (before the owner first uses the switch), the
profiles decide: a role with "paused": true is paused (roles.DEFAULT_PAUSED).

The owner's hidden switch on the site dispatches .github/workflows/tracks.yml,
which runs `tracks.py set` to write the file. publish.py carries it forward
when it rebuilds the branch.

Usage:
    python automation/tracks.py show --file tracks.json
    python automation/tracks.py set --paused uiux,sde --branch data
    python automation/tracks.py set --paused none --branch data
"""

from __future__ import annotations

import argparse
import json
import os
import subprocess
import sys
import tempfile
from datetime import datetime, timezone
from typing import Any, Dict, Iterable, Optional, Tuple

from roles import DEFAULT_PAUSED, ROLES

TRACKS_FILE = "tracks.json"
GIT_TIMEOUT = 120


def normalise(slugs: Iterable[Any]) -> Tuple[str, ...]:
    """Known role slugs only, once each, in the site's role order."""
    wanted = {str(slug).strip().lower() for slug in slugs if isinstance(slug, str)}
    return tuple(role for role in ROLES if role in wanted)


def parse_paused(content: Optional[str]) -> Tuple[str, ...]:
    """Paused roles from the text of tracks.json; the defaults when it is missing.

    A file that is not valid also falls back to the defaults rather than
    switching every role on: a broken file must not restart paused scrapes.
    Warnings go to stderr: matrix.py's stdout is the workflow's $GITHUB_OUTPUT.
    """
    if content is None:
        return DEFAULT_PAUSED
    try:
        data = json.loads(content)
    except ValueError:
        print(f"[tracks] {TRACKS_FILE} is not valid JSON; using the profile defaults", file=sys.stderr)
        return DEFAULT_PAUSED
    if not isinstance(data, dict) or not isinstance(data.get("paused"), list):
        print(f"[tracks] {TRACKS_FILE} has no 'paused' list; using the profile defaults", file=sys.stderr)
        return DEFAULT_PAUSED
    return normalise(data["paused"])


def read_paused_file(path: Optional[str]) -> Tuple[str, ...]:
    """Paused roles from a tracks.json on disk; the defaults when there is none."""
    if not path or not os.path.exists(path):
        return parse_paused(None)
    with open(path, encoding="utf-8-sig") as handle:
        return parse_paused(handle.read())


def parse_cli_list(value: str) -> Tuple[str, ...]:
    """'uiux,sde' -> ('uiux', 'sde'); 'none' or '' -> (). Unknown slugs are an error."""
    items = [item.strip().lower() for item in (value or "").split(",") if item.strip()]
    if items == ["none"]:
        return ()
    unknown = sorted(set(items) - set(ROLES))
    if unknown:
        raise ValueError(f"unknown role(s): {', '.join(unknown)}; expected some of {', '.join(ROLES)}")
    return normalise(items)


def tracks_document(paused: Iterable[str], now: Optional[str] = None) -> str:
    stamp = now or datetime.now(timezone.utc).replace(microsecond=0).isoformat()
    return json.dumps({"paused": list(normalise(paused)), "updated_at": stamp}, indent=1) + "\n"


# ── Writing tracks.json onto the data branch ────────────────────────────────


def _git_env(extra: Optional[Dict[str, str]] = None) -> Dict[str, str]:
    env = {**os.environ, "GIT_TERMINAL_PROMPT": "0", "GCM_INTERACTIVE": "never"}
    if extra:
        env.update(extra)
    return env


def git(args: list[str], cwd: str, extra_env: Optional[Dict[str, str]] = None,
        stdin: Optional[str] = None, check: bool = True) -> subprocess.CompletedProcess:
    result = subprocess.run(
        ["git", *args],
        cwd=cwd,
        input=stdin,
        capture_output=True,
        encoding="utf-8",
        errors="replace",
        timeout=GIT_TIMEOUT,
        env=_git_env(extra_env),
    )
    if check and result.returncode != 0:
        raise RuntimeError(f"git {' '.join(args[:2])} failed: {result.stderr.strip()[:300]}")
    return result


def write_tracks_commit(repo_dir: str, base: str, document: str) -> str:
    """A new orphan commit: <base>'s files with tracks.json replaced.

    Built with plumbing in a private index, so the checkout is untouched and
    the data branch keeps its single-commit history (publish.py does the same).
    """
    with tempfile.TemporaryDirectory() as tmp:
        env = {"GIT_INDEX_FILE": os.path.join(tmp, "index")}
        if base:
            git(["read-tree", base], repo_dir, env)
        blob = git(["hash-object", "-w", "--stdin"], repo_dir, stdin=document).stdout.strip()
        git(["update-index", "--add", "--cacheinfo", f"100644,{blob},{TRACKS_FILE}"], repo_dir, env)
        tree = git(["write-tree"], repo_dir, env).stdout.strip()
    message = f"data: set paused role tracks to {json.loads(document)['paused'] or 'none'}"
    return git(["commit-tree", tree, "-m", message], repo_dir).stdout.strip()


def remote_head(repo_dir: str, branch: str) -> str:
    fetch = git(["fetch", "origin", f"+refs/heads/{branch}:refs/remotes/origin/{branch}"], repo_dir, check=False)
    if fetch.returncode != 0:
        print(f"[tracks] fetch of '{branch}' failed: {fetch.stderr.strip()[:300]}")
    found = git(["rev-parse", "--verify", "--quiet", f"refs/remotes/origin/{branch}^{{commit}}"], repo_dir, check=False)
    return found.stdout.strip() if found.returncode == 0 else ""


def paused_at(repo_dir: str, commit: str) -> Tuple[str, ...]:
    """The paused roles saved in <commit>; the defaults when it has no tracks.json."""
    if not commit:
        return parse_paused(None)
    shown = git(["show", f"{commit}:{TRACKS_FILE}"], repo_dir, check=False)
    return parse_paused(shown.stdout if shown.returncode == 0 else None)


def resumed_roles(before: Iterable[str], after: Iterable[str]) -> Tuple[str, ...]:
    """Roles paused before and live now, in role order."""
    live_now = set(before) - set(after)
    return tuple(role for role in ROLES if role in live_now)


def set_paused(
    repo_dir: str, branch: str, paused: Tuple[str, ...], attempts: int = 5
) -> Optional[Tuple[str, ...]]:
    """Write tracks.json onto <branch>, retrying when a publish moves it meanwhile.

    Returns the roles this switched back on (so the workflow can scrape them
    the same day), or None when the push kept failing.
    """
    document = tracks_document(paused)
    for attempt in range(1, attempts + 1):
        head = remote_head(repo_dir, branch)
        before = paused_at(repo_dir, head)
        commit = write_tracks_commit(repo_dir, head, document)
        push = git(
            ["push", f"--force-with-lease={branch}:{head}", "origin", f"{commit}:refs/heads/{branch}"],
            repo_dir,
            check=False,
        )
        if push.returncode == 0:
            resumed = resumed_roles(before, paused)
            print(f"[tracks] paused: {', '.join(paused) or 'none'} (saved to '{branch}')")
            print(f"[tracks] switched back on: {', '.join(resumed) or 'none'}")
            return resumed
        print(f"[tracks] push rejected ({attempt}/{attempts}): {push.stderr.strip()[:300]}")
    return None


def main() -> int:
    parser = argparse.ArgumentParser(description="Read or set the paused role tracks")
    sub = parser.add_subparsers(dest="command", required=True)

    show = sub.add_parser("show", help="Print the paused roles, comma separated")
    show.add_argument("--file", default=None, help="tracks.json read from the data branch, if any")

    setter = sub.add_parser("set", help="Save the paused roles to the data branch")
    setter.add_argument("--paused", required=True, help="Comma-separated role slugs, or 'none'")
    setter.add_argument("--branch", default="data")
    setter.add_argument("--repo-dir", default=".")
    setter.add_argument("--attempts", type=int, default=5)
    setter.add_argument(
        "--resumed-file",
        default=None,
        help="Write the roles this switched back on here, one per line (tracks.yml scrapes them)",
    )

    args = parser.parse_args()
    if args.command == "show":
        print(",".join(read_paused_file(args.file)))
        return 0

    try:
        paused = parse_cli_list(args.paused)
    except ValueError as exc:
        print(f"::error title=Bad input::{exc}")
        return 2
    git(["config", "user.name", "jobhunt-bot"], args.repo_dir, check=False)
    git(["config", "user.email", "jobhunt-bot@users.noreply.github.com"], args.repo_dir, check=False)
    resumed = set_paused(os.path.abspath(args.repo_dir), args.branch, paused, args.attempts)
    if resumed is None:
        return 1
    if args.resumed_file:
        with open(args.resumed_file, "w", encoding="utf-8") as handle:
            handle.write("".join(f"{role}\n" for role in resumed))
    return 0


if __name__ == "__main__":
    sys.exit(main())
