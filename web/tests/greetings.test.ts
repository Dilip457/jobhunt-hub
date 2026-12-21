import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  GREETING_COUNT,
  GREETING_NAME,
  LINES,
  OPENERS,
  fillGreeting,
  greetingIndex,
  greetingTemplate,
  pickGreeting,
} from "../lib/greetings";

const COUNTS = { fresh: 4, companies: 9 };

function stampFor(day: number, time = "03:40:00+05:30"): string {
  const date = new Date(Date.UTC(2026, 11, 22) + day * 86_400_000).toISOString().slice(0, 10);
  return `${date}T${time}`;
}

describe("Communications greetings", () => {
  it("every opener greets the candidate by name, with no duplicate parts", () => {
    for (const opener of OPENERS) assert.ok(opener.includes(GREETING_NAME), opener);
    assert.equal(new Set(OPENERS).size, OPENERS.length);
    assert.equal(new Set(LINES).size, LINES.length);
    assert.ok(GREETING_COUNT >= 1000, `only ${GREETING_COUNT} greetings`);
  });

  it("every scrape day for a full cycle gets its own greeting", () => {
    const texts = new Set<string>();
    for (let day = 0; day < GREETING_COUNT; day += 1) {
      texts.add(pickGreeting(stampFor(day), COUNTS).text);
    }
    assert.equal(texts.size, GREETING_COUNT);
  });

  it("the opener and the line both change from one day to the next", () => {
    for (let day = 0; day < 400; day += 1) {
      const today = greetingTemplate(greetingIndex(stampFor(day)));
      const tomorrow = greetingTemplate(greetingIndex(stampFor(day + 1)));
      const opener = OPENERS.find((item) => today.startsWith(item));
      const line = LINES.find((item) => today.endsWith(item));
      assert.ok(opener && line, today);
      assert.ok(!tomorrow.startsWith(opener), `opener repeats on day ${day}`);
      assert.ok(!tomorrow.endsWith(line), `line repeats on day ${day}`);
    }
  });

  it("the same scrape always gets the same greeting, whatever the clock zone", () => {
    assert.equal(greetingIndex("2026-12-22T03:40:00+05:30"), greetingIndex("2026-12-21T22:10:00Z"));
    assert.equal(greetingIndex("2026-12-22T03:40:00+05:30"), greetingIndex("2026-12-22T23:50:00+05:30"));
    assert.equal(greetingIndex(null), 0);
    assert.equal(greetingIndex("not a date"), 0);
  });

  it("fills the counts", () => {
    assert.equal(fillGreeting("{n} new, {c} companies, {n} again", { fresh: 7, companies: 3 }), "7 new, 3 companies, 7 again");
    for (let index = 0; index < GREETING_COUNT; index += 1) {
      assert.ok(!/[{}]/.test(fillGreeting(greetingTemplate(index), COUNTS)), greetingTemplate(index));
    }
  });

  it("a second scrape on the same day moves on; reloading keeps the greeting", () => {
    const morning = stampFor(3, "03:40:00+05:30");
    const evening = stampFor(3, "19:05:00+05:30");
    const first = pickGreeting(morning, COUNTS);
    const next = pickGreeting(evening, COUNTS, { generatedAt: morning, index: first.index });
    assert.notEqual(next.text, first.text);
    const again = pickGreeting(evening, COUNTS, { generatedAt: evening, index: next.index });
    assert.equal(again.text, next.text);
  });
});
