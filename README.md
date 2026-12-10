# karaoke-quest-pdx

Unified karaoke search for songs to sing in Portland, OR.

## What

Search for a song, confirm which one you mean, and see whether you can sing it at each service, with a link where possible:

- Baby Ketten Klub (private rooms)
- Punchbowl Social
- Voicebox Lounge
- KaraFun
- Hallway PDX (runs KaraFun)
- YouTube

## Usage

Needs Node 23.6+. Run `npm install` once.

**In your browser:** double-click `start-gui.bat` (Windows), or run `npm run gui`. Either starts the app on http://localhost:5178/ and opens it (`npm run gui -- --no-open` to skip that; `PORT=<n>` for another port). It restarts itself when the code in `src/` changes, so a page refresh always shows the latest version. Then:

1. On **Add song**, type the title, and the artist if you know it, in one box, in any order: `jolene dolly parton`, `springsteen dancing in the dark`. A bare title works too, but with the artist the right song comes first.
2. Pick the right song from the MusicBrainz matches.
3. Results come in per service. Tick the versions that really are this song; ★ marks your preferred one. "None of these" marks a service `no`.
4. It's saved by itself once every service has answered, even when nobody has the song; changes you make afterwards update that save. Next to the song's title: ★ Favorite, and a button to add it to lists.

**A list of songs:** on Add song, "Paste a list instead". One song per line (list numbers and bullets are fine). Each line takes MusicBrainz's top match and is checked and saved like a single song, with the app's guesses. Name a list to put them all in it (optional). Songs already in your song list are skipped unless you untick that box. Lines MusicBrainz can't find are marked "not found" and not saved; "check on its own" opens a line in the normal search, to pick a different match. Each song checked is one YouTube search, so a long list can use up the day's ~100; YouTube then shows `error` for the rest.

**Song list** (the tab at the top, or http://localhost:5178/#list) shows every saved song as a table, with its latest check: click a column header to sort, type to filter, pick a status under a service to show only those.

- ☆ makes a song a favorite. Favorites sort to the top unless you untick "Favorites first".
- "Show" picks all songs, your favorites, or one of your lists. "New list" makes a list; pick a list to rename or delete it (its songs stay saved).
- Hover a row (or tab to it) for its buttons: add to lists, check again, delete (click twice; deletes every saved check of that song).
- It updates by itself when something is saved elsewhere (another tab, the command line).
- A song no venue has (and YouTube isn't a confirmed yes) is shown faded.

**On the command line:**

```
npm start                                   # asks for a song, then for each service's matches
npm start -- --auto "Jolene" "Dolly Parton"  # no questions: top song, likely matches
```

Either way, each song you save adds a row to `out/results.csv`: per service, a status (`yes` / `maybe` / `unavailable` / `no` / `error`; `unavailable` = the service lists the song but you can't sing it yet), the preferred link, and alternates. For YouTube it saves only the status and a YouTube search link, never video links (YouTube's API rules limit storing its data). YouTube needs `YOUTUBE_API_KEY`: copy `.env.example` to `.env` and fill it in.

Later: paste a list of songs and get a table, one row per song and one column per service.

## How it works

1. Look up the search in MusicBrainz to get a canonical song.
2. Check each service's songbook or catalog, scraping web pages where needed.
3. Show `yes` / `no` / `maybe` / `error` per service, with links, for you to confirm.

## License

See [LICENSE](LICENSE).
