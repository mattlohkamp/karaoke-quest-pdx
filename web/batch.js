// Paste a list (Add song → "Paste a list"): one song per line. Each line is looked up on MusicBrainz (top match),
// checked at every service, and saved like a single song with the app's guesses; optionally added to a named list.
// Songs already in the Song list are skipped unless the box is unticked (they still go into the named list).
// Lines MusicBrainz can't resolve are marked "not found" and not saved (user's call). One song at a time; the
// server spaces MusicBrainz requests. YouTube may run out of quota partway: those songs show YouTube "error".
// Plain browser JS, no build step.

import { applyResult, newCard, saveCheck, statusOf, streamCheck } from "/check.js";
import { post } from "/listpicker.js";

const $ = (sel) => document.querySelector(sel);
function esc(s) {
  return String(s ?? "").replace(
    /[&<>"']/g,
    (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c],
  );
}
async function getJson(url) {
  const r = await fetch(url);
  const data = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(data.error || `HTTP ${r.status}`);
  return data;
}

let running = false;
let stopped = false;
let stopStream = null;
let services = [];
let rows = []; // { line, state, song?, statuses?, note? }

/** True while a batch runs: app.js won't reload the page under it. */
export function batchRunning() {
  return running;
}

/** Lines → song searches: drop list numbers and bullets ("1.", "2)", "-", "*", "•"), blanks, and repeats. */
export function parseLines(text) {
  const seen = new Set();
  return text
    .split(/\r?\n/)
    .map((l) => l.replace(/^\s*(?:\d+[.)]|[-*•–])\s+/, "").trim())
    .filter((l) => {
      const k = l.toLowerCase();
      if (!l || seen.has(k)) return false;
      seen.add(k);
      return true;
    });
}

const STATE_LABEL = {
  waiting: "waiting",
  looking: "looking up…",
  checking: "checking…",
  saved: "saved",
  listed: "already in your song list",
  notfound: "not found on MusicBrainz",
  stopped: "stopped",
  error: "error",
};

function render() {
  const cols = services;
  $("#batch-table").innerHTML = rows.length
    ? `<thead><tr><th>Line</th><th>Song</th>${cols.map((s) => `<th>${esc(s.name)}</th>`).join("")}<th></th></tr></thead>
    <tbody>${rows
      .map((r, i) => {
        const song = r.song ? `${esc(r.song.title)} <span class="hint">— ${esc(r.song.artist)}</span>` : "";
        const cells = cols
          .map((s) => {
            const st = r.statuses?.[s.id];
            return `<td>${st && st !== "checking" ? `<span class="badge ${esc(st)}">${esc(st)}</span>` : ""}</td>`;
          })
          .join("");
        const state = `<span class="batch-state ${esc(r.state)}">${esc(STATE_LABEL[r.state] ?? r.state)}</span>${r.note ? ` <span class="hint">${esc(r.note)}</span>` : ""}`;
        const alone =
          r.state === "waiting" || r.state === "looking" || r.state === "checking"
            ? ""
            : ` <button type="button" class="link-button" data-alone="${i}" title="Search this line on its own, to pick a different song">check on its own</button>`;
        return `<tr class="${r.state === "notfound" ? "no-hits" : ""}"><td>${esc(r.line)}</td><td>${song}</td>${cells}<td class="nowrap">${state}${alone}</td></tr>`;
      })
      .join("")}</tbody>`
    : "";
}

function say(msg) {
  $("#batch-msg").textContent = msg;
}

/** Run one song's check to the end; resolves with its cards (service id → card). */
function checkSong(song, row) {
  return new Promise((resolve, reject) => {
    const cards = new Map(services.filter((s) => !s.sameAs).map((s) => [s.id, newCard()]));
    const update = () => {
      row.statuses = Object.fromEntries(
        services.map((s) => [s.id, statusOf(cards.get(s.sameAs ?? s.id) ?? newCard())]),
      );
      render();
    };
    stopStream = streamCheck(song, {
      onResult(r) {
        const c = cards.get(r.serviceId);
        if (c) applyResult(c, r);
        update();
      },
      onDone() {
        stopStream = null;
        resolve(cards);
      },
      onError() {
        stopStream = null;
        reject(new Error(stopped ? "stopped" : "lost the connection to the app"));
      },
    });
  });
}

/** The named list to add songs to: an existing one with that name (any case), or a new one. */
async function listFor(name) {
  const clean = name.trim();
  if (!clean) return null;
  const lists = await getJson("/api/lists");
  const found = lists.playlists.find((p) => p.name.toLowerCase() === clean.toLowerCase());
  if (found) return found.id;
  const before = new Set(lists.playlists.map((p) => p.id));
  const after = await post("/api/playlists", { name: clean });
  return after.playlists.find((p) => !before.has(p.id))?.id ?? null;
}

async function run(lines, { listName, skipListed }) {
  running = true;
  stopped = false;
  $("#batch-go").disabled = true;
  show("#batch-stop", true);
  try {
    services = await getJson("/api/services");
    rows = lines.map((line) => ({ line, state: "waiting" }));
    render();
    const listId = await listFor(listName);
    let done = 0;
    for (const row of rows) {
      if (stopped) {
        row.state = "stopped";
        continue;
      }
      say(`${done} of ${rows.length} done…`);
      try {
        row.state = "looking";
        render();
        const [song] = await getJson(`/api/songs?${new URLSearchParams({ q: row.line })}`);
        if (!song) {
          row.state = "notfound";
          continue;
        }
        row.song = song;
        if (skipListed && song.inList) {
          row.state = "listed";
        } else {
          row.state = "checking";
          render();
          const cards = await checkSong(song, row);
          await saveCheck({ input: { title: row.line, artist: "" }, song, cards });
          row.state = "saved";
        }
        if (listId) await post("/api/playlists/songs", { id: listId, key: song.key, on: true });
      } catch (err) {
        if (stopped) row.state = "stopped";
        else {
          row.state = "error";
          row.note = err.message;
        }
      } finally {
        done++;
        render();
        window.dispatchEvent(new Event("kq:usage")); // app.js updates the YouTube / MusicBrainz counts
      }
    }
    const count = (st) => rows.filter((r) => r.state === st).length;
    const parts = [
      `${count("saved")} checked and saved`,
      count("listed") && `${count("listed")} already in your song list`,
      count("notfound") && `${count("notfound")} not found`,
      count("error") && `${count("error")} failed`,
      count("stopped") && `${count("stopped")} not done (stopped)`,
    ].filter(Boolean);
    say(`Done: ${parts.join(", ")}.${listId ? ` In the list “${listName.trim()}”.` : ""}`);
  } catch (err) {
    say(`Couldn't run the list: ${err.message}`);
  } finally {
    running = false;
    stopStream = null;
    $("#batch-go").disabled = false;
    show("#batch-stop", false);
  }
}

function show(sel, on) {
  $(sel).hidden = !on;
}

$("#batch-form").addEventListener("submit", (e) => {
  e.preventDefault();
  if (running) return;
  const f = e.target.elements;
  const lines = parseLines(f.lines.value);
  if (!lines.length) return say("Paste some songs first, one per line.");
  void run(lines, { listName: f.listname.value, skipListed: f.skip.checked });
});
$("#batch-stop").addEventListener("click", () => {
  stopped = true;
  stopStream?.();
  say("Stopping…");
});
$("#batch-table").addEventListener("click", (e) => {
  const b = e.target.closest("button[data-alone]");
  if (!b) return;
  // Hand the line to the one-song search (app.js), to pick a different song from the candidates.
  window.dispatchEvent(new CustomEvent("kq:search", { detail: rows[Number(b.dataset.alone)].line }));
});
