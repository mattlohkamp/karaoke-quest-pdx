// YouTube: Data API v3 search only. Needs YOUTUBE_API_KEY (e.g. in a git-ignored .env).
// Results are never better than "maybe": YouTube has no karaoke catalog. See PLAN.md Lessons → YouTube.
// Tested live 2026-12-09.

import { getJson } from "../core/http.ts";
import { coreArtist, coreTitle, norm, searchTitle } from "../core/match.ts";
import type { Checker, Hit, Song } from "../core/types.ts";

type Item = { id: { videoId: string }; snippet: { title: string; channelTitle: string } };

/** Snippet titles come HTML-escaped (e.g. &#39;). */
export function decodeEntities(s: string): string {
  return s
    .replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(Number(n)))
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&amp;/g, "&");
}

export function toHits(song: Song, items: Item[]): Hit[] {
  const t = coreTitle(song.title),
    a = coreArtist(song.artist);
  return items.map((it) => {
    const title = decodeEntities(it.snippet.title);
    const n = ` ${norm(title)} `;
    const hasTitle = t.length > 0 && n.includes(` ${t} `);
    const hasArtist = a.length > 0 && n.includes(` ${a} `);
    const karaoke = /\b(karaoke|instrumental|sing along)\b/i.test(title);
    const score = (hasTitle ? 4 : 0) + (hasArtist ? 2 : 0) + (karaoke ? 2 : 0);
    return {
      title,
      artist: decodeEntities(it.snippet.channelTitle),
      url: `https://www.youtube.com/watch?v=${it.id.videoId}`,
      match: hasTitle && karaoke ? ("maybe" as const) : ("no" as const),
      score,
    };
  });
}

export const youtube: Checker = {
  id: "youtube",
  name: "YouTube",
  showOnly: true,
  async check(song) {
    const q = `${song.artist} ${searchTitle(song.title)} karaoke`.trim();
    const searchUrl = `https://www.youtube.com/results?${new URLSearchParams({ search_query: q })}`;
    const key = process.env.YOUTUBE_API_KEY;
    if (!key) return { serviceId: this.id, status: "error", hits: [], searchUrl, note: "YOUTUBE_API_KEY not set" };
    const params = new URLSearchParams({ part: "snippet", type: "video", maxResults: "15", q, key });
    const data = await getJson<{ items: Item[] }>(`https://www.googleapis.com/youtube/v3/search?${params}`, "YouTube");
    const hits = toHits(song, data.items ?? [])
      .filter((h) => h.match !== "no")
      .toSorted((x, y) => y.score - x.score);
    return { serviceId: this.id, status: hits.length ? "maybe" : "no", hits, searchUrl };
  },
};
