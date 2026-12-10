// The vbsongs songbook platform, used by Voicebox and Punchbowl Social.
// One checker per venue, differing only by host and organization id.
// See PLAN.md Lessons → Voicebox + Punchbowl share one songbook platform.

import { getJson } from "../core/http.ts";
import { otherArtists, rate, searchTitle } from "../core/match.ts";
import { keepLikely, statusFromHits, type Checker, type Hit, type Song } from "../core/types.ts";

export type VbSong = { id: number; title: string; artist: string; streaming?: boolean };
export type VbConfig = { id: string; name: string; host: string; organization: string };

export function toHits(song: Song, rows: VbSong[], host: string): Hit[] {
  return rows.map((s) => ({
    title: s.title,
    artist: s.artist,
    url: `${host}/song/${s.id}`,
    detail: s.streaming ? "streaming" : undefined,
    ...rate(song, s.title, s.artist),
  }));
}

export function vbsongs(cfg: VbConfig): Checker {
  const search = async (query: string) => {
    const params = new URLSearchParams({ organization: cfg.organization, query, per_page: "50", page: "1" });
    const data = await getJson<{ songs: VbSong[] }>(`${cfg.host}/api/v1/songs/search.json?${params}`, cfg.name);
    return data.songs ?? [];
  };
  return {
    id: cfg.id,
    name: cfg.name,
    async check(song) {
      const title = searchTitle(song.title);
      // Combined artist + title is precise; fall back to title alone.
      let query = `${song.artist} ${title}`.trim();
      const rated = toHits(song, await search(query), cfg.host);
      let hits = keepLikely(rated);
      if (hits.length === 0) {
        query = title;
        rated.push(...toHits(song, await search(query), cfg.host));
        hits = keepLikely(rated);
      }
      if (hits.length === 0) hits = otherArtists(song, rated);
      return {
        serviceId: cfg.id,
        status: statusFromHits(hits),
        hits,
        searchUrl: `${cfg.host}/search?${new URLSearchParams({ q: query })}`,
      };
    },
  };
}

// Org ids are public values from each venue's site. A wrong id returns a different catalog
// without an error (see PLAN.md), so these are pinned by a test.
export const VOICEBOX: VbConfig = {
  id: "voicebox",
  name: "Voicebox",
  host: "https://vbsongs.com",
  organization: "d00d11e681934f4688fdce9cebd5afce",
};

export const PUNCHBOWL: VbConfig = {
  id: "punchbowl",
  name: "Punchbowl Social",
  host: "https://pbs-karaoke.com",
  organization: "9cc5d9e233cf44a09e1075432dfc54f6",
};

export const voicebox = vbsongs(VOICEBOX);
export const punchbowl = vbsongs(PUNCHBOWL);
