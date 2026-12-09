// CLI front end: look up a song, confirm it, check every service, confirm matches, append a CSV row.
//   npm start                          interactive
//   npm start -- "title" "artist"      skip the first prompts
//   npm start -- --auto "title" "artist"   accept defaults (top song, starred matches): for smoke tests
// A temporary front end until the GUI; the logic lives in src/core, src/resolve, src/services.

import { createInterface } from "node:readline";
import { appendFileSync, existsSync, mkdirSync, readFileSync } from "node:fs";
import { dirname, join, relative } from "node:path";
import { fileURLToPath } from "node:url";
import { resolveSong } from "./resolve/musicbrainz.ts";
import { SERVICES } from "./services/index.ts";
import { isDerived, type Checker, type Hit, type Result, type Song, type Status } from "./core/types.ts";

const OUT_DIR = join(dirname(fileURLToPath(import.meta.url)), "..", "out");
const MAX_SHOWN = 10;

// ---------- args ----------
const args = process.argv.slice(2);
const auto = args.includes("--auto");
const positional = args.filter((a) => !a.startsWith("--"));

// ---------- prompts (terminal or piped input) ----------
const rl = createInterface({ input: process.stdin });
const lines = rl[Symbol.asyncIterator]();
async function ask(prompt: string): Promise<string> {
  process.stdout.write(prompt);
  const { value, done } = await lines.next();
  if (done) throw new Error("input ended");
  if (!process.stdin.isTTY) process.stdout.write(value + "\n");
  return value.trim();
}

// ---------- step 1: song ----------
async function pickSong(): Promise<{ song: Song; inputTitle: string; inputArtist: string }> {
  let [inputTitle = "", inputArtist = ""] = positional;
  for (;;) {
    if (!inputTitle) {
      if (auto) throw new Error("--auto needs a title argument");
      inputTitle = await ask("\nSong title: ");
      if (!inputTitle) continue;
      inputArtist = await ask("Artist (optional): ");
    }
    const songs = await resolveSong(inputTitle, inputArtist);
    if (songs.length === 0) {
      console.log(`No MusicBrainz matches for "${inputTitle}"${inputArtist ? ` by "${inputArtist}"` : ""}.`);
      if (auto) throw new Error("no MusicBrainz match");
      inputTitle = "";
      continue;
    }
    console.log("\nMusicBrainz matches:");
    songs.forEach((s, i) =>
      console.log(`  ${i + 1}) ${s.title} — ${s.artist} (${(s.firstDate ?? "").slice(0, 4)}, ${s.recordings} recordings)`),
    );
    const pick = auto ? "" : await ask(`Which song? [1-${songs.length}, Enter = 1, r = search again]: `);
    if (pick.toLowerCase() === "r") { inputTitle = ""; continue; }
    const song = songs[(Number(pick) || 1) - 1];
    if (song) return { song, inputTitle, inputArtist };
    console.log("Not a valid choice.");
  }
}

// ---------- step 2: check services ----------
async function checkAll(song: Song): Promise<Map<string, Result>> {
  const checkers = SERVICES.filter((s): s is Checker => !isDerived(s));
  console.log(`\nChecking ${checkers.length} services for: ${song.title} — ${song.artist}`);
  const results = await Promise.all(
    checkers.map(async (c) => {
      let r: Result;
      try {
        r = await c.check(song);
      } catch (e) {
        r = { serviceId: c.id, status: "error", hits: [], note: (e as Error).message };
      }
      console.log(`  ${c.name}: ${r.status}${r.hits.length ? ` (${r.hits.length} found)` : ""}${r.note ? ` — ${r.note}` : ""}`);
      return r;
    }),
  );
  return new Map(results.map((r) => [r.serviceId, r]));
}

// ---------- step 3: confirm matches ----------
type Final = { status: Status; preferred?: Hit; alternates: Hit[]; note?: string };

async function confirm(name: string, r: Result): Promise<Final> {
  if (r.status === "error") return { status: "error", alternates: [], note: r.note };
  if (r.hits.length === 0) return { status: "no", alternates: [] };
  const shown = r.hits.slice(0, MAX_SHOWN);
  const starred = shown.filter((h) => h.match === "yes");
  if (auto) {
    // Unconfirmed: starred hits count as yes; maybes stay maybe.
    if (starred.length) return { status: "yes", preferred: starred[0], alternates: starred.slice(1) };
    return { status: "maybe", preferred: shown[0], alternates: shown.slice(1) };
  }
  console.log(`\n${name} (* = likely match):`);
  shown.forEach((h, i) =>
    console.log(`  ${i + 1}) ${h.match === "yes" ? "*" : " "} ${h.title} — ${h.artist}${h.detail ? ` [${h.detail}]` : ""}   ${h.url ?? ""}`),
  );
  if (r.hits.length > shown.length) console.log(`  … ${r.hits.length - shown.length} more not shown`);
  const def = starred.length ? starred.map((h) => shown.indexOf(h) + 1).join(",") : "none";
  const ans = await ask(`Accept which? First = preferred. [e.g. 2,1 · Enter = ${def} · n = none]: `);
  let accepted: Hit[] = [];
  if (ans === "") accepted = starred;
  else if (ans.toLowerCase() !== "n") {
    accepted = [...new Set(ans.split(/[ ,]+/).map((n) => shown[Number(n) - 1]).filter((h): h is Hit => !!h))];
  }
  const [preferred, ...alternates] = accepted;
  return preferred ? { status: "yes", preferred, alternates } : { status: "no", alternates: [] };
}

// ---------- step 4: CSV ----------
function csvCell(v: string): string {
  return /[",\n\r]/.test(v) ? `"${v.replace(/"/g, '""')}"` : v;
}

function writeCsv(row: Record<string, string>): string {
  mkdirSync(OUT_DIR, { recursive: true });
  const header = Object.keys(row).join(",");
  let file = join(OUT_DIR, "results.csv");
  if (existsSync(file) && readFileSync(file, "utf8").split(/\r?\n/, 1)[0] !== header) {
    // Columns changed since the file was started: don't mix layouts.
    file = join(OUT_DIR, `results-${new Date().toISOString().replace(/[:.]/g, "-")}.csv`);
  }
  if (!existsSync(file)) appendFileSync(file, header + "\n");
  appendFileSync(file, Object.values(row).map(csvCell).join(",") + "\n");
  return file;
}

// ---------- main ----------
async function main() {
  const { song, inputTitle, inputArtist } = await pickSong();
  const results = await checkAll(song);

  const finals = new Map<string, Final>();
  for (const s of SERVICES) {
    if (isDerived(s)) continue;
    finals.set(s.id, await confirm(s.name, results.get(s.id)!));
  }
  for (const s of SERVICES) {
    if (isDerived(s)) finals.set(s.id, { ...(finals.get(s.sameAs) ?? { status: "error", alternates: [] }) });
  }

  console.log(`\n${song.title} — ${song.artist}`);
  const row: Record<string, string> = {
    checked_at: new Date().toISOString(),
    input_title: inputTitle,
    input_artist: inputArtist,
    song_title: song.title,
    song_artist: song.artist,
    mbid: song.mbid ?? "",
  };
  for (const s of SERVICES) {
    const f = finals.get(s.id)!;
    const via = isDerived(s) ? ` (via ${SERVICES.find((x) => x.id === s.sameAs)?.name})` : "";
    console.log(`  ${s.name.padEnd(17)} ${f.status.padEnd(6)} ${f.preferred?.url ?? f.note ?? ""}${via}`);
    row[s.id] = f.status;
    if ("showOnly" in s && s.showOnly) {
      // Keep the verdict and our own search link, never the video links (PLAN Decisions: YouTube stores no API data).
      row[`${s.id}_url`] = results.get(s.id)?.searchUrl ?? "";
      row[`${s.id}_alts`] = "";
      continue;
    }
    row[`${s.id}_url`] = f.preferred?.url ?? "";
    row[`${s.id}_alts`] = f.alternates.map((h) => h.url ?? "").filter(Boolean).join(" ");
  }
  const file = writeCsv(row);
  console.log(`\nWrote a row to ${relative(process.cwd(), file) || file}`);
}

// Set exitCode instead of process.exit(): exiting while stdin closes crashes libuv on Windows.
main()
  .catch((e) => { console.error("Error:", (e as Error).message); process.exitCode = 1; })
  .finally(() => rl.close());
