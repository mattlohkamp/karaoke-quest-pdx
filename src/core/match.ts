// Text normalization and matching of service entries against a song.

import type { Match, Song } from "./types.ts";

/** Lowercase, strip accents and punctuation, "&" → "and", drop a leading "the". */
export function norm(s: string): string {
  return s
    .normalize("NFKD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/&/g, " and ")
    .replace(/[’'`]/g, "")
    .replace(/[^a-z0-9]+/g, " ")
    .trim()
    .replace(/^the /, "");
}

/** Title without "(Remastered)", "[Live]", "feat. X" and the like, normalized. */
export function coreTitle(s: string): string {
  return norm(s.replace(/\(.*?\)|\[.*?\]/g, " ").replace(/\s(feat|ft|featuring)\b.*$/i, " "));
}

/** Title for sending to a search box: no parentheticals, original wording. */
export function searchTitle(s: string): string {
  return s
    .replace(/\(.*?\)|\[.*?\]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

/** "Springsteen, Bruce" → "Bruce Springsteen"; "Beatles, The" → "The Beatles". Leaves multi-comma names alone. */
export function flipArtist(s: string): string {
  const m = s.trim().match(/^([^,]+),\s*([^,]+)$/);
  return m ? `${m[2].trim()} ${m[1].trim()}` : s.trim();
}

/** Artist without "(Home)", "feat. X" etc., flipped and normalized. */
export function coreArtist(s: string): string {
  return norm(flipArtist(s.replace(/\(.*?\)|\[.*?\]/g, " ").replace(/\s(feat|ft|featuring)\b.*$/i, " ")));
}

/** 2 = same artist, 1 = one name contains the other (e.g. "Bruce Springsteen & The E Street Band"), 0 = different. */
export function artistStrength(candidate: string, wanted: string): 0 | 1 | 2 {
  const c = coreArtist(candidate),
    w = coreArtist(wanted);
  if (!c || !w) return 0;
  if (c === w) return 2;
  const [short, long] = c.length < w.length ? [c, w] : [w, c];
  return ` ${long} `.includes(` ${short} `) ? 1 : 0;
}

/** Rate one service entry against the song. */
export function rate(song: Song, title: string, artist: string): { match: Match; score: number } {
  const t = coreTitle(title),
    w = coreTitle(song.title);
  const titleExact = t === w && t.length > 0;
  const titleLoose =
    !titleExact && Math.min(t.length, w.length) >= 3 && (` ${t} `.includes(` ${w} `) || ` ${w} `.includes(` ${t} `));
  const a = artistStrength(artist, song.artist);
  // +1 when the full title matches too, so "Valerie" outranks "Valerie (Live BBC Radio 1)".
  const fullTitle = norm(title) === norm(song.title) ? 1 : 0;
  const score = (titleExact ? 4 : titleLoose ? 2 : 0) + a + fullTitle;
  const match: Match = titleExact && a > 0 ? "yes" : titleLoose && a > 0 ? "maybe" : "no";
  return { match, score };
}

/** The longest word of the artist's name: a safe substring for artist-field searches. */
export function artistKeyword(artist: string): string {
  return (
    coreArtist(artist)
      .split(" ")
      .toSorted((a, b) => b.length - a.length)[0] ?? ""
  );
}
