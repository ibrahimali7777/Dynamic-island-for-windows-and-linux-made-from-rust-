// Moves other windows out of the open panel's way, and puts them back afterwards.
// It moves only those windows. Changing the reserved strip instead would make
// Windows rearrange the whole desktop, icons included, every time. The windows
// glide and keep their size, so the apps have nothing to redraw.

const GLIDE_MS = 240;
const STEP_MS = 8;
const SETTLE_MS = 300; // time other apps need to finish moving
const GW_HWNDNEXT = 2;
const GW_OWNER = 4;
const GWL_STYLE = -16;
const GWL_EXSTYLE = -20;
const WS_FRAME = 0x00c00000 | 0x00040000; // title bar or resizable edge
const WS_EX_TOPMOST = 0x8;
const WS_EX_TRANSPARENT = 0x20;
const WS_EX_TOOLWINDOW = 0x80;
const WS_EX_NOACTIVATE = 0x08000000;
const DWMWA_CLOAKED = 14;
// Keep the size and order, do not activate, do not wait. Chrome and Edge refuse to be moved
// while maximized if they are asked first, so the last one skips asking.
const SWP_QUIET = 0x1 | 0x4 | 0x10 | 0x4000 | 0x400;

const overlaps = (a, b) => a.left < b.right && a.right > b.left && a.top < b.bottom && a.bottom > b.top;

class Aside {
  // `zone()` is the open panel in real pixels, and where maximized windows normally start.
  constructor(zone) {
    this.zone = zone;
    this.open = false;
    this.moved = []; // { h, x, from, to, max }
    this.progress = 0; // 0: every window is in its own place, 1: all are out of the way
    this.supported = process.platform === 'win32';
    if (!this.supported) return;
    const koffi = require('koffi');
    const user = koffi.load('user32.dll');
    koffi.struct('ASIDE_RECT', { left: 'int32', top: 'int32', right: 'int32', bottom: 'int32' });
    this.shell = user.func('intptr_t __stdcall GetShellWindow()');
    this.find = user.func('intptr_t __stdcall FindWindowW(str16 name, str16 title)');
    this.top = user.func('intptr_t __stdcall GetTopWindow(intptr_t h)');
    this.next = user.func('intptr_t __stdcall GetWindow(intptr_t h, uint32_t cmd)');
    this.visible = user.func('int32_t __stdcall IsWindowVisible(intptr_t h)');
    this.minimized = user.func('int32_t __stdcall IsIconic(intptr_t h)');
    this.maximized = user.func('int32_t __stdcall IsZoomed(intptr_t h)');
    this.style = user.func('int32_t __stdcall GetWindowLongW(intptr_t h, int32_t index)');
    this.getRect = user.func('int32_t __stdcall GetWindowRect(intptr_t h, _Out_ ASIDE_RECT *r)');
    this.processOf = user.func('uint32_t __stdcall GetWindowThreadProcessId(intptr_t h, _Out_ uint32_t *pid)');
    this.setPos = user.func('int32_t __stdcall SetWindowPos(intptr_t h, intptr_t after, int32_t x, int32_t y, int32_t w, int32_t hgt, uint32_t flags)');
    this.attribute = koffi.load('dwmapi.dll').func('int32_t __stdcall DwmGetWindowAttribute(intptr_t h, uint32_t name, _Out_ uint32_t *value, uint32_t size)');
  }

  rect(h) {
    const r = {};
    return this.getRect(h, r) ? r : null;
  }

  // Other apps' ordinary windows that are not minimized.
  windows() {
    const found = [];
    let h = this.top(0);
    for (let i = 0; Number(h) && i < 5000; i++, h = this.next(h, GW_HWNDNEXT)) {
      if (!this.visible(h) || this.minimized(h) || Number(this.next(h, GW_OWNER))) continue;
      if (!(this.style(h, GWL_STYLE) & WS_FRAME) || this.style(h, GWL_EXSTYLE) & WS_EX_TOOLWINDOW) continue;
      const pid = [0];
      this.processOf(h, pid);
      if (pid[0] === process.pid) continue; // the island must not push itself away
      const rect = this.cloaked(h) ? null : this.rect(h);
      if (rect) found.push({ h, rect, max: Boolean(this.maximized(h)) });
    }
    return found;
  }

  // True if a full-screen app covers this whole screen, in real pixels. Looks at the
  // windows from front to back; the first ordinary one in the middle decides.
  fullscreen(screen) {
    if (!this.supported) return false;
    const middle = { left: (screen.left + screen.right) / 2, top: (screen.top + screen.bottom) / 2 };
    middle.right = middle.left + 1;
    middle.bottom = middle.top + 1;
    const desktop = [this.shell(), this.find('Progman', null), this.find('WorkerW', null)].map(Number);
    let h = this.top(0);
    for (let i = 0; Number(h) && i < 5000; i++, h = this.next(h, GW_HWNDNEXT)) {
      if (!this.visible(h) || this.minimized(h) || desktop.includes(Number(h))) continue;
      if (this.style(h, GWL_EXSTYLE) & (WS_EX_TOOLWINDOW | WS_EX_NOACTIVATE | WS_EX_TRANSPARENT)) continue;
      const r = this.rect(h);
      if (!r || !overlaps(r, middle) || this.cloaked(h) || Number(this.next(h, GW_OWNER))) continue; // not the dialogs in front of it
      return r.left <= screen.left && r.top <= screen.top && r.right >= screen.right && r.bottom >= screen.bottom
        && !(this.maximized(h) && this.style(h, GWL_STYLE) & WS_FRAME);
    }
    return false;
  }

  // Hidden by Windows itself, for example because it was left on another desktop.
  cloaked(h) {
    const value = [0];
    this.attribute(h, DWMWA_CLOAKED, value, 4);
    return Boolean(value[0]);
  }

  // True while another window can cover this one, although it should always be on top.
  buried(h) {
    return !(this.style(h, GWL_EXSTYLE) & WS_EX_TOPMOST);
  }

  // True if another app's window reaches into this area. Nothing is known while
  // windows are out of the way, because they will come back.
  covers(area) {
    if (!this.supported || this.open || this.moved.length) return null;
    return this.windows().some(({ rect }) => overlaps(rect, area));
  }

  set(open) {
    if (!this.supported || this.open === open) return;
    this.open = open;
    if (open && !this.moved.length) this.collect();
    // Leave alone any window that was moved, closed or minimized since.
    if (!open && this.progress === 1 && performance.now() - this.last > SETTLE_MS) this.moved = this.moved.filter((m) => this.usable(m) && this.rect(m.h).top === m.to && this.rect(m.h).left === m.x);
    if (!this.timer) { this.last = performance.now(); this.step(); }
  }

  collect() {
    const zone = this.zone();
    for (const { h, rect, max } of this.windows()) {
      if (!overlaps(rect, zone)) continue;
      // A maximized window hangs over the edge a little.
      const edge = max ? Math.min(20, Math.max(0, zone.workTop - rect.top)) : 0;
      this.moved.push({ h, x: rect.left, from: rect.top, to: zone.bottom - edge, max });
    }
  }

  usable({ h, max }) {
    return this.rect(h) && !this.minimized(h) && Boolean(this.maximized(h)) === max;
  }

  // One small step of the glide. Changing direction half-way simply turns it round.
  step() {
    const now = performance.now();
    const change = (now - this.last) / GLIDE_MS;
    this.last = now;
    this.progress = Math.min(1, Math.max(0, this.progress + (this.open ? change : -change)));
    const eased = this.progress * this.progress * (3 - 2 * this.progress);
    for (const m of this.moved) if (this.usable(m)) this.place(m.h, m.x, Math.round(m.from + (m.to - m.from) * eased));
    if (this.progress === (this.open ? 1 : 0)) {
      this.timer = null;
      if (!this.open) this.moved = [];
    } else this.timer = setTimeout(() => this.step(), STEP_MS);
  }

  place(h, x, y) {
    this.setPos(h, 0, x, y, 0, 0, SWP_QUIET);
  }

  // At once, for when the app closes.
  putBack() {
    clearTimeout(this.timer);
    for (const m of this.moved) if (this.usable(m)) this.place(m.h, m.x, m.from);
    this.moved = [];
  }
}

module.exports = { Aside };
