// Import a list (Look up song → Import…): paste songs or load a file, one song per line, in a dialog.
// 1. Find songs: each line is looked up on MusicBrainz (the server spaces those requests).
// 2. Verify: the user checks each match, picks another candidate, edits a line to search again, or leaves it out.
//    Unsure matches are flagged. Songs already in the Song list aren't checked again unless ticked.
// 3. Look up: one song at a time, checked at every service and saved like a single check with the app's guesses;
//    progress shows on the page. Optionally, all of them go into a named list.
// YouTube may run out of quota partway (user's call: acceptable): those songs show YouTube "error".
// Plain browser JS, no build step.

import { applyResult, newCard, saveCheck, statusOf, streamCheck } from "/check.js";
import { post } from "/listpicker.js";
import { importLines } from "/exchange.js";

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
const plural = (n, word) => `${n} ${word}${n === 1 ? "" : "s"}`;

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

// ======================= the dialog: input, then verify =======================
const dialog = $("#import-dialog");
const form = $("#import-form");
/** Verify rows: { line, state: finding|found|notfound|error, candidates, pick (index; -1 = leave out), check, note } */
let items = [];
let finding = 0; // bumped to cancel a running Find

function sayDialog(msg) {
  $("#import-msg").textContent = msg;
}
function step(name) {
  const verify = name === "verify";
  $("#import-step-input").hidden = verify;
  $("#import-step-verify").hidden = !verify;
  $("#import-find").hidden = verify;
  $("#import-back").hidden = !verify;
  $("#import-go").hidden = !verify;
}

$("#import-open").addEventListener("click", () => {
  if (running) return;
  step("input");
  sayDialog("");
  dialog.showModal();
  form.elements.lines.focus();
});
function closeDialog() {
  finding++;
  dialog.close();
}
$("#import-close").addEventListener("click", closeDialog);
dialog.addEventListener("cancel", () => finding++); // Esc closes it
$("#import-back").addEventListener("click", () => {
  finding++;
  step("input");
  sayDialog("");
});

// ---------- a file: its songs are added to the box ----------
$("#batch-load").addEventListener("click", () => $("#batch-file").click());
$("#batch-file").addEventListener("change", async (e) => {
  const file = e.target.files?.[0];
  e.target.value = ""; // the same file can be picked again
  if (!file) return;
  try {
    const lines = importLines(await file.text(), file.name);
    if (!lines.length) return sayDialog(`No songs found in ${file.name}.`);
    const box = form.elements.lines;
    box.value = [box.value.trim(), ...lines].filter(Boolean).join("\n");
    sayDialog(`Loaded ${plural(lines.length, "song")} from ${file.name}.`);
  } catch (err) {
    sayDialog(`Couldn't read ${file.name}: ${err.message}`);
  }
});

// ---------- find: look up every line on MusicBrainz ----------
form.addEventListener("submit", (e) => {
  e.preventDefault();
  if (!$("#import-step-verify").hidden) return; // Enter in the list name box while verifying
  const lines = parseLines(form.elements.lines.value);
  if (!lines.length) return sayDialog("Paste some songs or choose a file first, one song per line.");
  items = lines.map((line) => ({ line, state: "finding", candidates: [], pick: -1, check: false }));
  step("verify");
  void findAll();
});

async function findOne(it) {
  it.state = "finding";
  try {
    it.candidates = await getJson(`/api/songs?${new URLSearchParams({ q: it.line })}`);
    it.state = it.candidates.length ? "found" : "notfound";
    choose(it, it.candidates.length ? 0 : -1);
  } catch (err) {
    it.state = "error";
    it.note = err.message;
    it.candidates = [];
    choose(it, -1);
  }
}
/** Pick a candidate (-1 = leave the line out). Songs already saved default to not being checked again. */
function choose(it, pick) {
  it.pick = pick;
  it.check = pick >= 0 && !it.candidates[pick].inList;
}

async function findAll() {
  const pass = ++finding;
  renderVerify();
  for (const [n, it] of items.entries()) {
    if (pass !== finding) return;
    if (it.state !== "finding") continue;
    sayDialog(`Finding songs on MusicBrainz… ${n} of ${items.length}`);
    await findOne(it);
    if (pass !== finding) return;
    renderVerify();
  }
  renderVerify();
}

// ---------- verify table ----------
const songLabel = (s) =>
  `${s.title} — ${s.artist}${s.album ? `, from ${s.album}` : ""}${s.firstDate ? ` (${s.firstDate.slice(0, 4)})` : ""}`;

function renderVerify() {
  $("#verify-table").innerHTML =
    `<thead><tr><th>Line</th><th>Song</th><th></th><th title="Check it at every venue now">Look up</th></tr></thead>
  <tbody>${items
    .map((it, i) => {
      const song = it.candidates[it.pick];
      let match;
      if (it.state === "finding") match = `<span class="hint">finding…</span>`;
      else if (!it.candidates.length)
        match = `<span class="hint">${it.state === "error" ? `error: ${esc(it.note)}` : "not found on MusicBrainz: edit the line to try again"}</span>`;
      else
        match = `<select data-pick="${i}" aria-label="Song for “${esc(it.line)}”">${it.candidates
          .map((c, k) => `<option value="${k}" ${k === it.pick ? "selected" : ""}>${esc(songLabel(c))}</option>`)
          .join("")}<option value="-1" ${it.pick < 0 ? "selected" : ""}>— leave out —</option></select>`;
      const flags = [];
      if (song && !song.sure)
        flags.push(
          `<span class="flag unsure" title="Not every word matched this song's title and artist">check this</span>`,
        );
      if (song?.inList) flags.push(`<span class="flag saved">in your song list</span>`);
      const out = it.state !== "finding" && !song;
      return `<tr class="${out ? "left-out" : ""}">
        <td><input class="line-edit" data-line="${i}" value="${esc(it.line)}" aria-label="Line ${i + 1}" title="Edit and press Enter to search again" /></td>
        <td>${match}</td>
        <td class="nowrap">${flags.join(" ")}</td>
        <td class="center"><input type="checkbox" data-check="${i}" ${it.check ? "checked" : ""} ${song ? "" : "disabled"} aria-label="Look up “${esc(it.line)}”" /></td>
      </tr>`;
    })
    .join("")}</tbody>`;
  updateGo();
}

/** The songs to run: each chosen song once (two lines can find the same song). */
function chosen() {
  const seen = new Map();
  for (const it of items) {
    const song = it.candidates[it.pick];
    if (!song) continue;
    const prev = seen.get(song.key);
    if (prev) prev.check ||= it.check;
    else seen.set(song.key, { line: it.line, song, check: it.check });
  }
  return [...seen.values()];
}

function updateGo() {
  const busy = items.some((it) => it.state === "finding");
  const picked = chosen();
  const toCheck = picked.filter((p) => p.check).length;
  const listName = form.elements.listname.value.trim();
  const go = $("#import-go");
  go.textContent = toCheck
    ? `Look up ${plural(toCheck, "song")}`
    : listName && picked.length
      ? "Save the list"
      : "Look up songs";
  go.disabled = busy || !(toCheck || (listName && picked.length));
  if (!busy) sayDialog(""); // the Finding… progress is done; the table says the rest
}
form.elements.listname.addEventListener("input", () => {
  if (!$("#import-step-verify").hidden) updateGo();
});

$("#verify-table").addEventListener("change", (e) => {
  const t = e.target;
  if (t.dataset.pick !== undefined) {
    choose(items[Number(t.dataset.pick)], Number(t.value));
    renderVerify();
  } else if (t.dataset.check !== undefined) {
    items[Number(t.dataset.check)].check = t.checked;
    updateGo();
  }
});
// Edit a line, then Enter (or leave the box): search it again.
function refind(t) {
  const it = items[Number(t.dataset.line)];
  const line = t.value.trim();
  if (!line || line === it.line) return;
  it.line = line;
  it.state = "finding";
  renderVerify();
  void findOne(it).then(renderVerify);
}
$("#verify-table").addEventListener("keydown", (e) => {
  if (e.key === "Enter" && e.target.dataset.line !== undefined) {
    e.preventDefault(); // not the form's submit
    refind(e.target);
  }
});
$("#verify-table").addEventListener("focusout", (e) => {
  if (e.target.dataset.line !== undefined) refind(e.target);
});

$("#import-go").addEventListener("click", () => {
  const picked = chosen();
  const listName = form.elements.listname.value.trim();
  closeDialog();
  form.elements.lines.value = "";
  form.elements.listname.value = "";
  items = [];
  void run(picked, listName);
});

// ======================= the run: progress on the page =======================
let running = false;
let stopped = false;
let stopStream = null;
let services = [];
let rows = []; // { line, song, check, state, statuses?, note? }

/** True while a list runs: app.js won't reload the page under it, or start a "check again". */
export function batchRunning() {
  return running;
}
/** An import on screen (running, or finished and not yet closed with Done). */
export function importOpen() {
  return !$("#batch").hidden;
}

const STATE_LABEL = {
  waiting: "waiting",
  checking: "checking…",
  saved: "saved",
  listed: "already in your song list",
  stopped: "stopped",
  error: "error",
};

function say(msg) {
  $("#batch-msg").textContent = msg;
}

function render() {
  const cols = services;
  $("#batch-table").innerHTML = rows.length
    ? `<thead><tr><th>Song</th>${cols.map((s) => `<th>${esc(s.name)}</th>`).join("")}<th></th></tr></thead>
    <tbody>${rows
      .map((r, i) => {
        const cells = cols
          .map((s) => {
            const st = r.statuses?.[s.id];
            return `<td>${st && st !== "checking" ? `<span class="badge ${esc(st)}">${esc(st)}</span>` : ""}</td>`;
          })
          .join("");
        const state = `<span class="batch-state ${esc(r.state)}">${esc(STATE_LABEL[r.state] ?? r.state)}</span>${r.note ? ` <span class="hint">${esc(r.note)}</span>` : ""}`;
        const alone = running // only once the whole list is done: it closes the import
          ? ""
          : ` <button type="button" class="link-button" data-alone="${i}" title="Search this line on its own, to look at the versions or pick a different song">check on its own</button>`;
        return `<tr><td>${esc(r.song.title)} <span class="hint">— ${esc(r.song.artist)}</span></td>${cells}<td class="nowrap">${state}${alone}</td></tr>`;
      })
      .join("")}</tbody>`
    : "";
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
  if (!name) return null;
  const lists = await getJson("/api/lists");
  const found = lists.playlists.find((p) => p.name.toLowerCase() === name.toLowerCase());
  if (found) return found.id;
  const before = new Set(lists.playlists.map((p) => p.id));
  const after = await post("/api/playlists", { name });
  return after.playlists.find((p) => !before.has(p.id))?.id ?? null;
}

async function run(picked, listName, title) {
  running = true;
  stopped = false;
  window.dispatchEvent(new Event("kq:batch")); // app.js clears the one-song view
  $("#batch").hidden = false;
  $("#batch-title").textContent = title ?? (listName ? `Importing “${listName}”` : "Importing");
  $("#batch-stop").hidden = false;
  $("#batch-close").hidden = true;
  try {
    services = await getJson("/api/services");
    rows = picked.map((p) => ({ ...p, state: p.check ? "waiting" : "listed" }));
    render();
    const listId = await listFor(listName);
    const toCheck = rows.filter((r) => r.check).length;
    let done = 0;
    for (const row of rows) {
      if (stopped) {
        if (row.state === "waiting") row.state = "stopped";
        continue;
      }
      try {
        if (row.check) {
          say(`Looking up ${done + 1} of ${toCheck}…`);
          row.state = "checking";
          render();
          const cards = await checkSong(row.song, row);
          await saveCheck({ input: { title: row.line, artist: "" }, song: row.song, cards });
          row.state = "saved";
          done++;
        }
        if (listId) await post("/api/playlists/songs", { id: listId, key: row.song.key, on: true });
      } catch (err) {
        if (stopped) row.state = "stopped";
        else {
          row.state = "error";
          row.note = err.message;
        }
      } finally {
        render();
        if (row.check) window.dispatchEvent(new Event("kq:usage")); // app.js updates the YouTube / MusicBrainz counts
      }
    }
    const count = (st) => rows.filter((r) => r.state === st).length;
    const parts = [
      count("saved") && `${count("saved")} looked up and saved`,
      count("listed") && `${count("listed")} already in your song list`,
      count("error") && `${count("error")} failed`,
      count("stopped") && `${count("stopped")} not done (stopped)`,
    ].filter(Boolean);
    say(`Done: ${parts.join(", ") || "nothing to do"}.${listId ? ` All in the list “${listName}”.` : ""}`);
  } catch (err) {
    say(`Couldn't run the list: ${err.message}`);
  } finally {
    running = false;
    stopStream = null;
    $("#batch-stop").hidden = true;
    $("#batch-close").hidden = false;
    render(); // now with "check on its own" links
  }
}

$("#batch-stop").addEventListener("click", () => {
  stopped = true;
  stopStream?.();
  say("Stopping…");
});
function closeImport() {
  $("#batch").hidden = true;
  rows = [];
  render();
  window.dispatchEvent(new Event("kq:batch-done")); // app.js unlocks the search
}
$("#batch-close").addEventListener("click", closeImport);

// "Check again" on songs selected in the Song list (songlist.js): the same run, every song looked up again.
window.addEventListener("kq:recheck-many", (e) => {
  if (running || importOpen()) return;
  const picked = e.detail.map((x) => ({ ...x, check: true }));
  void run(picked, null, `Checking ${picked.length} song${picked.length === 1 ? "" : "s"} again`);
});
$("#batch-table").addEventListener("click", (e) => {
  const b = e.target.closest("button[data-alone]");
  if (!b) return;
  const line = rows[Number(b.dataset.alone)].line;
  closeImport();
  // Hand the line to the one-song search (app.js).
  window.dispatchEvent(new CustomEvent("kq:search", { detail: line }));
});
