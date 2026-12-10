// GUI front end: search → pick the song → results stream in per service → saved automatically when the last one
// is in → accept/reject (each change saves again, replacing that check) → favorite / lists.
// Plain browser JS, no build step. Talks to src/server.ts.

import { mountListPicker, post } from "/listpicker.js";
import { LIST_PLUS, STAR, STAR_FILLED } from "/icons.js";
import { MAX_SHOWN, applyResult, newCard, saveCheck, statusOf, streamCheck } from "/check.js";
import { batchRunning, importOpen } from "/batch.js";

const $ = (sel) => document.querySelector(sel);

/** @type {{id:string,name:string,sameAs?:string,showOnly?:boolean}[]} */
let services = [];
// What the user typed. One line now: it goes in `title` (the CSV's input_title); `artist` stays empty.
let input = { title: "", artist: "" };
let song = null;
let stopStream = null; // stops the running check, while one runs
/** Per checker id: { result, accepted: number[] (order = preference), touched: boolean } */
let cards = new Map();

// ---------- helpers ----------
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
function link(u, text) {
  const href = safeUrl(u);
  return href ? `<a href="${esc(href)}" target="_blank" rel="noopener noreferrer">${esc(text)}</a>` : "";
}
function day(iso) {
  return new Date(iso).toLocaleDateString([], { month: "short", day: "numeric", year: "numeric" });
}
function show(id, on = true) {
  $(id).hidden = !on;
}
async function getJson(url, opts) {
  const r = await fetch(url, opts);
  const data = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(data.error || `HTTP ${r.status}`);
  return data;
}

// ---------- step 1: search ----------
$("#search-form").addEventListener("submit", (e) => {
  e.preventDefault();
  const text = q().value.trim();
  if (!text) return;
  setUrl(lookupUrl(null, text));
  void runSearch(text);
});

/** Look the text up on MusicBrainz and list the candidates (step 1). */
async function runSearch(text) {
  input = { title: text, artist: "" };
  q().value = text;
  syncClear();
  stopCheck();
  show("#results", false);
  show("#songs");
  const list = $("#song-list");
  list.innerHTML = `<li class="hint">Looking up MusicBrainz…</li>`;
  try {
    const songs = await getJson(`/api/songs?${new URLSearchParams({ q: input.title })}`);
    void loadUsage();
    if (!songs.length) {
      list.innerHTML = `<li class="hint">No matches for “${esc(input.title)}”. Check the spelling, or try fewer words: every word has to be in the title or the artist's name.</li>`;
      return;
    }
    list.innerHTML = songs
      .map(
        (s, i) => `
      <li><button type="button" data-i="${i}">
        <strong>${esc(s.title)}</strong> — ${esc(s.artist)}${s.album ? ` <span class="album">from <em>${esc(s.album)}</em></span>` : ""}
        <span class="hint">${esc((s.firstDate ?? "").slice(0, 4))}${s.recordings ? ` · ${s.recordings} recording${s.recordings === 1 ? "" : "s"}` : ""}</span>
        ${s.checkedAt ? `<span class="tag" title="Your earlier choices will be filled in">checked ${esc(day(s.checkedAt))}</span>` : ""}
      </button></li>`,
      )
      .join("");
    list
      .querySelectorAll("button")
      .forEach((b) => b.addEventListener("click", () => pickSong(songs[Number(b.dataset.i)])));
  } catch (err) {
    list.innerHTML = `<li class="error">${/link/.test(err.message) ? "" : "MusicBrainz lookup failed: "}${esc(err.message)}</li>`;
  }
}

// ---------- step 2: check every service ----------
function stopCheck() {
  stopStream?.();
  stopStream = null;
}

/** The song's title, artist and (smaller) its album, above its cards. */
function showTitle(s) {
  $("#results-title").innerHTML =
    `${esc(s.title)} — ${esc(s.artist)}${s.album ? ` <span class="album">from <em>${esc(s.album)}</em></span>` : ""}`;
}

function pickSong(s) {
  song = s;
  if (s.slug) setUrl(lookupUrl(s.slug, input.title));
  show("#songs", false);
  show("#results");
  hideSearch(true);
  $("#check-done").disabled = true; // until every service has answered and it's saved
  showTitle(s);
  $("#save-msg").textContent = "Checking services…";
  saved = null;
  show("#song-actions", false);
  closeSongPop();
  cards = new Map();
  for (const svc of services) if (!svc.sameAs) cards.set(svc.id, newCard());
  renderCards();

  stopCheck();
  stopStream = streamCheck(s, {
    onResult(r) {
      const c = cards.get(r.serviceId);
      if (!c) return;
      applyResult(c, r);
      renderCards();
    },
    onDone() {
      stopStream = null;
      $("#check-done").disabled = false;
      void loadUsage();
      // Every search is recorded, even when no venue has the song.
      void save();
    },
    onError() {
      stopStream = null;
      $("#check-done").disabled = false;
      $("#save-msg").textContent = "Lost the connection to the app. Is it still running?";
    },
  });
}

function renderCards() {
  $("#cards").innerHTML = services
    .map((svc) => {
      if (svc.sameAs) {
        const src = services.find((x) => x.id === svc.sameAs);
        const c = cards.get(svc.sameAs);
        const st = c ? statusOf(c) : "error";
        return `<article class="card derived">
        <header><h3>${esc(svc.name)}</h3><span class="badge ${st}">${st}</span></header>
        <p class="hint">Runs ${esc(src?.name ?? svc.sameAs)}'s catalog, so it follows ${esc(src?.name ?? svc.sameAs)}'s card.</p>
      </article>`;
      }
      const c = cards.get(svc.id);
      const r = c.result;
      const st = statusOf(c);
      let body;
      if (!r) body = `<p class="hint">Checking…</p>`;
      else if (r.status === "error") body = `<p class="error">${esc(r.note || "Check failed.")}</p>`;
      else if (r.hitsNotKept)
        body = `<p class="hint">Videos aren't kept between visits: this is the saved verdict.</p>
        <button type="button" class="recheck-one" data-svc="${esc(svc.id)}">Check ${esc(svc.name)} again</button>`;
      else if (!r.hits.length) body = `<p class="hint">Not found.</p>`;
      else {
        const shown = r.hits.slice(0, MAX_SHOWN);
        const remembered = shown.some((h) => h.decision);
        body = `<ul class="hits">${shown
          .map((h, i) => {
            const on = c.accepted.includes(i);
            const pref = c.accepted[0] === i;
            return `<li class="${on ? "on" : ""}${h.unavailable ? " unavailable" : ""}">
          <label><input type="checkbox" data-svc="${esc(svc.id)}" data-i="${i}" ${on ? "checked" : ""}>
            <span>${h.match === "yes" ? `<span class="likely" title="Likely match">●</span> ` : ""}${remembered && !h.decision ? `<span class="tag" title="Not there when you last saved this song">new</span> ` : ""}${esc(h.title)} <span class="hint">— ${esc(h.artist)}${h.detail ? ` · ${esc(h.detail)}` : ""}</span></span></label>
          <span class="hit-actions">
            ${on ? `<button type="button" class="star ${pref ? "pref" : ""}" data-svc="${esc(svc.id)}" data-i="${i}" title="${pref ? "Preferred" : "Make preferred"}" aria-pressed="${pref}">★</button>` : ""}
            ${link(h.url, "open")}
          </span>
        </li>`;
          })
          .join("")}</ul>
      ${r.hits.length > shown.length ? `<p class="hint">${r.hits.length - shown.length} more not shown.</p>` : ""}
      <button type="button" class="none" data-svc="${esc(svc.id)}">None of these</button>`;
      }
      const last = r?.remembered;
      return `<article class="card">
      <header><h3>${esc(svc.name)}</h3><span class="badge ${st}">${st}</span></header>
      ${last ? `<p class="hint remembered">Last saved ${esc(day(last.decidedAt))}: <span class="badge ${esc(last.status)}">${esc(last.status)}</span>${r.hits.some((h) => h.decision) ? " · your choices are filled in" : ""}</p>` : ""}
      ${body}
      <footer>
        ${r?.searchUrl ? link(r.searchUrl, `Search on ${svc.name}`) : ""}
        ${svc.showOnly ? `<p class="hint">Only yes/no and the search link are saved for ${esc(svc.name)}, not these videos (YouTube's API rules).</p>` : ""}
      </footer>
    </article>`;
    })
    .join("");
}

$("#cards").addEventListener("change", (e) => {
  const t = e.target;
  if (!t.matches("input[type=checkbox]")) return;
  const c = cards.get(t.dataset.svc);
  const i = Number(t.dataset.i);
  c.touched = true;
  c.accepted = t.checked ? [...c.accepted.filter((x) => x !== i), i] : c.accepted.filter((x) => x !== i);
  renderCards();
  saveSoon();
});
$("#cards").addEventListener("click", (e) => {
  const t = e.target;
  const c = t.dataset?.svc && cards.get(t.dataset.svc);
  if (!c) return;
  if (t.matches("button.star")) {
    const i = Number(t.dataset.i);
    c.touched = true;
    c.accepted = [i, ...c.accepted.filter((x) => x !== i)];
    renderCards();
    saveSoon();
  } else if (t.matches("button.none")) {
    c.touched = true;
    c.accepted = [];
    renderCards();
    saveSoon();
  }
});

// ---------- step 3: save ----------

/**
 * What to remember: ticked hits accepted (preferred first), the other shown hits rejected.
 * An untouched card with nothing ticked is still the app's guess, so nothing is decided about its hits.
 */

// ---------- saving: automatic ----------
let saved = null; // { file, checked_at } of this song's saved check, once saved: later saves replace it
let saving = null; // the save in flight
let again = false; // something changed while saving: save once more afterwards
let saveTimer = null;

/** Save after a short pause, so a burst of ticks is one save. Only once the check has finished. */
function saveSoon() {
  if (stopStream) return; // still checking: the end of the check saves
  clearTimeout(saveTimer);
  saveTimer = setTimeout(() => {
    saveTimer = null;
    void save();
  }, 600);
}

async function save() {
  if (saving) {
    again = true;
    return;
  }
  const forSong = song;
  saving = saveCheck({ input, song, cards, replace: saved });
  try {
    const { check, key, lists } = await saving;
    if (song !== forSong) return; // the user moved on to another song meanwhile
    const first = !saved;
    saved = check;
    $("#save-msg").textContent = ""; // quiet once saved: only "Checking services…" and errors show here
    if (first) showSongActions(key, lists);
  } catch (err) {
    if (song === forSong) $("#save-msg").textContent = `Couldn't save: ${err.message}`;
  } finally {
    saving = null;
    if (again) {
      again = false;
      if (song === forSong) void save();
    }
  }
}

// ---------- favorite / lists: buttons next to the song's title, once it's saved ----------
let songKey = null; // the saved song's key
let songLists = null; // { favorites, playlists }, as the server last returned them

function showSongActions(key, lists) {
  songKey = key;
  songLists = lists;
  renderSongActions();
  show("#song-actions");
}
function renderSongActions() {
  const fav = songLists.favorites.includes(songKey);
  const fb = $("#song-fav");
  fb.innerHTML = `${fav ? STAR_FILLED : STAR} Favorite`;
  fb.classList.toggle("on", fav);
  fb.setAttribute("aria-pressed", String(fav));
  fb.title = fav ? "Unfavorite this song" : "Make this song a favorite";
  const names = songLists.playlists.filter((p) => p.songs.includes(songKey)).map((p) => p.name);
  const lb = $("#song-lists");
  lb.innerHTML = `${LIST_PLUS} <span>${names.length ? esc(names.join(", ")) : "Add to list"}</span>`;
  lb.title = names.length ? `In: ${names.join(", ")}. Change lists` : "Add this song to a list";
}
function songError(err) {
  $("#save-msg").textContent = `Couldn't change the lists: ${err.message}`;
}

$("#song-fav").addEventListener("click", async () => {
  try {
    songLists = await post("/api/favorite", { key: songKey, on: !songLists.favorites.includes(songKey) });
    renderSongActions();
  } catch (err) {
    songError(err);
  }
});

function openSongPop() {
  const pop = $("#check-pop");
  const picker = mountListPicker(pop, {
    key: songKey,
    title: "Lists",
    lists: songLists,
    favorite: false, // the star button does that
    onChange(l) {
      songLists = l;
      renderSongActions();
    },
    onError: songError,
  });
  pop.hidden = false;
  const r = $("#song-lists").getBoundingClientRect();
  pop.style.top = `${r.bottom + window.scrollY + 4}px`;
  pop.style.left = `${r.left + window.scrollX}px`;
  picker.focus();
}
function closeSongPop() {
  $("#check-pop").hidden = true;
}
$("#song-lists").addEventListener("click", () => ($("#check-pop").hidden ? openSongPop() : closeSongPop()));
document.addEventListener("click", (e) => {
  if (!$("#check-pop").hidden && !e.target.closest("#check-pop, #song-lists")) closeSongPop();
});
document.addEventListener("keydown", (e) => {
  if (e.key === "Escape" && !$("#check-pop").hidden) closeSongPop();
});

// ---------- not among the candidates: a pasted MusicBrainz recording link ----------
$("#mb-link-form").addEventListener("submit", async (e) => {
  e.preventDefault();
  const pasted = e.target.elements.mblink.value.trim();
  const msg = $("#mb-link-msg");
  msg.textContent = "Looking it up…";
  try {
    const [s] = await getJson(`/api/songs?${new URLSearchParams({ q: pasted })}`);
    void loadUsage();
    msg.textContent = "";
    e.target.reset();
    pickSong(s);
  } catch (err) {
    msg.textContent = err.message;
  }
});

// ---------- reviewing: the search is hidden until Done ----------
/** Hide (or bring back) the search while a song or an import is on screen; Done brings it back. */
function hideSearch(on, { clear = false } = {}) {
  show("#search", !on);
  if (!on && clear) {
    q().value = "";
    syncClear();
    q().focus();
  }
}
/** A tick change waiting to be saved: save it now. */
function flushSave() {
  if (!saveTimer) return;
  clearTimeout(saveTimer);
  saveTimer = null;
  void save();
}
$("#check-done").addEventListener("click", () => {
  flushSave();
  closeSongPop();
  show("#results", false);
  hideSearch(false, { clear: true });
  setUrl("/look-up-song");
});

// ---------- addresses: /look-up-song[/<artist>/<title>][?search=…] ----------
let shownUrl = null; // the address the view shows, so a popstate for it (a tab click) changes nothing
function lookupUrl(slug, search) {
  return `/look-up-song${slug ? `/${slug}` : ""}${search ? `?${new URLSearchParams({ search })}` : ""}`;
}
/** Record the view's address (a new history entry) and point the Look up song tab at it. */
function setUrl(url) {
  shownUrl = url;
  if (location.pathname + location.search !== url) history.pushState(null, "", url);
  $('nav a[data-view="check"]').setAttribute("href", url);
}
/** Show what the address says: a saved song's check, a search's candidates, or an empty search. */
function routeLookup() {
  if (!location.pathname.startsWith("/look-up-song")) return;
  const url = location.pathname + location.search;
  if (url === shownUrl) return;
  shownUrl = url;
  $('nav a[data-view="check"]').setAttribute("href", url);
  if (importOpen()) return; // an import on screen stays until its Done
  const slug = location.pathname.slice("/look-up-song/".length).replace(/\/+$/, "");
  const search = new URLSearchParams(location.search).get("search") ?? "";
  flushSave();
  stopCheck();
  closeSongPop();
  if (slug) {
    void openKept(slug, search);
    return;
  }
  show("#results", false);
  hideSearch(false);
  if (search) {
    void runSearch(search);
    return;
  }
  show("#songs", false);
  q().value = "";
  syncClear();
}
window.addEventListener("popstate", routeLookup);

/** Reopen a saved song's check from what was kept, without checking again. */
async function openKept(slug, search) {
  show("#songs", false);
  let data;
  try {
    data = await getJson(`/api/kept?${new URLSearchParams({ slug })}`);
  } catch (err) {
    hideSearch(false);
    show("#results", false);
    show("#songs");
    $("#song-list").innerHTML = `<li class="hint">${esc(err.message)} <a href="/look-up-song">Search</a></li>`;
    return;
  }
  await servicesReady;
  const r = data.row;
  song = { ...data.song, slug };
  input = r
    ? { title: r.input_title || search || data.song.title, artist: r.input_artist ?? "" }
    : { title: search, artist: "" };
  q().value = search || [input.title, input.artist].filter(Boolean).join(" ");
  syncClear();
  hideSearch(true);
  show("#results");
  showTitle(song);
  saved = data.check;
  cards = new Map();
  if (data.results) {
    for (const svc of services) {
      if (svc.sameAs) continue;
      const c = newCard();
      const kept = data.results.find((x) => x.serviceId === svc.id);
      // YouTube's videos aren't kept: its card shows the verdict that was saved.
      if (kept?.hitsNotKept && r?.[svc.id]) kept.status = r[svc.id];
      applyResult(c, kept ?? { serviceId: svc.id, status: "error", hits: [], note: "Not in the saved check." });
      cards.set(svc.id, c);
    }
    renderCards();
    $("#save-msg").textContent = data.checkedAt ? `Checked ${day(data.checkedAt)}.` : "";
  } else {
    $("#cards").innerHTML =
      `<p class="hint">The details of this song's check weren't kept (it was checked before the app kept them).
      <button type="button" id="check-again">Check again</button></p>`;
    $("#save-msg").textContent = "";
  }
  $("#check-done").disabled = false;
  showSongActions(data.key, data.lists);
}
$("#cards").addEventListener("click", (e) => {
  if (e.target.closest("#check-again")) pickSong(song);
  const b = e.target.closest("button.recheck-one");
  if (b) recheckOne(b.dataset.svc);
});

/** Check one service again on a reopened song (YouTube, whose videos aren't kept), then save. */
function recheckOne(id) {
  const c = cards.get(id);
  c.result = null;
  renderCards();
  $("#check-done").disabled = true;
  stopStream = streamCheck(song, {
    only: id,
    onResult(r) {
      applyResult(c, r);
      renderCards();
    },
    onDone() {
      stopStream = null;
      $("#check-done").disabled = false;
      void loadUsage();
      void save();
    },
    onError() {
      stopStream = null;
      $("#check-done").disabled = false;
      $("#save-msg").textContent = "Lost the connection to the app. Is it still running?";
    },
  });
}

// ---------- the search box's ✕ (and Esc) ----------
const q = () => $("#search-form input[name=q]");
function syncClear() {
  $("#q-clear").hidden = !q().value;
}
function clearSearch() {
  q().value = "";
  syncClear();
  q().focus();
}
q().addEventListener("input", syncClear);
q().addEventListener("keydown", (e) => {
  if (e.key === "Escape" && q().value) {
    e.preventDefault();
    clearSearch();
  }
});
$("#q-clear").addEventListener("click", clearSearch);

// ---------- YouTube usage (nav) ----------
async function loadUsage() {
  try {
    const { youtube: yt, musicbrainz: mb, since } = await getJson("/api/usage");
    // Counting started partway through today: say so rather than imply a full day.
    const period = since
      ? `since ${new Date(since).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" })}`
      : "today";
    const y = $("#yt-usage");
    y.textContent = `YouTube ${period}: ${yt.requests} / ${yt.limit} searches`;
    // Nearing the day's limit: yellow from 60%, red from 85%.
    y.classList.toggle("warn", yt.requests >= yt.limit * 0.6 && yt.requests < yt.limit * 0.85);
    y.classList.toggle("bad", yt.requests >= yt.limit * 0.85);
    const m = $("#mb-usage");
    m.textContent = `MusicBrainz: ${mb.requests} request${mb.requests === 1 ? "" : "s"}${mb.limited ? ` · ${mb.limited} rate-limited` : ""}`;
    m.classList.toggle("warn", mb.limited > 0);
  } catch {
    // not important enough to show an error
  }
}
void loadUsage();

// ---------- import a list (web/batch.js) ----------
// When a list starts, its progress takes the place of the one-song search.
window.addEventListener("kq:batch", () => {
  stopCheck();
  show("#songs", false);
  show("#results", false);
  hideSearch(true);
});
window.addEventListener("kq:batch-done", () => hideSearch(false, { clear: true }));
window.addEventListener("kq:usage", () => void loadUsage());
// "check on its own" on an imported line: the normal search, to pick a different song
window.addEventListener("kq:search", (e) => {
  hideSearch(false);
  $("#search-form input[name=q]").value = e.detail;
  syncClear();
  $("#search-form").requestSubmit();
});

// ---------- check again (from the Song list's refresh button) ----------
window.addEventListener("recheck", (e) => {
  const { input: inp, song: s } = e.detail;
  void servicesReady.then(() => {
    if (importOpen()) {
      // the import on screen has to be finished (Done) first: just go there
      history.pushState(null, "", $('nav a[data-view="check"]').getAttribute("href"));
      window.dispatchEvent(new PopStateEvent("popstate"));
      return;
    }
    flushSave();
    input = inp;
    $("#search-form input[name=q]").value = [inp.title, inp.artist].filter(Boolean).join(" ");
    syncClear();
    show("#songs", false);
    pickSong(s); // sets the song's address
    window.dispatchEvent(new PopStateEvent("popstate")); // the Song list view gives way (songlist.js route)
  });
});

// ---------- reload when the app's code changes ----------
// The server's build id changes when it restarts (src/ changed) or a page file changes. Reload by ourselves when
// nothing would be lost; otherwise (a check on screen, typing, a menu open) offer a Reload button instead.
let build = null;
function safeToReload() {
  const busy =
    stopStream || // a check in progress
    saving ||
    saveTimer || // a change not saved yet
    batchRunning() || // an imported list being looked up
    (!$("#batch").hidden && $("#batch-table").innerHTML !== "") || // an imported list's results on screen
    $("#import-dialog").open ||
    !$("#songs").hidden || // picking a song
    !$("#list-pop").hidden ||
    !$("#bulk-pop").hidden ||
    !$("#check-pop").hidden ||
    !$("#list-name-form").hidden ||
    !$("#new-list-box").hidden ||
    // typing something (an empty box just has the cursor in it, as the search box does on load)
    (document.activeElement?.matches?.("input, textarea") && document.activeElement.value !== "");
  return !busy;
}
async function checkBuild() {
  if (document.hidden) return;
  try {
    const b = (await (await fetch("/api/build")).json()).build;
    if (build === null) build = b;
    else if (b !== build) {
      if (safeToReload()) location.reload();
      else show("#updated");
    }
  } catch {
    // server restarting: try again next time
  }
}
setInterval(() => void checkBuild(), 2000);
void checkBuild();
$("#updated-reload").addEventListener("click", () => location.reload());

// ---------- start ----------
const servicesReady = getJson("/api/services")
  .then((s) => {
    services = s;
  })
  .catch((err) => {
    $("#search").insertAdjacentHTML(
      "beforeend",
      `<p class="error">Couldn't load the service list: ${esc(err.message)}</p>`,
    );
  });
$("#search-form input[name=q]").focus();

// Show what the address asks for (a song, a search) on first load.
routeLookup();
