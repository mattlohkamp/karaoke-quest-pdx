// Song list view (#list): every saved song as a table, one row per song (its latest check), or every check
// with "Show every check". Favorites (☆) sort first unless turned off; "Show" picks all songs, favorites, or one
// named list. Click a header to sort; filter by text and per-service status. Row buttons (show on hover or
// keyboard focus): add to lists, check again (a "recheck" event that app.js handles), delete (two clicks).
// Plain browser JS, no build step. Favorites and lists live in the server's store, keyed by song_key.

const $ = (sel) => document.querySelector(sel);
const STATUS_RANK = { yes: 0, maybe: 1, unavailable: 2, no: 3, error: 4, "": 5 };

// Icons: Lucide (https://lucide.dev, ISC license), inline so there's no icon dependency.
const svg = (body, fill = "none") =>
  `<svg class="icon" viewBox="0 0 24 24" aria-hidden="true" fill="${fill}" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">${body}</svg>`;
const TRASH = svg(
  `<path d="M3 6h18"/><path d="M19 6v14c0 1-1 2-2 2H7c-1 0-2-1-2-2V6"/><path d="M8 6V4c0-1 1-2 2-2h4c1 0 2 1 2 2v2"/><line x1="10" x2="10" y1="11" y2="17"/><line x1="14" x2="14" y1="11" y2="17"/>`,
);
const REFRESH = svg(
  `<path d="M3 12a9 9 0 0 1 9-9 9.75 9.75 0 0 1 6.74 2.74L21 8"/><path d="M21 3v5h-5"/><path d="M21 12a9 9 0 0 1-9 9 9.75 9.75 0 0 1-6.74-2.74L3 16"/><path d="M8 16H3v5"/>`,
);
const LIST_PLUS = svg(
  `<path d="M11 12H3"/><path d="M16 6H3"/><path d="M16 18H3"/><path d="M18 9v6"/><path d="M21 12h-6"/>`,
);
const STAR_PATH = `<polygon points="12 2 15.09 8.26 22 9.27 17 14.14 18.18 21.02 12 17.77 5.82 21.02 7 14.14 2 9.27 8.91 8.26 12 2"/>`;
const STAR = svg(STAR_PATH);
const STAR_FILLED = svg(STAR_PATH, "currentColor");

let services = []; // [{ id, name }] in column order
let rows = []; // every saved check, each with song_key
let lists = { favorites: [], playlists: [] };
let sort = { key: "checked_at", dir: -1 }; // newest first
const statusFilter = {}; // service id → status ("" = any)
let shown = []; // rows as last rendered, for the row buttons
let armed = null; // { button, timer, html }: a button clicked once, waiting for the second click
let popKey = null; // song_key whose "add to lists" popover is open

// View settings, kept across visits.
const prefs = { show: "all", favFirst: true, history: false, ...readPrefs() };
function readPrefs() {
  try {
    return JSON.parse(localStorage.getItem("songlist") ?? "{}");
  } catch {
    return {};
  }
}
function savePrefs() {
  localStorage.setItem("songlist", JSON.stringify(prefs));
}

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
async function post(url, body) {
  const res = await fetch(url, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || `HTTP ${res.status}`);
  return data;
}
function say(msg) {
  $("#count").textContent = msg;
}

// ---------- views (#list ↔ add song) ----------
function route() {
  const onList = location.hash === "#list";
  $("#view-check").hidden = onList;
  $("#view-list").hidden = !onList;
  document
    .querySelectorAll("nav a")
    .forEach((a) => a.classList.toggle("current", (a.dataset.view === "list") === onList));
  if (onList) void load();
}
window.addEventListener("hashchange", route);

// ---------- data ----------
async function load() {
  say("Loading…");
  try {
    const [svc, data, l] = await Promise.all([
      fetch("/api/services").then((r) => r.json()),
      fetch("/api/results").then((r) => r.json()),
      fetch("/api/lists").then((r) => r.json()),
    ]);
    rows = data;
    lists = l;
    // Service columns: the current services, plus any older ones found in saved rows (a column with an _url twin).
    const known = new Set(svc.map((s) => s.id));
    const extra = [...new Set(rows.flatMap((r) => Object.keys(r).filter((k) => `${k}_url` in r && !known.has(k))))];
    services = [...svc.map((s) => ({ id: s.id, name: s.name })), ...extra.map((id) => ({ id, name: id }))];
    renderTools();
    renderHead();
    renderBody();
  } catch (err) {
    say(`Couldn't load the song list: ${err.message}`);
  }
}

const isFav = (key) => lists.favorites.includes(key);
const listsOf = (key) => lists.playlists.filter((p) => p.songs.includes(key));
const currentList = () => lists.playlists.find((p) => p.id === prefs.show);

function visibleRows() {
  let list = rows;
  if (!prefs.history) {
    const latest = new Map();
    for (const r of list) {
      const k = r.song_key;
      if (!latest.has(k) || (r.checked_at ?? "") > (latest.get(k).checked_at ?? "")) latest.set(k, r);
    }
    list = [...latest.values()];
  }
  if (prefs.show === "fav") list = list.filter((r) => isFav(r.song_key));
  else if (prefs.show !== "all") {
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
        ...services.map((s) => r[s.id]),
      ].some((v) =>
        String(v ?? "")
          .toLowerCase()
          .includes(q),
      ),
    );
  }
  for (const [id, st] of Object.entries(statusFilter)) {
    if (st) list = list.filter((r) => (r[id] ?? "") === st);
  }
  const isStatus = services.some((s) => s.id === sort.key);
  const val = (r) => (isStatus ? (STATUS_RANK[r[sort.key] ?? ""] ?? 5) : String(r[sort.key] ?? "").toLowerCase());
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
  if (prefs.show !== "all" && prefs.show !== "fav" && !currentList()) prefs.show = "all"; // that list was deleted
  const n = (keys) => new Set(rows.map((r) => r.song_key).filter((k) => keys.includes(k))).size;
  $("#show").innerHTML = [
    `<option value="all">All songs</option>`,
    `<option value="fav">★ Favorites (${n(lists.favorites)})</option>`,
    ...lists.playlists.map((p) => `<option value="${esc(p.id)}">${esc(p.name)} (${n(p.songs)})</option>`),
  ].join("");
  $("#show").value = prefs.show;
  $("#fav-first").checked = prefs.favFirst;
  $("#history").checked = prefs.history;
  const p = currentList();
  $("#list-rename").hidden = !p;
  $("#list-delete").hidden = !p;
}

function columns() {
  return [
    { key: "_fav", label: "Favorite", action: true },
    { key: "song_title", label: "Song" },
    { key: "song_artist", label: "Artist" },
    ...services.map((s) => ({ key: s.id, label: s.name, status: true })),
    { key: "checked_at", label: "Checked" },
    { key: "_actions", label: "Actions", action: true },
  ];
}

function renderHead() {
  const cols = columns();
  const arrow = (k) => (sort.key === k ? (sort.dir === 1 ? "\u00a0▲" : "\u00a0▼") : "");
  const ariaSort = (k) => (sort.key === k ? (sort.dir === 1 ? "ascending" : "descending") : "none");
  $("#list-table thead").innerHTML = `
    <tr>${cols.map((c) => (c.action ? `<th><span class="visually-hidden">${esc(c.label)}</span></th>` : `<th aria-sort="${ariaSort(c.key)}"><button type="button" class="sort" data-key="${esc(c.key)}">${esc(c.label)}${arrow(c.key)}</button></th>`)).join("")}</tr>
    <tr class="filters">${cols
      .map((c) =>
        c.status
          ? `<th><select data-status="${esc(c.key)}" aria-label="${esc(c.label)} status">
          ${["", "yes", "maybe", "unavailable", "no", "error"].map((v) => `<option value="${v}" ${statusFilter[c.key] === v ? "selected" : ""}>${v || "any"}</option>`).join("")}
        </select></th>`
          : "<th></th>",
      )
      .join("")}</tr>`;
}

function cell(c, r, i) {
  const song = `“${r.song_title}”`;
  if (c.key === "_fav") {
    const on = isFav(r.song_key);
    const label = on ? `Unfavorite ${song}` : `Favorite ${song}`;
    return `<td><button type="button" class="fav${on ? " on" : ""}" data-i="${i}" title="${esc(label)}" aria-label="${esc(label)}" aria-pressed="${on}">${on ? STAR_FILLED : STAR}</button></td>`;
  }
  if (c.key === "_actions") {
    const n = prefs.history ? 1 : rows.filter((x) => x.song_key === r.song_key).length;
    const what = n > 1 ? `all ${n} checks of ${song}` : `this check of ${song}`;
    const btn = (cls, label, icon) =>
      `<button type="button" class="row-action ${cls}" data-i="${i}" title="${esc(label)}" aria-label="${esc(label)}">${icon}</button>`;
    return `<td class="row-actions nowrap">${btn("lists", `Add ${song} to a list`, LIST_PLUS)}${btn("refresh", `Check ${song} again`, REFRESH)}${btn("delete", `Delete ${what}`, TRASH)}</td>`;
  }
  if (c.key === "song_title") {
    const tags = listsOf(r.song_key)
      .map(
        (p) =>
          `<button type="button" class="tag list-tag" data-list="${esc(p.id)}" title="Show “${esc(p.name)}”">${esc(p.name)}</button>`,
      )
      .join(" ");
    return `<td>${esc(r.song_title)}${tags ? ` <span class="tags">${tags}</span>` : ""}</td>`;
  }
  if (c.key === "checked_at")
    return `<td class="nowrap hint" title="${esc(when(r.checked_at))}">${esc(day(r.checked_at))}</td>`;
  if (!c.status) return `<td>${esc(r[c.key])}</td>`;
  const st = r[c.key] ?? "";
  if (!st) return `<td></td>`;
  const href = safeUrl(r[`${c.key}_url`] ?? "");
  const alts = (r[`${c.key}_alts`] ?? "").split(" ").filter(Boolean).length;
  const badge = `<span class="badge ${esc(st)}">${esc(st)}</span>`;
  return `<td class="nowrap">${href ? `<a href="${esc(href)}" target="_blank" rel="noopener noreferrer" title="${esc(href)}">${badge}</a>` : badge}${alts ? ` <span class="hint" title="${alts} alternate link${alts === 1 ? "" : "s"} in the CSV">+${alts}</span>` : ""}</td>`;
}

function renderBody() {
  const list = visibleRows();
  shown = list;
  disarm();
  closePop();
  const cols = columns();
  const empty = !rows.length
    ? "Nothing saved yet. Add a song and save it."
    : prefs.show === "fav" && !lists.favorites.length
      ? "No favorites yet. Click ☆ next to a song."
      : currentList() && !currentList().songs.length
        ? "This list is empty. Use the list button on a song's row to add it."
        : "No songs match the filters.";
  $("#list-table tbody").innerHTML = list.length
    ? list
        .map(
          (r, i) => `<tr${isFav(r.song_key) ? ' class="is-fav"' : ""}>${cols.map((c) => cell(c, r, i)).join("")}</tr>`,
        )
        .join("")
    : `<tr><td colspan="${cols.length}" class="hint">${empty}</td></tr>`;
  const songs = new Set(rows.map((r) => r.song_key)).size;
  const unit = prefs.history ? "check" : "song";
  say(
    `${list.length} ${unit}${list.length === 1 ? "" : "s"} shown · ${songs} song${songs === 1 ? "" : "s"} saved, ${rows.length} check${rows.length === 1 ? "" : "s"}`,
  );
}

function refresh() {
  renderTools();
  renderBody();
}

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

// ---------- "add to lists" popover ----------
function openPop(b, r) {
  popKey = r.song_key;
  const pop = $("#list-pop");
  pop.innerHTML = `
    <p class="pop-title">Lists for “${esc(r.song_title)}”</p>
    ${lists.playlists.length ? "" : `<p class="hint">No lists yet: name one below.</p>`}
    <ul>${lists.playlists
      .map(
        (p) =>
          `<li><label class="check"><input type="checkbox" data-list="${esc(p.id)}" ${p.songs.includes(r.song_key) ? "checked" : ""}> ${esc(p.name)}</label></li>`,
      )
      .join("")}</ul>
    <form class="pop-new" autocomplete="off">
      <input name="name" placeholder="New list…" maxlength="80" aria-label="New list name" required>
      <button type="submit">Add</button>
    </form>`;
  pop.hidden = false;
  const rect = b.getBoundingClientRect();
  pop.style.top = `${rect.bottom + window.scrollY + 4}px`;
  pop.style.left = `${Math.max(8, rect.right + window.scrollX - pop.offsetWidth)}px`;
  (pop.querySelector("input[type=checkbox]") ?? pop.querySelector("input[name=name]")).focus();
}
function closePop() {
  popKey = null;
  $("#list-pop").hidden = true;
}

$("#list-pop").addEventListener("change", async (e) => {
  const box = e.target.closest("input[data-list]");
  if (!box || !popKey) return;
  try {
    lists = await post("/api/playlists/songs", { id: box.dataset.list, key: popKey, on: box.checked });
    const key = popKey;
    refresh();
    reopenPop(key);
  } catch (err) {
    box.checked = !box.checked;
    say(`Couldn't change the list: ${err.message}`);
  }
});
$("#list-pop").addEventListener("submit", async (e) => {
  e.preventDefault();
  const name = new FormData(e.target).get("name");
  if (!popKey || typeof name !== "string" || !name.trim()) return;
  const key = popKey;
  try {
    // New list, with this song already in it.
    const before = new Set(lists.playlists.map((p) => p.id));
    lists = await post("/api/playlists", { name });
    const created = lists.playlists.find((p) => !before.has(p.id));
    if (created) lists = await post("/api/playlists/songs", { id: created.id, key, on: true });
    refresh();
    reopenPop(key);
  } catch (err) {
    say(`Couldn't make the list: ${err.message}`);
  }
});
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
$("#list-table").addEventListener("click", async (e) => {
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
    savePrefs();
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
          song: { title: r.song_title, artist: r.song_artist, mbid: r.mbid || undefined },
        },
      }),
    );
  } else if (b.matches(".delete")) {
    // First click arms the button; a second click within a few seconds deletes.
    if (armed?.button !== b) return arm(b, `${TRASH} Delete?`);
    disarm();
    // When a row stands for the song, delete every check of it.
    const targets = prefs.history ? [r] : rows.filter((x) => x.song_key === r.song_key);
    b.disabled = true;
    try {
      await post("/api/results/delete", {
        checks: targets.map((x) => ({ file: x.file, checked_at: x.checked_at })),
      });
      await load();
    } catch (err) {
      b.disabled = false;
      say(`Delete failed: ${err.message}`);
    }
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
  prefs.show = $("#show").value;
  savePrefs();
  refresh();
});
$("#fav-first").addEventListener("change", () => {
  prefs.favFirst = $("#fav-first").checked;
  savePrefs();
  renderBody();
});
$("#history").addEventListener("change", () => {
  prefs.history = $("#history").checked;
  savePrefs();
  renderBody();
});

// New list / rename: one small inline form.
let naming = null; // "new" | "rename"
function openNaming(mode) {
  naming = mode;
  const f = $("#list-name-form");
  f.hidden = false;
  f.elements.listname.value = mode === "rename" ? (currentList()?.name ?? "") : "";
  $("#list-name-save").textContent = mode === "rename" ? "Rename" : "Create";
  f.elements.listname.focus();
  f.elements.listname.select();
}
function closeNaming() {
  naming = null;
  $("#list-name-form").hidden = true;
}
$("#list-new").addEventListener("click", () => openNaming("new"));
$("#list-rename").addEventListener("click", () => openNaming("rename"));
$("#list-name-cancel").addEventListener("click", closeNaming);
$("#list-name-form").addEventListener("keydown", (e) => {
  if (e.key === "Escape") closeNaming();
});
$("#list-name-form").addEventListener("submit", async (e) => {
  e.preventDefault();
  const name = $("#list-name-form").elements.listname.value;
  try {
    if (naming === "rename") lists = await post("/api/playlists/rename", { id: prefs.show, name });
    else {
      const before = new Set(lists.playlists.map((p) => p.id));
      lists = await post("/api/playlists", { name });
      // Show the new (empty) list.
      prefs.show = lists.playlists.find((p) => !before.has(p.id))?.id ?? prefs.show;
      savePrefs();
    }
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
    savePrefs();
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
$("#reload").addEventListener("click", load);

route();
