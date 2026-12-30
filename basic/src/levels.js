// Notices when the volume or the brightness of the screen changes.
const POLL_MS = 120;
const DEVICE_MS = 4000; // looks this often whether other speakers are used now
const WM_POWERBROADCAST = 0x218;
const PBT_POWERSETTINGCHANGE = 0x8013;
let com;
let types;

function load() {
  com = require('./com');
  const { koffi, guid } = com;
  types = {
    list: guid('bcde0395-e52f-467c-8e3d-c4579291692e'),
    listType: guid('a95664d2-9614-4f35-a746-de8db63617e6'),
    volume: guid('5cdf2c82-841e-4546-9722-0cf74078229a'),
    speakers: koffi.proto('int32_t __stdcall ComSpeakers(void *self, int32_t flow, int32_t role, _Out_ void **out)'),
    activate: koffi.proto('int32_t __stdcall ComActivate(void *self, void *type, uint32_t where, void *options, _Out_ void **out)'),
  };
}

// `tell` gets { kind, value, muted } with a value from 0 to 100.
class Volume {
  constructor(tell) {
    this.tell = tell;
    this.volume = null;
  }

  set(on) {
    if (process.platform !== 'win32' || Boolean(this.timer) === on) return;
    clearInterval(this.timer);
    this.timer = on ? setInterval(() => this.look(), POLL_MS) : null;
    if (!on) this.forget();
  }

  forget() {
    if (this.volume) com.release(this.volume);
    this.volume = null;
    this.last = null;
  }

  // The volume of the speakers that are used now, or null if there are none.
  open() {
    if (!com) load();
    this.list ??= com.create(types.list, types.listType);
    const device = [null];
    if (com.call(this.list, 4, types.speakers, 0, 1, device) < 0) return null;
    const out = [null];
    const result = com.call(device[0], 3, types.activate, types.volume, 23, null, out);
    com.release(device[0]);
    return result < 0 ? null : out[0];
  }

  look() {
    const now = performance.now();
    try {
      if (!(now - this.openedAt < DEVICE_MS)) {
        this.openedAt = now;
        if (this.volume) com.release(this.volume);
        this.volume = this.open();
      }
      if (!this.volume) { this.last = null; return; }
      const value = Math.round(com.float(this.volume, 9) * 100);
      const muted = com.number(this.volume, 15) !== 0;
      const last = this.last;
      this.last = { value, muted };
      if (last && (last.value !== value || last.muted !== muted)) this.tell({ kind: 'volume', value, muted });
    } catch (err) {
      if (!this.warned) console.warn('No volume:', err.message);
      this.warned = true;
      this.forget();
    }
  }
}

// Windows tells the window about the brightness, the screen being on, and the power.
function watchPower(win, { onBrightness, onScreenOn }) {
  if (process.platform !== 'win32') return;
  try {
    const { koffi, guid } = require('./com');
    const BRIGHTNESS = guid('aded5e82-b909-4619-9949-f5d71dac0bcb');
    const SCREEN = guid('6fe69556-704a-47a0-8f24-c28d936fda47');
    const register = koffi.load('user32.dll').func('intptr_t __stdcall RegisterPowerSettingNotification(uintptr_t h, void *setting, uint32_t flags)');
    const known = new Set(); // the first message of each only says how it is now
    win.hookWindowMessage(WM_POWERBROADCAST, (what, where) => {
      if (what.readUInt32LE() !== PBT_POWERSETTINGCHANGE) return;
      const at = where.readBigUInt64LE();
      if (!at) return;
      const setting = Buffer.from(koffi.decode(at, 'uint8_t', 24)); // which one, its size, its value
      const value = setting.readUInt32LE(20);
      const kind = setting.subarray(0, 16).equals(SCREEN) ? 'screen' : setting.subarray(0, 16).equals(BRIGHTNESS) ? 'brightness' : '';
      if (!known.has(kind)) { known.add(kind); return; }
      if (kind === 'screen' && value === 1) onScreenOn();
      if (kind === 'brightness') onBrightness({ kind, value: Math.min(100, value) });
    });
    const h = win.getNativeWindowHandle().readBigUInt64LE();
    for (const setting of [BRIGHTNESS, SCREEN]) register(h, setting, 0);
  } catch (err) { console.warn('No brightness:', err.message); }
}

module.exports = { Volume, watchPower };
