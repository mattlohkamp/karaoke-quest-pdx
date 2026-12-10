// Song list view (/song-list): every saved song as a table, one row per song (its latest check), refreshed by itself
// when the saved data changes. Favorites (☆) sort first unless turned off; "Show" picks all songs, favorites, or one
// named list. Click a header to sort; filter by text and per-service status. Row buttons (show on hover or
// keyboard focus): add to lists, check again (a "recheck" event that app.js handles), delete (two clicks).
// Plain browser JS, no build step. Favorites and lists live in the server's store, keyed by song_key.

import { mountListPicker, post } from "/listpicker.js";

const $ = (sel) => document.querySelector(sel);

import { LIST_PLUS, REFRESH, STAR, STAR_FILLED, TRASH } from "/icons.js";
import { exportTable, toCsv, toMarkdown } from "/exchange.js";
import { badge, statusLabel } from "/check.js";

let services = []; // [{ id, name }] in column order
let rows = []; // every saved check, each with song_key
let lists = { favorites: [], playlists: [] };
let sort = { key: "checked_at", dir: -1 }; // newest first
const statusFilter = {}; // service id → status ("" = any)
let shown = []; // rows as last rendered, for the row buttons
let armed = null; // { button, timer, html }: a button clicked once, waiting for the second click
let popKey = null; // song_key whose "add to lists" popover is open

// View settings. They live in the page address (see "the table's state in the address" below), so a link opens
// the same table.
const prefs = { show: "all", favFirst: true };

function esc(s) {
  return String(s ?? "").replace(
    /[&<>"']/g,
    (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c],
  );
}
function safeUrl(u) {
  try {
    const p = new URL(u);
    return p.protocol === "https:" || p.protocol === "http:" ? p.href : "";
  } catch {
    return "";
  }
}
function when(iso) {
  const d = new Date(iso);
  return isNaN(d) ? iso : d.toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" });
}
/** Short date for the table ("Dec 9", with the year only when it isn't this year); the full time goes in a tooltip. */
function day(iso) {
  const d = new Date(iso);
  if (isNaN(d)) return iso;
  const thisYear = d.getFullYear() === new Date().getFullYear();
  return d.toLocaleDateString(undefined, { month: "short", day: "numeric", ...(thisYear ? {} : { year: "numeric" }) });
}
function say(msg) {
  $("#count").textContent = msg;
}

// ---------- views: /look-up-song and /song-list (the server redirects / to /look-up-song) ----------
const LIST_PATH = "/song-list";
function route() {
  // Old links: /#list → /song-list.
  if (location.hash === "#list") history.replaceState(null, "", LIST_PATH);
  const onList = location.pathname === LIST_PATH;
  $("#view-check").hidden = onList;
  $("#view-list").hidden = !onList;
  document
    .querySelectorAll("nav a")
    .forEach((a) => a.classList.toggle("current", (a.dataset.view === "list") === onList));
  if (onList) {
    readState();
    void load();
  }
}

/** Back to the default view: every song, newest first, no filters. */
$("#show-all").addEventListener("click", () => {
  history.replaceState(null, "", LIST_PATH);
  readState(); // the defaults, from the plain address
  closeNewList();
  renderHead();
  refresh();
});

// ---------- the table's state in the address: /song-list?list=…&q=…&sort=…&<service>=<status>&favs=off ----------
// Defaults are left out, so plain /song-list is the plain table. Kept up to date in place (replaceState) on every
// redraw: no Back-button step per keystroke. The Song list tab keeps the last address, like Look up song does.
const DEFAULT_SORT = { key: "checked_at", dir: -1 };
const STATUS_IN_URL = { unavailable: "requested" }; // the name people see
const RESERVED = new Set(["list", "q", "sort", "favs"]);
function readState() {
  const u = new URLSearchParams(location.search);
  prefs.show = u.get("list") || "all";
  prefs.favFirst = u.get("favs") !== "off";
  const sortParam = u.get("sort") ?? "";
  const sortKey = sortParam.replace(/^-/, "");
  // Only these columns sort (a venue's heading filters instead).
  sort = ["song_title", "song_artist", "checked_at"].includes(sortKey)
    ? { key: sortKey, dir: sortParam.startsWith("-") ? -1 : 1 }
    : { ...DEFAULT_SORT };
  for (const k of Object.keys(statusFilter)) delete statusFilter[k];
  const fromUrl = Object.fromEntries(Object.entries(STATUS_IN_URL).map(([v, label]) => [label, v]));
  for (const [k, v] of u) {
    if (!RESERVED.has(k) && v) statusFilter[k] = fromUrl[v] ?? v;
  }
  $("#filter").value = u.get("q") ?? "";
  $("#filter-clear").hidden = !$("#filter").value;
}
function stateUrl() {
  const u = new URLSearchParams();
  if (prefs.show !== "all") u.set("list", prefs.show);
  const q = $("#filter").value.trim();
  if (q) u.set("q", q);
  if (sort.key !== DEFAULT_SORT.key || sort.dir !== DEFAULT_SORT.dir)
    u.set("sort", `${sort.dir < 0 ? "-" : ""}${sort.key}`);
  for (const s of services) {
    const st = statusFilter[s.id];
    if (st) u.set(s.id, STATUS_IN_URL[st] ?? st);
  }
  if (!prefs.favFirst) u.set("favs", "off");
  const qs = u.toString();
  return qs ? `${LIST_PATH}?${qs}` : LIST_PATH;
}
function writeState() {
  if (location.pathname !== LIST_PATH) return;
  const url = stateUrl();
  if (location.pathname + location.search !== url) history.replaceState(null, "", url);
  $('nav a[data-view="list"]').setAttribute("href", url);
}
window.addEventListener("popstate", route);
// The tabs switch views without reloading the page (new tab / middle click still work as links).
document.querySelectorAll("nav a[data-view]").forEach((a) =>
  a.addEventListener("click", (e) => {
    if (e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
    e.preventDefault();
    go(a.pathname + a.search); // the Look up song tab returns to the song or search left there (app.js sets it)
  }),
);
/** Go to a page address without reloading: both views (this file and app.js) follow popstate. */
export function go(url) {
  if (location.pathname + location.search !== url) history.pushState(null, "", url);
  window.dispatchEvent(new PopStateEvent("popstate"));
}

// ---------- data ----------
async function load({ quiet = false } = {}) {
  if (!quiet) say("Loading…");
  try {
    const [v, svc, data, l] = await Promise.all([
      fetch("/api/version").then((r) => r.json()),
      fetch("/api/services").then((r) => r.json()),
      fetch("/api/results").then((r) => r.json()),
      fetch("/api/lists").then((r) => r.json()),
    ]);
    version = v.version; // read first, so a change during the load still shows up on the next poll
    rows = data;
    lists = l;
    // Service columns: the current services, plus any older ones found in saved rows (a column with an _url twin).
    const known = new Set(svc.map((s) => s.id));
    const extra = [...new Set(rows.flatMap((r) => Object.keys(r).filter((k) => `${k}_url` in r && !known.has(k))))];
    services = [
      ...svc.map((s) => ({ id: s.id, name: s.name, showOnly: !!s.showOnly })),
      ...extra.map((id) => ({ id, name: id })),
    ];
    renderTools();
    renderHead();
    renderBody();
  } catch (err) {
    say(`Couldn't load the song list: ${err.message}`);
  }
}

const isFav = (key) => lists.favorites.includes(key);
/**
 * No venue has it (yes or maybe; a KaraFun request has no track, so it doesn't count) and YouTube isn't a
 * confirmed yes: the row is faded.
 * YouTube's own guess is always at best "maybe" (it finds some video for almost anything), so that doesn't count.
 */
const noHits = (r) => !services.some((s) => (s.showOnly ? r[s.id] === "yes" : ["yes", "maybe"].includes(r[s.id])));
const listsOf = (key) => lists.playlists.filter((p) => p.songs.includes(key));
const currentList = () => lists.playlists.find((p) => p.id === prefs.show);

function visibleRows() {
  // One row per song: its latest check. (Older checks stay in the CSV.)
  const latest = new Map();
  for (const r of rows) {
    const k = r.song_key;
    if (!latest.has(k) || (r.checked_at ?? "") > (latest.get(k).checked_at ?? "")) latest.set(k, r);
  }
  let list = [...latest.values()];
  if (prefs.show !== "all") {
    const p = currentList();
    list = p ? list.filter((r) => p.songs.includes(r.song_key)) : [];
  }
  const q = $("#filter").value.trim().toLowerCase();
  if (q) {
    list = list.filter((r) =>
      [
        r.song_title,
        r.song_artist,
        r.input_title,
        r.input_artist,
        when(r.checked_at),
        ...listsOf(r.song_key).map((p) => p.name),
        ...services.map((s) => statusLabel(r[s.id] ?? "")),
      ].some((v) =>
        String(v ?? "")
          .toLowerCase()
          .includes(q),
      ),
    );
  }
  for (const s of services) {
    const st = statusFilter[s.id]; // only real columns (a link may name one that's gone)
    if (st) list = list.filter((r) => (r[s.id] ?? "") === st);
  }
  const val = (r) => String(r[sort.key] ?? "").toLowerCase();
  return list.toSorted((a, b) => {
    if (prefs.favFirst) {
      const f = Number(isFav(b.song_key)) - Number(isFav(a.song_key));
      if (f) return f;
    }
    const x = val(a),
      y = val(b);
    return (x < y ? -1 : x > y ? 1 : 0) * sort.dir || (b.checked_at ?? "").localeCompare(a.checked_at ?? "");
  });
}

// ---------- rendering ----------
function renderTools() {
  // A deleted list, or "fav" from before favorites sorted first instead of having their own view.
  if (prefs.show !== "all" && !currentList()) prefs.show = "all";
  const n = (keys) => new Set(rows.map((r) => r.song_key).filter((k) => keys.includes(k))).size;
  $("#show").innerHTML = [
    `<option value="all">All songs</option>`,
    ...lists.playlists.map((p) => `<option value="${esc(p.id)}">${esc(p.name)} (${n(p.songs)})</option>`),
    `<option value="${NEW_LIST}">New list…</option>`,
  ].join("");
  $("#show").value = prefs.show;
  $("#fav-first").checked = prefs.favFirst;
  const p = currentList();
  $("#list-rename").hidden = !p;
  $("#list-delete").hidden = !p;
}

function columns() {
  return [
    { key: "_sel", label: "Select", action: true },
    { key: "_fav", label: "Favorite", action: true },
    { key: "song_title", label: "Song" },
    { key: "song_artist", label: "Artist" },
    ...services.map((s) => ({ key: s.id, label: s.name, status: true })),
    { key: "checked_at", label: "Checked" },
    { key: "_actions", label: "Actions", action: true },
  ];
}

/** A venue's heading: a toggle showing only the songs that venue has (yes). */
function onlyHead(c) {
  const on = statusFilter[c.key] === "yes";
  const title = on ? `Showing only songs ${c.label} has: click to show all` : `Show only songs ${c.label} has`;
  return `<th><button type="button" class="sort only${on ? " on" : ""}" data-only="${esc(c.key)}" aria-pressed="${on}" title="${esc(title)}">${esc(c.label)}${on ? "\u00a0✓" : ""}</button></th>`;
}
function renderHead() {
  const cols = columns();
  const arrow = (k) => (sort.key === k ? (sort.dir === 1 ? "\u00a0▲" : "\u00a0▼") : "");
  const ariaSort = (k) => (sort.key === k ? (sort.dir === 1 ? "ascending" : "descending") : "none");
  $("#list-table thead").innerHTML = `
    <tr>${cols.map((c) => (c.status ? onlyHead(c) : c.key === "_sel" ? `<th class="sel"><input id="sel-all" type="checkbox" aria-label="Select all songs shown" /></th>` : c.action ? `<th><span class="visually-hidden">${esc(c.label)}</span></th>` : `<th aria-sort="${ariaSort(c.key)}"><button type="button" class="sort" data-key="${esc(c.key)}">${esc(c.label)}${arrow(c.key)}</button></th>`)).join("")}</tr>
    <tr class="filters">${cols
      .map((c) =>
        c.status
          ? `<th><select data-status="${esc(c.key)}" aria-label="${esc(c.label)} status">
          ${["", "yes", "maybe", "unavailable", "no", "error"].map((v) => `<option value="${v}" ${statusFilter[c.key] === v ? "selected" : ""}>${v ? statusLabel(v) : "any"}</option>`).join("")}
        </select></th>`
          : "<th></th>",
      )
      .join("")}</tr>`;
}

function cell(c, r, i) {
  const song = `“${r.song_title}”`;
  if (c.key === "_sel")
    return `<td class="sel"><input type="checkbox" data-sel="${i}" ${selected.has(r.song_key) ? "checked" : ""} aria-label="${esc(`Select ${song}`)}" /></td>`;
  if (c.key === "_fav") {
    const on = isFav(r.song_key);
    const label = on ? `Unfavorite ${song}` : `Favorite ${song}`;
    return `<td><button type="button" class="fav${on ? " on" : ""}" data-i="${i}" title="${esc(label)}" aria-label="${esc(label)}" aria-pressed="${on}">${on ? STAR_FILLED : STAR}</button></td>`;
  }
  if (c.key === "_actions") {
    const btn = (cls, label, icon) =>
      `<button type="button" class="row-action ${cls}" data-i="${i}" title="${esc(label)}" aria-label="${esc(label)}">${icon}</button>`;
    return `<td class="row-actions nowrap">${btn("lists", `Add ${song} to a list`, LIST_PLUS)}${btn("refresh", `Check ${song} again`, REFRESH)}${btn("delete", `Delete ${song}`, TRASH)}</td>`;
  }
  if (c.key === "song_title") {
    const tags = listsOf(r.song_key)
      .map(
        (p) =>
          `<button type="button" class="tag list-tag" data-list="${esc(p.id)}" title="Show “${esc(p.name)}”">${esc(p.name)}</button>`,
      )
      .join(" ");
    return `<td><a class="song-link" href="/look-up-song/${esc(r.slug)}" title="Open this song's check">${esc(r.song_title)}</a>${tags ? ` <span class="tags">${tags}</span>` : ""}</td>`;
  }
  if (c.key === "checked_at")
    return `<td class="nowrap hint" title="${esc(when(r.checked_at))}">${esc(day(r.checked_at))}</td>`;
  if (!c.status) return `<td>${esc(r[c.key])}</td>`;
  const st = r[c.key] ?? "";
  if (!st) return `<td></td>`;
  const href = safeUrl(r[`${c.key}_url`] ?? "");
  const alts = (r[`${c.key}_alts`] ?? "").split(" ").filter(Boolean).length;
  return `<td class="nowrap">${href ? `<a href="${esc(href)}" target="_blank" rel="noopener noreferrer" title="${esc(href)}">${badge(st)}</a>` : badge(st)}${alts ? ` <span class="hint" title="${alts} alternate link${alts === 1 ? "" : "s"} in the CSV">+${alts}</span>` : ""}</td>`;
}

function renderBody() {
  const list = visibleRows();
  writeState();
  shown = list;
  disarm();
  closePop();
  const cols = columns();
  const empty = !rows.length
    ? "Nothing saved yet. Add a song and save it."
    : currentList() && !currentList().songs.length
      ? "This list is empty. In All songs, tick songs and use Add to list, or a song's list button."
      : "No songs match the filters.";
  $("#list-table tbody").innerHTML = list.length
    ? list
        .map((r, i) => {
          const cls = [isFav(r.song_key) && "is-fav", noHits(r) && "no-hits", selected.has(r.song_key) && "selected"]
            .filter(Boolean)
            .join(" ");
          const title = noHits(r) ? ' title="No venue has this song"' : "";
          return `<tr${cls ? ` class="${cls}"` : ""}${title}>${cols.map((c) => cell(c, r, i)).join("")}</tr>`;
        })
        .join("")
    : `<tr><td colspan="${cols.length}" class="hint">${empty}</td></tr>`;
  // "18 songs", or "4 shown of 18 total" when filtered.
  const songs = new Set(rows.map((r) => r.song_key)).size;
  const n = (k, word) => `${k} ${word}${k === 1 ? "" : "s"}`;
  say(list.length < songs ? `${list.length} shown of ${songs} total` : n(songs, "song"));
  $("#show-all").hidden = stateUrl() === LIST_PATH; // any control changed from the default view
  renderBulk(); // songs no longer shown drop out of the selection
}

function refresh() {
  renderTools();
  renderBody();
}

// ---------- selecting rows: add several songs to a list at once ----------
const selected = new Set(); // song keys
let lastSel = null; // index (in `shown`) of the last checkbox clicked, for shift-click ranges

/** The bar above the table while songs are selected, and the header checkbox. */
function renderBulk() {
  // Only songs on screen stay selected (a filter or another list hides the rest: they're dropped, not acted on).
  const onScreen = new Set(shown.map((r) => r.song_key));
  for (const k of selected) if (!onScreen.has(k)) selected.delete(k);
  const n = selected.size;
  $("#bulk").hidden = n === 0;
  if (n === 0) closeBulkPop();
  $("#bulk-count").textContent = `${n} song${n === 1 ? "" : "s"} selected`;
  const p = currentList();
  $("#bulk-remove").hidden = !p;
  if (p) $("#bulk-remove").textContent = `Remove from “${p.name}”`;
  const all = $("#sel-all");
  if (all) {
    all.checked = n > 0 && n === shown.length;
    all.indeterminate = n > 0 && n < shown.length;
  }
}
function setSelected(which, on) {
  for (const r of which) {
    if (on) selected.add(r.song_key);
    else selected.delete(r.song_key);
  }
  $("#bulk-msg").textContent = "";
  renderBody();
}
$("#list-table").addEventListener("click", (e) => {
  const box = e.target.closest("input[data-sel]");
  if (box) {
    const i = Number(box.dataset.sel);
    // Shift-click: everything between the last box clicked and this one, to this one's state.
    const range =
      e.shiftKey && lastSel !== null ? shown.slice(Math.min(i, lastSel), Math.max(i, lastSel) + 1) : [shown[i]];
    lastSel = i;
    setSelected(range, box.checked);
  } else if (e.target.id === "sel-all") {
    lastSel = null;
    setSelected(shown, e.target.checked);
  }
});
$("#bulk-clear").addEventListener("click", () => {
  lastSel = null;
  setSelected([...shown], false);
});

async function setInList(id, on) {
  const keys = [...selected];
  const name = lists.playlists.find((p) => p.id === id)?.name ?? "";
  try {
    lists = await post("/api/playlists/songs", { id, keys, on });
    closeBulkPop();
    refresh();
    $("#bulk-msg").textContent = on ? `Added to “${name}”.` : "";
  } catch (err) {
    $("#bulk-msg").textContent = `Couldn't change the list: ${err.message}`;
  }
}
// ---------- deleting songs, and undoing it (for the rest of this browser session) ----------
const UNDO_KEY = "kq-undo";
let undoMem = null; // when the undo is too big for sessionStorage: kept until the page reloads
function undoStack() {
  if (undoMem) return undoMem;
  try {
    return JSON.parse(sessionStorage.getItem(UNDO_KEY) ?? "[]");
  } catch {
    return [];
  }
}
function setUndoStack(stack) {
  try {
    sessionStorage.setItem(UNDO_KEY, JSON.stringify(stack));
    undoMem = null;
  } catch {
    undoMem = stack;
  }
  renderUndo();
}
function renderUndo() {
  const last = undoStack().at(-1);
  $("#undo").hidden = !last;
  if (last) {
    $("#undo-what").textContent = `Deleted ${last.label}.`;
    $("#undo-btn").title = `Put back ${last.label}${undoStack().length > 1 ? ` (then the delete before it)` : ""}`;
  }
}
const songsLabel = (keys) => {
  const first = rows.find((x) => x.song_key === keys[0]);
  return keys.length === 1 && first ? `“${first.song_title}”` : `${keys.length} songs`;
};

/** Delete every saved check of these songs; keeps the undo. True when done. */
async function deleteSongs(keys) {
  const label = songsLabel(keys);
  const targets = rows.filter((x) => keys.includes(x.song_key));
  try {
    const res = await post("/api/results/delete", {
      checks: targets.map((x) => ({ file: x.file, checked_at: x.checked_at })),
    });
    if (res.undo) setUndoStack([...undoStack(), { label, undo: res.undo }]);
    for (const k of keys) selected.delete(k);
    await load();
    return true;
  } catch (err) {
    say(`Delete failed: ${err.message}`);
    return false;
  }
}
$("#undo-btn").addEventListener("click", async () => {
  const stack = undoStack();
  const last = stack.at(-1);
  if (!last) return;
  $("#undo-btn").disabled = true;
  try {
    await post("/api/results/restore", last.undo);
    setUndoStack(stack.slice(0, -1));
    await load(); // the songs are back in the table
  } catch (err) {
    say(`Undo failed: ${err.message}`);
  } finally {
    $("#undo-btn").disabled = false;
  }
});
renderUndo();

$("#bulk-delete").addEventListener("click", () => {
  const keys = [...selected];
  const d = $("#delete-dialog");
  $("#delete-title").textContent = `Delete ${songsLabel(keys)}?`;
  const names = keys.map((k) => rows.find((x) => x.song_key === k)?.song_title).filter(Boolean);
  $("#delete-what").textContent =
    keys.length > 1 ? names.slice(0, 8).join(", ") + (names.length > 8 ? `, and ${names.length - 8} more` : "") : "";
  d.querySelector("button[value=delete]").textContent = keys.length === 1 ? "Delete it" : `Delete ${keys.length} songs`;
  d.returnValue = "";
  d.showModal();
});
$("#delete-dialog").addEventListener("close", () => {
  if ($("#delete-dialog").returnValue === "delete") void deleteSongs([...selected]);
});

// ---------- checking the selected songs again: the import's run, on the Look up song tab (batch.js) ----------
$("#bulk-recheck").addEventListener("click", () => {
  if (!$("#batch").hidden) {
    $("#bulk-msg").textContent = "Finish the import on Look up song first (Done).";
    return;
  }
  const songs = [...selected].map((k) => {
    const r = rows.find((x) => x.song_key === k);
    return {
      line: [r.input_title || r.song_title, r.input_artist].filter(Boolean).join(" "),
      song: { title: r.song_title, artist: r.song_artist, mbid: r.mbid || undefined, key: r.song_key, slug: r.slug },
    };
  });
  selected.clear();
  go("/look-up-song");
  window.dispatchEvent(new CustomEvent("kq:recheck-many", { detail: songs }));
});

$("#bulk-remove").addEventListener("click", () => {
  const p = currentList();
  if (p) void setInList(p.id, false);
});

/** The menu of lists for the selection: each list (with how many of the selected songs it has), or a new one. */
function openBulkPop() {
  const pop = $("#bulk-pop");
  const keys = [...selected];
  pop.innerHTML = `<p class="pop-title">Add ${keys.length} song${keys.length === 1 ? "" : "s"} to</p>
    <ul class="pick-lists">${lists.playlists
      .map((p) => {
        const have = keys.filter((k) => p.songs.includes(k)).length;
        return `<li><button type="button" class="link-button" data-add="${esc(p.id)}" ${have === keys.length ? "disabled" : ""}>${esc(p.name)}</button>${have ? ` <span class="hint">${have === keys.length ? "all in it" : `${have} already in it`}</span>` : ""}</li>`;
      })
      .join("")}</ul>
    ${lists.playlists.length ? "" : `<p class="hint">No lists yet: name one below.</p>`}
    <form class="pop-new" autocomplete="off">
      <input name="newlist" placeholder="New list…" maxlength="80" aria-label="New list name" required />
      <button type="submit">Add</button>
    </form>`;
  pop.hidden = false;
  const b = $("#bulk-add").getBoundingClientRect();
  pop.style.top = `${b.bottom + window.scrollY + 4}px`;
  pop.style.left = `${b.left + window.scrollX}px`;
  (pop.querySelector("button[data-add]:not([disabled])") ?? pop.querySelector("input"))?.focus();
}
function closeBulkPop() {
  $("#bulk-pop").hidden = true;
}
$("#bulk-add").addEventListener("click", () => ($("#bulk-pop").hidden ? openBulkPop() : closeBulkPop()));
$("#bulk-pop").addEventListener("click", (e) => {
  const b = e.target.closest("button[data-add]");
  if (b) void setInList(b.dataset.add, true);
});
$("#bulk-pop").addEventListener("submit", async (e) => {
  e.preventDefault();
  const name = e.target.elements.newlist.value.trim();
  if (!name) return;
  try {
    const before = new Set(lists.playlists.map((p) => p.id));
    lists = await post("/api/playlists", { name });
    const made = lists.playlists.find((p) => !before.has(p.id));
    if (made) await setInList(made.id, true);
  } catch (err) {
    $("#bulk-msg").textContent = `Couldn't make the list: ${err.message}`;
  }
});
document.addEventListener("click", (e) => {
  if (!$("#bulk-pop").hidden && !e.target.closest("#bulk-pop, #bulk-add")) closeBulkPop();
});
document.addEventListener("keydown", (e) => {
  if (e.key === "Escape" && !$("#bulk-pop").hidden) closeBulkPop();
});

// ---------- export: the songs shown, as CSV or Markdown ----------
function download(text, ext, type) {
  const list = currentList()?.name ?? "";
  const name = ["karaoke-songs", list, new Date().toLocaleDateString("en-CA")]
    .filter(Boolean)
    .join("-")
    .replace(/[\\/:*?"<>|]+/g, "")
    .replace(/\s+/g, "-");
  const url = URL.createObjectURL(new Blob([text], { type }));
  const a = Object.assign(document.createElement("a"), { href: url, download: `${name}.${ext}` });
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
function exportRows(links) {
  const list = visibleRows();
  const opts = { favorite: isFav, listNames: (k) => listsOf(k).map((p) => p.name), links };
  return { list, table: exportTable(list, services, opts) };
}
$("#export-csv").addEventListener("click", () => {
  // The BOM tells Excel it's UTF-8.
  download(`\uFEFF${toCsv(exportRows(true).table)}`, "csv", "text/csv;charset=utf-8");
});
$("#export-md").addEventListener("click", () => {
  const { list, table } = exportRows(false);
  const first = 4; // Song, Artist, Favorite, Lists; then one column per service
  // A status links to its page (or search) at that service, as in the table.
  const link = (r, c) => {
    const s = services[c - first];
    return s ? safeUrl(list[r][`${s.id}_url`]) : "";
  };
  download(toMarkdown(table, link), "md", "text/markdown;charset=utf-8");
});

// ---------- two-click buttons (delete a song, delete a list) ----------
function arm(b, label) {
  disarm();
  armed = { button: b, html: b.innerHTML, timer: setTimeout(disarm, 4000) };
  b.classList.add("armed");
  b.innerHTML = label;
}
function disarm() {
  if (!armed) return;
  clearTimeout(armed.timer);
  armed.button.classList.remove("armed");
  armed.button.innerHTML = armed.html;
  armed = null;
}

// ---------- "add to lists" popover (web/listpicker.js) ----------
function openPop(b, r) {
  popKey = r.song_key;
  const pop = $("#list-pop");
  const key = r.song_key;
  const picker = mountListPicker(pop, {
    key,
    title: `“${r.song_title}”`,
    lists,
    onChange(l) {
      lists = l;
      refresh(); // tags, counts, favorite stars; this closes the popover…
      reopenPop(key); // …so open it again on the same song
    },
    onError: (err) => say(`Couldn't change the lists: ${err.message}`),
  });
  pop.hidden = false;
  const rect = b.getBoundingClientRect();
  pop.style.top = `${rect.bottom + window.scrollY + 4}px`;
  pop.style.left = `${Math.max(8, rect.right + window.scrollX - pop.offsetWidth)}px`;
  picker.focus();
}
function closePop() {
  popKey = null;
  $("#list-pop").hidden = true;
}

/** After a re-render, open the popover again on the same song's button (if it's still shown). */
function reopenPop(key) {
  const i = shown.findIndex((r) => r.song_key === key);
  const b = i >= 0 && document.querySelector(`#list-table button.lists[data-i="${i}"]`);
  if (b) openPop(b, shown[i]);
}
document.addEventListener("click", (e) => {
  if (popKey && !e.target.closest("#list-pop, button.lists")) closePop();
});
document.addEventListener("keydown", (e) => {
  if (e.key === "Escape" && popKey) closePop();
});

// ---------- table clicks ----------
// A song's title opens its check on Look up song, without reloading the page.
$("#list-table").addEventListener("click", (e) => {
  const a = e.target.closest("a.song-link");
  if (!a || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
  e.preventDefault();
  go(a.pathname);
});
$("#list-table").addEventListener("click", async (e) => {
  const only = e.target.closest("button[data-only]");
  if (only) {
    const id = only.dataset.only;
    statusFilter[id] = statusFilter[id] === "yes" ? "" : "yes";
    renderHead();
    renderBody();
    return;
  }
  const sortBtn = e.target.closest("button.sort");
  if (sortBtn) {
    const key = sortBtn.dataset.key;
    // First click: text ascending, dates newest first, statuses best first.
    sort = sort.key === key ? { key, dir: -sort.dir } : { key, dir: key === "checked_at" ? -1 : 1 };
    renderHead();
    renderBody();
    return;
  }
  const tag = e.target.closest("button.list-tag");
  if (tag) {
    prefs.show = tag.dataset.list;
    refresh();
    return;
  }
  const b = e.target.closest("button[data-i]");
  if (!b) return;
  const r = shown[Number(b.dataset.i)];

  if (b.matches(".fav")) {
    try {
      lists = await post("/api/favorite", { key: r.song_key, on: !isFav(r.song_key) });
      refresh();
    } catch (err) {
      say(`Couldn't change the favorite: ${err.message}`);
    }
  } else if (b.matches(".lists")) {
    if (popKey === r.song_key) closePop();
    else openPop(b, r);
  } else if (b.matches(".refresh")) {
    window.dispatchEvent(
      new CustomEvent("recheck", {
        detail: {
          input: { title: r.input_title || r.song_title, artist: r.input_artist ?? "" },
          song: { title: r.song_title, artist: r.song_artist, mbid: r.mbid || undefined, slug: r.slug },
        },
      }),
    );
  } else if (b.matches(".delete")) {
    // First click arms the button; a second click within a few seconds deletes.
    if (armed?.button !== b) return arm(b, `${TRASH} Delete?`);
    disarm();
    b.disabled = true;
    if (!(await deleteSongs([r.song_key]))) b.disabled = false;
  }
});

$("#list-table").addEventListener("change", (e) => {
  const s = e.target.closest("select[data-status]");
  if (!s) return;
  statusFilter[s.dataset.status] = s.value;
  renderBody();
});

// ---------- toolbar ----------
$("#show").addEventListener("change", () => {
  if ($("#show").value === NEW_LIST) return openNewList();
  prefs.show = $("#show").value;
  refresh();
});
$("#fav-first").addEventListener("change", () => {
  prefs.favFirst = $("#fav-first").checked;
  renderBody();
});

// New list / rename: one small inline form.
// ---------- a new list: "New list…" in the Show menu turns it into a name box (✕ or Esc turns it back) ----------
const NEW_LIST = "__new";
function openNewList() {
  $("#show").hidden = true;
  $("#list-rename").hidden = true;
  $("#list-delete").hidden = true;
  $("#new-list-box").hidden = false;
  $("#new-list-name").value = "";
  $("#new-list-name").focus();
}
function closeNewList() {
  $("#new-list-box").hidden = true;
  $("#show").hidden = false;
  renderTools(); // back to the list that was showing, with its Rename and Delete
}
$("#new-list-cancel").addEventListener("click", () => {
  closeNewList();
  $("#show").focus();
});
$("#new-list-name").addEventListener("keydown", async (e) => {
  if (e.key === "Escape") {
    e.preventDefault();
    closeNewList();
    $("#show").focus();
    return;
  }
  if (e.key !== "Enter") return;
  e.preventDefault();
  const name = $("#new-list-name").value.trim();
  if (!name) return;
  try {
    const before = new Set(lists.playlists.map((p) => p.id));
    lists = await post("/api/playlists", { name });
    // Show the new (empty) list.
    prefs.show = lists.playlists.find((p) => !before.has(p.id))?.id ?? prefs.show;
    closeNewList();
    refresh();
  } catch (err) {
    say(`Couldn't make the list: ${err.message}`);
  }
});

// ---------- renaming a list ----------
let naming = null; // "rename" while the name form is open
function openNaming() {
  naming = "rename";
  const f = $("#list-name-form");
  f.hidden = false;
  f.elements.listname.value = currentList()?.name ?? "";
  f.elements.listname.focus();
  f.elements.listname.select();
}
function closeNaming() {
  naming = null;
  $("#list-name-form").hidden = true;
}
$("#list-rename").addEventListener("click", openNaming);
$("#list-name-cancel").addEventListener("click", closeNaming);
$("#list-name-form").addEventListener("keydown", (e) => {
  if (e.key === "Escape") closeNaming();
});
$("#list-name-form").addEventListener("submit", async (e) => {
  e.preventDefault();
  const name = $("#list-name-form").elements.listname.value;
  try {
    lists = await post("/api/playlists/rename", { id: prefs.show, name });
    closeNaming();
    refresh();
  } catch (err) {
    say(`Couldn't save the list: ${err.message}`);
  }
});
$("#list-delete").addEventListener("click", async () => {
  const b = $("#list-delete");
  const p = currentList();
  if (!p) return;
  if (armed?.button !== b) return arm(b, `Delete “${esc(p.name)}”?`);
  disarm();
  try {
    lists = await post("/api/playlists/delete", { id: p.id });
    prefs.show = "all";
    refresh();
    say(`Deleted the list “${p.name}”. Its songs are still saved.`);
  } catch (err) {
    say(`Couldn't delete the list: ${err.message}`);
  }
});

// ---------- filter ----------
function onFilter() {
  $("#filter-clear").hidden = !$("#filter").value;
  renderBody();
}
function clearFilter() {
  $("#filter").value = "";
  onFilter();
  $("#filter").focus();
}
$("#filter").addEventListener("input", onFilter);
$("#filter").addEventListener("keydown", (e) => {
  if (e.key === "Escape" && $("#filter").value) {
    e.preventDefault();
    clearFilter();
  }
});
$("#filter-clear").addEventListener("click", clearFilter);

// ---------- keep up with changes made elsewhere (another tab, the CLI) ----------
// While the list is on screen, ask the server every few seconds whether the saved data changed (a cheap version
// string), and reload only when it did. Skip a beat while the user is mid-action, so nothing moves under them.
let version = null;
async function poll() {
  if ($("#view-list").hidden || document.hidden) return;
  if (
    popKey ||
    armed ||
    naming ||
    !$("#new-list-box").hidden ||
    !$("#bulk-pop").hidden ||
    document.activeElement?.closest?.("#list-table select")
  )
    return;
  try {
    const v = (await (await fetch("/api/version")).json()).version;
    if (version !== null && v !== version) await load({ quiet: true });
  } catch {
    // server restarting or stopped: try again next time
  }
}
setInterval(() => void poll(), 4000);

route();
