// KaraFun: server-rendered HTML search, parsed with cheerio. No browser needed.
// See PLAN.md Lessons → KaraFun.

import * as cheerio from "cheerio";
import { getText } from "../core/http.ts";
import { rate, searchTitle } from "../core/match.ts";
import { keepLikely, statusFromHits, type Checker, type Hit, type Song } from "../core/types.ts";

export type KfRow = { title: string; artist: string; url: string };

const SONG_HREF = /\/karaoke\/[^/]+\/[^/]+\/?$/;
const ARTIST_HREF = /\/karaoke\/[^/]+\/?$/;

/** Each `div.song` holds a song link (text = title) and an artist link (text = artist). */
export function parseSearch(html: string): KfRow[] {
  const $ = cheerio.load(html);
  const rows = new Map<string, KfRow>();
  $("div.song").each((_, el) => {
    let title = "", artist = "", url = "";
    $(el).find("a[href*='/karaoke/']").each((_, a) => {
      const href = $(a).attr("href") ?? "";
      const text = $(a).text().trim();
      if (!text) return;
      if (!url && SONG_HREF.test(href)) { url = new URL(href, "https://www.karafun.com").href; title = text; }
      else if (!artist && ARTIST_HREF.test(href)) artist = text;
    });
    if (url && title && !rows.has(url)) rows.set(url, { title, artist, url });
  });
  return [...rows.values()];
}

export function toHits(song: Song, rows: KfRow[]): Hit[] {
  return rows.map((r) => ({ ...r, ...rate(song, r.title, r.artist) }));
}

const searchUrl = (q: string) => `https://www.karafun.com/search/?${new URLSearchParams({ query: q })}`;

export const karafun: Checker = {
  id: "karafun",
  name: "KaraFun",
  async check(song) {
    const title = searchTitle(song.title);
    let query = `${song.artist} ${title}`.trim();
    let hits = keepLikely(toHits(song, parseSearch(await getText(searchUrl(query), "KaraFun"))));
    if (hits.length === 0) {
      query = title;
      hits = keepLikely(toHits(song, parseSearch(await getText(searchUrl(query), "KaraFun"))));
    }
    return { serviceId: this.id, status: statusFromHits(hits), hits, searchUrl: searchUrl(query) };
  },
};
