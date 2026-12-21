/**
 * The Communications track greets its candidate, Aditya, a Royal Challengers
 * fan, with a new line after every scrape. The line is picked from the scrape's
 * own generated_at stamp, so every visitor sees the same greeting for a scrape
 * and the next scrape brings a new one. Fan-made copy: no official marks.
 */

export const GREETING_NAME = "Aditya";

/** {n} is the number of new jobs in this scrape, {c} the number of companies. */
export const GREETINGS: readonly string[] = [
  "Namaskara, Aditya! Fresh jobs just walked out to bat, padded up and ready.",
  "Breaking, Aditya: sources confirm {n} new comms roles. Press release to follow. Possibly as a Kannada rap.",
  "Aditya, the scraper just hit a six over the Chinnaswamy roof. {n} jobs landed in your lap.",
  "MEMO. To: Aditya. Subject: Ee Sala Offer Namde. Body: scroll down. Regards, the scraper.",
  "Hold the front page, Aditya: {c} companies want a storyteller with a lyricist's ear.",
  "Aditya, the crowd is chanting your name. Okay, it's the scraper. But it's very enthusiastic.",
  "Powerplay done, Aditya: {n} fresh openings, zero wides, zero no-balls.",
  "DRS review complete, Aditya. Every job on this list is NOT OUT.",
  "The cup came home, Aditya. Next trophy for the cabinet: an offer letter.",
  "Stakeholders aligned, floodlights on, tone on-brand. Today's line-up is ready, Aditya.",
  "Red alert, Aditya, the good kind: {n} new roles just reached the boundary rope.",
  "Strategic time-out, Aditya. Grab a filter coffee, the scraper already did the running.",
  "Aditya, your engagement rate is up again. (We counted {n} new jobs. It's science.)",
  "Scorecard for Aditya: {n} new jobs, {c} companies and one very loud fan section.",
  "Copy approved, proofread twice, Aditya. Now go write the cover letter of the season.",
  "Aditya, the town hall is packed and every seat is a recruiter. Mic check: {n} new roles.",
  "Super over, Aditya: {n} new jobs, one bowler, and the scraper refuses to bowl a dot ball.",
  "Aditya, your internal comms newsletter has one headline today: Ee Sala Cup Namde. Also, jobs.",
  "Floodlights, red jerseys, {c} companies in the stands. Walk out to bat, Aditya.",
  "Aditya, the third umpire has checked every angle: these roles are a clean catch.",
];

/** A small stable hash (FNV-1a), so a scrape stamp always maps to the same line. */
function hash(text: string): number {
  let value = 0x811c9dc5;
  for (let index = 0; index < text.length; index += 1) {
    value ^= text.charCodeAt(index);
    value = Math.imul(value, 0x01000193) >>> 0;
  }
  return value;
}

/** The greeting index for a scrape stamp. */
export function greetingIndex(generatedAt: string | null | undefined): number {
  if (!generatedAt) return 0;
  return hash(generatedAt) % GREETINGS.length;
}

export interface GreetingCounts {
  fresh: number;
  companies: number;
}

export function fillGreeting(template: string, counts: GreetingCounts): string {
  return template.replaceAll("{n}", String(counts.fresh)).replaceAll("{c}", String(counts.companies));
}

/** What the browser remembers about the last greeting it showed. */
export interface SeenGreeting {
  generatedAt: string;
  index: number;
}

/**
 * The greeting for this scrape. A new scrape whose stamp happens to hash to
 * the line shown last time moves on one, so a new scrape never repeats the
 * previous greeting on the same browser.
 */
export function pickGreeting(
  generatedAt: string | null | undefined,
  counts: GreetingCounts,
  seen: SeenGreeting | null = null,
): { text: string; index: number } {
  let index = greetingIndex(generatedAt);
  if (seen && generatedAt && seen.generatedAt !== generatedAt && seen.index === index) {
    index = (index + 1) % GREETINGS.length;
  }
  if (seen && generatedAt && seen.generatedAt === generatedAt) index = seen.index;
  return { text: fillGreeting(GREETINGS[index], counts), index };
}
