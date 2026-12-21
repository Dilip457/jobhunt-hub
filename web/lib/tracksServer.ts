import { readJsonFromDataBranch } from "./github";
import { pausedFromFile } from "./tracks";
import { createTtlCache } from "./ttlCache";
import type { TracksResponse } from "./types";

/** tracks.json on the data branch: written by .github/workflows/tracks.yml. */
export const TRACKS_FILE = "tracks.json";
export const TRACKS_CACHE_SECONDS = 30;

const tracksCache = createTtlCache<"tracks", TracksResponse>(TRACKS_CACHE_SECONDS * 1000);
// A GitHub hiccup must not bring paused gates back (or hide live ones): a
// failed read answers with the last value this instance saw.
let lastGood: TracksResponse | null = null;

async function loadTracks(): Promise<TracksResponse> {
  try {
    // null: the file does not exist yet, so the defaults apply.
    const file = await readJsonFromDataBranch<unknown>(TRACKS_FILE, { noStore: true });
    lastGood = pausedFromFile(file);
    return lastGood;
  } catch {
    return lastGood ?? pausedFromFile(null);
  }
}

/** The paused role tracks. `fresh` skips the cache; only honour it with the refresh key. */
export function getPausedRoles(options: { fresh?: boolean } = {}): Promise<TracksResponse> {
  return tracksCache.get("tracks", loadTracks, options);
}
