// Says which song or video is playing, the way Windows shows it above the volume.
// Nothing is stored, and nothing leaves this computer.
const MANAGER = 'Windows.Media.Control.GlobalSystemMediaTransportControlsSessionManager';
const MAX_COVER = 4 * 1024 * 1024;
const PLAYING = 4;
let com;
let types;

function load() {
  com = require('./com');
  const { koffi, guid } = com;
  types = {
    statics: guid('2050c4ee-11a0-57de-aed7-c97c70338245'),
    stream: guid('0000000c-0000-0000-c000-000000000046'),
    open: koffi.load('shcore.dll').func('int32_t __stdcall CreateStreamOverRandomAccessStream(void *from, void *type, _Out_ void **out)'),
    read: koffi.proto('int32_t __stdcall ComRead(void *self, _Out_ uint8_t *out, uint32_t size, _Out_ uint32_t *read)'),
  };
}

class Song {
  // `tell` gets { title, artist, playing, cover } whenever something changed, or null.
  constructor(tell) {
    this.tell = tell;
    this.now = null;
    this.manager = null;
    this.on = false;
  }

  set(on) {
    if (process.platform !== 'win32' || this.on === on) return;
    this.on = on;
    clearTimeout(this.timer);
    if (on) this.look();
    else this.news(null);
  }

  async look() {
    let next = null;
    try {
      next = await this.read();
      this.failed = 0;
    } catch (err) {
      // Players come and go, so one failure means little.
      this.failed = (this.failed ?? 0) + 1;
      if (this.failed === 1) console.warn('No song:', err.message);
      if (this.manager) { com.release(this.manager); this.manager = null; }
    }
    if (!this.on) return;
    this.news(next);
    this.timer = setTimeout(() => this.look(), this.failed ? Math.min(60_000, 2000 * this.failed) : next ? 1000 : 2000);
  }

  news(next) {
    if (JSON.stringify(next) === JSON.stringify(this.now)) return;
    this.now = next;
    this.tell(next);
  }

  // The part of Windows that knows about players is only asked for once.
  async session(scope) {
    if (!com) load();
    if (!this.manager) {
      const statics = scope.keep(com.factory(MANAGER, types.statics));
      const manager = await scope.wait(scope.get(statics, 6));
      scope.held.splice(scope.held.indexOf(manager), 1);
      this.manager = manager;
    }
    return scope.get(this.manager, 6);
  }

  read() {
    return using(async (scope) => {
      const session = await this.session(scope);
      if (!session) return null;
      const playing = com.number(scope.get(session, 9), 7) === PLAYING;
      const about = await scope.wait(scope.get(session, 7));
      const title = scope.text(about, 6).trim().slice(0, 200);
      if (!title) return null;
      const artist = (scope.text(about, 9) || scope.text(about, 8) || scope.text(about, 7)).trim().slice(0, 200);
      return { title, artist, playing, cover: Boolean(scope.get(about, 15)) };
    });
  }

  // The bytes of the cover's picture file, or null.
  cover() {
    if (!this.on || !this.now?.cover) return null;
    return using(async (scope) => {
      const session = await this.session(scope);
      const about = session && await scope.wait(scope.get(session, 7));
      const picture = about && scope.get(about, 15);
      if (!picture) return null;
      const source = await scope.wait(scope.get(picture, 6));
      const out = [null];
      com.check(types.open(source, types.stream, out), 'cover');
      const stream = scope.keep(out[0]);
      const parts = [];
      const part = Buffer.alloc(64 * 1024);
      for (let size = 0; size < MAX_COVER;) {
        const got = [0];
        com.check(com.call(stream, 3, types.read, part, part.length, got), 'read');
        if (!got[0]) break;
        parts.push(Buffer.from(part.subarray(0, got[0])));
        size += got[0];
      }
      return Buffer.concat(parts);
    }).catch((err) => { console.warn('No cover:', err.message); return null; });
  }
}

const using = (work) => { if (!com) load(); return com.using(work); };

module.exports = { Song };
