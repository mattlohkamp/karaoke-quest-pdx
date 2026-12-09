// Baby Ketten Klub: JSON API with two songbooks (public = main room, private = private rooms).
// See PLAN.md Lessons → Baby Ketten Klub.

import { getJson } from "../core/http.ts";
import { artistKeyword, norm, rate, searchTitle } from "../core/match.ts";
import { keepLikely, statusFromHits, type Checker, type Hit, type Song } from "../core/types.ts";

export type BkkRow = { artist: string; title: string; brand: string };
type Book = "public" | "private";
const BOOK_LABEL: Record<Book, string> = { public: "main room", private: "private rooms" };

async function search(q: string, f: "title" | "artist", l: Book): Promise<BkkRow[]> {
  const params = new URLSearchParams({ q, f, l, page_size: "100" });
  const data = await getJson<{ data: BkkRow[] }>(`https://babyketten.com/v1/search?${params}`, "Baby Ketten");
  return data.data ?? [];
}

/** Rate rows from both songbooks and merge entries that appear in both. */
export function toHits(song: Song, rows: { row: BkkRow; book: Book }[]): Hit[] {
  const merged = new Map<string, { row: BkkRow; books: Set<Book> }>();
  for (const { row, book } of rows) {
    const key = `${norm(row.artist)}|${norm(row.title)}`;
    const m = merged.get(key);
    if (m) m.books.add(book);
    else merged.set(key, { row, books: new Set([book]) });
  }
  return [...merged.values()].map(({ row, books }) => {
    const params = new URLSearchParams({ artist: row.artist, title: row.title });
    return {
      title: row.title,
      artist: row.artist,
      url: `https://book.babyketten.com/info.html?${params}`,
      detail: (["public", "private"] as Book[]).filter((b) => books.has(b)).map((b) => BOOK_LABEL[b]).join(" + "),
      ...rate(song, row.title, row.artist),
    };
  });
}

export const babyKetten: Checker = {
  id: "babyketten",
  name: "Baby Ketten",
  async check(song) {
    const title = searchTitle(song.title).toLowerCase();
    const rows: { row: BkkRow; book: Book }[] = [];
    for (const book of ["public", "private"] as Book[]) {
      for (const row of await search(title, "title", book)) rows.push({ row, book });
    }
    let hits = keepLikely(toHits(song, rows));
    // Title spelled differently? Search by artist and match titles on our side.
    if (hits.length === 0 && song.artist) {
      const key = artistKeyword(song.artist);
      if (key.length >= 3) {
        for (const book of ["public", "private"] as Book[]) {
          for (const row of await search(key, "artist", book)) rows.push({ row, book });
        }
        hits = keepLikely(toHits(song, rows));
      }
    }
    return {
      serviceId: this.id,
      status: statusFromHits(hits),
      hits,
      searchUrl: `https://babyketten.com/or/search?${new URLSearchParams({ q: title, f: "title", l: "public" })}`,
    };
  },
};
