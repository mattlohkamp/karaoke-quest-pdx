# PLAN

Internal, agent-facing. The work plan, design decisions, and lessons learned.
Progress against this plan is tracked in [STATE.md](STATE.md). Human-facing docs live in [README.md](README.md).

**Keeping docs current:** When you finish or start a task, update STATE.md. When you learn something non-obvious (a service's quirk, a dead end, a decision), add it to *Lessons* or *Decisions* below. Keep README.md terse; update it only when usage or behavior visible to users changes.

---

## Goal

A GUI where the user searches for a song, confirms which song they mean, and then sees whether each karaoke service has it, with links. The user signs off on each match.

Phase 1 handles one song at a time. Phase 2 handles a list and shows a table: one row per song, one column per service.

## User flow

1. **Search.** The user types a free-text string (artist, title, or both).
2. **Resolve.** The app queries MusicBrainz and shows candidate songs (title, artist, year, maybe album).
3. **Confirm song.** The user picks the right one, or refines the search.
4. **Check services.** The app queries every service in parallel. Each service's result appears as soon as it's ready. Don't wait for the slowest one.
5. **Confirm matches.** For each service, the user accepts or rejects the hits found (`yes` / `maybe`). Rejecting a hit marks that service `no` for this song.
6. **Result.** A final status per service, with links to the confirmed entries.

## Services

| Service | Kind | Notes to investigate |
|---|---|---|
| Baby Ketten Klub | Portland venue, private rooms | Where is the songbook published? Which vendor runs it? Searchable or a static list? |
| Punchbowl Social | Venue chain (Portland location) | Is the songbook per location or chain-wide? Which vendor? |
| Voicebox Lounge | Portland venue, private rooms | Online songbook? Search endpoint? |
| KaraFun | Online catalog and app | Public catalog search on karafun.com. Check for a JSON endpoint behind the search UI. |
| YouTube | Video search | No canonical catalog. Search `"<artist> <title> karaoke"` and judge the results. Data API needs a key and has quotas. |

Several venues may use the same songbook vendor. If so, build one adapter for that vendor and configure it per venue.

## Architecture

```
GUI (browser) ⇄ local Node server
                  ├─ resolver (MusicBrainz API)
                  ├─ adapters (one per service; HTTP first, headless browser if needed)
                  ├─ cache (songbooks, lookups)
                  └─ store (user-confirmed songs and matches)
```

- **Stack (proposed):** TypeScript throughout. Node backend. Web frontend (Vite + a light framework such as React or Svelte). Playwright for scraping pages that need JavaScript to render. Puppeteer is an acceptable alternative. One language for frontend, backend, and scrapers.
- **Server → GUI updates:** stream per-service results as they finish (Server-Sent Events or WebSocket).
- **Song**: `{ mbid, title, artist, aliases[] }`. Keep aliases (alternate titles, "feat." credits, "The" prefix) for matching.
- **Adapter** interface: `check(song) → Result`. Each adapter is independent and safe to run in parallel. Prefer plain HTTP/JSON. Use the headless browser only when a page needs it.
- **Result**: `{ service, status: yes | no | maybe | error, hits: [{ title, artist, url? }], note? }`.
  - `yes` = confident match. `maybe` = a fuzzy or partial match. `no` = searched and not found. `error` = the check itself failed.
  - After sign-off, each result also carries `confirmed: accepted | rejected | pending`.
- **Matching:** normalize case, punctuation, diacritics, "&"/"and", "feat." suffixes, parentheticals like "(Remastered)". Compare title and artist together. A title-only hit by a different artist is not `yes`.
- **Cache:** songbooks that are static lists should be fetched once and cached locally with a timestamp. Don't hit venue sites once per song.
- **Store:** save confirmed songs and accepted/rejected matches locally (JSON file or SQLite), so the user doesn't sign off on the same thing twice. Also gives a starting point for Phase 2 lists.
- **Politeness:** rate-limit requests. MusicBrainz requires a descriptive User-Agent and at most ~1 req/s. Use a generic app name and a project URL in the User-Agent, never personal contact details.

## Open decisions

- **Frontend framework.** React or Svelte (or plain). Low stakes; pick at scaffold time.
- **YouTube approach.** Data API (key, quota) or scraping the search page (brittle, may break ToS).
- **Store format.** JSON file vs SQLite.

## Phases

### Phase 0: Setup
- Scaffold TypeScript monorepo or single package: server, web UI, shared types (Song, Adapter, Result).
- Test runner, lint, format.
- Playwright set up with the permanent profile (see *Lessons*).

### Phase 1: One song
1. MusicBrainz resolver: free-text search → ranked candidates.
2. GUI: search box, candidate list, confirm song.
3. Investigate each service. Record how its songbook is reached (API, JSON endpoint, HTML, PDF, needs JS) in *Lessons*.
4. Adapters, simplest first. Probably KaraFun, then the venues, then YouTube.
5. GUI: per-service results streaming in, with accept/reject on each hit, then a final summary with links.
6. Store confirmations.
7. Tests with recorded fixtures (saved responses), so tests don't hit live sites.

### Phase 2: A list
1. Enter or paste a list of songs (one per line), or upload a file.
2. Resolve each; the user confirms each resolution (batch-friendly UI: accept top match by default, flag ambiguous ones).
3. Check every song, with concurrency limits and the cache.
4. Table view: song rows × service columns, with accept/reject per cell.
5. Export as CSV and/or Markdown.

### Later (not committed)
- More Portland venues.
- Import playlists (Spotify, etc.).
- Desktop wrapper (Tauri or Electron) around the same web UI, if one-click launch matters.
- **Hosted service** (see below).

## Future direction: hosted service

Possible later: an online service where users register and keep their own song lists, recording which services support each song. At a venue, a user opens the list filtered to that venue and taps links to queue songs.

Not being built now, but avoid choices that block it:
- **Store behind an interface.** Local JSON/SQLite now; a hosted database later. Don't let UI or adapters touch storage directly.
- **User-scoped data model.** Key confirmed songs and matches by a user/list id from the start, even if there's only one local user.
- **Separate shared facts from personal choices.** "Service X has song Y at URL Z" is shared and cacheable across users. "I accepted this match" and "this song is on my list" are personal.
- **Venue view.** A phone-friendly page: pick a service, see your supported songs, tap a link to open or queue it. Worth building locally too.
- **Server-side scraping.** Adapters must run without a GUI and without the local machine. The permanent-profile rule (see *Lessons*) is about this Windows machine; a hosted deployment would need its own browser setup.
- **Scraping at scale.** Per-user lookups multiply load on venue sites. A hosted version should lean on the shared cache and periodic songbook refreshes rather than live per-request scraping. Check each site's terms before hosting.

## Decisions

- **2026-12-09: GUI with two sign-off steps.** The user confirms the MusicBrainz resolution, then confirms each service's matches. Automated matching is a suggestion, not the final answer.
- **2026-12-09: Local web app for the GUI.** A Node server on localhost serves a page opened in the user's browser. Reasons: results are mostly links (clickable, can preview YouTube inline); same language as the scrapers; cross-platform with no packaging; the Phase 2 table is easy in HTML; and it leaves room for a hosted version. Trade-off: two steps to launch (start server, open tab); fix with a launch script. A desktop wrapper can come later without a rewrite.
- **2026-12-09: Possible hosted service later.** Users register and keep personal song lists per service. Not in scope now; see *Future direction*.
- **2026-12-09: Scraping is expected.** Plan for a headless browser. Starting suggestion: TypeScript/Node + Playwright or Puppeteer. Not a hard rule.

## Lessons

_Record anything non-obvious here: service quirks, dead ends, things that broke._

- **Headless browsers on this machine (2026-12-09):** Any Playwright/Puppeteer use (adapters, tests, scripts, subagents) must use the one permanent profile `%USERPROFILE%\.cache\botb-chrome-profile` (Playwright `launchPersistentContext`, Puppeteer `userDataDir`). Never use a temporary or default profile. Launch one browser at a time and reuse it across all adapters and a whole batch; this means adapters share a single browser instance rather than each launching their own. New profiles trigger Windows sign-in checks, and 10 failures lock the account. Prefer plain HTTP/JSON over a browser whenever possible.
