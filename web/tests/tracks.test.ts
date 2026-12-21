import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { DEFAULT_PAUSED, ROLES } from "../lib/roles";
import {
  activeRoles,
  normalisePaused,
  parsePausedBody,
  pausedFromFile,
  pausedInput,
  samePaused,
} from "../lib/tracks";
import { resolvePaused } from "../lib/useTracks";

describe("paused role tracks", () => {
  it("pauses UI/UX and SDE until the owner saves a choice", () => {
    assert.deepEqual(DEFAULT_PAUSED, ["uiux", "sde"]);
    assert.deepEqual(pausedFromFile(null), { paused: ["uiux", "sde"], saved: false });
    // Malformed files fall back to the defaults, like automation/tracks.py.
    assert.deepEqual(pausedFromFile({ paused: "uiux" }).paused, ["uiux", "sde"]);
    assert.deepEqual(pausedFromFile([]).paused, ["uiux", "sde"]);
  });

  it("trusts a saved file, even an empty one", () => {
    assert.deepEqual(pausedFromFile({ paused: [] }), { paused: [], saved: true });
    assert.deepEqual(pausedFromFile({ paused: ["sde", "nope", "GENAI", "sde"] }).paused, ["genai", "sde"]);
  });

  it("accepts only known slugs from the owner's POST", () => {
    assert.deepEqual(parsePausedBody({ paused: ["sde", "uiux"] }), ["uiux", "sde"]);
    assert.deepEqual(parsePausedBody({ paused: [] }), []);
    assert.equal(parsePausedBody({ paused: ["uiux", "../x"] }), null);
    assert.equal(parsePausedBody({ paused: "uiux" }), null);
    assert.equal(parsePausedBody(null), null);
    assert.equal(parsePausedBody({ paused: Array(20).fill("ba") }), null);
  });

  it("builds the workflow input tracks.yml validates", () => {
    assert.equal(pausedInput(["sde", "uiux"]), "uiux,sde");
    assert.equal(pausedInput([]), "none");
    assert.match(pausedInput(["genai", "data", "uiux", "ba", "sde"]), /^(none|[a-z]+(,[a-z]+)*)$/);
  });

  it("lists the live roles in order", () => {
    assert.deepEqual(
      activeRoles(["uiux", "sde"]).map((role) => role.slug),
      ["genai", "data", "ba", "comms"],
    );
    assert.equal(activeRoles([]).length, ROLES.length);
    assert.ok(samePaused(["sde", "uiux"], ["uiux", "sde"]));
    assert.ok(!samePaused(["sde"], ["uiux", "sde"]));
    assert.deepEqual(normalisePaused(["ba", 3, null, "ba"]), ["ba"]);
  });

  it("keeps the owner's fresh save until the server catches up", () => {
    const pending = { paused: [] as never[], at: Date.now() };
    assert.deepEqual(resolvePaused(["uiux", "sde"], pending), { paused: [], keepPending: true });
    assert.deepEqual(resolvePaused([], pending), { paused: [], keepPending: false });
    assert.deepEqual(resolvePaused(["uiux"], null), { paused: ["uiux"], keepPending: false });
  });
});
