// Spike: one song → MusicBrainz → confirm → Voicebox → confirm → CSV row.
// Run: node spike/voicebox-spike.ts   (Node 23.6+ runs TypeScript directly)
// Throwaway code to prove the flow; see PLAN.md for the real design.

import { createInterface } from "node:readline";
import { appendFileSync, existsSync, mkdirSync } from "node:fs";
import { dirname, join, relative } from "node:path";
import { fileURLToPath } from "node:url";

const USER_AGENT = "karaoke-quest/0.1 (spike)";
const VOICEBOX = { host: "https://vbsongs.com", organization: "d00d11e681934f4688fdce9cebd5afce" };
// Always <project>/out, wherever the script is run from.
const OUT_DIR = join(dirname(fileURLToPath(import.meta.url)), "..", "out");
const OUT_FILE = join(OUT_DIR, "spike-results.csv");

// ---------- prompts (works for a terminal and for piped input) ----------
const rl = createInterface({ input: process.stdin });
const lines = rl[Symbol.asyncIterator]();
async function ask(prompt: string): Promise<string> {
  process.stdout.write(prompt);
  const { value, done } = await lines.next();
  if (done) throw new Error("input ended");
  if (!process.stdin.isTTY) process.stdout.write(value + "\n"); // echo piped answers
  return value.trim();
}

// ---------- normalization ----------
function norm(s: string): string {
  return s
    .normalize("NFKD").replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/&/g, " and ")
    .replace(/[’']/g, "")
    .replace(/[^a-z0-9]+/g, " ")
    .trim()
    .replace(/^the /, "");
}
// Title without "(Remastered)", "[Live]", "feat. X" etc.
function coreTitle(s: string): string {
  return norm(s.replace(/\(.*?\)|\[.*?\]/g, " ").replace(/\b(feat|ft|featuring)\b.*$/i, " "));
}
// "Springsteen, Bruce" → "Bruce Springsteen"; "Beatles, The" → "The Beatles"
function unflipArtist(s: string): string {
  const m = s.match(/^([^,]+),\s*([^,]+)$/);
  return m ? `${m[2]} ${m[1]}` : s;
}
function artistMatches(a: string, b: string): boolean {
  const x = norm(a), y = norm(b);
  return x === y || x.includes(y) || y.includes(x);
}

// ---------- MusicBrainz ----------
type Song = { title: string; artist: string; firstDate: string; recordings: number; mbid: string };

async function searchMusicBrainz(title: string, artist: string): Promise<Song[]> {
  const esc = (s: string) => s.replace(/(["\\])/g, "\\$1");
  let query = `recording:"${esc(title)}"`;
  if (artist) query += ` AND artist:"${esc(artist)}"`;
  const url = `https://musicbrainz.org/ws/2/recording?${new URLSearchParams({ query, fmt: "json", limit: "100" })}`;
  // MusicBrainz allows ~1 request/second and answers 503 when exceeded: back off and retry.
  let res: Response | undefined;
  for (let attempt = 1; attempt <= 4; attempt++) {
    res = await fetch(url, { headers: { "User-Agent": USER_AGENT, Accept: "application/json" } });
    if (res.status !== 503) break;
    const wait = Number(res.headers.get("retry-after")) * 1000 || attempt * 1500;
    console.log(`(MusicBrainz busy, retrying in ${Math.round(wait / 1000)}s)`);
    await new Promise((r) => setTimeout(r, wait));
  }
  if (!res!.ok) throw new Error(`MusicBrainz ${res!.status}`);
  const data = await res!.json() as { recordings: any[] };

  // Group recordings (live takes, remasters, compilations) into songs by title + primary artist.
  const groups = new Map<string, Song>();
  for (const r of data.recordings) {
    const primary = r["artist-credit"]?.[0]?.name ?? "?";
    const key = `${coreTitle(r.title)}|${norm(primary)}`;
    const date = r["first-release-date"] || "9999";
    const g = groups.get(key);
    if (!g) groups.set(key, { title: r.title, artist: primary, firstDate: date, recordings: 1, mbid: r.id });
    else {
      g.recordings++;
      if (date < g.firstDate) { g.firstDate = date; g.mbid = r.id; }
      if (!r.disambiguation && /\(|\[/.test(g.title) && !/\(|\[/.test(r.title)) g.title = r.title;
    }
  }
  return [...groups.values()].sort((a, b) => b.recordings - a.recordings || a.firstDate.localeCompare(b.firstDate));
}

// ---------- Voicebox ----------
type Hit = { id: number; title: string; artist: string; url: string; score: number };

async function searchVoicebox(song: Song): Promise<Hit[]> {
  const run = async (q: string) => {
    const params = new URLSearchParams({ organization: VOICEBOX.organization, query: q, per_page: "50", page: "1" });
    const res = await fetch(`${VOICEBOX.host}/api/v1/songs/search.json?${params}`, { headers: { "User-Agent": USER_AGENT } });
    if (!res.ok) throw new Error(`Voicebox ${res.status}`);
    return (await res.json() as { songs: any[] }).songs;
  };
  const title = song.title.replace(/\(.*?\)|\[.*?\]/g, "").trim();
  let songs = await run(`${song.artist} ${title}`);
  if (songs.length === 0) songs = await run(title);

  return songs.map((s) => {
    const titleExact = coreTitle(s.title) === coreTitle(song.title);
    const titleLoose = coreTitle(s.title).includes(coreTitle(song.title));
    const artistOk = artistMatches(unflipArtist(s.artist), song.artist);
    const score = (titleExact ? 2 : titleLoose ? 1 : 0) + (artistOk ? 2 : 0);
    return { id: s.id, title: s.title, artist: s.artist, url: `${VOICEBOX.host}/song/${s.id}`, score };
  }).sort((a, b) => b.score - a.score);
}

// ---------- CSV ----------
function csvCell(v: string | number): string {
  const s = String(v);
  return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}
function writeRow(row: Record<string, string | number>) {
  mkdirSync(OUT_DIR, { recursive: true });
  const header = !existsSync(OUT_FILE);
  const keys = Object.keys(row);
  if (header) appendFileSync(OUT_FILE, keys.join(",") + "\n");
  appendFileSync(OUT_FILE, keys.map((k) => csvCell(row[k])).join(",") + "\n");
}

// ---------- flow ----------
async function main() {
  let song: Song | undefined;
  let inputTitle = "", inputArtist = "";
  while (!song) {
    inputTitle = await ask("\nSong title: ");
    if (!inputTitle) continue;
    inputArtist = await ask("Artist (optional): ");
    const songs = (await searchMusicBrainz(inputTitle, inputArtist)).slice(0, 8);
    if (songs.length === 0) { console.log("No MusicBrainz matches. Try again."); continue; }
    console.log("\nMusicBrainz matches:");
    songs.forEach((s, i) => console.log(`  ${i + 1}) ${s.title} — ${s.artist} (${s.firstDate.slice(0, 4)}, ${s.recordings} recordings)`));
    const pick = await ask("Which song? [1-" + songs.length + ", Enter = 1, r = search again]: ");
    if (pick.toLowerCase() === "r") continue;
    song = songs[(Number(pick) || 1) - 1];
    if (!song) console.log("Not a valid choice.");
  }
  console.log(`\nChecking Voicebox for: ${song.title} — ${song.artist}`);

  const hits = (await searchVoicebox(song)).slice(0, 15);
  const suggested = hits.filter((h) => h.score >= 3);
  let accepted: Hit[] = [];
  if (hits.length === 0) {
    console.log("Voicebox: no results.");
  } else {
    console.log("\nVoicebox results (* = likely match):");
    hits.forEach((h, i) => console.log(`  ${i + 1}) ${h.score >= 3 ? "*" : " "} ${h.title} — ${h.artist}   ${h.url}`));
    const def = suggested.length ? suggested.map((h) => hits.indexOf(h) + 1).join(",") : "none";
    const ans = await ask(`Accept which? First = preferred. [e.g. 2,1 · Enter = ${def} · n = none]: `);
    if (ans === "") accepted = suggested;
    else if (ans.toLowerCase() !== "n") {
      accepted = ans.split(/[ ,]+/).map((n) => hits[Number(n) - 1]).filter((h): h is Hit => !!h);
    }
  }

  const [preferred, ...alternates] = accepted;
  writeRow({
    input_title: inputTitle,
    input_artist: inputArtist,
    song_title: song.title,
    song_artist: song.artist,
    mbid: song.mbid,
    service: "Voicebox",
    status: preferred ? "yes" : "no",
    preferred_title: preferred ? `${preferred.title} — ${preferred.artist}` : "",
    preferred_url: preferred?.url ?? "",
    alternate_urls: alternates.map((h) => h.url).join(" "),
    checked_at: new Date().toISOString(),
  });
  console.log(`\nVoicebox: ${preferred ? "yes" : "no"}${preferred ? " → " + preferred.url : ""}`);
  console.log(`Wrote a row to ${relative(process.cwd(), OUT_FILE) || OUT_FILE}`);
  rl.close();
}

// Set exitCode instead of calling process.exit(): exiting while stdin closes crashes libuv on Windows.
main().catch((e) => { console.error("Error:", e.message); process.exitCode = 1; rl.close(); });
