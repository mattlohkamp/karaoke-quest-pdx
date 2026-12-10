// "Favorite and lists" picker for one song: a ★ Favorite checkbox, a checkbox per named list, and a box to make a
// new list with the song in it. Used after saving a song (app.js) and in the Song list's row popover (songlist.js).
// Plain browser JS, no build step. Talks to the server's /api/favorite and /api/playlists* routes.

function esc(s) {
  return String(s ?? "").replace(
    /[&<>"']/g,
    (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c],
  );
}

export async function post(url, body) {
  const res = await fetch(url, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || `HTTP ${res.status}`);
  return data;
}

const mounted = new WeakMap(); // element → AbortController of its listeners, so remounting doesn't stack them

/**
 * Render the picker into `el` for the song with `key`, and handle its changes.
 * `lists` is { favorites, playlists } as /api/lists returns it; `onChange(lists)` gets the new lists after each change.
 * `favorite: false` leaves out the ★ Favorite checkbox (when there's a star button next to it already).
 * Returns { focus() } to focus the first control.
 */
export function mountListPicker(
  el,
  { key, title = "", lists, favorite = true, onChange = () => {}, onError = () => {} },
) {
  mounted.get(el)?.abort();
  const ctl = new AbortController();
  mounted.set(el, ctl);
  let current = lists;

  function render() {
    const fav = current.favorites.includes(key);
    el.innerHTML = `
      ${title ? `<p class="pop-title">${esc(title)}</p>` : ""}
      ${favorite ? `<label class="check fav-check"><input type="checkbox" data-fav ${fav ? "checked" : ""}> ★ Favorite</label>` : ""}
      ${current.playlists.length ? "" : `<p class="hint">No lists yet: name one below.</p>`}
      <ul class="pick-lists">${current.playlists
        .map(
          (p) =>
            `<li><label class="check"><input type="checkbox" data-list="${esc(p.id)}" ${p.songs.includes(key) ? "checked" : ""}> ${esc(p.name)}</label></li>`,
        )
        .join("")}</ul>
      <form class="pop-new" autocomplete="off">
        <input name="listname" placeholder="New list…" maxlength="80" aria-label="New list name" required>
        <button type="submit">Add</button>
      </form>`;
  }

  async function apply(change) {
    try {
      current = await change();
      render();
      onChange(current);
    } catch (err) {
      render(); // undo the checkbox the user just changed
      onError(err);
    }
  }

  el.addEventListener(
    "change",
    (e) => {
      const box = e.target.closest("input[type=checkbox]");
      if (!box) return;
      if (box.hasAttribute("data-fav")) void apply(() => post("/api/favorite", { key, on: box.checked }));
      else if (box.dataset.list) {
        void apply(() => post("/api/playlists/songs", { id: box.dataset.list, key, on: box.checked }));
      }
    },
    { signal: ctl.signal },
  );
  el.addEventListener(
    "submit",
    (e) => {
      e.preventDefault();
      const name = e.target.elements.listname?.value ?? "";
      if (!name.trim()) return;
      // New list, with this song already in it.
      void apply(async () => {
        const before = new Set(current.playlists.map((p) => p.id));
        const after = await post("/api/playlists", { name });
        const created = after.playlists.find((p) => !before.has(p.id));
        return created ? post("/api/playlists/songs", { id: created.id, key, on: true }) : after;
      });
    },
    { signal: ctl.signal },
  );

  render();
  return {
    focus() {
      el.querySelector("input")?.focus();
    },
  };
}
