// Clipboard history. Pure logic with no Electron code, so it can be tested
// on its own and later ported to Rust one-to-one.

const MAX_ITEMS = 100; // unpinned items kept
const MAX_CHARS = 1_000_000; // bigger copies are ignored
const PREVIEW_CHARS = 200;

class History {
  constructor(pinnedTexts = []) {
    this.nextId = 1;
    this.items = pinnedTexts.map((text) => ({ id: this.nextId++, text, pinned: true }));
  }

  // Adds text, or moves it to the front if already known. Returns true if stored.
  add(text) {
    if (!text.trim() || text.length > MAX_CHARS) return false;
    const at = this.items.findIndex((i) => i.text === text);
    const item = at >= 0 ? this.items.splice(at, 1)[0] : { id: this.nextId++, text, pinned: false };
    this.items.unshift(item);
    let unpinned = 0;
    this.items = this.items.filter((i) => i.pinned || ++unpinned <= MAX_ITEMS);
    return true;
  }

  newest() {
    return this.items[0]?.text ?? null;
  }

  get(id) {
    return this.items.find((i) => i.id === id);
  }

  togglePin(id) {
    const item = this.get(id);
    if (item) item.pinned = !item.pinned;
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
      preview: i.text.slice(0, PREVIEW_CHARS * 2).trim().replace(/\s+/g, ' ').slice(0, PREVIEW_CHARS),
    }));
  }
}

module.exports = { History, MAX_ITEMS, MAX_CHARS, PREVIEW_CHARS };
