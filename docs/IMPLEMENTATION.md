# Implementation — JobHunt Hub

This document explains how the system is implemented, file by file, and how to run, deploy and troubleshoot it.

For the high-level design, see [Architecture](ARCHITECTURE.md).

---

## 1. Prerequisites

### Required

| Requirement | Notes |
|---|---|
| GitHub account + repository | Hosts code, Actions and the `data` branch |
| Vercel account | Free Hobby plan is sufficient |
| Python 3.11 | GitHub Actions uses 3.11; the same version is recommended locally |
| Node.js 20+ | For the Next.js app |
| Git | For local development and publishing |

### Optional

| Requirement | Use |
|---|---|
| Cloudflare WARP | Indeed / SimplyHired access; installed by the workflow |
| Local PC agent | Residential-IP fallback for Indeed; not required |

No database, paid domain, proxy subscription, or portal account is needed for the core flow.

---

## 2. Repository map

```text
jobhunt-hub/
├─ .github/
│  └─ workflows/
│     ├─ scrape.yml              # cron + manual dispatch + scrape/warp/publish
│     └─ tracks.yml              # saves the paused role tracks (tracks.json)
├─ automation/
│  ├─ run_source.py              # run a vendor repo with portal overrides, then export
│  ├─ portal_scrapers.py         # direct Naukri/Foundit/Indeed/Shine/SimplyHired scrapers (+ IIBA, Wellfound, Cutshort)
│  ├─ api_sources.py             # company career boards + keyless feeds
│  ├─ export.py                  # SQLite → compact public JSON
│  ├─ publish.py                 # merge artifacts + force-push the `data` branch
│  ├─ matrix.py                  # role → vendor repo matrix for Actions (skips paused roles)
│  ├─ tracks.py                  # paused role tracks: parse / write tracks.json
│  ├─ companies.json             # company career boards
│  ├─ validate_companies.py      # check companies.json against the live feeds
│  ├─ requirements.txt           # portal scraper dependencies
│  ├─ agent.py                   # optional local residential-IP agent
│  ├─ install-agent.ps1          # optional Windows scheduled task setup
│  └─ run-agent.ps1              # optional scheduled task entry point
├─ profiles/
│  ├─ genai.json                 # GenAI role keywords, sources, limits
│  ├─ data.json                  # Data Engineering profile
│  ├─ uiux.json                  # UI/UX profile
│  ├─ ba.json                    # Business Analyst profile (entry-level first)
│  ├─ sde.json                   # Software Development Engineer profile (3-8 years, 10 portals)
│  └─ comms.json                 # Communications profile (4-10 years, Bengaluru + remote/hybrid)
├─ vendor/                       # cloned at runtime, not committed
├─ web/                          # Next.js 15 app (Vercel Root Directory)
│  ├─ app/
│  │  ├─ page.tsx                # cinematic intro (/)
│  │  ├─ jobs/[role]/page.tsx    # pre-rendered dashboards
│  │  ├─ globals.css
│  │  └─ api/
│  │     ├─ jobs/route.ts
│  │     ├─ refresh/route.ts
│  │     ├─ status/route.ts
│  │     └─ tracks/route.ts      # paused role tracks: GET (public) / POST (owner)
│  ├─ components/
│  │  ├─ CinematicIntro.tsx      # Three.js scene, camera and transitions
│  │  ├─ IntroPage.tsx           # dynamic loader for the cinematic
│  │  ├─ IntroBoot.tsx           # clean boot screen; no greeting or role cards
│  │  ├─ StaticIntro.tsx         # reduced-motion / WebGL / load fallback
│  │  ├─ RoleDestinations.tsx    # accessible destination cards
│  │  ├─ JobDashboard.tsx        # route-driven dashboard
│  │  ├─ RoleSwitcher.tsx
│  │  ├─ Filters.tsx
│  │  ├─ JobCard.tsx
│  │  ├─ UpdatesTicker.tsx
│  │  ├─ HeroGate.tsx
│  │  ├─ BestMatch.tsx
│  │  ├─ MatchSignal.tsx
│  │  ├─ StatsBar.tsx
│  │  ├─ ConfirmRefresh.tsx
│  │  ├─ RefreshPanel.tsx
│  │  ├─ TrackSwitch.tsx         # owner's hidden role-track switch (Alt+Shift+T)
│  │  └─ ...
│  ├─ lib/
│  │  ├─ github.ts               # GitHub Contents API + workflow dispatch/status
│  │  ├─ tracks.ts               # paused-track rules shared by server and browser
│  │  ├─ tracksServer.ts         # reads tracks.json (cached)
│  │  ├─ useTracks.ts            # browser store + hook for the paused tracks
│  │  ├─ origin.ts               # same-origin check for the owner's POST routes
│  │  ├─ service.ts              # role/manifest loading + seed fallback
│  │  ├─ fallback.ts             # seed JSON fallback
│  │  ├─ prefetch.ts             # dashboard prefetch during the intro transition
│  │  ├─ roles.ts                # role metadata
│  │  ├─ types.ts                # RoleSlug, Job, RoleData, Manifest, RunState
│  │  └─ utils.ts                # dates, score tiers, filters
│  ├─ public/models/student/
│  │  └─ student.glb, scene.webp, portrait.webp, ATTRIBUTION.txt
│  └─ data/                      # seed JSON used before the first live scrape
├─ docs/
│  ├─ ARCHITECTURE.md
│  └─ IMPLEMENTATION.md
└─ README.md
```

`vendor/` is not committed; the workflow checks out each scraper repo at run time.

---

## 3. GitHub Actions workflow

File: `.github/workflows/scrape.yml`

### 3.1 Triggers

```yaml
on:
  schedule:
    - cron: "30 21 * * *"     # 03:00 IST (21:30 UTC previous day)
  workflow_dispatch:
    inputs:
      role:
        type: choice
        options: [all, genai, data, uiux, ba, sde, comms]
        default: all
```

### 3.2 Permissions and concurrency

```yaml
permissions:
  contents: read            # every job by default

concurrency:
  group: jobhunt-scrape-${{ inputs.role || 'all' }}
  cancel-in-progress: false
```

- The token is read-only for `prepare`, `scrape` and `warp`, which run third-party code (vendor repos and their unpinned `requirements.txt`). Their checkouts also set `persist-credentials: false`, so no token is left in `.git/config` for that code to read.
- Only `publish` gets `permissions: contents: write`, which it needs to force-push the `data` branch. Its checkout keeps the default persisted credentials because `publish.py` pushes through `origin`.
- Runs queue **per role**: the scheduled run has no inputs and shares the `all` queue with a manual `all`. GitHub keeps one pending run per group, so a shared group used to cancel a pending run for one role when another role was dispatched. Runs for different roles can now overlap; when two publish at once, the loser's `--force-with-lease` push is rejected and `publish.py` re-reads the `data` branch and merges again (`--attempts 5`).

### 3.3 `prepare` job

- `timeout-minutes: 5`

1. Checks out the portal repository into `portal/`.
2. Fetches `tracks.json` from the `data` branch, if it exists (`continue-on-error`; a missing
   file means the `"paused"` flags in `profiles/` decide), and logs the paused roles.
3. Runs (the input is passed as the `ROLE` environment variable, never pasted into the script):

```bash
python automation/matrix.py --role "$ROLE" --tracks tracks.json >> "$GITHUB_OUTPUT"
```

Paused roles are left out of the matrix whether the run asked for `all` or named the role.
It also writes `has_roles`; when it is `false` (every requested role paused), `scrape`, `warp`
and `publish` are skipped (`if: needs.prepare.outputs.has_roles == 'true'`). The matrix then
carries one placeholder entry, because GitHub rejects an empty matrix even on a skipped job.

`matrix.py` maps roles to vendor repos:

```python
REPOS = {
    "genai": "Dilip457/Job-Hunt-for-GenAI-Profile",
    "data":  "Dilip457/DataEngineer_JobHunt",
    "uiux":  "Dilip457/UI-UX-Job_Hunt",
    # BA reuses the UI/UX vendor pipeline with BA config/scoring patches.
    "ba":    "Dilip457/UI-UX-Job_Hunt",
}
```

`all` produces every live role (today `genai`, `data`, `ba`); a specific role produces one, or
none when it is paused.

### 3.4 `scrape` job

- `needs: prepare`
- `timeout-minutes: 75`
- `strategy.fail-fast: false`
- `strategy.max-parallel: 5` → **all roles run at once**, one runner each

Steps:

1. Checkout the portal into `portal/`.
2. Checkout the vendor repo for `matrix.role` into `vendor/<role>/`.
3. Install Python 3.11 and the vendor `requirements.txt`.
4. Install `automation/requirements.txt` and Playwright Chromium.
5. Fetch the previously published `<role>.json` from the public `data` branch into `previous/` (`git fetch --depth=1 origin data`, anonymous; missing on a first run, and the step is `continue-on-error`). See 4.6.1.
6. Run:

```bash
python automation/run_source.py \
  --role "<role>" \
  --profile "profiles/<role>.json" \
  --repo-dir "$GITHUB_WORKSPACE/vendor/<role>" \
  --out "artifacts/<role>.json" \
  --no-playwright \
  --no-apis \
  --no-validate \
  --parallel-sources 4 \
  --parallel-portals 4 \
  --previous "previous/<role>.json"
```

7. Upload the artifact (always, even on failure):

```text
portal/artifacts/<role>.json
portal/artifacts/<role>.json.status.json
```

Artifact name: `jobs-<role>`; retention: 14 days.

**Important:** `--no-playwright` removes the *vendor* Playwright source from the profile. It does **not** disable Playwright inside `portal_scrapers.py`; Naukri still uses real Chrome.

**Important:** `--no-apis` disables `api_sources.py` (Remotive, Himalayas, Remote OK, We Work Remotely, ATS) inside the main scrape. The vendor repo's `linkedin` and `company_pages` sources still run because they are listed in the profile.

### 3.5 `warp` job

- `needs: prepare`
- `timeout-minutes: 12`
- `continue-on-error: true`
- `strategy.max-parallel: 5` → all roles at once

Steps:

1. Checkout the portal.
2. Install lightweight dependencies: `requests`, `beautifulsoup4`, `lxml`, `curl_cffi`.
3. Fetch the previously published `<role>.json` into `previous/`, as in the `scrape` job.
4. Install and connect Cloudflare WARP:
   - add the Cloudflare apt repository
   - `warp-cli registration new`
   - `warp-cli mode warp`
   - `warp-cli connect`
5. Run:

```bash
WARP_SYSTEM=1 python automation/portal_scrapers.py \
  --role "<role>" \
  --profile "profiles/<role>.json" \
  --out "artifacts/<role>.warp.json" \
  --sites indeed simplyhired \
  --max-days 14 \
  --max-page-fetches 200 \
  --previous "previous/<role>.json"
```

6. Disconnect WARP (always).
7. Upload `jobs-<role>-warp` (always, if present).

WARP is best-effort. If it fails to connect, the main scrape still publishes.

### 3.6 `publish` job

- `needs: [prepare, scrape, warp]`
- `if: always() && needs.prepare.outputs.has_roles == 'true'`
- `timeout-minutes: 10`, so a hung push cannot hold the role's queue for GitHub's 6-hour default
- `permissions: contents: write` (the only job with it)
- Checks out the portal with `fetch-depth: 0`
- Downloads all artifacts with `merge-multiple: true`
- Runs:

```bash
python automation/publish.py --artifacts artifacts --branch data --retention-days 21 --unseen-days 7 --attempts 5
```

The `if: always()` means publishing can happen even when a scrape or WARP job failed or was cancelled.

### 3.7 `tracks.yml` (role-track switch)

- `workflow_dispatch` only, input `paused`: role slugs separated by commas, or `none`
- Top-level `permissions: contents: read`; the one job `save` has `contents: write` (it keeps
  the checkout's persisted token to push the `data` branch, like `publish`) and `actions: write`
  (to start `scrape.yml` for a resumed track)
- `concurrency: jobhunt-tracks`, `cancel-in-progress: false`: the latest pending choice wins
- `timeout-minutes: 5`
- The input reaches the script as the `PAUSED` environment variable and must match
  `^(none|[a-z]+(,[a-z]+)*)$`; `tracks.py` then rejects unknown slugs.

```bash
python automation/tracks.py set --paused "$PAUSED" --branch data --attempts 5 \
  --resumed-file resumed.txt
# then, for each role in resumed.txt (paused before, live now):
gh workflow run scrape.yml --repo "$GITHUB_REPOSITORY" --ref "$GITHUB_REF_NAME" -f role="$role"
```

`resumed.txt` compares the `tracks.json` being replaced (or the profile defaults, before the
first save) with the new list, so a resumed track is scraped the same day instead of waiting
for 03:00 IST. Saving the same state again starts nothing.

`tracks.py set` builds a new orphan commit from the current `data` tree with `tracks.json`
replaced (git plumbing in a private index: `read-tree`, `hash-object`, `update-index`,
`write-tree`, `commit-tree`) and pushes it with `--force-with-lease`, retrying when a publish
moved the branch meanwhile. Every other file on the branch is kept.

The site dispatches it from `POST /api/tracks` (section 6.5.1). By hand: **Actions → Role
tracks → Run workflow**.

---

## 4. Scraper internals

### 4.1 Role profiles

Files: `profiles/genai.json`, `profiles/data.json`, `profiles/uiux.json`, `profiles/ba.json`, `profiles/sde.json`, `profiles/comms.json`

| Field | Meaning |
|---|---|
| `role` | Role slug |
| `label` | Display label |
| `repo` | Vendor scraper repository |
| `db` | SQLite database filename in the vendor repo |
| `sources` | Vendor sources to run |
| `playwright` | Whether to add the vendor `playwright` source |
| `keywords` | Search queries |
| `cities` | Target cities |
| `min_score` | Minimum match score |
| `max_days` | Freshness window in days |
| `paused` | `true`: the track is paused until the owner switches it on (only used before `tracks.json` exists; see 3.7). Set for `uiux` and `sde` |

Current values:

| Role | Vendor sources | Playwright | Keywords |
|---|---|---|---|
| `genai` | `playwright`, `linkedin`, `company_pages` | yes | Generative AI Engineer, LLM Engineer, Machine Learning Engineer, AI Engineer |
| `data` | `playwright`, `linkedin`, `company_pages` | yes | Data Engineer, Big Data Engineer, PySpark Developer, Cloud Data Engineer |
| `uiux` | `linkedin`, `company_pages` | no | Product Designer, UX Designer, UI Designer, Interaction Designer |
| `ba` | `linkedin`, `company_pages` | no | Business Analyst, Data Analyst, Business Systems Analyst, Junior Business Analyst, Business Analyst Fresher, Junior Data Analyst |
| `comms` | `company_pages`, `linkedin`, `naukri`, `indeed`, `foundit`, `shine`, `timesjobs`, `wellfound` | no | Internal, Corporate, External and Marketing Communications, Internal Communications Lead, Communications Specialist, Employee Communications, Communications Manager |

`comms` has `skill_keywords` (the specialist and manager variants of those titles, People and Culture Communications, Executive Communications, Employer Branding, Public Relations), cities Bangalore, Remote, Hyderabad and Mumbai, `min_score: 18` and `max_days: 21`, and no `paused` flag: it is live by default. Its scoring and title rules are in ARCHITECTURE.md §4.2.3.

`ba` also has `skill_keywords` (requirement gathering, BRD/FRD, user stories, GAP analysis, process mapping, UAT, SQL, Power BI, Tableau, JIRA/Confluence, Agile/Scrum) and four cities (Hyderabad, Bangalore, Pune, Mumbai). It uses `min_score: 18` and `max_days: 21`.

All profiles except `ba` use `min_score: 20` and `max_days: 14`.

### 4.2 `run_source.py`

The wrapper treats the vendor repos as **read-only**. It patches them in memory, runs their pipeline, and exports their SQLite database.

#### Configuration overrides

- Pan-India locations: India, Remote, Hyderabad, Bangalore, Pune, Mumbai, Chennai, Gurgaon, Noida, Delhi, Kolkata.
- No excluded locations.
- Experience filter disabled (0–30 years); the scoring engine never hard-rejects on experience.
- `MAX_DAYS_OLD` from the profile.
- `MAX_WORKERS = 8`.
- Dashboard generation disabled.
- Link validation disabled when `--no-validate` is passed.
- LinkedIn geo IDs patched for India/Hyderabad/Bangalore.
- Vendor Playwright search URLs built from the role keywords and cities.
- For `ba`: replace the shared UI/UX vendor's `SEARCH_KEYWORDS`, `SKILL_SEARCH_KEYWORDS`, `TARGET_ROLES`, `RESUME_PROFILE`, high/medium weight keywords, role/tool scoring and company-page title filter with BA versions.

#### Execution order

```text
1. Load profile (if provided)
2. Import vendor config, patch it
3. Import vendor scoring engine, patch it
4. Import vendor main pipeline
5. Run JobSearchPipeline(sources=...)
6. Export the vendor SQLite DB via export.py
7. Merge direct portal scraper results (unless --no-portal)
8. Merge optional API/ATS results (unless --no-apis)
9. Write artifacts/<role>.json and .status.json
```

#### CLI

```bash
python automation/run_source.py \
  --role uiux \
  --profile profiles/uiux.json \
  --repo-dir vendor/uiux \
  --out artifacts/uiux.json \
  [--no-playwright] \
  [--no-portal] \
  [--no-apis] \
  [--no-ats] \
  [--no-validate] \
  [--min-score 20] \
  [--max-days 14] \
  [--limit 800]
```

### 4.3 `portal_scrapers.py`

Direct, account-free scrapers. Each fetcher returns a list of normalized job dicts from `build_job()`.

| Portal | Transport | Request | Parsing |
|---|---|---|---|
| **Shine** | `requests` (HTTP) | `https://www.shine.com/job-search/<query>-jobs-in-<city>[-2]` | `article[itemprop="itemListElement"]`; title from `[itemprop="name"] a` (an `h2` since Shine's late-2026 layout, an `h3` before; the old `h3`-only selector returned 0 jobs for every role); location and experience from the meta items labelled by their `#result-card-icon-pin` / `-briefcase` icons (`_shine_meta`); company, posted text |
| **Foundit** | `requests` (JSON API) | `GET https://www.foundit.in/middleware/jobsearch` with `query`, `locations`, `start=0/15`, `limit=15`, `sort=1` | `jobSearchResponse.data`; builds `/job/<jobId>` URLs; timestamps from `createdAt` |
| **Naukri** | Playwright + real Chrome | `https://www.naukri.com/<query>-jobs-in-<city>` | `div.srp-jobtuple-wrapper`; `.title`, `.comp-name`, `.locWdth`, `.job-post-day` |
| **Indeed** | `curl_cffi` first, Playwright fallback | desktop, mobile and SEO variants of `in.indeed.com` | `div.job_seen_beacon`; `h3.jobTitle a`; job key from `data-jk` or `?jk=` |
| **SimplyHired** | `curl_cffi` through WARP | `https://www.simplyhired.co.in/search?q=...&l=...` | `div[data-testid="searchSerpJob"]` |
| **IIBA Career Center** (BA only) | `requests` (HTTP) | `https://careercenter.iiba.org/jobs?keywords=...&location=India` | legacy `div.job-tile` hidden inputs, or v3 `div.job-card[data-job-id]` with `.job-title`, `.company-name`, `.meta-location` |
| **Wellfound** (BA, Communications) | `requests` (HTTP) | `WELLFOUND_ROLE_URLS`: `/role/r/business-analyst`; `/role/r/communications-manager` and `/role/r/public-relations-manager` | `__NEXT_DATA__` Apollo state: `JobListingSearchResult` + `StartupResult`; India and unrestricted remote only |
| **Cutshort** (Communications only) | `requests` (HTTP) | `https://cutshort.io/jobs/<slug>-jobs` for `CUTSHORT_SLUGS` (internal-communications, corporate-communications, public-relations, marketing-communications, communications-manager) | `__NEXT_DATA__` → `dehydratedState.queries[].state.data.data.pageData.jobs` (50 per page, newest first): `headline`, `companyDetails.name`, `locations`, `remoteType` (`remote_only` → Remote, hybrid → "(Hybrid)"), `expRange` (board experience), `sanitizedComment` + `allSkills` (description), `jobFactSummary.postedDate`, else the MongoDB `_id` creation time. Older listings stay on the page; the max-days cutoff drops them |

Instahyre is not scraped: its search API answers 503 and the site shows a Cloudflare bot challenge to automated browsers, and its listings are for signed-in candidates, so it is left out of the comms portal list.

#### Browser setup

`_open_browser()` launches Playwright Chromium with:

- `channel="chrome"` when available (Naukri accepts real Chrome; the bundled headless shell is often rejected)
- a desktop user agent and locale
- automation-evasion and sandbox flags suitable for CI

`WARP_PROXY` is applied to `curl_cffi` HTTP requests, not to the Playwright browser. The WARP job relies on the system tunnel (`WARP_SYSTEM=1`) instead.

#### WARP handling

- `WARP_SYSTEM=1` means the machine's traffic is routed through the system WARP tunnel.
- `WARP_PROXY` can point to an explicit proxy instead.
- Indeed probes for an accepted WARP exit IP and reconnects a limited number of times.
- SimplyHired skips itself when neither WARP route is configured.

#### Collection and filtering

`collect_portal_jobs()`:

1. Runs the selected fetchers (`sites`).
2. Drops jobs below `min_score`.
3. De-duplicates by canonical URL.
4. De-duplicates by `(company, title, location)` when all three are non-empty.
5. Drops jobs older than `max_days` based on `posted_date`.
6. Returns the combined list.

`merge_portal_jobs()` merges portal results into the vendor payload by canonical URL, recomputes source counts, and sorts by score then posted date.

#### Posted-date caveat

Naukri, Shine and Foundit use the portal's posted date. Indeed and SimplyHired read the card's age stamp (`_card_posted_date()`: “Just posted”, “Today”, “Posted 3 days ago”, “Active 5 days ago”, “30+ days ago”, “a day ago”, SimplyHired's “3d” / “30d+”; dates are UTC days, like `first_seen`); a card without one gets `posted_date: null`, never the scrape date. `publish.py` keeps the earliest known `posted_date` for a job, caps it at `first_seen` (a job cannot be posted after we first collected it, which also retires the scrape dates published before this change), and ages undated jobs out from `first_seen`.

### 4.4 `api_sources.py` (company career boards and keyless extra sources)

The main scrape disables this module with `--no-apis`. The workflow's "Fetch company career boards and keyless sources" step runs it afterwards: `--sources ats` for `genai`, `data` and `uiux`, every source for `ba`, `sde` and `comms`. No source needs a key. It can be run locally for any role.

| Source | Notes |
|---|---|
| Company ATS boards | Workday, Greenhouse, Lever, Ashby, SmartRecruiters; boards in `automation/companies.json` |
| Remotive | Remote roles (BA, SDE, Communications) |
| Himalayas | Remote roles (BA, SDE, Communications) |
| Remote OK | Public remote jobs API (BA, SDE, Communications) |
| We Work Remotely | Public RSS feed (BA, SDE, Communications) |

All results go through `build_job()` with the strict location rule (every source lists jobs worldwide) and are merged by canonical URL.

The workflow writes `artifacts/<role>.apis.json`, which `publish.py` merges with the role's other artifacts, so every track gets company-board results even though the main scrape uses `--no-apis`.

Company boards (`fetch_ats`): each ATS has a postings reader (`ATS_POSTINGS`) that returns a board's jobs once, independent of role; `_board_jobs` turns them into one role's jobs. Readers that would otherwise return thousands of worldwide openings filter in the request: SmartRecruiters with `country=in` (paged, up to 1000), Workday by first reading the site's location facets and applying the one that means India (`_workday_india_facets`), then paging up to 600 postings, newest first. Lever, Ashby and Workday feeds carry no company name, so `companies.json` gives one. Because a feed returns every opening rather than a keyword search's results, `ats_title_ok` adds a stricter title rule for SDE (a software role), Data (a data engineering role) and UI/UX (a UX/product designer, not silicon, building or identity design). `automation/validate_companies.py` checks every board against the live feeds and `--write` drops boards with no India postings.

### 4.5 `export.py`

Exports the vendor SQLite database to public JSON:

- Reads the `jobs` table ordered by score and posted date.
- Normalizes locations to India/Remote; foreign listings are dropped. Company career page rows (a global source) use the strict rule below; a row with no location can still name its Indian city in the title or URL, and a title naming a foreign place ("...-Germany-EU") is dropped. The company name is ignored in that title check ("Data Engineer | NTT DATA North America" is not foreign).
- Gates and publishes the same cleaned title (`clean_title()`), so `publish.py` re-checking the stored title agrees with the export.
- Keeps only a **240-character snippet**, not the full description.
- Extracts experience ranges only when the listing states them (board experience field, title or description). "Associate", "Senior", "Manager" and similar level words no longer turn into years: at JPMorgan an Associate role asked for 7+ years and at Amgen a Senior Associate role for 5-9, while the cards showed 0-2. Naukri's per-card "5-9 Yrs" and Foundit's min/max fields are read directly. `experience_source` records whether the value was stated; `publish.finalize_job()` clears older guessed values.
- Produces `id`, `title`, `company`, `location`, `url`, `apply_url`, `source`, `posted_date`, `score`, `score_parts`, `experience_min`, `experience_max`, `snippet`, `is_new`, `first_seen`. (`publish.py` later keeps `score_parts`, computing them from today's rules when a job has none or a set from before the `tool` part, drops `apply_url` when it equals `url`, adds `last_seen` and recomputes `is_new`.)
- Drops jobs below the score floor, with invalid URLs, with foreign locations, or older than the freshness window.
- `sources` counts only exported jobs, so it adds up to `count` (aged-out rows used to be counted). A URL is marked as seen only once its row is exported, so an aged-out copy no longer hides a fresh, lower-scored copy of the same URL.
- Sorts by score then posted date.

### 4.6 Normalization, scoring and deduplication

**Location normalization**

- Recognizes Indian cities and remote/hybrid/WFH terms.
- Indian cities and states are matched first, on word boundaries; foreign markers are matched on word boundaries too. (A plain substring check used to drop “Kukatpally” for containing “uk” and “Perungudi” for “peru”.)
- Drops known foreign locations (for example “Remote - US”, “Remote (Americas)”, “EMEA”, “Europe”, “APAC (excluding India)”, “San Jose, CA”, “Sofia, Bulgaria”). US state codes are recognised after a comma (“Bellevue, WA”); codes that are also Indian state or country codes (TN, GA, IN, ...) are not, so “Chennai, TN” and “Pune, IN” stay Indian. “Indianapolis” does not match “India”.
- Indian boards: an unknown location is kept and labelled “India” so it is not silently lost.
- Global sources (company ATS boards, remote boards, vendor company career pages) are **strict**: a job is kept only when its location names an Indian city, state, state code (“Sanand, GJ”) or minor place (`INDIA_PLACES`), or an India-eligible remote. Unknown places are dropped; before, a global board's “Santa Clara, California” or “Ho Chi Minh City” was published as India. Indian job boards keep the lenient rule, since they rarely list a foreign city.
- A minor place followed by a US state code is American (“Salem, OR”), and the HR/KL codes are not read as Haryana/Kerala (they are also Croatia and Kuala Lumpur). A bare “Remote”, “Worldwide” or “Anywhere” counts as India-eligible in both modes, including on global boards. “Bangalore or Remote (US)” is kept and labelled with the city.

**Title relevance**

- `ROLE_TITLE_TOKENS` and `ROLE_TITLE_EXCLUDE` in `api_sources.py`.
- `title_relevant()` rejects obviously unrelated titles. For BA it is an allow-list (`BA_TITLE`): only Business Analyst (incl. Business Systems Analyst) and Data Analyst titles are kept; Product, Functional, Systems, Process and other analyst families are left out. Titles are normalised first (HTML entities and tags removed, whitespace collapsed), and BA words may be split by any run of spaces, hyphens or underscores (“Business-Analyst”).
- Each track's own rule also drops: analyst titles from Data unless they name a data engineering role (“SQL Analyst”, “ETL Analyst” go; “Analyst I Data Engineering” stays), data entry (“Data-Entry Operator”), hardware design titles from UI/UX and SDE (“FPGA Design Engineer”, “Product Design Engineer”, unless a UI word is named: “Design Engineer - UI”), and UiPath and data-visualization titles from UI/UX.
- `title_tracks()` resolves titles that several tracks would accept. A named specialised role goes to that track only (“ML Engineer” is GenAI, “Data Engineer” is Data, “UX Engineer”/“UI Developer” is UI/UX, never also SDE); a domain phrase without a named role (“Senior Engineer - Generative AI”) picks one specialised track and SDE keeps it too; plain “AI” or “data” moves nothing. GenAI and Data leave full-stack/frontend/backend titles to SDE unless they name their own role. Business/Data Analyst titles belong to BA only. Communications titles (`COMMS_TITLE` minus `COMMS_TITLE_EXCLUDE`) belong to `comms` only, checked after BA: “Business Analyst - Communications” stays BA, “Communications Engineer”, “Communication Designer”, “Diagnostic Communication SW” and “Technical Writer, Incident Communications” never reach `comms`.
- Collectors (`build_job()`, `export()`) call `title_relevant(role, title, resolve_overlap=True)` on the cleaned title they store, so a new job lands in one track. `clean_title()` removes HTML, splits a `|` title and drops hiring words, joiner/notice-period notes, locations, experience, work mode, salary and the company name: “Hiring | UX Designer” is stored as “UX Designer”, not “Hiring”.
- `publish.py` (`drop_offrole`) re-applies `title_relevant()` to every published job, so a tightened rule also removes jobs carried over from earlier runs. It uses each track's own rule without the overlap step, so a job published under a track that now loses the overlap (an old “AI Engineer” copy in SDE) stays until it ages out instead of disappearing before the winning track has scraped it.
- `looks_foreign()` rejects foreign-language/region titles.

**Score**

- `score_job()` starts from a base of 30, adds 8 per role-title token (at most 2) and 3 per skill (at most 6, short skills matched on word boundaries), so a keyword score tops out at 64 before BA/SDE nudges and cannot outrank a strong vendor resume match.
- Scores are capped at 88.
- For `ba`, fresher/entry/graduate/junior/associate/1–3 year titles get a boost and senior/lead/manager titles are pushed down. `export.py` applies the same `priority_score()` to vendor rows.
- UI tiers: Excellent ≥ 85, Strong ≥ 75, Good ≥ 65, Fair ≥ 50, Low < 50.
- The profile's `min_score` (20) is the hard floor.

**Deduplication**

- Canonical URL first (removes tracking parameters).
- Then `(company, title, location)` when all three exist.
- `dedupe_jobs()` in `export.py` then collapses the same title + company (suffixes such as “Pvt Ltd” ignored) + city across boards, keeping the best-scored copy. It runs in the portal/API merges and in the publisher. Jobs with an unknown company are never collapsed.
- In the publisher, the canonical URL rule is used first and the fresh copy wins, so scoring changes reach previously published jobs.

### 4.6.1 Experience from the posting page (`automation/enrich_experience.py`)

Cards show only what the posting states. The lookup order, recorded in `experience_source`:

1. `board`: the board's own field (Naukri card "5-9 Yrs", Foundit search JSON, Wellfound min/max).
2. `text`: years written in the title or scraped description.
3. `page`: the posting page, fetched once per job for jobs still unresolved. LinkedIn uses the public `/jobs-guest/jobs/api/jobPosting/<id>` endpoint (full description + "Seniority level"); Foundit's page embeds min/max in `__NEXT_DATA__` and prints "5-9 Years"; other boards are parsed as page text.
4. `level`: LinkedIn's seniority label (`experience_level`) when the posting states a level but no years. Shown as the label; never converted to years.
5. `title`: only intern/trainee/fresher/entry-level words.

Nothing found: the job keeps no years, is stamped `experience_checked`, and is looked at again after 7 days. Naukri (card already has it) and Indeed (blocks server fetches) are never fetched. Budget: 300 fetches per role per run (200 in the WARP job), best-scored jobs first, 4 in parallel, one request per host every 0.5 s. A fresh scrape carries none of these results, so the `scrape` and `warp` jobs first fetch the published `<role>.json` from the `data` branch and pass it as `--previous`: `reuse_previous()` copies `experience_min/max/source/level` onto the same posting (matched by `canonical_url`) when the fresh card states no years (`board`/`text`), and keeps the newer `experience_checked`, before `needs_lookup()` picks what to fetch. This is the same rule `publish.merge_payloads()` applies, which keeps a `page`/`level` answer when a later scrape of the same job has none, so each posting is read once and an unresolved one once per 7 days. Without `--previous` (or with a missing/unreadable file) every unresolved job is looked up, as before. The `Experience probe` workflow fetches a few live postings per source and writes what the card will say to the run summary.

### 4.7 `first_seen` and `is_new`

- `build_job()` sets `first_seen` to the **current UTC date** at scrape time.
- `export.py` maps the vendor DB's `first_seen` value.
- `publish.merge_payloads()` keeps the **minimum** `first_seen` across previous and fresh data.
- Therefore, a job that was already known keeps its original first-seen date.

`publish.stamp_seen()` sets `last_seen` to the publish date on every job in a fresh artifact, and `merge_payloads()` keeps the newest value. Jobs that no scrape has returned for `--unseen-days` (7) are dropped as closed, unless the fresh run is under 30% of the previous size.

`is_new` is recomputed by `publish.finalize_job()`: true when `first_seen` is within the last 2 days. The UI's `NEW` badge uses `is_new`; the “First seen” text uses `first_seen`.

---

## 5. Publisher internals

File: `automation/publish.py`

### 5.1 Artifact naming

After `download-artifact` with `merge-multiple: true`, the publish workspace contains:

```text
artifacts/
├─ genai.json
├─ genai.json.status.json      # ignored by publish.py
├─ genai.warp.json
├─ data.json
├─ data.json.status.json
├─ data.warp.json
├─ uiux.json
├─ uiux.json.status.json
├─ uiux.warp.json
├─ ba.json
├─ ba.json.status.json
├─ ba.apis.json
└─ ba.warp.json
```

`publish.py` globs `<role>*.json`, so the main, WARP and BA API files are all included.

### 5.2 Merge algorithm

```text
for each role in (genai, data, uiux, ba, sde):
    candidate = first valid artifact for the role
    for each additional artifact:
        candidate = merge_payloads(candidate, artifact, retention)

    previous = read origin/data:<role>.json (if it exists)

    if candidate has jobs and previous exists:
        result = merge_payloads(previous, candidate, retention)
        status = "merged"
    else if candidate has jobs:
        result = candidate
        status = "fresh"
    else if previous exists:
        result = previous minus jobs past retention (no unseen-days pruning)
        status = "kept-previous"
    else:
        status = "missing"
```

`merge_payloads(previous, fresh)`:

1. Index every job by canonical URL (fallback `title|company|location`).
2. If the same job appears twice, keep the version with the higher `score`.
3. Set `first_seen` and `posted_date` to the earliest non-null value.
4. Cap `posted_date` at `first_seen`, then drop jobs older than `retention_days` (default 21), using `posted_date` or, when it is null, `first_seen`. A job the fresh scrape lists without a `posted_date` is not aged out by `first_seen`: it stays while the board lists it and is aged as usual once it stops (otherwise it would return next run with a new `first_seen`, tagged New again).
5. Sort by score descending, then posted date ascending/empty.
6. Recompute `sources` counts.
7. Set `generated_at` to the later of the two payload timestamps, compared as times (not strings) and written in UTC; `publish.py` writes every timestamp it produces in UTC.

### 5.3 Manifest

`manifest.json` is written with an indented, human-readable structure:

```json
{
  "generated_at": "2026-10-20T08:44:52+00:00",
  "roles": {
    "genai": {
      "role": "genai",
      "count": 928,
      "generated_at": "2026-10-20T08:40:00+00:00",
      "sources": { "LinkedIn": 215, "Naukri": 173 },
      "demo": false,
      "status": "merged"
    }
  }
}
```

The `status` value is one of `merged`, `fresh`, `kept-previous`, `missing`.

### 5.4 Orphan `data` branch mechanics

1. Fetch `origin/data` (ignore failure on the first run).
2. Read previous `<role>.json` files from that commit with `git show <sha>:<file>`, decoded as UTF-8 in Python (never the Windows code page). Only "the branch or file does not exist" counts as no previous data; any other failure (git error, invalid UTF-8, invalid JSON) aborts the publish with exit code 1 and nothing is pushed. Every git call runs with `GIT_TERMINAL_PROMPT=0`, `GCM_INTERACTIVE=never` (no Git Credential Manager window) and a 300-second timeout.
3. Create a temporary git worktree.
4. `git checkout --orphan portal-data-<pid>`.
5. Remove tracked files.
6. Write `<role>.json`, `manifest.json`, `vercel.json`, and `tracks.json` copied unchanged from the commit read in step 2 (when it has one). A role paused in that file gets the status `paused` instead of `kept-previous`, without a warning.
7. `git add -A` and commit once.
8. `git push --force-with-lease=data:<sha from step 2> origin HEAD:data`; if the branch moved meanwhile, start again from step 1.
9. Remove the worktree and temporary branch.

The branch always has one commit.

**Recovering from an unreadable role file.** If a publish stops with `Publish aborted: published <role>.json is not valid JSON` (or `is not valid UTF-8`), every publish will stop until that file is fixed, because carrying on would silently drop the role's carried-over jobs. Remove (or replace) the file on the data branch; the next publish then treats the role as having no previous data and rebuilds it from the fresh scrape:

```bash
git fetch origin data
git worktree add --detach ../data-fix origin/data
git -C ../data-fix rm <role>.json
git -C ../data-fix commit -m "data: remove unreadable <role>.json"
git -C ../data-fix push origin HEAD:data
git worktree remove ../data-fix
```

### 5.5 Vercel skip

`publish.py` writes:

```json
{
  "$schema": "https://openapi.vercel.sh/vercel.json",
  "git": { "deploymentEnabled": { "data": false } }
}
```

This prevents Vercel from building the JSON-only branch with Root Directory `web`.

### 5.6 CLI

```bash
python automation/publish.py \
  --artifacts artifacts \
  --branch data \
  --retention-days 21 \
  [--repo-dir .] \
  [--no-merge]
```

`--no-merge` skips merging with the previously published role file and publishes the fresh candidate instead. Do not use it in normal operation.

---

## 6. Web application

### 6.1 Stack

- Next.js 15 (App Router)
- React 19
- TypeScript
- No database or ORM
- Deployed on Vercel with **Root Directory = `web`**

### 6.2 Routes

| Route | Method | Purpose |
|---|---|---|
| `/` | GET | Cinematic role selection |
| `/jobs/genai` | GET | GenAI dashboard (pre-rendered) |
| `/jobs/data` | GET | Data Engineering dashboard (pre-rendered) |
| `/jobs/uiux` | GET | UI/UX dashboard (pre-rendered) |
| `/jobs/ba` | GET | Business Analyst dashboard (pre-rendered) |
| `/jobs/sde` | GET | Software Development Engineer dashboard (pre-rendered) |
| `/jobs/comms` | GET | Communications dashboard with the fan theme (pre-rendered) |
| `/jobs/<unknown>` | GET | Redirect to `/` |
| `/api/jobs?role=<role>` | GET | Return `RoleData` JSON |
| `/api/jobs?role=<role>&fresh=1` | GET | Same, bypassing caches (only with a valid `x-refresh-token`) |
| `/api/refresh` | POST | Dispatch the GitHub Actions workflow |
| `/api/status?role=<role>[&since=<iso>]` | GET | Latest workflow run status |
| `/api/tracks` | GET | `{ paused: RoleSlug[], saved: boolean }`; CDN 30 s. `?fresh` with a valid `x-refresh-token` skips the caches |
| `/api/tracks` | POST | Owner only: `{ paused: [...] }` + `x-refresh-token` → dispatch `tracks.yml`, `202 { ok, paused, dispatchedAt }` |

### 6.3 Data loading

`web/lib/service.ts`:

```ts
getRoleData(role, { fresh })
  → in-memory cache (60 s; 15 s for seed data) unless fresh
  → readJsonFromDataBranch(`${role}.json`, ...)
  → if valid, return it
  → otherwise return web/data/<role>.json (seed, demo: true)
```

`web/lib/github.ts` — `readJsonFromDataBranch()`:

1. If `GITHUB_TOKEN` exists, call the GitHub Contents API:

   ```text
   GET /repos/<owner>/<repo>/contents/<file>?ref=data
   ```

   with `Accept: application/vnd.github.raw+json`, which returns the file body
   directly. (The default JSON media type only inlines files up to 1 MB; role
   files grew past that and silently fell through to the cached raw CDN.)

2. If that fails or no token exists, fall back to:

   ```text
   https://raw.githubusercontent.com/<owner>/<repo>/data/<file>
   ```

3. If both fail, the caller uses the seed JSON.

This makes the app work even before the first scrape.

### 6.4 Caching

| Layer | Setting |
|---|---|
| `getRoleData` | In memory per server instance for 60 s (15 s after a seed fallback); the GitHub fetch itself is `no-store` |
| `/api/jobs` response | `public, s-maxage=60, stale-while-revalidate=300` |
| `/api/jobs?fresh=…` | `private, no-store`; skips the in-memory cache only with a valid `x-refresh-token` |
| `/api/status` | `no-store`; the runs listing is cached in memory for 5 s (`RUNS_CACHE_SECONDS`) |
| `/api/refresh` | `force-dynamic` |
| `/api/tracks` | `public, s-maxage=30, stale-while-revalidate=60`; `getPausedRoles` caches 30 s in memory and keeps the last good value if GitHub fails |

### 6.5 Refresh/status state machine

`web/lib/types.ts`:

```ts
type RunState = "idle" | "queued" | "running" | "success" | "failed" | "cancelled";
```

`web/lib/github.ts` maps GitHub runs:

| GitHub status/conclusion | UI state |
|---|---|
| `queued`, `requested`, `waiting` | `queued` |
| `in_progress` | `running` |
| `success` | `success` |
| `cancelled` | `cancelled` |
| any other conclusion | `failed` |
| no run | `idle` |

`getRunStatus(role, { since, fresh })`:

- Fetches the latest 12 runs (cached for 5 s across roles; `fresh` skips the cache).
- With `since` (the `dispatchedAt` of a refresh), a latest run created more than 10 s before it is the previous run, so the status is `queued` with `awaitingRun: true`.
- Parses `display_title` (“Scrape <role>”, from `run-name`) and matches the exact role or `all`.
- Computes `canRefresh = !active && !onCooldown`.
- `cooldownMinutesLeft` applies only after a **successful** run, from its `updated_at` (fallback `created_at`) and `REFRESH_COOLDOWN_MINUTES = 25`; a failed or cancelled run can be retried straight away.
- `refreshProtected` tells the dialog whether to ask for the refresh key; `refreshDisabled` means a production build without `REFRESH_TOKEN`.

`POST /api/refresh`:

1. Reject a missing `Origin` header and any origin other than the request host, `NEXT_PUBLIC_SITE_URL`, `VERCEL_URL`, `VERCEL_BRANCH_URL` or `VERCEL_PROJECT_PRODUCTION_URL` (`403`; localhost is also accepted in development).
2. Require a matching `x-refresh-token` header (`401`). The dialog asks for it and remembers it in `localStorage`. A production build without `REFRESH_TOKEN` refuses every refresh (`503`, "Refresh is disabled: REFRESH_TOKEN is not configured."); only `next dev` runs without a key.
3. Validate the role.
4. Require GitHub configuration.
5. Take a per-role lock for 60 s (`409` if another request holds it), then return `409` if a run is active. Every path that does not dispatch releases the lock.
6. Return `502` if the run status could not be read, `429` if the 25-minute cooldown is active.
7. Dispatch `workflow_dispatch` with `{ ref: "main", inputs: { role } }`.
8. Return `202` with `dispatchedAt`, the server time just before the dispatch.

`JobDashboard.tsx` polls `/api/status` every 8 seconds while queued/running, passing `since=<dispatchedAt>` until the dispatched run finishes (it gives up after 5 minutes if GitHub never lists the run). On `success`, it reloads jobs with `fresh` and the refresh key and shows “Fresh jobs loaded.” On `cancelled`, it shows “The scrape was cancelled before it finished.”

The public UI does **not** render a refresh button, and there is no admin URL. On any dashboard, press **`Alt` + `Shift` + `R`** to open the confirmation dialog (`ConfirmRefresh.tsx`); only **Confirm refresh** dispatches the workflow. The shortcut is ignored while typing in an input, textarea, select or contenteditable element, and `Escape` cancels.

Each role is a real route: `/jobs/genai`, `/jobs/data`, `/jobs/uiux`, `/jobs/ba` and `/jobs/sde`. The homepage `/` stays a clean introduction, choosing a destination navigates to its route, and browser back/forward works naturally. Filter parameters such as `q`, `city`, `source`, `score`, `exp`, `days` and `sort` are written to the role URL for shareable filtered views.

### 6.5.1 Role-track switch (`TrackSwitch.tsx`, `lib/useTracks.ts`)

- Mounted once in `app/layout.tsx`; renders nothing until opened. Opens on `Alt+Shift+T`
  (`isOwnerShortcut` in `lib/shortcuts.ts`: the physical key, so any keyboard layout, also
  inside form fields; `Alt+Shift+R` uses the same helper) or 5 clicks/taps within 2.5 s on an
  element marked
  `data-owner-switch` (the intro's JOBHUNT logo and "Live job data" label, the dashboard's
  Live label).
- After Save, the panel says which tracks are back ("scraping starts now") — `trackNotice()`.
- Lists the five roles with on/off switches, a password field (the refresh password; the
  remembered one from `jobhunt.refreshKey` is filled in) and Save. Errors use the refresh
  dialog's rules (`passwordError`): wrong password, lockout, refresh disabled.
- `useTracks()` (a `useSyncExternalStore` store): starts from `DEFAULT_PAUSED` so server and
  first paint agree, then reads `/api/tracks` once per page load. After a save,
  `applySavedTracks` shows the new state at once and keeps it in `localStorage`
  (`jobhunt.tracksPending`, up to 10 minutes) until `/api/tracks` returns the same list.
- Readers: `RoleDestinations` (cards; `data-count` lets the desktop grid use as many columns
  as live tracks), `RoleSwitcher` (tabs; the current role stays until the redirect),
  `CinematicIntro` (paused gates hidden; `layoutGates` re-centres the live ones on the same
  arc and spacing, read every frame from a ref, so a late answer moves them without
  rebuilding the scene) and `JobDashboard` (a paused role `router.replace("/")` once the
  state is confirmed).

### 6.6 UI

- `/` plays a rigged Three.js character close-up (`HI.` for four seconds), camera pullback, illuminated path, turn, walk and role selection.
- The greeting owns the screen: no role cards are rendered while `HI.` is visible. The three destination gates are hidden during the close-up and appear with the pullback.
- The first paint before the cinematic bundle is a clean `IntroBoot` (brand, loader, no headline and no role cards). The boot is also used while the GLB is loading, so a slow connection cannot turn the greeting into a selector.
- Every full page load runs the greeting sequence. Returning visitors use **Skip intro** to jump straight to role selection; there is no localStorage shortcut that bypasses the greeting.
- Desktop uses a shallow bottom role dock that keeps the character, path and all five gates visible. Phones use a bottom sheet with explicit card rows. The cinematic camera widens with viewport aspect and height; the departure shot pulls back until the selected gate’s width and height fit, so the gate and its surroundings stay visible on portrait phones, tablets and short landscape screens.
- Short portrait screens (720px high or less) hide the explanatory subline and compact the cards; screens 600px high or less also hide card descriptions. Short landscape screens use a compact three-column strip. The sheet scrolls when its content exceeds the viewport and respects safe-area insets.
- In `selecting`, pointer drag on the canvas rotates a dedicated model turntable around the GLB’s vertical axis. `Auto-rotate` is **off by default** and can be enabled from the dock; a drag pauses it for 2.8 seconds. The camera, floor and lights do not move, and rotation is outside `AnimationMixer`, so walk/run animation is unaffected.
- `prefers-reduced-motion: reduce`, WebGL failure, model failure or a 12-second load timeout render `StaticIntro`: the same wide scene poster, a four-second `HI.` beat first, then the identical destinations. It never shows the greeting and role cards together.
- Role routes are pre-rendered via `generateStaticParams`; unknown slugs redirect to `/`.
- Listing page order: the sticky header with the role switcher, then the **updates ticker**, outside the header so it stays at the top of the page and scrolls away (when the data was published, the role's job and company counts and its top match, then the jobs with `is_new`, best first, each linking to its posting; it pauses under the pointer); the **hero** (title, lede, four figures set as type, Explore / Change destination) beside the role's **gate**, drawn in CSS in the role colour and turning slowly; the **overview** row with the **Best match right now** tile (the first job of the role's default order, unfiltered, as a solid tile in the role colour) beside **How the top match scores** (a tilted, turning radar of that job's `score_parts`, then the role's jobs by match band); the filters, which scroll with the page; the job grid; the pager; the info cards. The role's colour runs down both edges of the page as a thin fixed light that breathes slowly (`.edge-light`).
- `/jobs/comms` replaces the hero with `RcbStadium` (ARCHITECTURE.md §4.5.2): an LED scoreboard (headed "3peat Namde!"; ticker with the per-scrape greeting from `lib/greetings.ts` (opener × line, 1,025 greetings, a new one every scrape day), then open jobs, companies, remote/hybrid, last scrape in IST) over a canvas night at the M. Chinnaswamy Stadium with a floodlights switch (`role="switch"`, kept in `localStorage` `jobhunt.rcb.floodlights`), a venue caption, “See today's line-up”, “Hit a six” and “Change destination”. The dashboard root carries `.theme-rcb` and `data-floodlights="on|off"`; cards get a seam corner, a gold score ring (`--score` on the card), turf stripes and a running red-gold border on hover. `RcbPortals` sits above the filters: a chip per portal (`RCB_PORTALS` and `portalLineup` in `lib/portals.ts`: LinkedIn, Naukri, Indeed, Foundit, Shine, Cutshort, Wellfound, Company Career Pages, SimplyHired, then any other source in the file; Instahyre and Glassdoor are left out, Glassdoor because it blocks the cloud runners and returned 0 every night) with its count; a chip sets the source filter (again to clear), an empty portal is disabled as "yet to bat". The Source select (`Filters` `sourceCounts`) lists the same portals in the same order as "Name (count)", zeros included. A fan-made note sits under the jobs. The header's brand subline reads “COMMUNICATIONS · ADITYA'S END”.
- Dashboard filters: search, city, source, experience bucket, minimum score, date range, sort.
- Job grid: 8 cards per page, 4 columns at 1200px and wider, 2 below, 1 at 640px and narrower.
- Job card: the company as a wordmark in a colour of its own (`companyHue()` in `web/lib/utils.ts`: FNV-1a hash of the name, so the same company always gets the same hue; the text tone is lightened until it reads at 4.5:1 on the card) with a soft bloom of that colour in the corner, the score in white with its tier word (Excellent, Strong, Good, Fair, Low) and a New chip in the company colour under it, title, `city · experience`, two-line snippet, `source · <relative date>`, Apply. Apply is outlined and fills with the company colour when the card or the button is under the pointer or the button has focus, with near-black or white text, whichever reads better on that fill. Chosen from five ideas the owner reviewed (kept locally): the Wordmark card with the Company-hue Apply.
- Card hover, on a pointer that can hover with motion not reduced: the role colour lights where the pointer lands, and after 1.2 s (`FLIP_MS`) the card turns over (`rotateY(180deg)`, 0.7 s) to its back: the listing's own words (up to four lines), the score's parts as bars in the role colour (role fit, skills, tools, experience, domain, from `matchAxes()`, so estimated in the browser until the scrape publishes them), company · city and Apply. The bars grow once the back is showing. It turns back when the pointer leaves. The face that is away is `inert`, so keyboard users meet one Apply. A click or tap anywhere on the card except Apply turns it over or back, so after the hover turn a click brings the front (experience, company) back and another click shows the back again; a pending hover turn is cancelled by the click. The card is focusable, and Enter or Space turns it. Touch and reduced motion use the same click; there is no separate button.
- Sound: `SoundEffects` (in the layout) gives a tick on every button and link click and every select or checkbox change; `RoleSwitcher` buttons carry `data-sound="tab"` with `data-sound-step` so each tab is a whole tone higher; `RoleDestinations` cards carry `data-sound="select"` (two rising notes); `JobCard.toggle()` plays `flip` when a card is turned by click or keyboard, never on the hover turn; the intro plays `step` when a foot lands (see 6.7). `SoundToggle` in both headers stores `jobhunt.sound` and the intro's corner hint reads "Soft sound" or "Sound off". Every cue is synthesised in `lib/sound.ts`; peaks sit near -20 dBFS and a compressor caps the sum. The audio context is created from the first pointerdown, keydown or touchend; `playSound()` before that returns without queuing. Two cues inside 35 ms are one gesture, so a click that also fires a change gives one tick. Pressing any control dips it 1 px (`:active`), not under reduced motion.
- Card date: `dateAgo(posted_date)`, else `first seen <dateAgo(first_seen)>`.
- `dateAgo()` is date-only: “today”, “yesterday”, “N days ago”, then a formatted date.
- The New tag and the ticker use `is_new`.
- The match-signal radar needs three or more parts (`RADAR_MIN_AXES`). `matchAxes()` uses the file's parts when it has that many; otherwise (files from before the parts existed, or before the `tool` part) it estimates the same parts from the job's title, snippet and years with `web/lib/estimate.ts`, a copy of the scraper's token lists and caps, and a line under the bars says the parts were read in the browser. With no job at all the panel says so. Match bands: 90+, 80–89, 70–79, 60–69, under 60, counted over all of the role's jobs.
- Experience line: stated years (`5–9 yrs`, `7+ yrs`), else LinkedIn's level label, else “Not stated in posting”. The experience filter treats a level by its bucket (Internship/Entry → Fresher, Associate → Mid, Mid-Senior → Senior, Director/Executive → Lead); a job with nothing stated is listed only under “Any level”.
- The date-range filter and date sort use `posted_date`, falling back to `first_seen` for boards that publish no date.
- Contact link in the “Built in the open” card: `mailto:heyjarvis.03@gmail.com`.
- A “Stay safe” note in the pipeline card: real employers never ask for a fee, and visitors should check the company before sharing ID or bank details.
- No site footer; the contact link and credits stay inside the explainer card.
- The explainer card states that the 3D guide is a stylized prototype and credits Grab3D.

### 6.7 3D assets and limitations

| Item | Detail |
|---|---|
| Base | “Casual Man” by Grab3D, **CC0 1.0** |
| Source | `https://grab3d.com/models/characters/man/` |
| Local files | `web/public/models/student/` |
| Posters | `scene.webp` is the wide selector still used by the boot/static background; `portrait.webp` is a close-up reference render |
| Mesh | 85,487 triangles; quantized; embedded WebP textures: 2048px basecolour, 1024px normal and metallic-roughness; shipped GLB 3,684,764 B |
| Look | Bearded adult, warm-brown hair, blue bomber over a white crew-neck tee, navy jeans, white sneakers; no runtime glasses |
| Shading | Runtime geometry split into three indexed material groups: original textured atlas (head, hair, hands, shoes), a vertex-coloured clothing group (blue bomber `0x275285` and the feathered skin neck tint `0xd99479`) and navy jeans (flat `0x1b2b4a`). Both the white t-shirt panel (`0xffffff`) and the skin collar band (`0xd99479`) are masked per fragment in the body shader (all three materials) from the bind-pose position, so their edges stay crisp instead of following the chest's coarse triangles; the collar band hides the jagged neck-to-collar material seam that otherwise read as dark spikes. Textured material: `metalness: 0`, roughness `0.86`, normal scale `0.38`, environment intensity `0.42`; clothing materials are matte `MeshStandardMaterial` with dithering. Clothing/face can be tuned independently without re-authoring the atlas |
| Motion | Walk (1.0 s) + run clips; breathing idle averages four walk poses to remove the stride, then layers a 5.6 s chest/head cycle; 1.8 m stride-matched walk; 0.55 s turn before travel. The walk's upper-leg tracks are adducted only 4 degrees (feet ~25 cm apart instead of ~33 cm) - a larger angle tilted the legs inward and made the gait read as curvy; the idle is sampled from a copy adducted 6 degrees so the standing stance stays ~22 cm. Idle hands keep the first sampled pose (averaging splayed them) and each wrist is twisted 45 degrees so the palms face the thighs |
| Footsteps | At load `footHeights()` samples the `LeftFoot` and `RightFoot` bones' height above the character root across the walk clip (32 samples; this clip swings about 17 cm) and `stepThresholds()` sets lift at 45% and contact at 12% of that swing. Each frame after `mixer.update()`, while the walk blend is over 0.5 and the speed over 0.25 m/s, a `StepDetector` reports a landing; `playSound("step")` then plays at a level of `2.4 / distance-to-camera` (0.18..1) times the blend, left foot a little lower than right, with a faint 240 Hz ring once he is on the dais. Detectors reset on every phase change and whenever he is not walking |
| Rotation | `student-turntable` group inside the character root; pointer drag in `selecting`; auto-rotate defaults **off** but can be enabled from the dock; turntable yaw is independent of skeleton animation and resets smoothly before walking |
| Framing | The selector camera adapts to viewport aspect and height. On a 900px desktop the full guide is about 60% of the viewport; portrait phones use a wider lens and a centred stage, and short landscape screens get an extra vertical-FOV boost. The departure shot fits the selected gate’s width and height before the walk, so the gate and surrounding floor/pillars stay in frame rather than being cropped by a close fixed camera |
| Render | `compileAsync` before the reveal; pixel ratio starts at the display's ratio capped at 1.5 and is governed per frame time between 0.7 and that start (`lib/renderQuality.ts`); up to 16x anisotropic filtering, mipmapped linear filtering, ACES exposure `0.98` desktop / `0.94` mobile; one 1024 px `PCFShadowMap` whose camera follows the character on desktop, a contact-shadow fallback on mobile; three directional and four point lights (one is the gate-coloured spill on the guide during the walk) |
| Not implemented | Facial blendshapes, eye rig, lip-sync, hair simulation, motion capture |

The guide is deliberately a stylized prototype, not a finished character. The source
atlas has scrambled garment UV islands: jacket, knit top, hair and skin shared one texture,
which produced brown “tears” and dark flecks when the atlas was used directly. The runtime
now replaces the jacket, trousers and knit top with clean materials: a blue bomber, navy
jeans, a white t-shirt V and a feathered skin tint at the collar. The tint and tee are
vertex-colour blends, so the low-poly neckline seam no longer reads as a hard collar band.
Because the cleaned atlas is only sampled by those remaining textured triangles, residual
garment-island artifacts in the atlas are not rendered. The basecolour is embedded at 2048px so the closer selector framing has
enough facial detail; the supporting normal and metallic-roughness maps stay at 1024px to
keep the GLB under 4 MB. Lighting was softened (key `1.32` desktop / `1.25` mobile, face fill
`0.6` / `0.5`, exposure `0.98` / `0.94`) so the fair skin is less bright and less contrasty.
The earlier runtime glasses were removed so the face reads cleanly. Attribution is
documented in `ATTRIBUTION.txt` and linked from the dashboard credits. The model path must
stay under `web/public/models/student/`.

### 6.8 Environment variables

Set these in **Vercel → Settings → Environment Variables**:

| Variable | Example | Required |
|---|---|---|
| `GITHUB_REPO` | `Dilip457/jobhunt-hub` | yes |
| `GITHUB_TOKEN` | Fine-grained PAT: Actions read/write + Contents read | yes |
| `GITHUB_WORKFLOW` | `scrape.yml` | no (default) |
| `GITHUB_TRACKS_WORKFLOW` | `tracks.yml` | no (default) |
| `GITHUB_DATA_BRANCH` | `data` | no (default) |
| `GITHUB_DISPATCH_REF` | `main` | no (default) |
| `NEXT_PUBLIC_SITE_URL` | `https://jobhunt-hub-web.vercel.app` | no |

The token is server-side only. Never prefix it with `NEXT_PUBLIC_`.

---

## 7. Data contract

### 7.1 Role file

`<role>.json`:

```json
{
  "role": "genai",
  "generated_at": "2026-10-20T08:44:52+00:00",
  "count": 1,
  "sources": { "Naukri": 1 },
  "jobs": [
    {
      "id": "abc123",
      "title": "Senior LLM Engineer",
      "company": "Example AI",
      "location": "Bangalore",
      "url": "https://www.naukri.com/job-listings-example",
      "apply_url": "https://www.naukri.com/job-listings-example",
      "source": "Naukri",
      "posted_date": "2026-10-18",
      "score": 82,
      "score_parts": {
        "role": 100,
        "skill": 50,
        "tool": 33.3
      },
      "experience_min": 2,
      "experience_max": 5,
      "snippet": "Build RAG pipelines and production LLM systems.",
      "is_new": false,
      "first_seen": "2026-10-20"
    }
  ],
  "demo": false
}
```

### 7.2 Job fields

| Field | Type | Meaning |
|---|---|---|
| `id` | string | Source ID or canonical URL |
| `title` | string | Job title |
| `company` | string | Company name |
| `location` | string | Normalized city or `India` / `Remote` |
| `url` | string | Job detail URL |
| `apply_url` | string | Apply URL (usually same as `url`) |
| `source` | string | `LinkedIn`, `Naukri`, `Foundit`, `Indeed`, `Shine`, `SimplyHired`, etc. |
| `posted_date` | string \| null | Portal posted date (`YYYY-MM-DD`); may be null |
| `score` | number | Match score |
| `score_parts` | object | Score breakdown, 0–100 each: `role` (title hits), `skill` (practices matched), `tool` (named products matched, the `ROLE_TOOLS` subset of the skill list), and `experience` for BA and SDE (`api_sources.score_parts()`); vendor jobs may add `domain`. Drawn by `MatchSignal` for the top job; estimated in the browser when a file has fewer than three |
| `experience_min` | number \| null | Minimum years |
| `experience_max` | number \| null | Maximum years |
| `snippet` | string | Short description excerpt (max ~240 chars) |
| `is_new` | boolean | First collected within the last 2 days; recomputed by `publish.finalize_job()` from `first_seen` |
| `first_seen` | string \| null | First scrape date (`YYYY-MM-DD`) |

### 7.3 Manifest

`manifest.json`:

```json
{
  "generated_at": "2026-10-20T08:44:52+00:00",
  "roles": {
    "genai": {
      "role": "genai",
      "count": 3,
      "generated_at": "2026-10-20T08:40:00+00:00",
      "sources": { "LinkedIn": 1, "Naukri": 1, "Shine": 1 },
      "demo": false,
      "status": "merged"
    },
    "data": { "...": "..." },
    "uiux": { "...": "...", "status": "paused" },
    "ba": { "...": "..." }
  }
}
```

### 7.4 Paused role tracks

`tracks.json` (written by `tracks.yml`, carried over by every publish):

```json
{ "paused": ["uiux", "sde"], "updated_at": "2026-12-21T10:00:00+00:00" }
```

Present: the list decides (`[]` means every track is live). Missing or malformed: the
profiles' `"paused": true` flags decide. Unknown slugs are ignored.

---

## 8. Local development

### 8.1 Web app

```bash
cd web
npm install
npm run dev
```

Open <http://localhost:3000>.

The seed JSON in `web/data/` is used until `GITHUB_REPO` and `GITHUB_TOKEN` are configured.

Production build check:

```bash
cd web
npm run build
```

### 8.2 Run one vendor scraper

```bash
# Clone a vendor repo next to the portal
git clone https://github.com/Dilip457/UI-UX-Job_Hunt.git vendor/uiux

python automation/run_source.py \
  --role uiux \
  --profile profiles/uiux.json \
  --repo-dir vendor/uiux \
  --out artifacts/uiux.json \
  --no-validate
```

Add `--no-apis` and `--no-playwright` to match the cloud workflow.

The Business Analyst track reuses the same vendor repo:

```bash
git clone https://github.com/Dilip457/UI-UX-Job_Hunt.git vendor/ba

python automation/run_source.py \
  --role ba \
  --profile profiles/ba.json \
  --repo-dir vendor/ba \
  --out artifacts/ba.json \
  --no-playwright --no-apis --no-validate

# BA-only portal sources
python automation/portal_scrapers.py \
  --role ba --profile profiles/ba.json \
  --out artifacts/ba.portal.json \
  --sites iiba wellfound --max-days 21 --min-score 18

# BA keyless sources (company career boards, Remote OK, We Work Remotely, ...)
python automation/api_sources.py \
  --role ba --profile profiles/ba.json \
  --out artifacts/ba.apis.json --max-days 21 --min-score 18

# Company career boards only, as the workflow runs them for genai/data/uiux
python automation/api_sources.py \
  --role data --profile profiles/data.json \
  --out artifacts/data.apis.json --max-days 21 --min-score 18 --sources ats
```

### 8.3 Run only the direct portal scrapers

```bash
pip install -r automation/requirements.txt
python -m playwright install chromium

python automation/portal_scrapers.py \
  --role uiux \
  --profile profiles/uiux.json \
  --out artifacts/uiux.portal.json
```

To restrict sources:

```bash
python automation/portal_scrapers.py \
  --role data \
  --profile profiles/data.json \
  --out artifacts/data.portal.json \
  --sites naukri foundit shine \
  --max-days 14
```

### 8.4 Publish locally

```bash
python automation/publish.py --artifacts artifacts --branch data --retention-days 21
```

This creates a temporary worktree, writes an orphan commit, and force-pushes `origin data`. Run it only when you intend to update the live data.

---

## 9. Deployment

### 9.1 GitHub

1. Push the repository to GitHub.
2. Go to **Settings → Actions → General** and allow workflows.
3. Ensure the repository has a `main` branch.
4. No Actions secrets are required for the core pipeline.

Optional API keys go in **Settings → Secrets and variables → Actions**.

### 9.2 Vercel

1. Import the repository.
2. Set **Root Directory** to `web`.
3. Framework preset: **Next.js**.
4. Build command: `npm run build`.
5. Add the environment variables from section 6.8.
6. Deploy.

The production branch is `main`. The `data` branch is skipped by its own `vercel.json`.

### 9.3 First run

1. GitHub → **Actions** → **Scrape jobs** → **Run workflow** → `all`.
2. Wait for `prepare`, `scrape`, `warp`, `publish`.
3. Confirm the `data` branch exists and contains:

   ```text
   genai.json
   data.json
   uiux.json
   manifest.json
   vercel.json
   ```

4. Reload the site. The demo banner should disappear once live data is available.

### 9.4 Verification URLs

```text
https://jobhunt-hub-web.vercel.app/                  (cinematic intro)
https://jobhunt-hub-web.vercel.app/jobs/genai        (GenAI dashboard)
https://jobhunt-hub-web.vercel.app/jobs/data         (Data Engineering dashboard)
https://jobhunt-hub-web.vercel.app/jobs/uiux         (UI/UX dashboard)
https://jobhunt-hub-web.vercel.app/api/jobs?role=genai
https://jobhunt-hub-web.vercel.app/api/jobs?role=genai&fresh=1
https://jobhunt-hub-web.vercel.app/api/status?role=genai
https://raw.githubusercontent.com/Dilip457/jobhunt-hub/data/manifest.json
```

---

## 10. Operations and troubleshooting

### 10.1 Manual dispatch

```bash
curl -X POST \
  -H "Authorization: Bearer <PAT>" \
  -H "Accept: application/vnd.github+json" \
  -H "Content-Type: application/json" \
  https://api.github.com/repos/<owner>/<repo>/actions/workflows/scrape.yml/dispatches \
  -d '{"ref":"main","inputs":{"role":"all"}}'
```

On Windows PowerShell, write the JSON body to a file and use `--data-binary "@file.json"` to avoid quoting problems.

### 10.2 Common issues

| Symptom | Likely cause | Fix |
|---|---|---|
| UI shows demo/seed data | `GITHUB_REPO` or `GITHUB_TOKEN` missing; data branch missing | Check Vercel env vars and the `data` branch |
| `Scrape failed` in the panel | A run failed; check the run URL | Open the run log; look for the failed job |
| `Scrape cancelled` | Run was cancelled | Start a new run; data is merged, not wiped |
| `409 A scrape is already running` | Another run is queued/running | Wait or use the existing run |
| `429 Recently refreshed` | 25-minute cooldown | Wait for the cooldown |
| `403 Blocked origin` | Refresh called from an unapproved origin | Use the Vercel domain or localhost |
| `409 track_paused` on refresh | That role track is paused | Switch it on (`Alt+Shift+T`), then refresh |
| `Alt+Shift+T` does nothing | A tab opened before the deploy runs the old code | Reload the tab (Ctrl+Shift+R); on a phone use the 5 taps |
| A role's gate, card and tab are missing | The track is paused | Open the switch (`Alt+Shift+T`) or run Actions → Role tracks with `paused=none` |
| Switch saved but other visitors still see the old state | `tracks.yml` has not finished, or caches (≤ 30 s) | Check the Role tracks run; wait a minute |
| Indeed has 0 jobs | Cloud IP blocked | Expected; WARP is best-effort |
| Naukri has 0 jobs | Bot wall / parser change | Check Naukri selector in `portal_scrapers.py` |
| Data branch build failed on Vercel | `vercel.json` missing on `data` | Run `publish.py`; it writes the skip config |
| New jobs look “old” | Portal posted date is old | Correct: `first_seen` shows when we scraped it |
| Old jobs look “new” | `first_seen` was reset or missing | Check the merge logic; earliest value should win |

### 10.3 Useful checks

```bash
# Latest workflow runs
curl -H "Authorization: Bearer <PAT>" \
  https://api.github.com/repos/<owner>/<repo>/actions/workflows/scrape.yml/runs?per_page=5

# Manifest
curl https://raw.githubusercontent.com/<owner>/<repo>/data/manifest.json

# Jobs API
curl "https://<site>/api/jobs?role=genai&fresh=1"
```

Front-end smoke checks used for this redesign (all must pass before deploying):

```text
/                         → clean boot with the Next Step mark climbing, 4 s greeting with 0 cards, pullback, 5 gates, role dock, skip intro
/jobs/genai               → ticker (facts, then new jobs), red edge lights, red gate, figures, best-match tile, match signal (radar + "read in the browser" line on seed data), 8 cards + pager, ticker and filters scroll away while the header stays, back/forward
cards                     → company wordmark in its own colour, white score, New chip, outlined Apply that fills with the company colour on hover
card hover (desktop)      → role light at once; after 1.2 s the card turns over to the back (words, five bars, company · city, Apply); click anywhere but Apply toggles front/back; turns back on leave; tap and Enter/Space toggle too
/jobs/data                → Data Engineering cards, URL filters
/jobs/uiux                → UI/UX cards on a 390×844 viewport, no overflow
reduced-motion            → static intro: HI. with 0 cards, then 5 cards after 4 s; no WebGL canvas; the brand mark's dot rests on the top step
browser tab               → Next Step icon; the dot hops in Chromium (canvas), static SVG/PNG/ICO elsewhere
blocked WebGL             → same static intro fallback; never HI. and cards together
/jobs/not-a-role          → redirect to /
Alt+Shift+R on dashboard  → confirmation dialog; Escape closes; ignored in inputs
```

Production verification (2026-10-21, `79e03f7`): 45/45 Playwright checks passed against the live Vercel deployment, including the cinematic intro, all three role dashboards, live API data, mobile 390×844, reduced motion, blocked WebGL, invalid-role redirect, skip intro, URL filters, browser back/forward, and no console/page errors. Greeting timing was re-checked at 1920×889 and 390×844: the boot renders no headline and no cards, `HI.` holds for at least four seconds with zero cards, and cards appear only in `phase-selecting`. The static reduced-motion fallback shows `HI.` with 0 cards, then 3 cards after 4 s. Live APIs returned GenAI **1,084**, Data Engineering **1,234** and UI/UX **1,280** (all `demo=false`); `/api/status` succeeded and an invalid role redirected to `/`. At the time of that check, production assets were present (`scene.webp` 87,822 B, `student.glb` 3,460,444 B, `portrait.webp` 39,640 B). The scheduled workflow run on 2026-10-21 (`06:15Z`) passed `prepare`, `scrape`, `warp` and `publish`.

Closer-framing and 2K verification (2026-10-22, `3959580`): `npm run build` passes. A local production build was checked at 1600×900 and 390×844: the selector reaches `phase-selecting` with three role cards, the auto-rotate toggle is present, the full guide is about 60% of the desktop viewport height, and the shoes stay above the bottom dock. The WebGL framebuffer was read back directly and contains the clean 3D scene at 2800×1575; no runtime page errors occurred apart from the existing favicon 404. The shipped `student.glb` is 3,922,652 B with a 2048px basecolour and 1024px normal/roughness maps.

The live deployment at <https://jobhunt-hub-web.vercel.app> was rechecked after the push: the page reached `phase-selecting` with three cards and auto-rotate on, and the browser loaded the new 3,922,652-byte GLB. `/api/jobs` still returned GenAI **1,084**, Data Engineering **1,234** and UI/UX **1,280** with `demo=false`; `/api/status` reported `configured=true` for all three roles, and `/jobs/genai`, `/jobs/data` and `/jobs/uiux` all returned 200.

Clean-clothing pass (2026-10-22, local production capture): `npm run build` passes. A local production build was checked at 1600×900 and 390×844. The jacket renders as clean navy fabric with no brown seam tears or white knit-top flecks, the sneakers are white again, and the softened key/face fill gives a fair, lower-contrast face. The `AUTO-ROTATE OFF` toggle reports `aria-pressed=false`; a still captured 4 seconds later shows no auto-rotation, and a pointer drag rotates the turntable to the side/back. A departure capture at 0.5 s, 1.2 s and 2.5 s shows the clean jacket from behind during the walk, with no visible collar detachment. The local `/`, `/jobs/genai`, `/jobs/data`, `/jobs/uiux` and `/api/status` routes all returned 200; local `/api/jobs?role=…` served the bundled fallback (`demo=true`, 14/14/396) rather than live counts. The shipped `student.glb` is 3,684,764 B with a 2048px basecolour and 1024px normal/roughness maps. The only console message was the existing favicon 404.

Live verification after the push (2026-10-22, `0baecf8`): the deployment served the new `student.glb` (`Content-Length: 3,684,764`). The selector toggle read `AUTO-ROTATE OFF` with `aria-pressed=false`; a still captured 3.5 seconds later showed no auto-rotation, and a pointer drag turned the guide to the side/back. Desktop 1600×900 and mobile 390×844 captures showed the clean navy bomber, white sneakers and the lower-contrast face with no layout regression. The static/reduced-motion poster now serves the regenerated clean `scene.webp` (57,588 B), with `portrait.webp` at 25,482 B. `/api/jobs` returned GenAI **1,084**, Data Engineering **1,234** and UI/UX **1,280**, all `demo=false`; `/api/status` reported `configured=true`; `/`, `/jobs/genai`, `/jobs/data` and `/jobs/uiux` all returned 200. The only console message was the existing favicon 404.

Outfit refresh (2026-10-22, local dev capture, pre-deployment commit): `npx tsc --noEmit` and `npm run build` pass. Local captures at 1280×800 and 2560×1440 show the blue bomber, blue jeans and a visible white V-neck t-shirt. The collar and t-shirt boundaries are per-vertex colour blends, so there is no pink material sawtooth and no torn-looking edge in close-up. The dock read `AUTO-ROTATE OFF` after a 3 s hold, and a pointer drag rotated the guide to the side and back. No page errors were reported. Local `/api/jobs` served the bundled fallback rather than live counts, so live counts are re-verified after deployment. The regenerated posters are `scene.webp` (74,924 B) and `portrait.webp` (38,112 B).

Live verification after the outfit push (2026-10-22, `cc60e7c`): the deployment served the new `scene.webp` (74,924 B) and `portrait.webp` (38,112 B). Captures at 1280×800 and 1600×900, taken seven seconds after skipping the intro, show the blue bomber, blue jeans, white V-neck t-shirt and soft collar. The dock read `AUTO-ROTATE OFF` and no page errors were reported. `/api/jobs` returned GenAI **1,084**, Data Engineering **1,234** and UI/UX **1,280**, all `demo=false`; `/api/status` reported `configured=true`; `/`, `/jobs/genai`, `/jobs/data` and `/jobs/uiux` returned 200. A capture taken three seconds after skipping was still mid lighting ramp at 1600×900; the settled seven-second capture is the reference.

Outfit colour pass (2026-10-22, local dev capture, pre-deployment): `npx tsc --noEmit` and `npm run build` pass. The guide now renders a blue bomber (`0x275285`), navy jeans (`0x1b2b4a`) and a pure-white V-neck t-shirt (`0xffffff` vertex tint), with the feathered collar skin at `0xd99479`. Captures at 1280×800, 1600×900 and 2560×1440 show the jeans clearly darker than the jacket and the t-shirt visibly white at both selector and close-up scale. The dock read `AUTO-ROTATE OFF` after a 3 s hold, and a pointer drag rotated the guide to the side and back. No page errors were reported. The regenerated posters are `scene.webp` (74,192 B) and `portrait.webp` (38,452 B). Live verification after the push (2026-10-22, `81b013e`): the deployment served both new posters, and 1280×800 and 1600×900 captures taken seven seconds after skipping show the white V-neck tee and the navy jeans clearly separated from the blue bomber. No page errors were reported. `/api/jobs` still returned GenAI **1,084**, Data Engineering **1,234** and UI/UX **1,280**, all `demo=false`; `/api/status` reported `configured=true`.

The refresh panel counts elapsed time from the current request rather than the previous run (`357b5ff`), and `/api/jobs` reads the `data` branch on every cache miss so a published scrape is not hidden by the origin cache (`5264079`).

Animated favicon pass (2026-10-29, local production build): `npx tsc --noEmit` and `npm run build` pass. The tab icon is now a transparent mark of the guide climbing a white staircase with blue tread lips and a red destination flag. The first SVG attempt had two defects: a CSS `transform` animation overrode the walker's `transform="translate(...)"` attribute and moved the figure off-canvas, and `currentColor` rendered the steps black. Both are fixed by using explicit palette colours and nested groups. Chromium does not animate SVG favicons, so `web/components/AnimatedFavicon.tsx` draws the same scene to a 64×64 canvas at roughly 12 fps and repoints every `rel="icon"` / `rel="shortcut icon"` link at the PNG data URL; it pauses on `visibilitychange` and leaves the static files untouched under `prefers-reduced-motion: reduce`. Static fallbacks are `favicon.svg`, `favicon.ico` (16/32/48), `favicon-16/32/48.png`, `apple-touch-icon.png` (180), `icon-192/512.png` and `manifest.json`; all preserve alpha and use the palette `#08090D`, `#287BFF`, `#FF304F`, `#FFFFFF` and `#E8B48F`. Icon, manifest and shortcut URLs are versioned with `?v=6` to break stale browser favicon caches. A Playwright check against the local production server found one dynamic icon link, confirmed its data URL changed after 600 ms, sampled four distinct frames, and verified that `prefers-reduced-motion: reduce` leaves only the static links; there were no console or page errors. The 32×32 and 16×16 renders were inspected on both light (`#F4F5F7`) and dark (`#202124`) backgrounds and remain legible. The icon links are declared explicitly in `web/app/layout.tsx` rather than through `metadata.icons`, because Next.js re-injected the metadata set during hydration and produced a duplicate second set. Live verification after the push (`7bfbbb3`, Vercel deployment completed): the live DOM held one dynamic icon link plus five static links with no duplicates, the animated href changed after 600 ms, and reduced motion left the static set. `/favicon.svg?v=6` (4,900 B) contained the staircase and no background rect, `/favicon-32.png?v=6` (896 B) retained alpha, and `/favicon.ico?v=6` (2,887 B) carried three frames. No console or page errors were reported.

Brand mark and favicon clarity pass (2026-10-29, local production build): the static gradient-square spark in the intro topbar, boot screen, static fallback and dashboard header is replaced by `web/components/BrandMark.tsx`, a CSS 3D cube with the white spark on its front and back faces. It rocks ±28° on Y every 7 s and floats 1.5px, and the reduced-motion path freezes it at `rotateX(-18deg) rotateY(-24deg)`; the boot screen does not load a second WebGL context. The mark measures 42×42px on desktop and 36×36px at ≤520px. The favicon was redrawn around two chunky steps instead of four thin steps and a flag, and the guide was enlarged from roughly 13.8 to 17.7 viewBox units, so the figure fills much more of the 16×16 tab icon. `favicon.svg`, the 16/32/48/180/192/512 PNGs and the three-frame `favicon.ico` were regenerated with alpha. Icon, shortcut, apple, mask and manifest URLs now use `?v=6`. `npx tsc --noEmit` and `npm run build` pass. Playwright checks against the local production server found no console or page errors, confirmed the dynamic favicon href still changes after 600 ms with `?v=6` links, and captured the 42px desktop / 36px phone brand mark at multiple rotation phases; the spark remained visible through the rock. The 16×16 and 32×32 favicon renders were inspected on light (`#F4F5F7`) and dark (`#202124`) backgrounds. Live verification after the push (`e8535e4`, Vercel deployment completed): the live DOM held one dynamic icon link plus five static links with `?v=6`, the animated href changed after 700 ms, and no console or page errors were reported. `/favicon.svg?v=6` was 3,973 B with the new two-step path and no full-canvas background; `/favicon-32.png?v=6` was 928 B with alpha; `/favicon.ico?v=6` was 2,998 B with three frames. The live brand mark exposed all six cube faces and `animationName: brand-cube-rock`, at 42px on desktop and 36px on a 390px phone. Under `prefers-reduced-motion: reduce` the dynamic link count was 0, the five static links remained, and the brand animation was `none`.

Frame-budget pass (2026-11-01, PR #7, `a2ec259`): on an Intel UHD 630 at a 1366×860 window the intro ran at 9.5 fps on the walk, 8.7 fps while selecting and 10.9 fps departing. The canvas no longer supersamples: the pixel ratio starts at the display's ratio capped at 1.5 and `lib/renderQuality.ts` lowers it on long frames and raises it after a quiet cool-down (seven unit tests). The key light's single 1024 px `PCFShadowMap` follows the guide; the front fill and the five gate point lights were removed and the physical floor, path and frame materials became standard ones. Blurred discs became radial gradients and the sticky bars lost their backdrop blur; the search feeds the filter through `useDeferredValue`; the animated favicon stands down while the scene draws and for 400 ms after input. Measured afterwards on the same machine: 56 fps walk, 58 selecting, 60 departing, and about 60 on the dashboard while scrolling and typing.

Gate light on the guide (2026-11-01, PR #8, `108d798`): removing the gate point lights also removed the selected gate's colour from the guide's hair. One point light (`gateSpill`, reach 1.8 m) now serves all five gates: during `departing` and `transition` it sits 0.55 m above his crown, 0.4 m toward the selected gate, in that gate's colour, at an intensity of 10 rising to 40 as he nears the gate. It stays in the scene at zero intensity otherwise, so the light count and the compiled shaders never change. Compared with the build before PR #7 and the live site at the same moments of the walk: on the GenAI gate the hair's mean red went from 77 to 102 against the live site. Frame rates on the UHD 630: 52 fps on the intro walk, 55 selecting, 58 departing, 60 on the dashboard.

Listing page rebuild (2026-11-01, PR #9, `c0994b3`): the role page was rebuilt from four concepts the owner reviewed (kept locally, not in the repo): from **Runway**, the role's gate beside the title (`HeroGate`), the figures set as type and the role light on card hover; from **Signal**, the updates ticker (`UpdatesTicker`) and the score breakdown (`MatchSignal`); from **Bento**, the best-match tile (`BestMatch`) and the card design, which now tilts toward the pointer. Removed: the orb art, the "Destination reached" label, the four stat tiles and `ScoreRing.tsx`. The role's default order moved to `web/lib/rank.ts` (`compareByRole`), shared by the list and the best-match tile. The scraper now publishes `score_parts` for portal and API/ATS jobs (`api_sources.score_parts()`) and `publish.finalize_job()` keeps them, computing them for jobs that have none, so the radar shows live parts from the next scrape on; until then it shows a note and the match bands. Checks: `tsc`, ESLint, 43 web tests (5 new in `tests/rank.test.ts`), 472 Python tests, a production build, screenshots at 1440, 1024 and 390 against live data and the seed data, and the frame harness on the UHD 630: 60 fps idle, 59 scrolling, 60 typing.

Listing follow-ups (2026-11-01, branch `fix/listing-followups`): after the rebuild went live the owner reported four misses. The card tilt was too faint to see, and on a second look the owner asked for the Bento concept's card instead: the card is now two faces, and after 1.2 s under the pointer it turns over to its back, which carries the listing's words, the score's five parts as bars, company · city and Apply (`JobCard.tsx`, `.job-card-inner`/`.job-face` in `globals.css`); a click or tap anywhere on the card except Apply turns it over or back, with no separate button, and Enter or Space does the same. The owner then found every card looking the same behind its white initials tile; from five ideas they chose the Wordmark card with the Company-hue Apply: the company name in its own colour (`companyHue()`), the score in white, a New chip in the company colour, and an outlined Apply that fills with that colour on hover. The filter bar was sticky and rode over the cards: it now scrolls with the page. The Runway concept's edge light was missing: two fixed strips in the role colour now run down the page's edges and breathe slowly. The match signal showed a note instead of the radar on live data, whose files predate `score_parts`: the scraper's rules are mirrored in the browser (`web/lib/estimate.ts`), `matchAxes()` uses them when a file has fewer than three parts, and a line under the bars says so; and so that every role has at least three parts, the skill allowance is reported as `skill` (practices) and `tool` (named products, `ROLE_TOOLS`), in the scraper and in the browser alike (`publish.finalize_job()` recomputes sets without `tool`). The ticker also leads with the role's facts (updated when, jobs and companies, top match) before the new jobs, and it moved out of the sticky header, so it stays at the top of the page and scrolls away while the header stays. Checks: `tsc`, ESLint (only the pre-existing warnings), 49 web tests (6 new, 4 in `tests/companyHue.test.ts`), 473 Python tests (1 new), a production build, and Playwright screenshots at 1440, 1024 and 390 against the seed data confirming the turn (light at 0.5 s, `rotateY(180deg)` read back at 2.1 s with the back's bars grown and the front `inert`, clicks toggling front and back while hovering, Apply leaving the card as it was, turned back on leave, Enter and Space toggling, and taps toggling on an emulated phone), the static filter bar after a scroll, the edge lights and the radar.

Next Step brand mark (2026-11-02, branch `fix/listing-followups`): the owner chose the "Next Step" mark from seven concepts (kept locally). It replaces the rocking cube everywhere the logo appears: the dashboard header, the intro topbar, the boot screen and the static intro all use `BrandMark.tsx`, now three isometric CSS 3D steps with the top one in blue and a red dot that hops up them every 3.6 s (`brand-climb`), em-sized so the same markup serves 42px and 36px, with the dot resting on the top step under reduced motion. The tab icon follows: `favicon.svg` is the same mark on a 32-unit grid with ink outlines and a SMIL hop, the PNG and ICO sizes are rendered from it (the Apple and PWA icons on the dark ground inside the maskable safe zone), `AnimatedFavicon.tsx` draws the same geometry with the dot on the same timing, and icon links moved to `?v=7`. Checks: `tsc`, ESLint, 49 web tests, a production build, and Playwright captures of the mark in the dashboard header at 1440 and 390, the intro topbar, the static intro under reduced motion (dot at rest), five moments of the climb at 300px, and four animated tab-icon frames.

Docs sweep (2026-11-02, branch `fix/listing-followups`): the structural sections were brought in line with this branch. The code map's page layout now shows the sticky header with the Next Step mark and the ticker below it, and spells out the card's front (company wordmark, Apply in the company colour) and back; its file tree lists `web/tests/`, the favicon set in `web/public/`, `companyHue` in `utils.ts`, the five role cards and `profiles/sde.json`. The smoke checks above now expect five gates and five static-intro cards and cover the wordmark cards, the ticker scrolling away and the tab icon. The README intro steps and the reduced-motion rows in the architecture doc and the code map say five gates and five destinations, as the scene and `RoleDestinations` have had since SDE was added. Dated entries above are left as written.

Security audit (2026-11-04, branch `security/hardening`): the repo, its history, the published data and the live site were reviewed with read-only checks. No secret was found in tracked files, in history or on the live site. Fixed here: no security headers (`web/securityHeaders.mjs`); scraped links used without a scheme check (`valid_url`, `safeHttpUrl`, `jobHref`, `withSafeLinks`); `/api/status` publishing GitHub's error text; a password comparison that returned early on a length mismatch; an IPv6 client getting a fresh lockout bucket per address; the refresh password remembered in `localStorage` by default (now opt-in); `.gitignore` missing `.env.production` and key files; workflow actions on movable tags (now commit SHAs, with Dependabot); no audit in CI; older CVE-affected libraries pinned by a vendor repo (lifted by the minimums in `automation/requirements.txt`); the fetcher following scraped links to private addresses; recruiter contact details republished in snippets (`redact_contacts`); and no screening for fee demands or shortener and chat links (`unsafe_listing`). Run over all 9,225 published jobs, the new rules dropped none and redacted 2 snippets. Next.js moved from 16.4.3 to 16.4.5. Found on the live site and needing the owner: GitHub rejects the production `GITHUB_TOKEN` ("Bad credentials"), so manual refresh cannot work until it is replaced. The checklist in `SECURITY.md` covers that and the other settings outside the repo. The 16 moderate `npm audit` advisories are all in lint tooling and never reach the site. Checks: `tsc`, ESLint (only the pre-existing warnings), 55 web tests (6 new in `tests/security.test.ts`), 482 Python tests (9 new in `tests/test_security.py`), a production build, `pip-audit` on `automation/requirements.txt`, and a local production build in Chrome with throwaway credentials: no CSP violations through the WebGL intro, the dashboard and the refresh dialog; framing by another origin blocked; cross-origin POST 403; a sixth wrong password from one /64 locked (429); path-like role values 400; no GitHub text in `/api/status`.

Sound (2026-11-10, branch `feature/sound-effects`): footfalls while the guide walks, a confirmation on choosing a destination, a tick on buttons, tabs and filters, a brush of air when a card turns, and one Sound on/off switch in both headers. No audio file: `web/lib/sound.ts` synthesises every cue with the Web Audio API, and `web/lib/footsteps.ts` times the steps from the skeleton. Checks: 61 web tests (6 new in `tests/sound.test.ts`), `tsc`, ESLint (only the pre-existing warnings), a production build, and a local production build driven in Chrome with the Web Audio nodes counted: no context before the first gesture; after choosing UI/UX the confirmation played and the walk to the gate gave 7 footfalls 0.57-0.63 s apart (the clip's 1.2 s cycle); the role tabs, a card turn, the pager and a filter each gave their cue; with sound off no cue played, the choice survived a reload, and turning it back on answered with the tick; no console errors and no CSP violations. In headless software rendering the frame-time clamp slowed the walk clip to a fifth of real speed and no foot landed before the walk ended, which is a property of that rig, not of the site.

---

## 11. Current constraints and future work

1. **Indeed** — direct cloud scraping is blocked most of the time. Options: WARP (current), a residential proxy, or the optional local agent.
2. **Posted dates for Indeed/SimplyHired** — parsed from the card's age stamp; cards without one have no posted date. Selectors need updating if those boards change their markup.
3. **First-seen backfill** — legacy jobs use the portal posted date as a proxy. Exact historical scrape dates could be backfilled from Actions artifacts while they are still retained.
4. **Concurrency ceiling** — roles run in parallel and each role scrapes up to `--parallel-sources` sources at once. Raising either throttle speeds the run up to the point the portals start rate-limiting.
5. **Parser maintenance** — portal HTML changes require selector updates.
6. **Retention** — 21 days is a balance between freshness and board size; it is configurable via `--retention-days`.
7. **3D guide** — the stylized CC0 character is rigged for body motion but has no facial blendshapes, eye rig or lip-sync. A production character would need facial animation, hair simulation and motion capture.

---

## 12. Related documents

- [Architecture](ARCHITECTURE.md) — system design, data flow, failure handling, decisions.
- [Code map](CODE_MAP.md) — every action, flow, component and data item mapped to its file and code path.
- [README](../README.md) — overview and quick start.
