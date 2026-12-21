import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { isOwnerShortcut } from "../lib/shortcuts";

const chord = { altKey: true, shiftKey: true, ctrlKey: false, metaKey: false };

describe("owner shortcuts", () => {
  it("matches the physical key in any keyboard layout", () => {
    assert.ok(isOwnerShortcut({ ...chord, code: "KeyT", key: "T" }, "t"));
    // Alt+Shift switched Windows to another layout: same key, another character.
    assert.ok(isOwnerShortcut({ ...chord, code: "KeyT", key: "త" }, "t"));
    assert.ok(isOwnerShortcut({ ...chord, code: "KeyR", key: "र" }, "r"));
  });

  it("falls back to the character when no code is reported", () => {
    assert.ok(isOwnerShortcut({ ...chord, code: "", key: "T" }, "t"));
  });

  it("needs Alt and Shift, and leaves Ctrl or Meta combos alone", () => {
    assert.ok(!isOwnerShortcut({ ...chord, shiftKey: false, code: "KeyT", key: "t" }, "t"));
    assert.ok(!isOwnerShortcut({ ...chord, altKey: false, code: "KeyT", key: "T" }, "t"));
    assert.ok(!isOwnerShortcut({ ...chord, ctrlKey: true, code: "KeyT", key: "T" }, "t"));
    assert.ok(!isOwnerShortcut({ ...chord, metaKey: true, code: "KeyT", key: "T" }, "t"));
    assert.ok(!isOwnerShortcut({ ...chord, code: "KeyR", key: "R" }, "t"));
  });
});
