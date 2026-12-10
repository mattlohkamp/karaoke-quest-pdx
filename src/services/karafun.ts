// KaraFun: server-rendered HTML search, parsed with cheerio. No browser needed.
// See PLAN.md Lessons → KaraFun.

import * as cheerio from "cheerio";
import { getText } from "../core/http.ts";
import { rate, searchTitle, otherArtists } from "../core/match.ts";
import { keepLikely, statusFromHits, type Checker, type Hit, type Song } from "../core/types.ts";

/** `url` is missing for a "Not yet available" song: KaraFun lists it as a suggestion with no song page. */
export type KfRow = { title: string; artist: string; url?: string; unavailable?: boolean };

const SONG_HREF = /\/karaoke\/[^/]+\/[^/]+\/?$/;
const ARTIST_HREF = /\/karaoke\/[^/]+\/?$/;

/**
 * Each `div.song` holds a song link (text = title) and an artist link (text = artist).
 * "Not yet available" songs are `div.song.song--suggest` rows with no song link: the title is in `.text4`,
 * the artist in the first `.text5` (see PLAN.md Lessons → KaraFun).
 */
export function parseSearch(html: string): KfRow[] {
  const $ = cheerio.load(html);
  const rows = new Map<string, KfRow>();
  $("div.song").each((_, el) => {
    if ($(el).hasClass("song--suggest")) {
      const title = $(el).find(".text4").first().text().trim();
      const artist = $(el).find(".text5").first().text().trim();
      const key = `suggest:${title}|${artist}`;
      if (title && !rows.has(key)) rows.set(key, { title, artist, unavailable: true });
      return;
    }
    let title = "",
      artist = "",
      url = "";
    $(el)
      .find("a[href*='/karaoke/']")
      .each((_i, a) => {
        const href = $(a).attr("href") ?? "";
        const text = $(a).text().trim();
        if (!text) return;
        if (!url && SONG_HREF.test(href)) {
          url = new URL(href, "https://www.karafun.com").href;
          title = text;
        } else if (!artist && ARTIST_HREF.test(href)) artist = text;
      });
    if (url && title && !rows.has(url)) rows.set(url, { title, artist, url });
  });
  return [...rows.values()];
}

export function toHits(song: Song, rows: KfRow[]): Hit[] {
  return rows.map((r) => ({
    ...r,
    ...rate(song, r.title, r.artist),
    ...(r.unavailable ? { detail: "Not yet available" } : {}),
  }));
}

const searchUrl = (q: string) => `https://www.karafun.com/search/?${new URLSearchParams({ query: q })}`;

export const karafun: Checker = {
  id: "karafun",
  name: "KaraFun",
  async check(song) {
    const title = searchTitle(song.title);
    let query = `${song.artist} ${title}`.trim();
    const rated = toHits(song, parseSearch(await getText(searchUrl(query), "KaraFun")));
    let hits = keepLikely(rated);
    if (hits.length === 0) {
      query = title;
      rated.push(...toHits(song, parseSearch(await getText(searchUrl(query), "KaraFun"))));
      hits = keepLikely(rated);
    }
    if (hits.length === 0) hits = otherArtists(song, rated);
    return { serviceId: this.id, status: statusFromHits(hits), hits, searchUrl: searchUrl(query) };
  },
};
