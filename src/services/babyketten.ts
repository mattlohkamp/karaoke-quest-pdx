// Baby Ketten Klub: JSON API with two songbooks (public = main room, private = private rooms).
// We check the private rooms only: this app is about private-room karaoke for now (user, 2026-12-09).
// See PLAN.md Lessons → Baby Ketten Klub.

import { getJson } from "../core/http.ts";
import { artistKeyword, norm, otherArtists, rate, searchTitle } from "../core/match.ts";
import { keepLikely, statusFromHits, type Checker, type Hit, type Song } from "../core/types.ts";

export type BkkRow = { artist: string; title: string; brand: string };
/** The songbook we check: `private` = the private rooms (`public` would be the main room). */
const BOOK = "private";

async function search(q: string, f: "title" | "artist"): Promise<BkkRow[]> {
  const params = new URLSearchParams({ q, f, l: BOOK, page_size: "100" });
  const data = await getJson<{ data: BkkRow[] }>(`https://babyketten.com/v1/search?${params}`, "Baby Ketten");
  return data.data ?? [];
}

/** Rate rows, dropping duplicates (a title search and an artist search can return the same row). */
export function toHits(song: Song, rows: BkkRow[]): Hit[] {
  const unique = new Map<string, BkkRow>();
  for (const row of rows) unique.set(`${norm(row.artist)}|${norm(row.title)}`, row);
  return [...unique.values()].map((row) => ({
    title: row.title,
    artist: row.artist,
    url: `https://book.babyketten.com/info.html?${new URLSearchParams({ artist: row.artist, title: row.title })}`,
    ...rate(song, row.title, row.artist),
  }));
}

export const babyKetten: Checker = {
  id: "babyketten",
  name: "Baby Ketten",
  async check(song) {
    const title = searchTitle(song.title).toLowerCase();
    const rows = await search(title, "title");
    let hits = keepLikely(toHits(song, rows));
    // Title spelled differently? Search by artist and match titles on our side.
    if (hits.length === 0 && song.artist) {
      const key = artistKeyword(song.artist);
      if (key.length >= 3) rows.push(...(await search(key, "artist")));
      hits = keepLikely(toHits(song, rows));
    }
    if (hits.length === 0) hits = otherArtists(song, toHits(song, rows));
    return {
      serviceId: this.id,
      status: statusFromHits(hits),
      hits,
      searchUrl: `https://babyketten.com/or/search?${new URLSearchParams({ q: title, f: "title", l: BOOK })}`,
    };
  },
};
