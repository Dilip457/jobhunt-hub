import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { GREETINGS, GREETING_NAME, fillGreeting, greetingIndex, pickGreeting } from "../lib/greetings";

describe("Communications greetings", () => {
  it("every line greets the candidate by name", () => {
    assert.ok(GREETINGS.length >= 15);
    for (const line of GREETINGS) assert.ok(line.includes(GREETING_NAME), line);
    assert.equal(new Set(GREETINGS).size, GREETINGS.length);
  });

  it("the same scrape always gets the same line", () => {
    const stamp = "2026-12-21T09:30:00+05:30";
    assert.equal(greetingIndex(stamp), greetingIndex(stamp));
    assert.equal(greetingIndex(null), 0);
  });

  it("different scrapes spread over the pool", () => {
    const seen = new Set<number>();
    for (let day = 1; day <= 28; day += 1) {
      seen.add(greetingIndex(`2026-12-${String(day).padStart(2, "0")}T09:30:00+05:30`));
    }
    assert.ok(seen.size >= 10, `only ${seen.size} distinct lines over 28 scrapes`);
  });

  it("fills the counts", () => {
    assert.equal(fillGreeting("{n} new, {c} companies, {n} again", { fresh: 7, companies: 3 }), "7 new, 3 companies, 7 again");
  });

  it("a new scrape never repeats the line this browser showed last", () => {
    const counts = { fresh: 4, companies: 9 };
    const first = pickGreeting("2026-12-20T09:30:00+05:30", counts);
    // A later stamp that hashes to the same index still moves on.
    let later = "";
    for (let minute = 0; minute < 600 && !later; minute += 1) {
      const stamp = `2026-12-21T09:${String(minute % 60).padStart(2, "0")}:${String(Math.floor(minute / 60)).padStart(2, "0")}+05:30`;
      if (greetingIndex(stamp) === first.index) later = stamp;
    }
    assert.ok(later, "no colliding stamp found");
    const next = pickGreeting(later, counts, { generatedAt: "2026-12-20T09:30:00+05:30", index: first.index });
    assert.notEqual(next.index, first.index);
    // Reloading the same scrape keeps the line it showed.
    const again = pickGreeting(later, counts, { generatedAt: later, index: next.index });
    assert.equal(again.index, next.index);
  });
});
