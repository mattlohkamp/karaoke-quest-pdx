# STATE

Progress through [PLAN.md](PLAN.md). Update this when starting or finishing a task.

Status key: `[ ]` todo · `[~]` in progress · `[x]` done · `[-]` dropped

_Last updated: 2026-12-09_

## Now

- GUI: double-click `start-gui.bat`, or `npm run gui` (http://localhost:5178/). Runs under `node --watch-path=src` (no `--env-file` flag; the server loads `.env` itself, see PLAN): server changes restart it automatically (no manual restart; the browser opens only on the first start, see `src/core/launch.ts`). The page reloads itself on code changes: it polls `/api/build` (server start id + `web/` file mtimes) every 2 s and reloads when idle, or shows an "updated, Reload" bar when that would lose something (a check on screen, the song picker, a menu, typed text). search → pick song → results stream in per service → tick/★ → save a CSV row (same as the CLI, `npm start`). The user has saved songs through it, so the check flow works in a browser.
- Tabs: **Look up song** (one search box, title and artist in any order → pick → check → saved automatically when the check ends, even with no hits; tick changes re-save, replacing that check (`/api/save` `replace`); only touched cards record hit decisions → ★ Favorite and Add to list buttons next to the title (the list button names the song's lists; menu from `web/listpicker.js` without its Favorite box); no "Saved" text) and **Song list** (`#list`, `web/songlist.js`): one row per saved song (its latest check; older checks stay in the CSV), refreshes itself when saved data changes (polls `/api/version` every 4 s while visible; skips while a popover, armed delete or naming form is open), sort, text filter, per-service status filter. ☆ favorites (sorted first, toggleable), named lists ("Show" picks all / favorites / one list; New list, Rename, Delete list), list tags on each song (click to show that list). Row buttons on hover/focus: add to lists (popover: ★ Favorite, list checkboxes, new list; `web/listpicker.js`, shared with the after-save summary), check again, delete. View settings kept in localStorage. Songs no venue has (and YouTube not a confirmed yes) are faded. Favorites and lists hold songs (by song key), not service versions, and live in the store; deleting a song's last check takes it off them. Built 2026-12-09; not yet seen in a browser.
- **Remembered sign-offs** (`src/core/store.ts`, `out/store.json`): saving also records which hits were accepted (preferred first) and rejected, per song and service. Re-checking a song fills those in, puts earlier accepted hits first, tags hits that weren't there before as "new", and shows "Last saved <date>: <status>" per card; the song picker tags songs checked before. YouTube keeps only its verdict. The CLI doesn't use the store. Built 2026-12-09; not yet tried in a browser.
- Statuses: `yes` / `maybe` / `unavailable` (listed but not singable yet: a KaraFun suggestion, "Not yet available"; shown as "requested", counts as not having it) / `no` / `error`.
- Nav shows today's API usage (`out/usage.json`, per Pacific day): YouTube searches out of 100 a day (yellow from 60, red from 85), MusicBrainz requests and rate-limited count. The first day (2026-12-09) only counts from 11:35 AM PT, so it says "since 11:35 AM".

## Handoff (2026-12-09, end of session)

Start a session by double-clicking `start-claude.bat` (git pull, claude update, claude). Claude Code session history doesn't follow the folder rename (karaoke-quest → karaoke-quest-pdx), so start from this file and PLAN.md.

Setup that's done: GitHub repo `mattlohkamp/karaoke-quest-pdx` (pushes go through the Bitwarden SSH agent and may ask for approval); Google Cloud project `karaoke-quest-pdx` with a YouTube Data API v3 key in the local `.env` (git-ignored; on another PC, make a key the same way or copy `.env` over).

Open questions for the user:

- **Exact YouTube quota from Google:** needs a service account (API keys can't read Cloud Monitoring). The user decided 2026-12-09 it's too complicated for now; local counter + console is enough. Revisit for a hosted version.

Next, in order:

1. User tries remembered sign-offs: save a song, check it again, see choices filled in.
2. User tries the Song list: favorites, lists, row buttons.
3. User tries Import… (paste or file → verify → look up) and the Song list exports.

## Phase 0: Setup

- [x] Spike: one song, MusicBrainz → Voicebox → CSV (since replaced by `src/`)
- [x] Choose direction: TypeScript/Node, local web GUI; headless browser only if a service needs it
- [x] Scaffold shared types, resolver, services, CLI (`src/core`, `src/resolve`, `src/services`, `src/cli.ts`)
- [x] Scaffold server and web UI (`src/server.ts`, `web/`)
- [x] Test runner (`npm test`, node:test) and type-check (`npm run typecheck`, tsc)
- [x] Lint, format: `npm run lint` (oxlint, type-aware), `npm run format` (oxfmt); `npm run check` runs type-check, lint, format check and tests
- [-] Playwright with permanent profile (not needed so far; see PLAN Decisions)

## Phase 1: One song

- [x] MusicBrainz resolver (`src/resolve/musicbrainz.ts`)
- [x] GUI: search and confirm song
- [x] Investigate services
  - [x] Baby Ketten Klub — JSON API, two songbooks (see PLAN Lessons)
  - [x] Punchbowl Social — same platform as Voicebox, own org id (see PLAN Lessons)
  - [x] Voicebox Lounge — JSON API, per-song links (see PLAN Lessons)
  - [x] KaraFun — server-rendered HTML search, per-song URLs (see PLAN Lessons)
  - [~] Capitol — Karanook platform JSON API; API host has no DNS, blocked (see PLAN Lessons)
  - [x] Hallway PDX — runs KaraFun; copies KaraFun's result (see PLAN Architecture: derived services)
  - [x] YouTube — Data API v3 search, key required; tested live 2026-12-09 (see PLAN Lessons)
- [~] Adapters
  - [x] Baby Ketten Klub
  - [x] Voicebox Lounge + Punchbowl Social (one platform adapter, two configs)
  - [x] KaraFun
  - [ ] Capitol (Karanook platform adapter), once its API is reachable
  - [x] Hallway PDX (derived from KaraFun; no adapter, just config)
  - [x] YouTube (tested live 2026-12-09)
- [x] CLI: one song, all services, confirm per service, CSV row (stand-in for the GUI)
- [x] GUI: streamed results with accept/reject, final summary
- [x] GUI: results table from the saved CSVs, sort and filter
- [~] Store confirmations (built: JSON store, GUI fills in earlier choices; not yet tried in a browser)
- [~] Song list: check a song again (refresh button: opens the Check view with the song picked; save adds a new row). Row buttons show on hover/focus, always on touch screens. Not yet seen in a browser
- [~] Song list: delete entries (built: trash per row, click twice; deletes every saved check of that song; a song with no checks left is forgotten in the store too. Not yet seen in a browser)
- [~] Favorite songs (built; not yet seen in a browser)
- [~] Named playlists (built; not yet seen in a browser)
- [x] Tests with fixtures (handwritten, small; no live calls)

## Phase 2: A list

- [x] List input: Import… dialog, paste or file (`web/batch.js`, parsing in `web/exchange.js`); optionally saved as a named list
- [x] Batch resolve and verify: every line looked up first; pick another candidate, edit and re-find, or leave out; unsure matches flagged (`sure` = `lineTier` 0); saved songs not re-checked unless ticked
- [x] Batch checks: one song at a time; MusicBrainz requests spaced 1.1 s apart server-wide (`makeThrottle` in `core/http.ts`)
- [x] Table view while it runs; per-cell accept/reject happens in the Song list / single check instead
- [x] File import (text, CSV, Markdown tables)
- [x] CSV/Markdown export of the Song list (what's shown)

## Blockers

- Capitol: songbook API host `karaoke.capitolpdx.com` has no DNS records (2026-12-09). Also broken in the user's browser, so it's down on Capitol's side. Recheck later.
