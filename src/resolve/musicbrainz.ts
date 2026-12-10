// Resolve a song search to candidate songs via MusicBrainz recording search.
// Two ways in: title + artist (structured fields; the CLI), or one line of words in any order (the GUI).
// See PLAN.md Lessons: plain free text is poor; group recordings into songs.

import { getJson } from "../core/http.ts";
import { coreArtist, coreTitle, norm } from "../core/match.ts";
import type { Song } from "../core/types.ts";

type Recording = {
  id: string;
  title: string;
  disambiguation?: string;
  "first-release-date"?: string;
  "artist-credit"?: { name: string; joinphrase?: string }[];
  releases?: Release[];
};
type Release = {
  title: string;
  date?: string;
  status?: string;
  "release-group"?: { title?: string; "primary-type"?: string; "secondary-types"?: string[] };
};

/**
 * How good a release is as "the album it's from" (lower is better): official first; then albums and soundtracks,
 * EPs and singles, live albums, compilations; MusicBrainz lists a hit song on dozens of compilations.
 */
function releaseRank(r: Release): number {
  const g = r["release-group"] ?? {};
  const type = { Album: 0, EP: 1, Single: 2 }[g["primary-type"] ?? ""] ?? 3;
  const secondary = g["secondary-types"] ?? [];
  const extra = secondary.includes("Compilation")
    ? 20
    : secondary.includes("Live")
      ? 10
      : secondary.length && !secondary.includes("Soundtrack")
        ? 5
        : 0;
  return (r.status && r.status !== "Official" ? 100 : 0) + extra + type;
}
/** The best release of all these recordings' releases (then the earliest): its release group's title. */
export function bestAlbum(recordings: Recording[]): string | undefined {
  const all = recordings.flatMap((r) => r.releases ?? []);
  const best = all.toSorted(
    (a, b) => releaseRank(a) - releaseRank(b) || (a.date || "9999").localeCompare(b.date || "9999"),
  )[0];
  return best ? best["release-group"]?.title || best.title : undefined;
}

const quote = (s: string) => `"${s.replace(/(["\\])/g, "\\$1")}"`;

export function buildQuery(title: string, artist = ""): string {
  let q = `recording:${quote(title)}`;
  if (artist.trim()) q += ` AND artist:${quote(artist.trim())}`;
  return q;
}

/** Group recordings (live takes, remasters, compilations) into songs by core title + primary artist. */
export function groupRecordings(recordings: Recording[]): Song[] {
  const groups = new Map<string, Song>();
  const members = new Map<string, Recording[]>();
  for (const r of recordings) {
    const primary = r["artist-credit"]?.[0]?.name ?? "?";
    const key = `${coreTitle(r.title)}|${norm(primary)}`;
    const date = r["first-release-date"] || "9999";
    members.set(key, [...(members.get(key) ?? []), r]);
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
  for (const [key, g] of groups) g.album = bestAlbum(members.get(key) ?? []);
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

// ---------- one line: "jolene dolly parton", "springsteen dancing in the dark" ----------

/** Joining words people type between title and artist. Not required to match; they still count for ranking. */
const OPTIONAL = new Set(["by", "and", "&", "-", "–", "—"]);

/** The words to search for: lowercase, apostrophes kept ("don't"), other punctuation dropped. */
export function queryWords(line: string): string[] {
  return line
    .normalize("NFKC")
    .toLowerCase()
    .replace(/[’`]/g, "'")
    .split(/[^\p{L}\p{N}'&\-–—]+/u)
    .map((w) => w.replace(/^'+|'+$/g, ""))
    .filter((w) => w && !OPTIONAL.has(w));
}

/**
 * Every word must appear in the recording title or the artist, in any order. With `fuzzy`, words of 4+ letters
 * may be one letter off ("dont" finds "don't"): a second try when the strict search finds nothing.
 */
export function lineQuery(line: string, fuzzy = false): string {
  return queryWords(line)
    .map((w) => w.replace(/([+\-&|!(){}[\]^"~*?:\\/])/g, "\\$1"))
    .map((w) => (fuzzy && w.length >= 4 ? `${w}~1` : w))
    .map((w) => `(recording:${w} OR artist:${w})`)
    .join(" AND ");
}

const words = (s: string) => norm(s).split(" ").filter(Boolean);

/**
 * Rank songs for a one-line search. Best: the title's words are all in the line and the other words are the
 * artist's ("jolene dolly parton" → Jolene by Dolly Parton, not a cover titled "Jolene (Dolly Parton)").
 * Then songs whose title is the whole line, then the rest. Within a tier, more recordings first.
 */
/**
 * How well a song matches a line: 0 = every title word is in the line and every other word is the artist's;
 * 1 = the line is just the title; 2 = the title is there but other words aren't the artist's; 3 = title words missing.
 */
export function lineTier(line: string, s: Pick<Song, "title" | "artist">): number {
  const input = new Set(words(line.replace(/[&]/g, " and ")));
  const tw = words(coreTitle(s.title));
  if (!tw.length || !tw.every((w) => input.has(w))) return 3;
  const aw = words(coreArtist(s.artist));
  // "REM" for "R.E.M.", "acdc" for "AC/DC": the artist's name run together counts too.
  const artist = new Set([...aw, aw.join("")]);
  const rest = [...input].filter((w) => !tw.includes(w) && !OPTIONAL.has(w) && w !== "the");
  if (!rest.length) return 1;
  return rest.every((w) => artist.has(w)) ? 0 : 2;
}

export function rankForLine(line: string, songs: Song[]): Song[] {
  const tier = (s: Song) => lineTier(line, s);
  return songs
    .map((s, i) => ({ s, i, t: tier(s) }))
    .toSorted((a, b) => a.t - b.t || a.i - b.i)
    .map((x) => x.s);
}

/** One-line search: strict first, fuzzy only if that finds nothing. */
export async function resolveLine(line: string, max = 8): Promise<Song[]> {
  if (!queryWords(line).length) return [];
  for (const fuzzy of [false, true]) {
    const params = new URLSearchParams({ query: lineQuery(line, fuzzy), fmt: "json", limit: "100" });
    const data = await getJson<{ recordings: Recording[] }>(
      `https://musicbrainz.org/ws/2/recording?${params}`,
      "MusicBrainz",
    );
    if (data.recordings?.length) return rankForLine(line, groupRecordings(data.recordings)).slice(0, max);
  }
  return [];
}

// ---------- a pasted MusicBrainz link: https://musicbrainz.org/recording/<id> ----------

const UUID = "[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}";

/**
 * A pasted MusicBrainz link (or a bare id): "recording" with its id, "other" for a MusicBrainz link to something
 * else (a work, a release: no single performer to check), or undefined when it isn't a MusicBrainz link at all.
 */
export function musicBrainzLink(text: string): { kind: "recording"; id: string } | { kind: "other" } | undefined {
  const t = text.trim();
  const rec = new RegExp(`^(?:https?://)?(?:[a-z]+\\.)?musicbrainz\\.org/recording/(${UUID})(?:[/?#].*)?$`, "i").exec(
    t,
  );
  if (rec) return { kind: "recording", id: rec[1].toLowerCase() };
  if (new RegExp(`^${UUID}$`, "i").test(t)) return { kind: "recording", id: t.toLowerCase() };
  if (/^(?:https?:\/\/)?(?:[a-z]+\.)?musicbrainz\.org\//i.test(t)) return { kind: "other" };
  return undefined;
}

/** One recording by its MusicBrainz id, as a song (named like search results: title and first credited artist). */
export async function recordingById(id: string): Promise<Song | undefined> {
  try {
    const r = await getJson<Recording>(
      `https://musicbrainz.org/ws/2/recording/${encodeURIComponent(id)}?inc=artist-credits+releases+release-groups&fmt=json`,
      "MusicBrainz",
    );
    return groupRecordings([r])[0];
  } catch (e) {
    if (e instanceof Error && /HTTP 40[04]/.test(e.message)) return undefined; // no such recording
    throw e;
  }
}
