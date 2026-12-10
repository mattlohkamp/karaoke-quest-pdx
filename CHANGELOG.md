# Changelog

This project uses [semantic versioning](https://semver.org/). It's pre-1.0: a new feature or a change in behavior
bumps the minor version, a fix or polish to something that exists bumps the patch, and docs, formatting and tooling
bump nothing: a docs-only change keeps the version it lands on (semver's `+build` suffix, as in `0.32.1+1`, is
allowed but ignored when comparing versions, so it isn't used). The version is in `package.json`; the page carries it in `<meta name="version">` (not shown).

Versioning started at 0.32.1. The versions before it were derived afterwards from the commit history, as if each
commit had been released; only v0.32.1 is tagged.

## 0.32.1 — 2026-12-10

- Song list: fixed column widths, so filtering doesn't move the data (`ad91a43`).
- Versioning: this changelog, the version in `package.json` and in `<meta name="version">`.

## 2026-12-10

- 0.32.0 Song list: the status menus under the venue headings are gone (`462b637`).
- 0.31.0 Song list: "4 shown of 18 total", and Show all songs resets the view (`f41c7c5`).
- 0.30.0 Song list: a venue's heading shows only the songs it has, instead of sorting (`bb61a6b`).
- 0.29.0 Song list: the table's state lives in the address, for deep links (`2515e6b`).
- 0.28.0 KaraFun suggestions show as "requested" and don't count as having the song (`936e3d7`).
- 0.27.1 YouTube usage counts searches out of 100 a day; yellow at 60, red at 85 (`08321b4`).
- 0.27.0 Song list: delete or check again the selected songs; undo deletes (`3228832`).
- 0.26.0 Song list: select rows to add to a list; New list… in the Show menu (`4b6b8ca`).
- 0.25.0 Soundtrack songs: the album counts as the artist; other-artist fallback (`748e987`).
- 0.24.0 Paste a MusicBrainz link; show albums; hide the search while reviewing (`daee5cf`).
- 0.23.0 Song addresses: reopen a song's check without checking again (`884a9e6`).
- 0.22.0 The search is locked while reviewing a song or an import; Done unlocks it (`554304d`).
- 0.21.3 Footer sits at the bottom of short pages (`ef8faf0`).
- 0.21.2 Footer centered (`7ffee49`).
- 0.21.1 Footer: attributions only (`a1463aa`).
- 0.21.0 Credits footer; Lucide and Feather license notices (`42aca4f`).
- 0.20.2 No tagline under the title (`e60b9ff`).
- 0.20.1 The header keeps one width on every view (`32c48ed`).
- 0.20.0 Routes: /look-up-song and /song-list; / redirects (`762ff85`).
- 0.19.1 Import dialog: fewer notes (`215b9b8`).
- 0.19.0 Look up song tab; Import dialog with a verify step; Song list export (`a6dd3de`).
- 0.18.0 Paste a list: check and save many songs at once (`6aaad18`).

## 2026-12-09

- 0.17.1 Favorite and list buttons next to the song's title (`0f14ac3`).
- 0.17.0 Every check is saved automatically; songs nobody has are faded (`168a2aa`).
- 0.16.1 Song list: one toolbar row (`39d351d`).
- 0.16.0 The page reloads itself when the app's code changes (`2baf4dd`).
- 0.15.0 Song list refreshes itself on changes (`ee558c0`).
- 0.14.2 Song list: plainer count (`f655935`).
- 0.14.1 Add song: half-width search box with an inset ✕ (`e5454e7`).
- 0.14.0 After saving a song: favorite it or add it to lists right there (`ef02a51`).
- 0.13.1 Fix: searches restarted the GUI server mid-request (`bf5f0e8`).
- 0.13.0 Add song: one search box, title and artist in any order (`f53ab7e`).
- 0.12.2 Song list fits without sideways scrolling (`bb16e73`).
- 0.12.1 The GUI restarts itself when its code changes; the browser opens once (`8ffde7b`).
- 0.12.0 Favorites and named lists (`0e1f3af`).
- 0.11.0 Check a saved song again (`c89d448`).
- 0.10.1 Trash-can icon for delete (`e6f9716`).
- 0.10.0 Delete a saved check, or every check of a song (`3073fa9`).
- 0.9.2 Fixes found by the linter (`032e97e`).
- 0.9.1 Baby Ketten: private rooms only; the User-Agent names the repo (`7c9300b`).
- 0.9.0 Remember sign-offs: checking a song again fills in earlier choices (`918102d`).
- 0.8.0 start-gui.bat: double-click to start the app (`86cf6e0`).
- 0.7.1 Usage counter says "since <time>" on a partial first day (`8efc0cb`).
- 0.7.0 Count API requests per day; show YouTube and MusicBrainz usage (`b880ba0`).
- 0.6.1 Results filter: ✕ button and Esc to clear it (`d0c57a4`).
- 0.6.0 Results tab: saved checks as a sortable, filterable table (`2e4ee65`).
- 0.5.0 KaraFun "Not yet available": the unavailable status (`b7673ba`).
- 0.4.0 The GUI: local server and plain-JS page (`b9a4b84`).
- 0.3.0 YouTube: store only the verdict and a search link (`2de728d`).
- 0.2.1 YouTube checker fixes from testing it live (`077e4a7`).
- 0.2.0 Check every service from the command line (`30476bf`).
- 0.1.0 First runnable code: MusicBrainz → Voicebox → CSV spike (`0312c5c`).
