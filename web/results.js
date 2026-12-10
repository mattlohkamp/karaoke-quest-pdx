// Results view: every saved row from out/results*.csv as a table. Click a header to sort; filter by text
// and per-service status; optionally only the latest check per song. Plain browser JS, no build step.

const $ = (sel) => document.querySelector(sel);
const STATUS_RANK = { yes: 0, maybe: 1, unavailable: 2, no: 3, error: 4, "": 5 };

let services = []; // [{ id, name }] in column order
let rows = [];
let sort = { key: "checked_at", dir: -1 }; // newest first
const statusFilter = {}; // service id → status ("" = any)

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

// ---------- views (#results ↔ check) ----------
function route() {
  const results = location.hash === "#results";
  $("#view-check").hidden = results;
  $("#view-results").hidden = !results;
  document
    .querySelectorAll("nav a")
    .forEach((a) => a.classList.toggle("current", (a.dataset.view === "results") === results));
  if (results) void load();
}
window.addEventListener("hashchange", route);

// ---------- data ----------
async function load() {
  $("#count").textContent = "Loading…";
  try {
    const [svc, data] = await Promise.all([
      fetch("/api/services").then((r) => r.json()),
      fetch("/api/results").then((r) => r.json()),
    ]);
    rows = data;
    // Service columns: the current services, plus any older ones found in saved rows (a column with an _url twin).
    const known = new Set(svc.map((s) => s.id));
    const extra = [...new Set(rows.flatMap((r) => Object.keys(r).filter((k) => `${k}_url` in r && !known.has(k))))];
    services = [...svc.map((s) => ({ id: s.id, name: s.name })), ...extra.map((id) => ({ id, name: id }))];
    renderHead();
    renderBody();
  } catch (err) {
    $("#count").textContent = `Couldn't load results: ${err.message}`;
  }
}

const songKey = (r) => (r.mbid || `${r.song_title}|${r.song_artist}`).toLowerCase();

function visibleRows() {
  let list = rows;
  if ($("#latest").checked) {
    const latest = new Map();
    for (const r of list) {
      const k = songKey(r);
      if (!latest.has(k) || (r.checked_at ?? "") > (latest.get(k).checked_at ?? "")) latest.set(k, r);
    }
    list = [...latest.values()];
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
    const x = val(a),
      y = val(b);
    return (x < y ? -1 : x > y ? 1 : 0) * sort.dir || (b.checked_at ?? "").localeCompare(a.checked_at ?? "");
  });
}

// ---------- rendering ----------
function columns() {
  return [
    { key: "song_title", label: "Song" },
    { key: "song_artist", label: "Artist" },
    ...services.map((s) => ({ key: s.id, label: s.name, status: true })),
    { key: "checked_at", label: "Checked" },
  ];
}

function renderHead() {
  const cols = columns();
  const arrow = (k) => (sort.key === k ? (sort.dir === 1 ? " ▲" : " ▼") : "");
  const ariaSort = (k) => (sort.key === k ? (sort.dir === 1 ? "ascending" : "descending") : "none");
  $("#results-table thead").innerHTML = `
    <tr>${cols.map((c) => `<th aria-sort="${ariaSort(c.key)}"><button type="button" class="sort" data-key="${esc(c.key)}">${esc(c.label)}${arrow(c.key)}</button></th>`).join("")}</tr>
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

function renderBody() {
  const list = visibleRows();
  const cols = columns();
  $("#results-table tbody").innerHTML = list.length
    ? list
        .map(
          (r) =>
            `<tr>${cols
              .map((c) => {
                if (c.key === "checked_at") return `<td class="nowrap hint">${esc(when(r.checked_at))}</td>`;
                if (!c.status) return `<td>${esc(r[c.key])}</td>`;
                const st = r[c.key] ?? "";
                if (!st) return `<td></td>`;
                const href = safeUrl(r[`${c.key}_url`] ?? "");
                const alts = (r[`${c.key}_alts`] ?? "").split(" ").filter(Boolean).length;
                const badge = `<span class="badge ${esc(st)}">${esc(st)}</span>`;
                return `<td class="nowrap">${href ? `<a href="${esc(href)}" target="_blank" rel="noopener noreferrer" title="${esc(href)}">${badge}</a>` : badge}${alts ? ` <span class="hint" title="${alts} alternate link${alts === 1 ? "" : "s"} in the CSV">+${alts}</span>` : ""}</td>`;
              })
              .join("")}</tr>`,
        )
        .join("")
    : `<tr><td colspan="${cols.length}" class="hint">${rows.length ? "No rows match the filters." : "Nothing saved yet. Check a song and save it."}</td></tr>`;
  const songs = new Set(rows.map(songKey)).size;
  $("#count").textContent =
    `${list.length} shown · ${rows.length} saved check${rows.length === 1 ? "" : "s"} of ${songs} song${songs === 1 ? "" : "s"}`;
}

$("#results-table").addEventListener("click", (e) => {
  const b = e.target.closest("button.sort");
  if (!b) return;
  const key = b.dataset.key;
  // First click: text ascending, dates newest first, statuses best first.
  sort = sort.key === key ? { key, dir: -sort.dir } : { key, dir: key === "checked_at" ? -1 : 1 };
  renderHead();
  renderBody();
});
$("#results-table").addEventListener("change", (e) => {
  const s = e.target.closest("select[data-status]");
  if (!s) return;
  statusFilter[s.dataset.status] = s.value;
  renderBody();
});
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
$("#latest").addEventListener("change", renderBody);
$("#reload").addEventListener("click", load);

route();
