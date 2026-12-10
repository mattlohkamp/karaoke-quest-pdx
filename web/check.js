// One song's check, shared by the single-song view (app.js) and list batches (batch.js): run every service
// (Server-Sent Events from /api/check), turn each result into a card (the app's default ticks, or the user's earlier
// decisions), work out each card's status, and build what /api/save takes. Plain browser JS, no build step.

import { post } from "/listpicker.js";

export const MAX_SHOWN = 10;

/** A service's card: its result, the ticked hits (indexes into the shown hits, preferred first), touched by the user. */
export function newCard() {
  return { result: null, accepted: [], touched: false };
}

/** Fill a card from a service result: earlier decisions first, then the app's guess (likely "yes" hits). */
export function applyResult(c, r) {
  c.result = r;
  const shown = r.hits.slice(0, MAX_SHOWN);
  // The server put earlier accepted hits first, preferred first.
  c.accepted = [
    ...shown.flatMap((h, i) => (h.decision === "accepted" ? [i] : [])),
    ...shown.flatMap((h, i) => (!h.decision && h.match === "yes" ? [i] : [])),
  ];
  c.touched = shown.some((h) => h.decision);
}

/**
 * What a status is called on screen. "unavailable" (kept under that name in the CSV) is a KaraFun suggestion: listed
 * because people asked for it, with no track to sing yet, so it counts as not having the song.
 */
export const STATUS_LABEL = { unavailable: "requested" };
const STATUS_TITLE = { unavailable: "Requested: listed, but there's no track to sing yet" };
export const statusLabel = (st) => STATUS_LABEL[st] ?? st;
/** A status badge. */
export function badge(st) {
  const s = String(st ?? "").replace(/[^a-z]/g, "");
  return `<span class="badge ${s}"${STATUS_TITLE[s] ? ` title="${STATUS_TITLE[s]}"` : ""}>${statusLabel(s)}</span>`;
}

/**
 * Status after sign-off. Ticked hits decide: any singable → yes, only "not yet available" ones → unavailable.
 * With nothing ticked, an untouched card keeps the service's guess (maybe / unavailable); a touched one is no.
 */
export function statusOf(c) {
  const r = c.result;
  if (!r) return "checking";
  if (r.status === "error") return "error";
  if (!r.hits.length) return r.hitsNotKept ? r.status : "no"; // a reopened YouTube card: its saved verdict
  const shown = r.hits.slice(0, MAX_SHOWN);
  if (c.accepted.length) return c.accepted.some((i) => !shown[i].unavailable) ? "yes" : "unavailable";
  return c.touched ? "no" : r.status;
}

/** What gets saved for a card: status, preferred hit and alternates, search link. */
export function finalOf(c) {
  const r = c.result;
  if (!r) return { status: "error", alternates: [], note: "no result" };
  const shown = r.hits.slice(0, MAX_SHOWN);
  const [preferred, ...alternates] = c.accepted.map((i) => shown[i]);
  const status = statusOf(c);
  // An untouched card with nothing ticked: link the best guess, as the CLI does.
  if (!c.accepted.length && (status === "maybe" || status === "unavailable"))
    return { status, preferred: shown[0], alternates: [], searchUrl: r.searchUrl, note: r.note };
  return { status, preferred, alternates, searchUrl: r.searchUrl, note: r.note };
}

/**
 * The decisions to remember. Only the user's own changes are decisions: an untouched card is the app's guess, saved
 * as the status but not remembered as accepted/rejected hits (or every unreviewed guess would come back as if chosen).
 */
export function signOffOf(c) {
  const r = c.result;
  if (!r || r.status === "error" || !c.touched) return { accepted: [], rejected: [] };
  const shown = r.hits.slice(0, MAX_SHOWN);
  const strip = (h) => ({ title: h.title, artist: h.artist, url: h.url, detail: h.detail });
  return {
    accepted: c.accepted.map((i) => strip(shown[i])),
    rejected: shown.filter((_, i) => !c.accepted.includes(i)).map(strip),
  };
}

/**
 * Run every service for the song (or only the service `only`). Calls onResult(result) per service, then onDone();
 * returns a function to stop.
 */
export function streamCheck(song, { onResult, onDone, onError, only }) {
  const params = new URLSearchParams({ song: JSON.stringify(song) });
  if (only) params.set("only", only);
  const source = new EventSource(`/api/check?${params}`);
  let open = true;
  const stop = () => {
    open = false;
    source.close();
  };
  source.addEventListener("result", (e) => onResult(JSON.parse(e.data)));
  source.addEventListener("done", () => {
    stop();
    onDone();
  });
  source.addEventListener("error", () => {
    if (!open) return;
    stop();
    onError();
  });
  return stop;
}

/** Save a check (replacing an earlier save of the same check, if given). Returns /api/save's answer. */
export function saveCheck({ input, song, cards, replace }) {
  const finals = Object.fromEntries([...cards].map(([id, c]) => [id, finalOf(c)]));
  const signOffs = Object.fromEntries([...cards].map(([id, c]) => [id, signOffOf(c)]));
  return post("/api/save", { input, song, finals, signOffs, replace: replace ?? undefined });
}
