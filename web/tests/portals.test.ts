import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { INSTAHYRE_SEARCH, RCB_PORTALS, portalLineup } from "../lib/portals";

describe("Communications portal strip", () => {
  it("lists every portal the candidate asked for", () => {
    for (const name of ["LinkedIn", "Naukri", "Indeed", "Foundit", "Shine", "Glassdoor", "Cutshort", "Company Career Pages"]) {
      assert.ok((RCB_PORTALS as readonly string[]).includes(name), name);
    }
    assert.match(INSTAHYRE_SEARCH, /^https:\/\/www\.instahyre\.com\//);
  });

  it("keeps portals with no jobs, counts the rest and appends other sources", () => {
    const lineup = portalLineup([
      { source: "Naukri" },
      { source: "Naukri" },
      { source: "Remote OK" },
      { source: "LinkedIn" },
    ]);
    assert.equal(lineup.length, RCB_PORTALS.length + 1);
    assert.deepEqual(lineup.slice(0, 3), [
      { name: "LinkedIn", count: 1 },
      { name: "Naukri", count: 2 },
      { name: "Indeed", count: 0 },
    ]);
    assert.deepEqual(lineup.at(-1), { name: "Remote OK", count: 1 });
  });
});
