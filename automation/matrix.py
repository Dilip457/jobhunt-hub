#!/usr/bin/env python3
"""Emit the GitHub Actions matrix for the requested roles.

Roles and their vendor repos come from profiles/*.json (see roles.py). A
profile can pin its vendor repo with "repo_ref": "<commit sha or tag>"; an
empty ref checks out the default branch.

Paused role tracks (tracks.py) get no runner, whether the run asked for "all"
or named the role, so a paused track costs no Actions minutes. When nothing
is left, `has_roles=false` and the workflow skips its scrape and publish jobs.
"""

from __future__ import annotations

import argparse
import json
import sys
from typing import Iterable

from roles import REFS, REPOS
from tracks import read_paused_file


def build_matrix(role: str, paused: Iterable[str] = ()) -> dict:
    skip = set(paused)
    roles = list(REPOS) if role in ("", "all", None) else [role]
    if not any(slug in REPOS for slug in roles):
        roles = list(REPOS)
    include = [
        {"role": slug, "repo": REPOS[slug], "ref": REFS.get(slug, "")}
        for slug in roles
        if slug in REPOS and slug not in skip
    ]
    return {"include": include}


def main() -> None:
    parser = argparse.ArgumentParser()
    parser.add_argument("--role", default="all")
    parser.add_argument("--tracks", default=None, help="tracks.json from the data branch, if any")
    args = parser.parse_args()
    paused = read_paused_file(args.tracks)
    matrix = build_matrix(args.role, paused)
    has_roles = bool(matrix["include"])
    # stdout goes to $GITHUB_OUTPUT; the log line goes to stderr.
    print(f"[matrix] paused: {', '.join(paused) or 'none'}; "
          f"scraping: {', '.join(item['role'] for item in matrix['include']) or 'nothing'}", file=sys.stderr)
    if not has_roles:
        # An empty matrix is an error even on a skipped job; the jobs below are
        # skipped through has_roles, so this placeholder never runs.
        matrix = {"include": [{"role": "none", "repo": "", "ref": ""}]}
    print("matrix=" + json.dumps(matrix))
    print("has_roles=" + ("true" if has_roles else "false"))


if __name__ == "__main__":
    main()
