/**
 * The Communications track greets its candidate, Aditya, a Royal Challengers
 * fan, with a new line after every scrape. A greeting is an opener that names
 * him plus an odd, funny line: 25 openers × 41 lines = 1,025 greetings.
 *
 * The scrape's day in IST picks the greeting through a step that is coprime
 * with 1,025, so 1,025 consecutive scrape days (about 2.8 years of daily
 * scrapes) never repeat one, and the opener and the line both change from one
 * day to the next. Every visitor sees the same greeting for a scrape. A second
 * scrape on the same day moves on one for a browser that already saw the
 * day's greeting (pickGreeting). Fan-made copy: no official marks, no players.
 */

export const GREETING_NAME = "Aditya";

/** Every opener names Aditya. */
export const OPENERS: readonly string[] = [
  "Namaskara, Aditya!",
  "Psst, Aditya.",
  "Breaking news, Aditya:",
  "Aditya, sit down for this.",
  "Attention, Aditya:",
  "Dear Aditya (formal tone, you've earned it),",
  "Aditya! Aditya! (That's the crowd.)",
  "Official bulletin for Aditya:",
  "Hello from the scraper, Aditya.",
  "Aditya, quick stand-up:",
  "Field report for Aditya:",
  "Aditya, a word from the commentary box:",
  "Ahem. Aditya.",
  "Live from the stands, Aditya:",
  "Aditya, this message will not self-destruct:",
  "Press note for Aditya, embargo lifted:",
  "Oi, Aditya!",
  "Aditya, tea break's over:",
  "Fun fact, Aditya:",
  "Aditya, the scoreboard operator says:",
  "Weather update for Aditya:",
  "Aditya, from the desk of the scraper's PR team:",
  "Hey Aditya, no panic:",
  "Aditya, true story:",
  "Minutes of today's meeting, for Aditya:",
];

/** {n} is the number of new jobs in this scrape, {c} the number of companies. */
export const LINES: readonly string[] = [
  "A pigeon at the stadium delivered {n} new jobs and asked for a press pass.",
  "The scraper wore a red jersey to work. HR has questions. The jobs are below.",
  "Somewhere in Indiranagar, a filter coffee just went cold out of respect for this line-up.",
  "An auto driver agreed to go by meter today. Anything is possible, including this shortlist.",
  "The list was proofread by a very serious cat. It found no typos, only naps.",
  "Silk Board traffic moved one metre. The job board moved {n} roles. Progress everywhere.",
  "Today's openings were hand-picked, then double-checked by a nervous intern named Python.",
  "The scraper tried to write a press release about itself. Too humble. Here are the jobs instead.",
  "A recruiter somewhere just typed 'internal communications' and sighed dreamily.",
  "This scrape contains 0% spin, 100% storyline and a light drizzle of buzzwords.",
  "The stadium mascot is doing the wave alone in the car park. Out of joy. For you.",
  "Every job here passed the vibe check, the DRS check and the 'is this actually comms' check.",
  "The robots met at 3 AM, held a town hall and agreed these roles deserve you.",
  "{c} companies are in the stands holding handmade signs. Most are spelled correctly.",
  "Local scraper refuses to rest until Aditya gets an offer. More at eleven.",
  "Rain stopped play everywhere except this job board.",
  "The newsletter of the year is going to be written by someone. Spoiler: you.",
  "A coconut fell near the boundary rope. Unrelated, but the jobs are good today.",
  "The scraper has started calling its CSV files 'stakeholders'. It's been a long night.",
  "If job hunting were a test match, this is the session where the ball starts swinging.",
  "These jobs are fresher than the benne dosa queue at 8 AM.",
  "The scraper read a thousand job titles so you don't have to. It now dreams in 'synergy'.",
  "Today's line-up has more talent than a startup's custom emoji list.",
  "A cow on Outer Ring Road nodded at this list. That's basically an endorsement.",
  "The floodlights are on, the pitch is flat, and the bowlers are just recruiters with coffee.",
  "This list has been run past legal, brand and one extremely judgemental parrot.",
  "The scraper asked LinkedIn how it was doing. LinkedIn congratulated it on a work anniversary.",
  "Today's fresh roles arrived without a single 'circling back'. Historic.",
  "Plot twist: today the job hunts you.",
  "The ball cleared the stands, bounced off the metro and landed in your inbox as opportunities.",
  "Mercury is in retrograde, but the job market is in the powerplay.",
  "The scraper had three coffees and now speaks fluent corporate. Let's take this offline. Into an offer.",
  "A street dog guarded these listings overnight. Very professional. Paid in biscuits.",
  "Your fan club (population: one very loud scraper) has assembled.",
  "The jobs are sorted by match score, by company and, mysteriously, by mood.",
  "'Communications' has 14 letters, and today's list has zero boring ones.",
  "The third umpire zoomed in: these roles are clean, crisp and nowhere near a wide.",
  "An owl watched the scraper at 3 AM and asked, 'whoo is hiring?' {c} companies, apparently.",
  "The scraper practised its celebration in the mirror. It's ready. So are the jobs.",
  "Today's list: low on jargon, high on 'oh, this one is nice'.",
  "Ee Sala Offer Namde. The scraper said it first; the universe is catching up.",
];

/** How many different greetings there are. */
export const GREETING_COUNT = OPENERS.length * LINES.length;

/**
 * One scrape day to the next moves this many greetings on. Coprime with
 * GREETING_COUNT, so every day in a full cycle gets its own greeting; one more
 * than the opener count, so the opener and the line both change daily.
 */
export const DAY_STEP = OPENERS.length + 1;
const IST_OFFSET_MS = 330 * 60 * 1000;
const DAY_MS = 24 * 60 * 60 * 1000;

/** The scrape's day number in IST, or null for a missing or unreadable stamp. */
export function scrapeDay(generatedAt: string | null | undefined): number | null {
  if (!generatedAt) return null;
  const ms = Date.parse(generatedAt);
  if (Number.isNaN(ms)) return null;
  return Math.floor((ms + IST_OFFSET_MS) / DAY_MS);
}

/** The greeting number for a scrape stamp: the same for the whole IST day. */
export function greetingIndex(generatedAt: string | null | undefined): number {
  const day = scrapeDay(generatedAt);
  if (day === null) return 0;
  const index = (day * DAY_STEP) % GREETING_COUNT;
  return index < 0 ? index + GREETING_COUNT : index;
}

/** The greeting's text template: its opener and its line. */
export function greetingTemplate(index: number): string {
  const safe = ((index % GREETING_COUNT) + GREETING_COUNT) % GREETING_COUNT;
  return `${OPENERS[safe % OPENERS.length]} ${LINES[Math.floor(safe / OPENERS.length)]}`;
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
 * The greeting for this scrape. A new scrape that would show the greeting
 * this browser showed last (a second scrape on the same day) moves on one, so
 * a new scrape never repeats the previous greeting. Reloading the same scrape
 * keeps its greeting.
 */
export function pickGreeting(
  generatedAt: string | null | undefined,
  counts: GreetingCounts,
  seen: SeenGreeting | null = null,
): { text: string; index: number } {
  let index = greetingIndex(generatedAt);
  if (seen && generatedAt && seen.generatedAt !== generatedAt && seen.index === index) {
    index = (index + 1) % GREETING_COUNT;
  }
  if (seen && generatedAt && seen.generatedAt === generatedAt) index = seen.index;
  return { text: fillGreeting(greetingTemplate(index), counts), index };
}
