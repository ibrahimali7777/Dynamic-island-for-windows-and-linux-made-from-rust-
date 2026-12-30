// Saves pinned items and the note, encrypted for the current Windows user.
const { app, safeStorage } = require('electron');
const fs = require('node:fs');
const path = require('node:path');

const DEFAULTS = { pinned: [], note: '', position: 0.5, keepClear: true, moveAside: true, autoHide: false, bigNotch: false, songs: true, levels: true, alerts: true, limits: [], folders: null, power: null, pace: 'normal' };
const file = () => path.join(app.getPath('userData'), 'island.json');

function clean(data) {
  const out = { ...DEFAULTS };
  if (Array.isArray(data.pinned)) out.pinned = data.pinned.filter((t) => typeof t === 'string');
  if (typeof data.note === 'string') out.note = data.note;
  if (data.position >= 0 && data.position <= 1) out.position = data.position;
  if (typeof data.keepClear === 'boolean') out.keepClear = data.keepClear;
  if (typeof data.moveAside === 'boolean') out.moveAside = data.moveAside;
  for (const name of ['songs', 'levels', 'alerts']) if (typeof data[name] === 'boolean') out[name] = data[name];
  if (typeof data.autoHide === 'boolean') out.autoHide = data.autoHide;
  if (typeof data.bigNotch === 'boolean') out.bigNotch = data.bigNotch;
  if (Array.isArray(data.limits)) out.limits = data.limits.filter((l) => Number.isFinite(l?.percent) && Number.isFinite(l.minutes) && Number.isFinite(l.resets));
  if (['slow', 'normal', 'fast', 'off'].includes(data.pace)) out.pace = data.pace;
  if (data.power === 'low' || data.power === 'high') out.power = data.power;
  if (Array.isArray(data.folders)) out.folders = data.folders.filter((t) => typeof t === 'string');
  return out;
}

function load() {
  try {
    const raw = JSON.parse(fs.readFileSync(file(), 'utf8'));
    if (typeof raw.encrypted !== 'string') return clean(raw); // saved by version 0.1
    return clean(JSON.parse(safeStorage.decryptString(Buffer.from(raw.encrypted, 'base64'))));
  } catch (err) {
    if (err.code !== 'ENOENT') {
      console.error('Could not read saved data:', err.message);
      // Keep the unreadable file so the next save does not destroy it.
      try { fs.renameSync(file(), `${file()}.broken`); } catch {}
    }
    return { ...DEFAULTS };
  }
}

function save(data) {
  try {
    const json = JSON.stringify(data);
    let out = json;
    if (safeStorage.isEncryptionAvailable()) {
      out = JSON.stringify({ encrypted: safeStorage.encryptString(json).toString('base64') });
    } else if (process.platform === 'win32') {
      throw new Error('encryption is unavailable'); // never write it readable on Windows
    }
    fs.writeFileSync(`${file()}.tmp`, out, { mode: 0o600 });
    fs.renameSync(`${file()}.tmp`, file());
  } catch (err) {
    console.error('Could not save:', err.message);
  }
}

module.exports = { load, save };
