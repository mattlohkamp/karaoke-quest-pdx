// GUI front end: search → pick the song → results stream in per service → saved automatically when the last one
// is in → accept/reject (each change saves again, replacing that check) → favorite / lists.
// Plain browser JS, no build step. Talks to src/server.ts.

import { mountListPicker, post } from "/listpicker.js";
import { LIST_PLUS, STAR, STAR_FILLED } from "/icons.js";

const MAX_SHOWN = 10;
const $ = (sel) => document.querySelector(sel);

/** @type {{id:string,name:string,sameAs?:string,showOnly?:boolean}[]} */
let services = [];
// What the user typed. One line now: it goes in `title` (the CSV's input_title); `artist` stays empty.
let input = { title: "", artist: "" };
let song = null;
let source = null; // EventSource for the running check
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
$("#search-form").addEventListener("submit", async (e) => {
  e.preventDefault();
  const fd = new FormData(e.target);
  const text = (name) => {
    const v = fd.get(name);
    return typeof v === "string" ? v.trim() : "";
  };
  input = { title: text("q"), artist: "" };
  if (!input.title) return;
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
        <strong>${esc(s.title)}</strong> — ${esc(s.artist)}
        <span class="hint">${esc((s.firstDate ?? "").slice(0, 4))}${s.recordings ? ` · ${s.recordings} recording${s.recordings === 1 ? "" : "s"}` : ""}</span>
        ${s.checkedAt ? `<span class="tag" title="Your earlier choices will be filled in">checked ${esc(day(s.checkedAt))}</span>` : ""}
      </button></li>`,
      )
      .join("");
    list
      .querySelectorAll("button")
      .forEach((b) => b.addEventListener("click", () => pickSong(songs[Number(b.dataset.i)])));
  } catch (err) {
    list.innerHTML = `<li class="error">MusicBrainz lookup failed: ${esc(err.message)}</li>`;
  }
});

// ---------- step 2: check every service ----------
function stopCheck() {
  if (source) {
    source.close();
    source = null;
  }
}

function pickSong(s) {
  song = s;
  show("#songs", false);
  show("#results");
  $("#results-title").textContent = `${s.title} — ${s.artist}`;
  $("#save-msg").textContent = "Checking services…";
  saved = null;
  show("#song-actions", false);
  closeSongPop();
  cards = new Map();
  for (const svc of services) if (!svc.sameAs) cards.set(svc.id, { result: null, accepted: [], touched: false });
  renderCards();

  stopCheck();
  source = new EventSource(`/api/check?${new URLSearchParams({ song: JSON.stringify(s) })}`);
  source.addEventListener("result", (e) => {
    const r = JSON.parse(e.data);
    const c = cards.get(r.serviceId);
    if (!c) return;
    c.result = r;
    const shown = r.hits.slice(0, MAX_SHOWN);
    const decided = shown.some((h) => h.decision);
    // Earlier decisions first (the server put earlier accepted hits first, preferred first),
    // then the app's guess for anything not decided before: likely ("yes") hits accepted, best first.
    c.accepted = [
      ...shown.flatMap((h, i) => (h.decision === "accepted" ? [i] : [])),
      ...shown.flatMap((h, i) => (!h.decision && h.match === "yes" ? [i] : [])),
    ];
    c.touched = decided;
    renderCards();
  });
  source.addEventListener("done", () => {
    stopCheck();
    void loadUsage();
    // Every search is recorded, even when no venue has the song.
    void save();
  });
  source.addEventListener("error", () => {
    if (!source) return;
    stopCheck();
    $("#save-msg").textContent = "Lost the connection to the app. Is it still running?";
  });
}

/**
 * Status after sign-off. Ticked hits decide: any singable → yes, only "not yet available" ones → unavailable.
 * With nothing ticked, an untouched card keeps the service's guess (maybe / unavailable); a touched one is no.
 */
function statusOf(c) {
  const r = c.result;
  if (!r) return "checking";
  if (r.status === "error") return "error";
  if (!r.hits.length) return "no";
  const shown = r.hits.slice(0, MAX_SHOWN);
  if (c.accepted.length) return c.accepted.some((i) => !shown[i].unavailable) ? "yes" : "unavailable";
  return c.touched ? "no" : r.status;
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
function finalOf(c) {
  const r = c.result;
  const shown = r.hits.slice(0, MAX_SHOWN);
  const [preferred, ...alternates] = c.accepted.map((i) => shown[i]);
  const status = statusOf(c);
  // An untouched card with nothing ticked: link the best guess, as the CLI does.
  if (!c.accepted.length && (status === "maybe" || status === "unavailable"))
    return { status, preferred: shown[0], alternates: [], searchUrl: r.searchUrl, note: r.note };
  return { status, preferred, alternates, searchUrl: r.searchUrl, note: r.note };
}

/**
 * What to remember: ticked hits accepted (preferred first), the other shown hits rejected.
 * An untouched card with nothing ticked is still the app's guess, so nothing is decided about its hits.
 */
function signOffOf(c) {
  const r = c.result;
  if (!r || r.status === "error") return { accepted: [], rejected: [] };
  const shown = r.hits.slice(0, MAX_SHOWN);
  const accepted = c.accepted.map((i) => shown[i]);
  // Only the user's own changes are decisions. An untouched card is the app's guess: saved as the status, but not
  // remembered as accepted/rejected hits (or every unreviewed guess would come back as if the user had chosen it).
  if (!c.touched) return { accepted: [], rejected: [] };
  const rejected = shown.filter((_, i) => !c.accepted.includes(i));
  const strip = (h) => ({ title: h.title, artist: h.artist, url: h.url, detail: h.detail });
  return { accepted: accepted.map(strip), rejected: rejected.map(strip) };
}

// ---------- saving: automatic ----------
let saved = null; // { file, checked_at } of this song's saved check, once saved: later saves replace it
let saving = null; // the save in flight
let again = false; // something changed while saving: save once more afterwards
let saveTimer = null;

/** Save after a short pause, so a burst of ticks is one save. Only once the check has finished. */
function saveSoon() {
  if (source) return; // still checking: the end of the check saves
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
  const finals = Object.fromEntries([...cards].map(([id, c]) => [id, finalOf(c)]));
  const signOffs = Object.fromEntries([...cards].map(([id, c]) => [id, signOffOf(c)]));
  saving = getJson("/api/save", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ input, song, finals, signOffs, replace: saved ?? undefined }),
  });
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
    y.textContent = `YouTube ${period}: ${yt.requests} search${yt.requests === 1 ? "" : "es"} · ${yt.units.toLocaleString()} / ${yt.limit.toLocaleString()} units`;
    y.classList.toggle("warn", yt.units >= yt.limit * 0.8);
    const m = $("#mb-usage");
    m.textContent = `MusicBrainz: ${mb.requests} request${mb.requests === 1 ? "" : "s"}${mb.limited ? ` · ${mb.limited} rate-limited` : ""}`;
    m.classList.toggle("warn", mb.limited > 0);
  } catch {
    // not important enough to show an error
  }
}
void loadUsage();

// ---------- check again (from the Song list's refresh button) ----------
window.addEventListener("recheck", (e) => {
  const { input: inp, song: s } = e.detail;
  void servicesReady.then(() => {
    location.hash = ""; // back to the Check view
    input = inp;
    $("#search-form input[name=q]").value = [inp.title, inp.artist].filter(Boolean).join(" ");
    syncClear();
    show("#songs", false);
    pickSong(s);
  });
});

// ---------- reload when the app's code changes ----------
// The server's build id changes when it restarts (src/ changed) or a page file changes. Reload by ourselves when
// nothing would be lost; otherwise (a check on screen, typing, a menu open) offer a Reload button instead.
let build = null;
function safeToReload() {
  const busy =
    source || // a check in progress
    saving ||
    saveTimer || // a change not saved yet
    !$("#songs").hidden || // picking a song
    !$("#list-pop").hidden ||
    !$("#check-pop").hidden ||
    !$("#list-name-form").hidden ||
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
