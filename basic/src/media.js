// Presses the keyboard's media keys, which every music and video app understands.
const KEYS = { previous: 0xb1, play: 0xb3, next: 0xb0, quieter: 0xae, louder: 0xaf };
const EXTENDED = 1;
const RELEASE = 2;
let press;

function media(name) {
  if (process.platform !== 'win32' || !Object.hasOwn(KEYS, name)) return;
  press ??= require('koffi').load('user32.dll').func('void __stdcall keybd_event(uint8_t key, uint8_t scan, uint32_t flags, uintptr_t extra)');
  press(KEYS[name], 0, EXTENDED, 0);
  press(KEYS[name], 0, EXTENDED | RELEASE, 0);
}

module.exports = { media };
