/*
 * The portals the Communications track covers, shown as the "batting order"
 * strip on /jobs/comms (components/RcbStadium.tsx, RcbPortals). Names match the
 * `source` each scraper writes.
 */

import type { Job } from "./types";

/** Every scraped portal for comms, in batting order. */
export const RCB_PORTALS = [
  "LinkedIn",
  "Naukri",
  "Indeed",
  "Foundit",
  "Shine",
  "Glassdoor",
  "Cutshort",
  "Wellfound",
  "Company Career Pages",
  "SimplyHired",
] as const;

/**
 * Instahyre answers automated requests with a bot check and lists jobs only to
 * signed-in candidates, so it is not scraped: its chip opens a search instead.
 */
export const INSTAHYRE_SEARCH =
  "https://www.instahyre.com/search-jobs/?q=internal+communications&location=Bangalore";

export interface PortalCount {
  name: string;
  count: number;
}

/** Every portal with its job count: the fixed order first (zeros kept), then any other source. */
export function portalLineup(jobs: Pick<Job, "source">[]): PortalCount[] {
  const counts = new Map<string, number>();
  for (const job of jobs) counts.set(job.source, (counts.get(job.source) ?? 0) + 1);
  const fixed: readonly string[] = RCB_PORTALS;
  const extra = [...counts.keys()].filter((name) => !fixed.includes(name)).sort();
  return [...fixed, ...extra].map((name) => ({ name, count: counts.get(name) ?? 0 }));
}
