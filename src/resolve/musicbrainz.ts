// Resolve title + artist to candidate songs via MusicBrainz recording search.
// See PLAN.md Lessons: structured fields beat free text; group recordings into songs.

import { getJson } from "../core/http.ts";
import { coreTitle, norm } from "../core/match.ts";
import type { Song } from "../core/types.ts";

type Recording = {
  id: string;
  title: string;
  disambiguation?: string;
  "first-release-date"?: string;
  "artist-credit"?: { name: string; joinphrase?: string }[];
};

const quote = (s: string) => `"${s.replace(/(["\\])/g, "\\$1")}"`;

export function buildQuery(title: string, artist = ""): string {
  let q = `recording:${quote(title)}`;
  if (artist.trim()) q += ` AND artist:${quote(artist.trim())}`;
  return q;
}

/** Group recordings (live takes, remasters, compilations) into songs by core title + primary artist. */
export function groupRecordings(recordings: Recording[]): Song[] {
  const groups = new Map<string, Song>();
  for (const r of recordings) {
    const primary = r["artist-credit"]?.[0]?.name ?? "?";
    const key = `${coreTitle(r.title)}|${norm(primary)}`;
    const date = r["first-release-date"] || "9999";
    const g = groups.get(key);
    if (!g) {
      groups.set(key, { title: r.title, artist: primary, firstDate: date, recordings: 1, mbid: r.id });
      continue;
    }
    g.recordings = (g.recordings ?? 0) + 1;
    if (date < (g.firstDate ?? "9999")) {
      g.firstDate = date;
      g.mbid = r.id;
    }
    // Prefer a plain title over one with "(…)" decorations.
    if (!r.disambiguation && /[([]/.test(g.title) && !/[([]/.test(r.title)) g.title = r.title;
  }
  return [...groups.values()].toSorted(
    (a, b) => (b.recordings ?? 0) - (a.recordings ?? 0) || (a.firstDate ?? "").localeCompare(b.firstDate ?? ""),
  );
}

export async function resolveSong(title: string, artist = "", max = 8): Promise<Song[]> {
  const params = new URLSearchParams({ query: buildQuery(title, artist), fmt: "json", limit: "100" });
  const data = await getJson<{ recordings: Recording[] }>(
    `https://musicbrainz.org/ws/2/recording?${params}`,
    "MusicBrainz",
  );
  return groupRecordings(data.recordings ?? []).slice(0, max);
}
