// Song list export (CSV, Markdown) and list import (text, CSV, Markdown) for the Import dialog.
// Pure functions, no page access: used by songlist.js and batch.js, and tested directly in Node.

// As check.js shows it (kept standalone for the tests): a KaraFun suggestion is "requested".
const EXPORT_LABEL = { unavailable: "requested" };

/**
 * Song list rows → a table: Song, Artist, Favorite, Lists, a status per service, Checked (date); `links` adds a link
 * column per service (CSV). `rows` are saved checks (results.csv columns); `services` are [{ id, name }] in order;
 * `favorite(key)` and `listNames(key)` describe each song.
 */
export function exportTable(rows, services, { favorite, listNames, links = false }) {
  const head = ["Song", "Artist", "Favorite", "Lists"];
  for (const s of services) head.push(s.name, ...(links ? [`${s.name} link`] : []));
  head.push("Checked");
  const body = rows.map((r) => {
    const line = [
      r.song_title ?? "",
      r.song_artist ?? "",
      favorite(r.song_key) ? "yes" : "",
      listNames(r.song_key).join(", "),
    ];
    for (const s of services)
      line.push(EXPORT_LABEL[r[s.id]] ?? r[s.id] ?? "", ...(links ? [r[`${s.id}_url`] ?? ""] : []));
    line.push((r.checked_at ?? "").slice(0, 10));
    return line;
  });
  return [head, ...body];
}

const csvCell = (v) => (/[",\r\n]/.test(v) ? `"${v.replaceAll('"', '""')}"` : v);
/** A table → CSV (RFC 4180, CRLF lines, as spreadsheets expect). */
export function toCsv(table) {
  return `${table.map((row) => row.map((v) => csvCell(String(v))).join(",")).join("\r\n")}\r\n`;
}

const mdCell = (v) =>
  String(v)
    .replaceAll("\\", "\\\\")
    .replaceAll("|", "\\|")
    .replace(/\s*\n\s*/g, " ");
/** A table → a Markdown table. `linkCol(r, c)` may return a URL to make a cell a link. */
export function toMarkdown(table, linkCol = () => "") {
  const [head, ...body] = table;
  const line = (cells) => `| ${cells.join(" | ")} |`;
  return [
    line(head.map(mdCell)),
    line(head.map(() => "---")),
    ...body.map((row, r) =>
      line(
        row.map((v, c) => {
          const url = v ? linkCol(r, c) : "";
          return url ? `[${mdCell(v)}](${url.replaceAll(")", "%29").replaceAll(" ", "%20")})` : mdCell(v);
        }),
      ),
    ),
  ]
    .join("\n")
    .concat("\n");
}

/** CSV text → rows of cells (quotes, doubled quotes, newlines inside quotes). */
export function parseCsv(text) {
  const rows = [];
  let row = [];
  let cell = "";
  let quoted = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (quoted) {
      if (ch === '"' && text[i + 1] === '"') {
        cell += '"';
        i++;
      } else if (ch === '"') quoted = false;
      else cell += ch;
    } else if (ch === '"' && cell === "") quoted = true;
    else if (ch === ",") {
      row.push(cell);
      cell = "";
    } else if (ch === "\n" || ch === "\r") {
      if (ch === "\r" && text[i + 1] === "\n") i++;
      row.push(cell);
      rows.push(row);
      row = [];
      cell = "";
    } else cell += ch;
  }
  if (cell !== "" || row.length) rows.push([...row, cell]);
  return rows.filter((r) => r.some((c) => c.trim()));
}

/** Markdown table lines → rows of cells (the |---| row dropped; [text](url) → text). */
function parseMdTable(lines) {
  return lines
    .filter((l) => !/^\s*\|?\s*:?-{2,}/.test(l))
    .map((l) =>
      l
        .trim()
        .replace(/^\||\|$/g, "")
        .split(/(?<!\\)\|/)
        .map((c) =>
          c
            .trim()
            .replaceAll("\\|", "|")
            .replace(/\[([^\]]*)\]\([^)]*\)/g, "$1"),
        ),
    );
}

const TITLE = /^(song[ _]?title|song|title|track|name)$/i;
const ARTIST = /^(song[ _]?artist|artist|performer|by)$/i;

/** Table rows → "title artist" lines: by the Song/Title and Artist header columns if there are any, else every cell. */
function tableLines(rows) {
  const [head = [], ...rest] = rows;
  const t = head.findIndex((h) => TITLE.test(h.trim()));
  if (t < 0) return rows.map((r) => r.filter(Boolean).join(" "));
  const a = head.findIndex((h) => ARTIST.test(h.trim()));
  return rest.map((r) => [r[t], a >= 0 ? r[a] : ""].filter(Boolean).join(" "));
}

/**
 * A file's text → the paste box's lines. CSV (by name, or a header row with Song/Title) and Markdown tables read the
 * Song/Title and Artist columns (the app's own exports load back in); anything else is taken line by line.
 */
export function importLines(text, name = "") {
  const clean = text.charCodeAt(0) === 0xfeff ? text.slice(1) : text; // a byte-order mark (Excel)
  const lines = clean.split(/\r?\n/);
  const firstLine = lines.find((l) => l.trim()) ?? "";
  if (/\.csv$/i.test(name) || (firstLine.includes(",") && TITLE.test(firstLine.split(",")[0].trim().replace(/"/g, ""))))
    return tableLines(parseCsv(clean)).filter((l) => l.trim());
  const table = lines.filter((l) => l.trim().startsWith("|"));
  if (table.length >= 2 && table.length >= lines.filter((l) => l.trim()).length / 2)
    return tableLines(parseMdTable(table)).filter((l) => l.trim());
  return lines.map((l) => l.trim()).filter(Boolean);
}
