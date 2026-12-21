"""Paused role tracks: the defaults, the matrix, and tracks.json on the data branch."""

import json
import sys

import pytest

import matrix
import publish
import tracks
from roles import DEFAULT_PAUSED, ROLES
from test_publish_git import ba_payload, make_origin, run_main, sh


def test_profiles_pause_uiux_and_sde_by_default():
    assert DEFAULT_PAUSED == ("uiux", "sde")


def test_missing_or_broken_file_falls_back_to_the_defaults():
    assert tracks.parse_paused(None) == DEFAULT_PAUSED
    assert tracks.parse_paused("{not json") == DEFAULT_PAUSED
    assert tracks.parse_paused('{"paused": "uiux"}') == DEFAULT_PAUSED
    assert tracks.parse_paused("[]") == DEFAULT_PAUSED


def test_file_decides_once_present():
    assert tracks.parse_paused('{"paused": []}') == ()
    # Unknown slugs and duplicates are dropped; role order is kept.
    assert tracks.parse_paused('{"paused": ["sde", "nope", "SDE", "genai"]}') == ("genai", "sde")


def test_cli_list_accepts_none_and_rejects_unknown_roles():
    assert tracks.parse_cli_list("none") == ()
    assert tracks.parse_cli_list("") == ()
    assert tracks.parse_cli_list(" sde , uiux ") == ("uiux", "sde")
    with pytest.raises(ValueError):
        tracks.parse_cli_list("uiux;rm -rf /")


def test_matrix_skips_paused_roles_even_when_named():
    everything = [item["role"] for item in matrix.build_matrix("all")["include"]]
    assert everything == list(ROLES)
    active = [item["role"] for item in matrix.build_matrix("all", ("uiux", "sde"))["include"]]
    assert active == [role for role in ROLES if role not in ("uiux", "sde")]
    assert matrix.build_matrix("uiux", ("uiux",))["include"] == []
    assert [item["role"] for item in matrix.build_matrix("ba", ("uiux",))["include"]] == ["ba"]


def test_matrix_output_flags_an_empty_run(tmp_path, monkeypatch, capsys):
    path = tmp_path / "tracks.json"
    path.write_text(json.dumps({"paused": list(ROLES)}))
    monkeypatch.setattr(sys, "argv", ["matrix.py", "--role", "all", "--tracks", str(path)])
    matrix.main()
    out = capsys.readouterr().out.splitlines()
    assert out[-1] == "has_roles=false"
    # Never an empty include: GitHub rejects that even on a skipped job.
    assert json.loads(out[0].split("=", 1)[1])["include"]


def test_a_broken_file_keeps_github_output_clean(tmp_path, monkeypatch, capsys):
    path = tmp_path / "tracks.json"
    path.write_text("{oops")
    monkeypatch.setattr(sys, "argv", ["matrix.py", "--tracks", str(path)])
    matrix.main()
    out = capsys.readouterr().out.splitlines()
    # Every stdout line is a key=value pair GitHub can read.
    assert [line.split("=", 1)[0] for line in out] == ["matrix", "has_roles"]


def test_build_payloads_marks_paused_roles(tmp_path):
    previous = {"sde": json.dumps({**ba_payload(title="Software Engineer"), "role": "sde"})}
    payloads, statuses = publish.build_payloads(str(tmp_path), previous, 21, 7, False, ("sde",))
    assert statuses["sde"] == "paused"
    assert payloads["sde"]["jobs"]
    _, statuses = publish.build_payloads(str(tmp_path), previous, 21, 7, False, ())
    assert statuses["sde"] == "kept-previous"


def data_files(origin):
    listing = sh("ls-tree", "--name-only", "data", cwd=origin).stdout.decode().split()
    return sorted(listing)


def test_set_keeps_the_published_files_and_publish_keeps_tracks(tmp_path, monkeypatch):
    origin, work = make_origin(tmp_path)
    artifacts = tmp_path / "artifacts"
    artifacts.mkdir()
    (artifacts / "ba.json").write_text(json.dumps(ba_payload(), ensure_ascii=False), encoding="utf-8")
    assert run_main(monkeypatch, work, artifacts) == 0
    before = data_files(origin)

    # The switch: tracks.json is added, every published file stays.
    # Before the first save the defaults (uiux, sde) were paused: both resume.
    assert tracks.set_paused(str(work), "data", ("genai",), attempts=1) == ("uiux", "sde")
    assert data_files(origin) == sorted([*before, "tracks.json"])
    saved = json.loads(sh("show", "data:tracks.json", cwd=origin).stdout)
    assert saved["paused"] == ["genai"]
    # Still a single orphan commit.
    assert sh("rev-list", "--count", "data", cwd=origin).stdout.decode().strip() == "1"

    # The next publish rebuilds the branch and must carry tracks.json over.
    assert run_main(monkeypatch, work, artifacts) == 0
    assert "tracks.json" in data_files(origin)
    assert json.loads(sh("show", "data:tracks.json", cwd=origin).stdout)["paused"] == ["genai"]

    # Switching everything back on is an empty list, not a missing file.
    assert tracks.set_paused(str(work), "data", (), attempts=1) == ("genai",)
    # Saving the same state again resumes nothing.
    assert tracks.set_paused(str(work), "data", (), attempts=1) == ()
    assert json.loads(sh("show", "data:tracks.json", cwd=origin).stdout)["paused"] == []


def test_set_on_a_repo_without_a_data_branch(tmp_path):
    origin, work = make_origin(tmp_path)
    assert tracks.set_paused(str(work), "data", ("uiux", "sde"), attempts=1) == ()
    assert data_files(origin) == ["tracks.json"]


def test_resumed_roles_are_the_ones_switched_back_on():
    assert tracks.resumed_roles(("uiux", "sde"), ("sde",)) == ("uiux",)
    assert tracks.resumed_roles(("sde", "uiux"), ()) == ("uiux", "sde")
    assert tracks.resumed_roles((), ("uiux",)) == ()


def test_cli_writes_the_resumed_roles(tmp_path, monkeypatch):
    origin, work = make_origin(tmp_path)
    out = tmp_path / "resumed.txt"
    monkeypatch.setattr(sys, "argv", [
        "tracks.py", "set", "--paused", "sde", "--repo-dir", str(work), "--attempts", "1", "--resumed-file", str(out),
    ])
    assert tracks.main() == 0
    assert out.read_text().split() == ["uiux"]
