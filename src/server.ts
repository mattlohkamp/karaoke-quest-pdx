// GUI back end: a local web server (localhost only) for the page in web/.
//   npm run gui                 start it and open the page in your default browser
//   npm run gui -- --no-open    start it without opening a browser
// npm run gui watches src/ and restarts the server when a file changes; the browser opens only on the first start.
// Pages: /look-up-song and /song-list (the same page, one view each); / redirects to /look-up-song.
// API:
//   GET  /api/services                         service list, in column order
//   GET  /api/songs?q=                         MusicBrainz candidates for one line of title and artist words, any order
//                                              (key: its song key; sure: title and artist both match the line;
//                                              inList: it has a saved check;
//                                              checkedAt: when the user last saved it, if the store knows)
//   GET  /api/check?song=<json>                Server-Sent Events: one "result" per service as it finishes, then "done".
//                                              Results carry the user's earlier decisions (core/store.ts applyMemory).
//   POST /api/save  { input, song, finals, signOffs, replace? }
//                                              append the CSV row (replacing the check `replace`
//                                              names, if given) and remember the sign-off;
//                                              returns { file, check, row, key, lists }
//   GET  /api/results                          every saved row (all out/results*.csv files), each with its song_key
//   GET  /api/build                            { build }: changes when the server restarts or a page file changes
//                                              (the page reloads itself; see web/app.js)
//   GET  /api/version                          { version }: changes whenever saved results, favorites or lists change
//   GET  /api/lists                            { favorites: [songKey], playlists: [{ id, name, songs: [songKey] }] }
//   POST /api/favorite { key, on }             star or unstar a song; these POSTs all return the lists
//   POST /api/playlists { name }               new playlist
//   POST /api/playlists/rename { id, name }
//   POST /api/playlists/delete { id }
//   POST /api/playlists/songs { id, key, on }  add or remove a song
//   POST /api/results/delete { checks: [{ file, checked_at }] }
//                                              remove those rows; a song with no checks left is forgotten too
//   GET  /api/usage                            today's request counts per API (YouTube quota day: midnight Pacific)

import "./core/env.ts"; // first: .env before anything reads process.env
import { createServer, type IncomingMessage, type ServerResponse } from "node:http";
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { basename, dirname, join, relative } from "node:path";
import { fileURLToPath } from "node:url";
import { spawn } from "node:child_process";
import { lineTier, resolveLine } from "./resolve/musicbrainz.ts";
import { SERVICES } from "./services/index.ts";
import {
  buildRow,
  deleteResults,
  fillDerived,
  OUT_DIR,
  readResults,
  runCheck,
  writeCsv,
  type CheckRef,
  type Final,
} from "./core/report.ts";
import { usageSummary } from "./core/usage.ts";
import { firstStart } from "./core/launch.ts";
import { errorMessage } from "./core/errors.ts";
import { applyMemory, cleanName, JsonStore, LOCAL_USER, songKey, type SignOff } from "./core/store.ts";
import { isDerived, type Checker, type Hit, type Song, type Status } from "./core/types.ts";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const PORT = Number(process.env.PORT) || 5178;
const HOST = "127.0.0.1";
const store = new JsonStore();
// One local user for now; a hosted version would take it from the session.
const USER = LOCAL_USER;

// Only these files are served: no path handling, so no path traversal.
const STATIC: Record<string, [file: string, type: string]> = {
  // The page's two views each have their own path; "/" redirects to the first (see handle).
  "/look-up-song": ["index.html", "text/html; charset=utf-8"],
  "/song-list": ["index.html", "text/html; charset=utf-8"],
  "/app.js": ["app.js", "text/javascript; charset=utf-8"],
  "/app.css": ["app.css", "text/css; charset=utf-8"],
  "/songlist.js": ["songlist.js", "text/javascript; charset=utf-8"],
  "/listpicker.js": ["listpicker.js", "text/javascript; charset=utf-8"],
  "/icons.js": ["icons.js", "text/javascript; charset=utf-8"],
  "/check.js": ["check.js", "text/javascript; charset=utf-8"],
  "/batch.js": ["batch.js", "text/javascript; charset=utf-8"],
  "/exchange.js": ["exchange.js", "text/javascript; charset=utf-8"],
};

// A fresh id per server start: `npm run gui` restarts the server whenever src/ changes.
const BOOT = Date.now().toString(36);
/** Changes when the code changes: this server's start, plus the page files' modification times. */
function buildVersion(): string {
  const web = Object.values(STATIC).map(([f]) => statSync(join(ROOT, "web", f)).mtimeMs);
  return `${BOOT}:${web.join(",")}`;
}

function send(res: ServerResponse, code: number, body: string, type = "application/json; charset=utf-8") {
  res.writeHead(code, { "content-type": type, "cache-control": "no-store" });
  res.end(body);
}
const json = (res: ServerResponse, code: number, data: unknown) => send(res, code, JSON.stringify(data));

async function readBody(req: IncomingMessage, limit = 1_000_000): Promise<string> {
  let body = "";
  for await (const chunk of req) {
    body += chunk;
    if (body.length > limit) throw new Error("request too large");
  }
  return body;
}

// Request bodies come from the page: check every field rather than trust a type.
function isRecord(v: unknown): v is Record<string, unknown> {
  return typeof v === "object" && v !== null && !Array.isArray(v);
}
const optStr = (v: unknown) => (typeof v === "string" ? v : undefined);

function parseSong(v: unknown): Song {
  if (!isRecord(v) || typeof v.title !== "string" || typeof v.artist !== "string" || !v.title)
    throw new Error("bad song");
  return { title: v.title, artist: v.artist, mbid: optStr(v.mbid) };
}

/** A hit sent back by the page. match and score aren't saved, so they're not taken from it. */
function parseHit(v: unknown): Hit | undefined {
  if (!isRecord(v) || typeof v.title !== "string" || typeof v.artist !== "string") return undefined;
  return {
    title: v.title,
    artist: v.artist,
    url: optStr(v.url),
    detail: optStr(v.detail),
    unavailable: v.unavailable === true ? true : undefined,
    match: "yes",
    score: 0,
  };
}

const STATUSES: Status[] = ["yes", "maybe", "unavailable", "no", "error"];

/** A string of reasonable length (ids, song keys, names), else undefined. */
const shortStr = (v: unknown) => (typeof v === "string" && v.length <= 500 ? v : undefined);

/** Modification times (and sizes) of the files behind the Song list: cheap to compute, changes on every save. */
function dataVersion(): string {
  if (!existsSync(OUT_DIR)) return "";
  return readdirSync(OUT_DIR)
    .filter((f) => /^results.*\.csv$/.test(f) || f === "store.json")
    .toSorted()
    .map((f) => {
      const st = statSync(join(OUT_DIR, f));
      return `${f}:${st.mtimeMs}:${st.size}`;
    })
    .join("|");
}

const LIST_ROUTES = new Set([
  "/api/favorite",
  "/api/playlists",
  "/api/playlists/rename",
  "/api/playlists/delete",
  "/api/playlists/songs",
]);

function parseHits(v: unknown): Hit[] {
  return Array.isArray(v) ? v.map(parseHit).filter((h): h is Hit => !!h) : [];
}

function parseStatus(v: unknown): Status | undefined {
  return STATUSES.find((s) => s === v);
}

async function handle(req: IncomingMessage, res: ServerResponse) {
  const url = new URL(req.url ?? "/", `http://${HOST}`);
  const path = url.pathname;

  if (req.method === "GET" && path === "/") {
    res.writeHead(302, { Location: `/look-up-song${url.search}` });
    return res.end();
  }
  if (req.method === "GET" && STATIC[path]) {
    const [file, type] = STATIC[path];
    return send(res, 200, readFileSync(join(ROOT, "web", file), "utf8"), type);
  }

  if (req.method === "GET" && path === "/api/services") {
    return json(
      res,
      200,
      SERVICES.map((s) =>
        isDerived(s)
          ? { id: s.id, name: s.name, sameAs: s.sameAs }
          : { id: s.id, name: s.name, showOnly: !!s.showOnly },
      ),
    );
  }

  if (req.method === "GET" && path === "/api/songs") {
    const q = url.searchParams.get("q")?.trim() ?? "";
    if (!q) return json(res, 400, { error: "q is required" });
    const songs = await resolveLine(q);
    // In the Song list = has a saved check (the store only knows songs saved since it was added).
    const listed = new Set(
      readResults().map((r) => songKey({ title: r.song_title ?? "", artist: r.song_artist ?? "" })),
    );
    return json(
      res,
      200,
      songs.map((s) => ({
        ...s,
        key: songKey(s),
        sure: lineTier(q, s) === 0,
        inList: listed.has(songKey(s)),
        checkedAt: store.get(USER, s)?.decidedAt,
      })),
    );
  }

  if (req.method === "GET" && path === "/api/check") {
    const song = parseSong(JSON.parse(url.searchParams.get("song") ?? "null"));
    res.writeHead(200, { "content-type": "text/event-stream", "cache-control": "no-store", connection: "keep-alive" });
    const checkers = SERVICES.filter((s): s is Checker => !isDerived(s));
    const memory = store.get(USER, song);
    await Promise.all(
      checkers.map(async (c) => {
        const r = applyMemory(await runCheck(c, song), memory?.services[c.id]);
        if (!res.writableEnded) res.write(`event: result\ndata: ${JSON.stringify(r)}\n\n`);
      }),
    );
    res.write("event: done\ndata: {}\n\n");
    return res.end();
  }

  if (req.method === "POST" && path === "/api/save") {
    const body: unknown = JSON.parse(await readBody(req));
    if (!isRecord(body)) return json(res, 400, { error: "bad request" });
    const song = parseSong(body.song);
    const input = isRecord(body.input) ? body.input : {};
    const finalsIn = isRecord(body.finals) ? body.finals : {};
    const signOffsIn = isRecord(body.signOffs) ? body.signOffs : {};
    const finals = new Map<string, Final>();
    for (const s of SERVICES) {
      if (isDerived(s)) continue;
      const f = finalsIn[s.id];
      const status = isRecord(f) ? parseStatus(f.status) : undefined;
      if (!isRecord(f) || !status) return json(res, 400, { error: `missing result for ${s.name}` });
      finals.set(s.id, {
        status,
        preferred: parseHit(f.preferred),
        alternates: parseHits(f.alternates),
        searchUrl: optStr(f.searchUrl),
        note: optStr(f.note),
      });
    }
    fillDerived(SERVICES, finals);
    const row = buildRow(
      SERVICES,
      { title: optStr(input.title) ?? "", artist: optStr(input.artist) ?? "" },
      song,
      finals,
    );
    // Saving again for the same check (the user changed a tick after the auto-save): replace that row.
    if (
      isRecord(body.replace) &&
      typeof body.replace.file === "string" &&
      typeof body.replace.checked_at === "string"
    ) {
      deleteResults([{ file: body.replace.file, checked_at: body.replace.checked_at }]);
    }
    const file = writeCsv(row);
    const signOffs: Record<string, SignOff> = {};
    for (const s of SERVICES) {
      if (isDerived(s)) continue; // follows its source
      const so = signOffsIn[s.id];
      signOffs[s.id] = {
        status: finals.get(s.id)!.status,
        accepted: isRecord(so) ? parseHits(so.accepted) : [],
        rejected: isRecord(so) ? parseHits(so.rejected) : [],
        showOnly: s.showOnly,
      };
    }
    store.record(USER, song, signOffs);
    return json(res, 200, {
      file: relative(ROOT, file),
      check: { file: basename(file), checked_at: row.checked_at }, // pass back as `replace` to update this check
      row,
      key: songKey(song),
      lists: store.lists(USER),
    });
  }

  if (req.method === "GET" && path === "/api/results") {
    return json(
      res,
      200,
      readResults().map((r) => ({
        ...r,
        song_key: songKey({ title: r.song_title ?? "", artist: r.song_artist ?? "" }),
      })),
    );
  }

  if (req.method === "GET" && path === "/api/lists") return json(res, 200, store.lists(USER));
  if (req.method === "GET" && path === "/api/version") return json(res, 200, { version: dataVersion() });
  if (req.method === "GET" && path === "/api/build") return json(res, 200, { build: buildVersion() });

  if (req.method === "POST" && LIST_ROUTES.has(path)) {
    const body: unknown = JSON.parse(await readBody(req));
    if (!isRecord(body)) return json(res, 400, { error: "bad request" });
    const key = shortStr(body.key);
    const id = shortStr(body.id);
    const on = body.on === true;
    const name = cleanName(shortStr(body.name) ?? "");
    if ((path === "/api/playlists" || path === "/api/playlists/rename") && !name) {
      return json(res, 400, { error: "A list needs a name." });
    }
    if (path === "/api/favorite") {
      if (!key) return json(res, 400, { error: "key is required" });
      store.setFavorite(USER, key, on);
    } else if (path === "/api/playlists") {
      store.createPlaylist(USER, name);
    } else if (!id) {
      return json(res, 400, { error: "id is required" });
    } else if (path === "/api/playlists/rename") {
      if (!store.renamePlaylist(USER, id, name)) return json(res, 404, { error: "no such list" });
    } else if (path === "/api/playlists/delete") {
      if (!store.deletePlaylist(USER, id)) return json(res, 404, { error: "no such list" });
    } else {
      if (!key) return json(res, 400, { error: "key is required" });
      if (!store.setInPlaylist(USER, id, key, on)) return json(res, 404, { error: "no such list" });
    }
    return json(res, 200, store.lists(USER));
  }

  if (req.method === "POST" && path === "/api/results/delete") {
    const body: unknown = JSON.parse(await readBody(req));
    const checks = isRecord(body) && Array.isArray(body.checks) ? body.checks : [];
    const refs: CheckRef[] = checks.flatMap((c: unknown) =>
      isRecord(c) && typeof c.file === "string" && typeof c.checked_at === "string"
        ? [{ file: c.file, checked_at: c.checked_at }]
        : [],
    );
    const removed = deleteResults(refs);
    // A song with no saved checks left: forget its sign-offs too, so it doesn't show as checked before.
    const left = new Set(readResults().map((r) => songKey({ title: r.song_title ?? "", artist: r.song_artist ?? "" })));
    for (const r of removed) {
      const song = { title: r.song_title ?? "", artist: r.song_artist ?? "" };
      if (!left.has(songKey(song))) store.forget(USER, song);
    }
    return json(res, 200, { removed: removed.length });
  }
  if (req.method === "GET" && path === "/api/usage") return json(res, 200, usageSummary());

  json(res, 404, { error: "not found" });
}

const server = createServer((req, res) => {
  handle(req, res).catch((e) => {
    console.error(`${req.method} ${req.url}:`, e);
    if (!res.headersSent) json(res, 500, { error: errorMessage(e) });
    else res.end();
  });
});

server.listen(PORT, HOST, () => {
  const link = `http://localhost:${PORT}/`;
  console.log(`karaoke-quest-pdx running at ${link}  (Ctrl+C to stop)`);
  if (!process.argv.includes("--no-open") && firstStart(join(OUT_DIR, ".gui-launch"), process.ppid)) openBrowser(link);
});
server.on("error", (e: NodeJS.ErrnoException) => {
  if (e.code === "EADDRINUSE")
    console.error(`Port ${PORT} is in use. Is the app already running? Set PORT=<n> to use another.`);
  else console.error(e);
  process.exitCode = 1;
});

/** Open the link in the user's default browser, with their normal profile. */
function openBrowser(link: string) {
  const [cmd, args] =
    process.platform === "win32"
      ? ["cmd", ["/c", "start", "", link]]
      : process.platform === "darwin"
        ? ["open", [link]]
        : ["xdg-open", [link]];
  spawn(cmd, args, { stdio: "ignore", detached: true }).unref();
}
