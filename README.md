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

**In your browser:** double-click `start-gui.bat` (Windows), or run `npm run gui`. Either starts the app on http://localhost:5178/look-up-song and opens it (`npm run gui -- --no-open` to skip that; `PORT=<n>` for another port). It restarts itself when the code in `src/` changes, so a page refresh always shows the latest version. Then:

1. On **Look up song**, type the title, and the artist if you know it, in one box, in any order: `jolene dolly parton`, `springsteen dancing in the dark`. A bare title works too, but with the artist the right song comes first.
2. Pick the right song from the MusicBrainz matches (each shows the album it's from). Not there? Paste the song's MusicBrainz recording link (`https://musicbrainz.org/recording/…`) in the box below them, or in the search box.
3. Results come in per service. Tick the versions that really are this song; ★ marks your preferred one. "None of these" marks a service `no`.
4. It's saved by itself once every service has answered, even when nobody has the song; changes you make afterwards update that save. Next to the song's title: ★ Favorite, and a button to add it to lists.

**Coming back to a song:** every song has its own address, like http://localhost:5178/look-up-song/billy-joel/you-may-be-right. It reopens the song's last check (every match at every venue, and your ticks) without checking again; click a song's title in the Song list to get there. YouTube's videos aren't kept (its API rules), so its card shows the saved verdict and a "Check YouTube again" button. A search has an address too: `/look-up-song?search=you+may+be+right`.

**A list of songs:** on Look up song, **Import…**. Paste songs (one per line; list numbers and bullets are fine) or choose a file: plain text, or CSV / Markdown with Song and Artist columns (the Song list's exports load back in). **Find songs** looks each line up on MusicBrainz, then you verify: pick another match from each line's list, edit a line to search again, or leave it out. Unsure matches say "check this". Songs already in your song list aren't looked up again unless you tick them. Name a list to put them all in it (optional). **Look up N songs** then checks and saves them one at a time, with the app's guesses, and shows the progress on the page. Each song looked up is one YouTube search, so a long list can use up the day's ~100; YouTube then shows `error` for the rest.

**Export:** on the Song list, Export CSV or Markdown downloads the songs shown (current Show, filter and sort): song, artist, favorite, lists, a status per venue (CSV adds each venue's link; in Markdown the status is the link), and the date checked.

**Song list** (the tab at the top, or http://localhost:5178/song-list) shows every saved song as a table, with its latest check: click Song, Artist or Checked to sort; click a venue's name to show only the songs it has (yes), again to show all; type to filter; pick a status under a venue to show only those. The count reads "4 shown of 18 total" when anything is filtered; "Show all songs" next to it puts every control back to the default view.

- ☆ makes a song a favorite. Favorites sort to the top unless you untick "Favorites first".
- "Show" picks all songs (the default) or one of your lists; favorites sort first. "New list…" at the bottom of that menu turns it into a name box (Enter makes the list, ✕ or Esc goes back). Pick a list to rename or delete it (its songs stay saved).
- Tick songs' boxes (shift-click for a range, the header box for every song shown) to act on several at once: "Add to list…" (an existing list or a new one), "Remove from" the list you're viewing, "Check again" (looks them all up again, on the Look up song tab, one YouTube search each), or "Delete…" (asks first).
- The page address holds the table's state, so you can bookmark or share a view: `/song-list?list=<id>&q=<filter>&sort=<column>` (`song_title`, `song_artist` or `checked_at`; `-` in front for descending, e.g. `sort=-checked_at`), a status per venue column (`karafun=yes`, `youtube=requested`) and `favs=off`. Defaults are left out.
- After a delete, "Undo" next to the song count puts the songs back (saved checks, sign-offs, favorites and places in lists), one delete at a time, until you close the tab.
- Hover a row (or tab to it) for its buttons: add to lists, check again, delete (click twice; deletes every saved check of that song).
- It updates by itself when something is saved elsewhere (another tab, the command line).
- A song no venue has (and YouTube isn't a confirmed yes) is shown faded.

**On the command line:**

```
npm start                                   # asks for a song, then for each service's matches
npm start -- --auto "Jolene" "Dolly Parton"  # no questions: top song, likely matches
```

Either way, each song you save adds a row to `out/results.csv`: per service, a status (`yes` / `maybe` / `unavailable` / `no` / `error`; `unavailable` = the service lists the song but you can't sing it yet, shown as "requested"; it doesn't count as having the song, so a song only requested is faded in the Song list), the preferred link, and alternates. For YouTube it saves only the status and a YouTube search link, never video links (YouTube's API rules limit storing its data). YouTube needs `YOUTUBE_API_KEY`: copy `.env.example` to `.env` and fill it in.

Later: paste a list of songs and get a table, one row per song and one column per service.

## How it works

1. Look up the search in MusicBrainz to get a canonical song.
2. Check each service's songbook or catalog, scraping web pages where needed.
3. Show `yes` / `no` / `maybe` / `error` per service, with links, for you to confirm.

## License

See [LICENSE](LICENSE). Icons are from [Lucide](https://lucide.dev/) (ISC; the trash icon from Feather, MIT): both notices are in `web/icons.js`. Song data comes from [MusicBrainz](https://musicbrainz.org/) (CC0). The app uses YouTube API Services; the page's footer links YouTube's Terms of Service and Google's Privacy Policy, as YouTube's developer policies ask.
