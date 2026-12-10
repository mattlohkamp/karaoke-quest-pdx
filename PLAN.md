# PLAN

Internal, agent-facing. The work plan, design decisions, and lessons learned.
Progress against this plan is tracked in [STATE.md](STATE.md). Human-facing docs live in [README.md](README.md).

**Keeping docs current:** When you finish or start a task, update STATE.md. When you learn something non-obvious (a service's quirk, a dead end, a decision), add it to _Lessons_ or _Decisions_ below. Keep README.md terse; update it only when usage or behavior visible to users changes.

---

## Goal

A GUI where the user searches for a song, confirms which song they mean, and then sees whether each karaoke service has it, with links. The user signs off on each match.

Phase 1 handles one song at a time. Phase 2 handles a list and shows a table: one row per song, one column per service.

## User flow

1. **Search.** The user types a free-text string (artist, title, or both).
2. **Resolve.** The app queries MusicBrainz and shows candidate songs (title, artist, year, maybe album).
3. **Confirm song.** The user picks the right one, or refines the search.
4. **Check services.** The app queries every service in parallel. Each service's result appears as soon as it's ready. Don't wait for the slowest one.
5. **Confirm matches.** For each service, the user accepts or rejects the hits found (`yes` / `maybe`). Rejecting every hit marks that service `no` for this song. When a service has several versions of the song (several YouTube videos, a karaoke brand's version vs another's), the user can mark one as **preferred**. Other accepted versions are kept as fallbacks.
6. **Result.** A final status per service, with links to the confirmed entries.

## Services

| Service          | Kind                                      | Notes to investigate                                                                                                                                              |
| ---------------- | ----------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Baby Ketten Klub | Portland venue: main room + private rooms | **Investigated 2026-12-09.** Public JSON API, no browser needed. Two songbooks: `public` and `private`; we check `private` only (see _Decisions_). See _Lessons_. |
| Punchbowl Social | Venue chain (Portland location)           | **Investigated 2026-12-09.** Same platform as Voicebox (pbs-karaoke.com), different org id. See _Lessons_. Per-location catalog vs chain-wide still unknown.      |
| Voicebox Lounge  | Portland venue, private rooms             | **Investigated 2026-12-09.** Public JSON API (vbsongs.com), no browser needed. Song IDs give per-song links. See _Lessons_.                                       |
| KaraFun          | Online catalog and app                    | **Investigated 2026-12-09.** Server-rendered HTML search, parse with plain HTTP; no browser needed. Stable per-song URLs. See _Lessons_.                          |
| Capitol          | Portland karaoke bar                      | **Investigated 2026-12-09, blocked.** Karanook songbook platform with a JSON search API, but the API host has no DNS records right now. See _Lessons_.            |
| Hallway PDX      | Portland venue, private bookings          | **Uses KaraFun (per user, 2026-12-09).** No adapter of its own: copies KaraFun's result. Booking page: `https://www.hallwaypdx.com/appointments`.                 |
| YouTube          | Video search                              | **Decided 2026-12-09:** YouTube Data API v3 search only. Needs an API key. Tested live 2026-12-09. See _Lessons_.                                                 |

Several venues may use the same songbook vendor. If so, build one adapter for that vendor and configure it per venue. **Confirmed:** Voicebox and Punchbowl share one platform. One adapter, configured with `{ host, organization }` per venue.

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
  - `yes` = confident match. `maybe` = a fuzzy or partial match. `unavailable` = the service lists the song but it can't be sung yet (KaraFun "Not yet available"); ranks below a singable `yes`/`maybe`, above `no`. `no` = searched and not found. `error` = the check itself failed.
  - After sign-off, each **hit** carries `confirmed: accepted | rejected | pending`, and at most one accepted hit per service is `preferred`.
  - Display: the preferred hit's link comes first; the other accepted hits are listed after it as alternatives. If the preferred link goes dead (e.g. a YouTube video is taken down), the alternatives are still there to pick from. Details (dead-link checks, auto-promotion of the next alternative, re-searching) are deferred.
- **Derived services:** a venue that runs another service's catalog (Hallway PDX runs KaraFun) is configured as `{ id, name, sameAs: "karafun", url? }`. It makes no requests: its result is a copy of the source service's result, labeled with the venue's name, with the same song links. Sign-off follows the source too: accepting a KaraFun hit accepts it for Hallway. It still gets its own column in the table, since users think in venues.
- **Matching:** normalize case, punctuation, diacritics, "&"/"and", "feat." suffixes, parentheticals like "(Remastered)". Compare title and artist together. A title-only hit by a different artist is not `yes`.
- **Cache:** songbooks that are static lists should be fetched once and cached locally with a timestamp. Don't hit venue sites once per song.
- **Store:** save confirmed songs and accepted/rejected matches locally (JSON file or SQLite), so the user doesn't sign off on the same thing twice. Also gives a starting point for Phase 2 lists.
- **Politeness:** rate-limit requests. MusicBrainz requires a descriptive User-Agent and at most ~1 req/s. Use a generic app name and a project URL in the User-Agent, never personal contact details.

## Open decisions

None right now.

## Phases

### Phase 0: Setup

- Scaffold TypeScript monorepo or single package: server, web UI, shared types (Song, Adapter, Result).
- Test runner, lint, format.
- No Playwright for now: every service answers plain HTTP (see _Decisions_). If one ever needs a browser, set it up with the permanent profile (see _Lessons_).
- `.env` (git-ignored) for `YOUTUBE_API_KEY`.

### Phase 1: One song

1. MusicBrainz resolver: free-text search → ranked candidates.
2. GUI: search box, candidate list, confirm song.
3. Investigate each service. Record how its songbook is reached (API, JSON endpoint, HTML, PDF, needs JS) in _Lessons_.
4. Adapters, simplest first: Baby Ketten, then the Voicebox/Punchbowl platform adapter, then KaraFun, then YouTube.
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
- **Server-side scraping.** Adapters must run without a GUI and without the local machine. The permanent-profile rule (see _Lessons_) is about this Windows machine; a hosted deployment would need its own browser setup.
- **Scraping at scale.** Per-user lookups multiply load on venue sites. A hosted version should lean on the shared cache and periodic songbook refreshes rather than live per-request scraping. Check each site's terms before hosting.

## Decisions

- **2026-12-09: GUI with two sign-off steps.** The user confirms the MusicBrainz resolution, then confirms each service's matches. Automated matching is a suggestion, not the final answer.
- **2026-12-09: Local web app for the GUI.** A Node server on localhost serves a page opened in the user's browser. Reasons: results are mostly links (clickable, can preview YouTube inline); same language as the scrapers; cross-platform with no packaging; the Phase 2 table is easy in HTML; and it leaves room for a hosted version. Trade-off: two steps to launch (start server, open tab); fix with a launch script. A desktop wrapper can come later without a rewrite.
- **2026-12-09: Preferred version + fallbacks.** When a service has several versions of a song, the user picks a preferred one, linked first. Other accepted versions stay as fallbacks in case the preferred one disappears. Most useful for YouTube, where videos get taken down. Implementation details deferred.
- **2026-12-09: YouTube via the official Data API, search only.** No scraping YouTube pages. We only list candidate videos; we never load individual video pages. The user opens videos themselves.
- **2026-12-09: GUI is plain HTML/JS, no framework.** `src/server.ts` (node:http, localhost only, no dependencies) serves `web/` and a small JSON API; service results stream to the page as Server-Sent Events. Keeps the no-build-step setup. Saving logic (`src/core/report.ts`) is shared with the CLI. Revisit if the Phase 2 table gets complicated.
- **2026-12-09: YouTube stores no API data, so nothing ever needs refreshing.** The required part of a result is whether a service has the song. Links and a preferred version are nice to have. For YouTube, the list of videos is shown live so the user can confirm a match, but what's saved is only the verdict (`yes`/`no`) and our own search link (`youtube.com/results?search_query=...`); never video ids, links or titles (see Lessons → YouTube: caching rule). In code: `showOnly: true` on the checker. Preferred version + fallbacks stays for the other services; a name the user types themselves would also be fine to store.
- **2026-12-09: No headless browser needed so far.** All four non-YouTube services answer plain HTTP (three JSON APIs, KaraFun HTML). Keep Playwright out of Phase 0 setup; add it only if a service later needs it.
- **2026-12-09: One search box (title and artist, any order).** The GUI sends one line (`/api/songs?q=`, `resolveLine`); the CLI keeps title + artist (`resolveSong`). See Lessons → one-line search.
- **2026-12-09: Song list fits without sideways scrolling from 1024px wide.** The list view (and the header above it) widens to 1600px; venue names wrap; status filter menus follow their column's width; the date column shows "Dec 9" (full time on hover); table badges are a bit tighter. Measured with headless Chrome at 1024/1100/1280 px (permanent profile, one launch, CDP: compare `.table-wrap` scrollWidth to clientWidth). The scrollbar remains as a fallback for narrower windows. Each venue added costs about 100px.
- **2026-12-09: The GUI server restarts itself on code changes.** `npm run gui` (and `start-gui.bat`) runs `node --watch-path=src`, so the user never has to restart it after Claude changes `src/`; `web/` is read per request anyway. The watcher stays one process while the server restarts under it, so `process.ppid` identifies a launch and the browser opens only on the first start (`src/core/launch.ts`, marker `out/.gui-launch`). Stopping a test run: kill the watcher (the server's parent) too, not just the shell's pid. **Don't pass `--env-file`/`--env-file-if-exists` to the watched process:** on Windows (Node 25) it makes the watcher react to changes anywhere in the project, and since every API request writes `out/usage.json`, each search restarted the server mid-request (the user saw "NetworkError" on search, 2026-12-09). The server loads `.env` itself (`src/core/env.ts`, imported first). Changes to `.env` need a manual restart.
- **2026-12-09: Every check is saved automatically.** When the last service answers, the check is saved, even if no one has the song: a record that it was searched. Later tick changes re-save after 600 ms, replacing that check rather than adding one. No Save button, no summary screen. Untouched cards save their status but record no hit decisions in the store (only the user's own changes are remembered). Searches where MusicBrainz finds no song aren't saved or logged anywhere (user's call, 2026-12-09). Tests can point the server at a throwaway folder with `KQ_OUT_DIR`.
- **2026-12-09: Faded rows = nobody has it.** A Song list row fades when no venue has the song (yes/maybe/unavailable) and YouTube isn't a confirmed yes; YouTube's own guess is at best "maybe" for almost any song, so it doesn't count.
- **2026-12-10: Importing lists (Phase 2).** The first tab is **Look up song**; its **Import…** button opens a dialog: paste songs or choose a file (text, CSV or Markdown; Song/Title and Artist columns are read, so the app's exports load back in). Then a verify step (user): every line is looked up on MusicBrainz first, and the user confirms each match, picks another candidate, edits a line to search again, or leaves it out. Matches where not every word fits the title and artist are flagged "check this". Songs already saved aren't re-checked unless ticked (they still join the named list). Only then are the songs looked up, one at a time, auto-saved with the app's guesses; progress shows on the page. Saving them as a named list is optional (user). Using up YouTube's daily searches partway is acceptable (user): the rest show YouTube `error`, venues are still checked. All MusicBrainz requests are spaced 1.1 s apart in the server. Card logic shared in `web/check.js`. Re-adding a song to a list keeps its place.
- **2026-12-10: Credits footer.** On every view: MusicBrainz (CC0, credit not required but given); YouTube API Services with links to YouTube's Terms of Service and Google's Privacy Policy (Developer Policies III.A); Lucide icons (ISC, trash from Feather, MIT; full notices in `web/icons.js`). The user dropped the verdict, not-affiliated, privacy and source lines (2026-12-10). cheerio (MIT) runs only on the server and isn't credited on the page. If the app is ever hosted, it needs a real privacy policy (III.A.2) and terms that bind users to YouTube's.
- **2026-12-10: Paste a MusicBrainz link (user, instead of widening the search).** Under "Which song do you mean?" (and in the search box, and import lines) a MusicBrainz recording link or id is that recording, no search. Work/release links get a message. Prompted by "My Lullaby" (The Lion King II), credited on MusicBrainz to its voice cast: the line search only matches title and artist words, so "my lullaby lion king" finds nothing. Searching album names too was considered and not done.
- **2026-12-10: Selecting songs; Show menu.** Song list rows have checkboxes (shift-click ranges, header box for all shown); a bar then offers Add to list… (a list, or a new one) and Remove from the list being viewed, one request for all (`/api/playlists/songs` takes `keys`). Only songs on screen stay selected: filtering or switching lists drops the rest rather than acting on unseen songs. "Show" lost its Favorites view (favorites sort first, so it was redundant); the New list button moved into that menu as "New list…", which turns the menu into a name box with a ✕.
- **2026-12-10: Semver from 0.32.1.** Pre-1.0 rules: feature or behavior change → minor, fix or polish → patch, docs/formatting/tooling → no bump (no `+N` build suffix: semver ignores it in comparisons). Earlier versions derived from the commit history in CHANGELOG.md; only v0.32.1 is tagged. The version comes from `package.json` into `<meta name="version">` when the server sends the page; it isn't shown.
- **2026-12-10: Fixed Song list columns.** `table-layout: fixed` with a `<colgroup>`: venue columns fit the widest badge, Artist 12%, Song takes the rest; below ~83rem the table scrolls sideways. Filtering no longer reflows the columns under the user.
- **2026-12-10: Venue headings filter, not sort.** Clicking a venue's heading toggles "only songs this venue has" (its status filter set to yes, ✓ on the heading); only Song, Artist and Checked sort. The status menus under the headings went too (nobody filters for what a venue lacks); links keep only `<venue>=yes`.
- **2026-12-10: Song list state in the address.** Show (`list`), filter (`q`), sort (`sort=col` / `-col`), per-venue status filters (`<service id>=<status>`, "requested" for unavailable) and Favorites first (`favs=off`) are query params on `/song-list`, defaults left out, updated with replaceState on each redraw (no history step per keystroke). The address replaced localStorage for these settings, so a link shows the same table to anyone. Unknown lists and columns in a link are ignored.
- **2026-12-10: "unavailable" shows as "requested", counts as no.** A KaraFun suggestion has no track to sing, so it no longer keeps a Song list row from fading (Whiteout Conditions, State of the Art). The stored status is still `unavailable` (CSV compatibility); screens, filters and exports say "requested".
- **2026-12-10: Bulk delete, undo, check again.** Deleting selected songs asks in a dialog first. The server returns everything a delete removed (CSV rows with their file; each forgotten song's sign-offs, kept check, favorite and list places) and the page keeps it in sessionStorage, so Undo works until the tab closes, reloads included (`/api/results/restore`; putting back twice is harmless). Single-row deletes get the same undo. "Check again" on a selection runs the import's batch run on the Look up song tab.
- **2026-12-10: Soundtracks and other-artist versions.** Venues credit a soundtrack song to the film ("The Little Mermaid (1989 film)", "disney (little mermaid)", "Little Mermaid, The") where MusicBrainz credits the singer (Pat Carroll), so exact-title hits were rated "no" and dropped; the venue searches themselves already found them (title-only fallbacks). Now (1) the song's album named anywhere in a venue's artist text counts as an artist match (album of 4+ letters); (2) when nothing at a venue matches, its exact-title entries are kept as "maybe", detail "other artist", for the user to decide (`otherArtists`, applied last in each adapter). User suggested searching by title first; the search wasn't the problem, the rating was.
- **2026-12-10: Albums.** Each candidate shows the album it's from: of all its recordings' releases, official first, then album/soundtrack, EP, single, live, compilation; then the earliest (`bestAlbum`). Shown in the candidate list, Import's verify list, and under a checked song's title; kept with the song.
- **2026-12-10: Song addresses.** `/look-up-song?search=<text>` reruns the MusicBrainz candidate search (cheap, no YouTube). `/look-up-song/<artist>/<title>` (slug from the song key, so spellings share it) reopens a song's check without checking again: every completed check's results are kept per song in the store (`keepCheck`), YouTube without its videos (only verdict and search link, per its API rules); its card offers "Check YouTube again" (`/api/check?only=youtube`, 1 search). Changes on a reopened song replace its newest saved check. Songs checked before this have no kept details: their page offers Check again. Song list titles link to their page; the Look up song tab returns to the song or search left there. Back/Forward follow.
- **2026-12-10: Reviewing hides the search.** While a song's results or an import are on screen, the search is hidden (user: first dimmed and disabled, then "it just seems wrong seeing it there"). **Done** brings it back with an empty box: next to the song's title (enabled once every service has answered and it's saved; a pending tick change is saved at once), and under an import once it has finished. "Check on its own" appears only on a finished import and closes it. A Song list "check again" is ignored while an import is open.
- **2026-12-10: Routes.** `/look-up-song` and `/song-list` (user's slugs), served as the same page; `/` (and `/#`) redirects to `/look-up-song`. Tabs switch with history.pushState (Back/Forward work); old `#list` links go to `/song-list`.
- **2026-12-10: Song list export.** CSV and Markdown, of the rows shown (Show, filter and sort apply): song, artist, favorite, lists, status per venue, date; CSV adds a link column per venue, Markdown links the status. Made in the browser (`web/exchange.js`), no server route.
- **2026-12-09: Favorites and playlists hold songs, not versions.** A song's row already links its best version at every venue, and Phase 2 lists are lists of songs. Stored per user as song keys (`songKey`: normalized artist + title) in the store. Tabs are **Add song** and **Song list**; the Song list shows all songs, favorites first (toggle), or one list.
- **2026-12-09: Icons are Lucide SVGs, inlined.** No icon package: copy each icon's SVG from https://lucide.dev (ISC license) into the page, with `class="icon"` (sized to the text, drawn in `currentColor`). In `web/icons.js`: trash, refresh, list-plus, star (filled and outline). Older controls still use text glyphs (✕ clear, ★ preferred, ● likely); swap them as they're touched.
- **2026-12-09: Private rooms only, for now.** The app is about private-room karaoke. Baby Ketten checks only its `private` songbook (no main room). Public karaoke venues (e.g. Alibi) may come later; then decide how to show a venue with both kinds (one column or two).
- **2026-12-09: User-Agent names the public GitHub repo as contact** (`karaoke-quest-pdx/0.1 ( https://github.com/mattlohkamp/karaoke-quest-pdx )`), as MusicBrainz asks. Sent to every service; it's a project URL, not personal details.
- **2026-12-09: Store is a JSON file behind an interface.** `out/store.json`, via `Store` in `src/core/store.ts` (only the server touches it). No dependencies, readable by eye; swap in SQLite or a hosted database behind the same interface when it outgrows a file. Keyed by user (`local` for now), then song (normalized artist + full title, so a different MusicBrainz recording of the same song still matches), then service. Holds personal choices only: per hit (its URL, else normalized title/artist/detail) accepted or rejected, the accepted order (preferred first), the final status. The CSV stays the readable log of every save; the store is what the GUI reads back. Saving counts as sign-off: ticked hits are accepted and the other shown hits rejected, except on a card left untouched with nothing ticked (the app's guess, not a decision).
- **2026-12-09: Possible hosted service later.** Users register and keep personal song lists per service. Not in scope now; see _Future direction_.
- **2026-12-09: Scraping is expected.** Plan for a headless browser. Starting suggestion: TypeScript/Node + Playwright or Puppeteer. Not a hard rule.

## Lessons

_Record anything non-obvious here: service quirks, dead ends, things that broke._

- **Baby Ketten Klub (investigated 2026-12-09):**
  - **API:** `GET https://babyketten.com/v1/search?q=<text>&f=<artist|title>&l=<public|private>&page=<n>&page_size=<n>` returns JSON `{ data: [{ artist, title, brand }], pagination: { page, page_size, total_count, total_pages, has_next, has_previous } }`. Plain HTTP, no auth, no browser.
  - `f` defaults to `artist`. There's no combined field: `q=springsteen dancing` returns nothing. Matching is a case-insensitive substring on the one field.
  - `page_size=100` is accepted. Default is 20.
  - **Two songbooks:** `l=public` (main room) and `l=private` (private rooms). They differ slightly: "dancing in the dark" has 5 hits in public and 6 in private. Check both.
  - **Data format:** all lowercase. Artist is "last, first" (`springsteen, bruce`); bands are as-is (`rihanna`). Some titles carry notes in parentheses: `sailing to philadelphia (with mark knofler)` (sic). `brand` has been empty in every result seen.
  - **Search strategy:** query by title (`f=title`, small result set), then filter by artist on our side, normalizing "Bruce Springsteen" ↔ "springsteen, bruce". Fall back to an artist search if the title search misses (title spelled differently).
  - **Links:** the new search app (`https://babyketten.com/or/search`, a Preact app) reads `q`, `f`, `l` from the URL, so `https://babyketten.com/or/search?q=<title>&f=title&l=public` opens a pre-filled search. That's the best link for the newer site. There is no per-song page on it.
  - **Old site** `book.babyketten.com` still works: `POST bkksearch.php` with form fields `search=search&type=<artist|title>&keywords=<text>[&db=private]` returns a JSON array of the same rows. It has a per-song page: `https://book.babyketten.com/info.html?artist=<artist>&title=<title>` (values in BKK's lowercase format). Prefer the `/v1` API; keep the old site as a fallback.
  - The `/or/` path suggests per-location songbooks (Oregon). If BKK opens other locations, the `l` values or path may change.

- **Voicebox + Punchbowl share one songbook platform (2026-12-09):**
  - Same API paths, same JSON shape, same song IDs, and both sites serve the identical app bundle (`/new/assets/index-BVpUMcxz.js`). Song 2012 is Springsteen's "Dancing In The Dark" on both.
  - Venues differ only by **host** and **organization id**:
    - Voicebox: host `vbsongs.com` (also `old.vbsongs.com`), org `d00d11e681934f4688fdce9cebd5afce`.
    - Punchbowl: host `pbs-karaoke.com`, org `9cc5d9e233cf44a09e1075432dfc54f6`.
  - Any host answers for any org: the **org decides the catalog**, not the host. Use each venue's own host anyway, so links match its site.
  - **Catalogs differ per org.** Punchbowl's is smaller: query `love` → Punchbowl 2,229, Voicebox 2,432; `the` → 9,843 vs 9,944. So a song can be at one and not the other; always query with the right org.
  - **A wrong org fails silently.** A made-up org id (all zeros) returns a near-full catalog (`love` → 2,433), not an error. An org typo would quietly report songs the venue doesn't have. Keep org ids in config with a test that pins a known difference.
  - Unknown: whether Punchbowl's org is chain-wide or Portland-only. The search page gave no location choice.
  - Punchbowl links: `https://pbs-karaoke.com/song/<id>` and `https://pbs-karaoke.com/search?q=<text>` (same app routes as Voicebox; not yet verified in a browser).
  - Details of the API, from the Voicebox investigation, follow.

- **Voicebox (investigated 2026-12-09):**
  - **API:** `GET https://vbsongs.com/api/v1/songs/search?organization=d00d11e681934f4688fdce9cebd5afce&query=<text>&per_page=100&page=<n>` returns JSON `{ query, page, per_page, total_pages, total_entries, songs: [{ id, title, artist, language, added_on, *_photo_url, streaming? }] }`. `old.vbsongs.com` serves the same API (Voicebox's site still embeds the old host).
  - `organization` is **required** (no results without it); it identifies Voicebox. vbsongs.com is a vendor platform, so other venues may use it with a different org id.
  - `session` is **not required**. The site sends a random UUID; leave it off.
  - **Query matches across artist and title together:** `springsteen dancing` returns exactly the Springsteen "Dancing In The Dark". So search `"<artist> <title>"` first, and fall back to title alone.
  - **Data format:** title in normal case; artist is "Last, First" (`Springsteen, Bruce`), like BKK.
  - `streaming: true` appears on some songs (33 of 100 for "james") and is absent on others. Meaning unknown: maybe a newer streamed track vs a local file. Record it with the hit; don't treat it as availability.
  - `search_autocomplete?organization=…&query=…` returns artist suggestions with popularity counts. Not needed for us.
  - **Links:** the songbook app (React, `vbsongs.com/new/…`) has routes `/song/:id` and `/search?q=<text>`, so `https://vbsongs.com/song/<id>` is the per-song link and `https://vbsongs.com/search?q=<text>` a search link. **Not yet verified in a browser:** the app may need the Voicebox org context (embed parameter or cookie) for these links to show Voicebox's catalog.
  - Public page: `https://voiceboxkaraoke.com/songs-playlists/` embeds `https://old.vbsongs.com/new_songs?embed=website&css=…` in an iframe.

- **KaraFun (investigated 2026-12-09):**
  - **Search:** `GET https://www.karafun.com/search/?query=<text>` returns full server-rendered HTML (~115 KB). No JSON API found; none needed. Parse the HTML with plain HTTP + an HTML parser (e.g. cheerio). No browser.
  - **Result rows:** each song is a `div.song` block containing two links: the song (`https://www.karafun.com/karaoke/<artist-slug>/<song-slug>/`, text = title) and the artist (`.../karaoke/<artist-slug>/`, text = artist name). The "Karaoke" section listed ~40 rows for "dancing in the dark". No pagination seen; the page also has filter buttons (`filter=battle|suggestions|artists`) we don't need.
  - **"Not yet available" (found 2026-12-09, example: Covenant, "Call the Ships to Port"):** KaraFun lists songs it doesn't have yet under a "Suggestion" heading, as `div.song.song--suggest` rows. They have **no song link**, only a vote button (`a.suggest-vote`, `id` = a numeric suggestion id, `href="/my/login.html"`). Title is in `p.text4`, artist in the first `span.text5`, then a span with "Not yet available". The parser turns them into hits with `unavailable: true` and no URL; the service status is then `unavailable` (unless a singable version also matches), and the saved link is the KaraFun search.
  - **Combined query works:** `springsteen dancing in the dark` puts the right song first, but also returns loosely related songs. Always filter by artist and title on our side.
  - **Links:** the song URL itself is the per-song page and the link to use: `https://www.karafun.com/karaoke/bruce-springsteen/dancing-in-the-dark/`. The song page embeds a numeric id (11297 for that song) and has `og:title` "Karaoke Dancing in the Dark - Video with Lyrics - Bruce Springsteen".
  - **Versions:** one artist can have several versions (`dancing-in-the-dark/` and `dancing-in-the-dark-live-barcelona/`). Fits the preferred-version model.
  - **Artist label quirks:** artist link text can carry extras: `Rihanna (Home)`, `Jessy & Micky Modelle` under slug `jessy`. Match on the normalized label and slug, not exact text. Watch character encoding (non-ASCII names like `Jørgen Dahl Moe`); decode the page as UTF-8.
  - **robots.txt:** blocks a list of named AI crawlers (ClaudeBot, GPTBot, …) from the whole site. For other agents, `/search/` and `/karaoke/` are allowed; `Content-Signal: search=yes, ai-input=yes, ai-train=no`. The app should send its own User-Agent (not an AI crawler's) and rate-limit. Cache song lookups.

- **Capitol (investigated 2026-12-09, blocked):**
  - Page `https://www.capitolpdx.com/karaoke/` loads a songbook app from the **Karanook** platform: `https://cdn.karanook.com/apps/karaoke/client/capitol/index.220108.2.js` (version in filename changes).
  - **API (from the app's code; not yet reached):** `GET <API_URL>/search?key=<text>&wildcard=true&limit=50&search_by=&api_key=cap220108&loc_id=capitol&uid=`. `api_key` and `loc_id` are public values baked into the app. `search_by` likely picks a field (empty = all). Other endpoints seen in the app: `/search/topsongs`, `/search/randomsong`, `/checkin`, `/joinsession` (queueing; not needed).
  - **`API_URL`:** the current script uses `https://karaoke.capitolpdx.com/kara/api`; an older build (`index.220108.1.js`) defaulted to `https://karaoke.cap-songs.com/kara/api`. The page can also override it at startup.
  - **Blocker:** on 2026-12-09, `karaoke.capitolpdx.com` had **no DNS records** (no A, AAAA or CNAME, only the zone's SOA) on the local resolver, 8.8.8.8, 1.1.1.1 and 9.9.9.9. `karaoke.cap-songs.com` doesn't exist. `www.capitolpdx.com` resolves fine. So the songbook backend is down or has moved. The user confirmed the songbook loads no songs in their browser either (2026-12-09): it's broken on Capitol's side, not ours. Recheck later; if the API comes back (at this host or a new one, visible in the app's script), the details above should still apply.
  - Karanook is a platform: other venues may use it with their own `api_key`/`loc_id`. One adapter, configured per venue, like the Voicebox/Punchbowl platform.

- **YouTube (decided 2026-12-09; tested live 2026-12-09):**
  - **Call:** `GET https://www.googleapis.com/youtube/v3/search?part=snippet&type=video&q=<artist> <title> karaoke&maxResults=25&key=<API_KEY>`. Returns `items[].id.videoId` and `items[].snippet.{ title, channelTitle, publishedAt, thumbnails }`. `maxResults` goes up to 50.
  - **Link:** `https://www.youtube.com/watch?v=<videoId>`. Don't fetch the video page.
  - **Quota:** default 10,000 units/day per Google Cloud project; `search.list` costs 100 units → ~100 searches/day. Cache results per song. A hosted version would share one quota across all users, so the cache matters more there.
  - **No canonical catalog:** every result is at best `maybe` until the user accepts it. Rank by title containing artist + title + "karaoke"/"instrumental"/"lyrics"; channel names of known karaoke producers could boost confidence (collect them as we go). This is where preferred version + fallbacks matters most.
  - **API key:** read from an environment variable (e.g. `YOUTUBE_API_KEY`, via a git-ignored `.env`). Never commit it. With no key, the YouTube adapter returns `error` with a clear note; the other services still work.
  - Optional later: `videos.list` (1 unit) for duration or embeddability. Not needed now.
  - **Live test (2026-12-09)**, Jolene / Dancing in the Dark / Don't Stop Me Now, `maxResults=15`: the adapter worked unchanged. 13-14 of 15 hits kept, all genuine karaoke versions of the right song; nothing wrong slipped through. Every kept hit scored the maximum (8), so the sort is a tie and YouTube's relevance order decides. That order put the plain version from a big karaoke channel first each time (Sing King, then KaraFun, then Zoom Karaoke).
  - **Variants are common:** acoustic, piano, lower-key, duet and "with backing vocals" versions sit alongside the standard one. They're useful fallbacks. If a variant ever outranks the standard version, add a small penalty for words like acoustic/piano/lower key/duet rather than dropping them.
  - **Limits and cost (from Google's docs as of 2026-12; recheck if it matters):** running out of quota gets a `403 quotaExceeded` until the daily reset (midnight Pacific), not a bill. The YouTube Data API has no paid tier; more quota means applying to Google for an extension (with a compliance audit). With no billing account linked to the project (check: console → Billing), nothing in it can charge. The key is restricted to the YouTube Data API, so a leaked key could burn quota but not reach paid APIs. Don't split work across several projects or keys to get more quota: YouTube's developer policies forbid it.
  - **Caching rule (Developer Policies III.E.4.d, read 2026-12-09):** data from API-key searches ("Non-Authorized Data") may be stored "not longer than 30 calendar days", then deleted or refreshed. There's no exception for video ids, URLs or user-accepted matches: a stored `watch?v=<id>` link counts. What isn't YouTube data: the user's own decisions (song X, YouTube = yes/no, which hit is preferred) and the search link we build ourselves (`youtube.com/results?search_query=...`).
  - **Chosen (see Decisions):** store no YouTube API data at all, only the verdict and our search link. Rejected alternative: store ids/titles and refresh them every 30 days with `videos.list?id=<up to 50 ids>` (1 unit per call); cheap, but the user doesn't want a refresh job.
  - **Usage counter (2026-12-09):** `core/http.ts` counts every request per API and per Pacific day in `out/usage.json` (git-ignored; our own counts, not YouTube data). The GUI nav shows YouTube searches out of 100 (10,000 units ÷ 100 per search; yellow from 60, red from 85), and MusicBrainz requests (plus how many were rate-limited); `GET /api/usage`; the CLI prints it after each check. Counts only this app's calls: Google Cloud console is the source of truth.
  - **Our own throttling:** one search per song, no automatic retries on `403`. Since nothing is stored, a YouTube "cache" can only live for one session (a run of the app). Phase 2 lists: once the quota is used up, YouTube shows `error` for the rest of the list (user, 2026-12-10: pasting a list runs that risk). No looping: one call per song, no retries on `403`.
  - Known karaoke channels seen so far: Sing King, KaraFun Karaoke, Zoom Karaoke Official, Stingray Karaoke, KaraokeOnVEVO, PARTY TYME KARAOKE CHANNEL, Sing2Piano / Sing2Guitar / Sing2Karaoke, Chris Jackson Music, Vocal Star Karaoke, Nomad Karaoke, Karaoke All Stars.

- **Spike: MusicBrainz → Voicebox → CSV (2026-12-09; since replaced by `src/`, see git history for `spike/voicebox-spike.ts`):**
  - Ran as plain TypeScript on Node 25 with no build step. That holds for `src/` too: Node strips types, `tsc` only type-checks (`npm run typecheck`).
  - **MusicBrainz free text (`dismax=true`) is poor:** for "dancing in the dark springsteen" the top hits were covers titled "Dancing in the Dark (Springsteen)". Use **structured fields** instead: `recording:"<title>" AND artist:"<artist>"`. So the GUI should ask for title and artist separately, or split the input before querying.
  - **One song = many recordings.** Springsteen's song comes back as hundreds of recordings (mostly live). Group by core title + primary artist (first `artist-credit` name, so "Bruce Springsteen & The E Street Band" merges with "Bruce Springsteen") and rank groups by recording count. That gives a clean pick list: title-only "dancing in the dark" → Springsteen, 4Tune 500, Sinatra, Garner, Bennett…
  - **One-line search (2026-12-09):** every word must be in the recording title or the artist: `(recording:w OR artist:w) AND …`, any order. Then rank groups: tier 0 = the title's words are all in the line and the rest are the artist's; tier 1 = the title is the whole line; tier 2 = title fits but the other words aren't the artist (covers titled "Jolene (Dolly Parton)"); tier 3 = the rest. Within a tier, most recordings first. Joining words (by, and, &, -) aren't required in the query but count for ranking ("Stand by Me"); "the" is ignored when matching the artist. MusicBrainz stores "don't": a strict search for "dont" finds nothing, so on zero results it retries with fuzzy words (`w~1`, 4+ letters only; fuzzy on short words lets "me" match "be"). Tested live with Dancing in the Dark / Jolene / Valerie / Mr. Brightside / Hey Ya / Call the Ships to Port / Don't Stop Me Now / Total Eclipse / The Boxer / Stand by Me: the right song first every time an artist was given. **Known weak spot:** a bare title with many recordings ("jolene", ~1,000) only gets MusicBrainz's top 100 in relevance order, so the famous version may not be first; adding the artist fixes it (same as the old title box).
  - The spike's `mbid` is the group's earliest recording, which can be an odd one (e.g. the 1984 _extended remix_). For a real canonical id, look at MusicBrainz **works** or **release groups** later.
  - **MusicBrainz rate limit:** back-to-back runs got `503`. Retry with backoff (honor `Retry-After`) and keep ≥1 s between requests.
  - **MusicBrainz access (2026-12-09):** no API key or account needed to search or read; auth is only for editing/submitting. No daily quota, just ~1 request/s per IP. They ask for a User-Agent of the form `AppName/version ( contact-url-or-email )`; ours names the GitHub repo (see _Decisions_). The usage counter shows how many MusicBrainz requests were rate-limited.
  - **Voicebox:** combined `"<artist> <title>"` query → exact hit (Springsteen → song 2012). When the combined query finds nothing (Sinatra), fall back to title only and let scoring show there's no artist match. Voicebox has no Sinatra or Esquivel version; the spike correctly reported `no`.
  - **Windows + Node quirk:** calling `process.exit()` while readline still holds stdin crashes libuv (`Assertion failed: !(handle->flags & UV_HANDLE_CLOSING)`). Set `process.exitCode` and close readline instead.
  - **Piped input:** `readline/promises` `question()` drops lines that arrive before it's called. Read lines through the async iterator instead; then both a terminal and piped answers work.

- **CLI with all services, smoke test (2026-12-09):** `npm start -- --auto "<title>" "<artist>"` across Dancing in the Dark, Mr. Brightside, Don't Stop Believin', Hey Ya!, Single Ladies (Put a Ring on It), Livin' on a Prayer, Valerie, Total Eclipse of the Heart, Jolene: every reachable service matched every song (apostrophes, "The" bands, "Last, First" artists, accents, parenthetical titles all fine). Flexible Heart (Jaakko Eino Kalevi): `no` everywhere, correctly.
  - **Variants tie without a tiebreak.** Ignoring parentheticals makes "Valerie" and "Valerie (Live BBC Radio 1…)" equal, and the live one came first. Fixed: +1 score when the full title matches too.
  - **Songbook matters at Baby Ketten:** Amy Winehouse's Valerie exists only in the private rooms (3 variants: '68, acoustic, with Mark Ronson); the main room has none. The hit detail shows which songbook.
  - Voicebox and Punchbowl return the same song ids for shared songs (Valerie = 69803 on both), but Punchbowl's catalog is smaller, so results can differ.
  - `--env-file-if-exists=.env` makes Node print ".env not found. Continuing without it." when there's no .env. `.env.example` (committed) documents the keys; copy it to `.env` (git-ignored). An empty `YOUTUBE_API_KEY=` counts as unset.

- **Headless browsers on this machine (2026-12-09):** Any Playwright/Puppeteer use (adapters, tests, scripts, subagents) must use the one permanent profile `%USERPROFILE%\.cache\botb-chrome-profile` (Playwright `launchPersistentContext`, Puppeteer `userDataDir`). Never use a temporary or default profile. Launch one browser at a time and reuse it across all adapters and a whole batch; this means adapters share a single browser instance rather than each launching their own. New profiles trigger Windows sign-in checks, and 10 failures lock the account. Prefer plain HTTP/JSON over a browser whenever possible.
