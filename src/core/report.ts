// What gets saved after the user signs off: one CSV row per song. Shared by the CLI and the GUI server.

import { appendFileSync, existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { parseCsv, parseCsvObjects } from "./csv.ts";
import { errorMessage } from "./errors.ts";
import { isDerived, type Checker, type Hit, type Result, type Service, type Song, type Status } from "./types.ts";

/** Where results, the store and usage counts live. KQ_OUT_DIR overrides it (tests against a throwaway folder). */
export const OUT_DIR = process.env.KQ_OUT_DIR || join(dirname(fileURLToPath(import.meta.url)), "..", "..", "out");

/** One service's outcome after the user signs off. */
export type Final = { status: Status; preferred?: Hit; alternates: Hit[]; searchUrl?: string; note?: string };

/** Run one checker; a thrown error becomes an `error` result. */
export async function runCheck(c: Checker, song: Song): Promise<Result> {
  try {
    return await c.check(song);
  } catch (e) {
    return { serviceId: c.id, status: "error", hits: [], note: errorMessage(e) };
  }
}

/** Derived services (Hallway PDX → KaraFun) copy their source's final. */
export function fillDerived(services: Service[], finals: Map<string, Final>): void {
  for (const s of services) {
    if (isDerived(s)) finals.set(s.id, { ...(finals.get(s.sameAs) ?? { status: "error", alternates: [] }) });
  }
}

export function buildRow(
  services: Service[],
  input: { title: string; artist: string },
  song: Song,
  finals: Map<string, Final>,
): Record<string, string> {
  const row: Record<string, string> = {
    checked_at: new Date().toISOString(),
    input_title: input.title,
    input_artist: input.artist,
    song_title: song.title,
    song_artist: song.artist,
    mbid: song.mbid ?? "",
  };
  for (const s of services) {
    const f = finals.get(s.id) ?? { status: "error" as const, alternates: [] };
    row[s.id] = f.status;
    if (!isDerived(s) && s.showOnly) {
      // Keep the verdict and our own search link, never the hits (PLAN Decisions: YouTube stores no API data).
      row[`${s.id}_url`] = f.searchUrl ?? "";
      row[`${s.id}_alts`] = "";
      continue;
    }
    // An unavailable song has no page of its own: link the service's search instead.
    row[`${s.id}_url`] = f.preferred?.url ?? (f.status === "unavailable" ? (f.searchUrl ?? "") : "");
    row[`${s.id}_alts`] = f.alternates
      .map((h) => h.url ?? "")
      .filter(Boolean)
      .join(" ");
  }
  return row;
}

function csvCell(v: string): string {
  return /[",\n\r]/.test(v) ? `"${v.replace(/"/g, '""')}"` : v;
}

/** Append a row to out/results.csv (or a new file if the columns changed). Returns the file written. */
export function writeCsv(row: Record<string, string>, outDir = OUT_DIR): string {
  mkdirSync(outDir, { recursive: true });
  const header = Object.keys(row).join(",");
  let file = join(outDir, "results.csv");
  if (existsSync(file) && readFileSync(file, "utf8").split(/\r?\n/, 1)[0] !== header) {
    // Columns changed since the file was started: don't mix layouts.
    file = join(outDir, `results-${new Date().toISOString().replace(/[:.]/g, "-")}.csv`);
  }
  if (!existsSync(file)) appendFileSync(file, header + "\n");
  appendFileSync(file, Object.values(row).map(csvCell).join(",") + "\n");
  return file;
}

/** Every saved row from out/results*.csv (files started when the columns changed included), oldest file first. */
export function readResults(outDir = OUT_DIR): Record<string, string>[] {
  if (!existsSync(outDir)) return [];
  return (
    readdirSync(outDir)
      .filter((f) => /^results.*\.csv$/.test(f))
      // results.csv is the original; results-<timestamp>.csv files were started later, in time order.
      .toSorted((x, y) => Number(x !== "results.csv") - Number(y !== "results.csv") || x.localeCompare(y))
      .flatMap((f) => parseCsvObjects(readFileSync(join(outDir, f), "utf8")).map((r) => ({ ...r, file: f })))
  );
}

/**
 * Put back rows deleteResults removed (undo): into the file they came from when it still has their columns, else
 * wherever writeCsv puts a new row. A row whose check is there again is skipped (undoing twice).
 */
export function restoreResults(rows: Record<string, string>[], outDir = OUT_DIR): number {
  const have = new Set(readResults(outDir).map((r) => `${r.file}|${r.checked_at}`));
  let n = 0;
  for (const { file = "", ...row } of rows) {
    if (have.has(`${file}|${row.checked_at}`)) continue;
    const path = join(outDir, file);
    const header = Object.keys(row).join(",");
    // Only a results file of ours, by its plain name: never build a path from anything else.
    if (
      /^results[\w.-]*\.csv$/.test(file) &&
      existsSync(path) &&
      readFileSync(path, "utf8").split(/\r?\n/, 1)[0] === header
    ) {
      appendFileSync(path, Object.values(row).map(csvCell).join(",") + "\n");
    } else writeCsv(row, outDir);
    have.add(`${file}|${row.checked_at}`);
    n++;
  }
  return n;
}

/** A saved check: the file it's in and its checked_at time (unique within a file). */
export type CheckRef = { file: string; checked_at: string };

/**
 * Remove saved checks from their CSV files, rewriting each file without those rows (header kept).
 * Only files readResults would read are touched. Returns the rows removed.
 */
export function deleteResults(refs: CheckRef[], outDir = OUT_DIR): Record<string, string>[] {
  if (!existsSync(outDir)) return [];
  const files = new Set(readdirSync(outDir).filter((f) => /^results.*\.csv$/.test(f)));
  const removed: Record<string, string>[] = [];
  for (const file of new Set(refs.map((r) => r.file))) {
    if (!files.has(file)) continue; // not one of ours: never build a path from it
    const times = new Set(refs.filter((r) => r.file === file).map((r) => r.checked_at));
    const path = join(outDir, file);
    const [header, ...rows] = parseCsv(readFileSync(path, "utf8"));
    if (!header) continue;
    const at = header.indexOf("checked_at");
    const keep = rows.filter((r) => {
      if (!times.has(r[at] ?? "")) return true;
      removed.push({ ...Object.fromEntries(header.map((h, i) => [h, r[i] ?? ""])), file });
      return false;
    });
    if (keep.length === rows.length) continue;
    writeFileSync(path, [header, ...keep].map((r) => r.map(csvCell).join(",") + "\n").join(""));
  }
  return removed;
}
