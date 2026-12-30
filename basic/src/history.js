// Clipboard history. Pure logic with no Electron code, so it can be tested
// on its own and later ported to Rust one-to-one.

const MAX_ITEMS = 100; // unpinned items kept
const MAX_CHARS = 1_000_000; // bigger copies are ignored
const PREVIEW_CHARS = 200;
const MAX_PICTURES = 12;
const MAX_PICTURE_BYTES = 24 * 1024 * 1024; // for all of them together

class History {
  constructor(pinnedTexts = []) {
    this.nextId = 1;
    this.items = pinnedTexts.map((text) => ({ id: this.nextId++, text, pinned: true }));
  }

  // Adds text, or moves it to the front if already known. Returns true if stored.
  add(text) {
    if (!text.trim() || text.length > MAX_CHARS) return false;
    const at = this.items.findIndex((i) => !i.png && i.text === text);
    const item = at >= 0 ? this.items.splice(at, 1)[0] : { id: this.nextId++, text, pinned: false };
    this.items.unshift(item);
    let unpinned = 0;
    this.items = this.items.filter((i) => i.pinned || ++unpinned <= MAX_ITEMS);
    return true;
  }

  // `png` is the finished file and `thumb` a tiny one for the list. Pictures are only
  // kept in memory, and only a few, because they are much bigger than text.
  addPicture({ png, thumb, width, height }) {
    if (!png.length || png.length > MAX_PICTURE_BYTES) return false;
    const at = this.items.findIndex((i) => i.png?.equals(png));
    const item = at >= 0 ? this.items.splice(at, 1)[0] : { id: this.nextId++, text: `Picture ${width} × ${height}`, png, thumb, pinned: false };
    this.items.unshift(item);
    let [count, bytes] = [0, 0];
    this.items = this.items.filter((i) => !i.png || (++count <= MAX_PICTURES && (bytes += i.png.length) <= MAX_PICTURE_BYTES));
    return true;
  }

  newest() {
    return this.items.find((i) => !i.png)?.text ?? null;
  }

  get(id) {
    return this.items.find((i) => i.id === id);
  }

  togglePin(id) {
    const item = this.get(id);
    if (item && !item.png) item.pinned = !item.pinned;
  }

  remove(id) {
    this.items = this.items.filter((i) => i.id !== id);
  }

  clearUnpinned() {
    this.items = this.items.filter((i) => i.pinned);
  }

  pinnedTexts() {
    return this.items.filter((i) => i.pinned).map((i) => i.text);
  }

  // Pinned first, then newest first. Only short previews go to the screen.
  search(query = '') {
    const q = query.trim().toLowerCase();
    const hits = q ? this.items.filter((i) => i.text.toLowerCase().includes(q)) : this.items;
    return [...hits.filter((i) => i.pinned), ...hits.filter((i) => !i.pinned)].map((i) => ({
      id: i.id,
      pinned: i.pinned,
      ...(i.png && { picture: true }),
      preview: i.text.slice(0, PREVIEW_CHARS * 2).trim().replace(/\s+/g, ' ').slice(0, PREVIEW_CHARS),
    }));
  }
}

module.exports = { History, MAX_PICTURES, MAX_ITEMS, MAX_CHARS, PREVIEW_CHARS };
