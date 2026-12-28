// A picture of the desktop (wallpaper and icons) behind the island, for the glass.
// It asks Windows for the desktop only, so other apps' windows are never read, and
// the picture is never saved or sent anywhere.
const PW_RENDERFULLCONTENT = 2;
const SRCCOPY = 0x00cc0020;
let win32;

function load() {
  const koffi = require('koffi');
  const user = koffi.load('user32.dll');
  const gdi = koffi.load('gdi32.dll');
  koffi.struct('DESK_RECT', { left: 'int32', top: 'int32', right: 'int32', bottom: 'int32' });
  koffi.struct('DESK_INFO', {
    size: 'uint32', width: 'int32', height: 'int32', planes: 'uint16', bits: 'uint16', compression: 'uint32',
    image: 'uint32', x: 'int32', y: 'int32', used: 'uint32', important: 'uint32', colors: 'uint32',
  });
  return {
    shell: user.func('intptr_t __stdcall GetShellWindow()'),
    rect: user.func('int32_t __stdcall GetWindowRect(intptr_t h, _Out_ DESK_RECT *r)'),
    print: user.func('int32_t __stdcall PrintWindow(intptr_t h, intptr_t dc, uint32_t flags)'),
    screen: user.func('intptr_t __stdcall GetDC(intptr_t h)'),
    release: user.func('int32_t __stdcall ReleaseDC(intptr_t h, intptr_t dc)'),
    dc: gdi.func('intptr_t __stdcall CreateCompatibleDC(intptr_t dc)'),
    bitmap: gdi.func('intptr_t __stdcall CreateCompatibleBitmap(intptr_t dc, int32_t w, int32_t h)'),
    select: gdi.func('intptr_t __stdcall SelectObject(intptr_t dc, intptr_t o)'),
    copy: gdi.func('int32_t __stdcall BitBlt(intptr_t to, int32_t x, int32_t y, int32_t w, int32_t h, intptr_t from, int32_t fx, int32_t fy, uint32_t how)'),
    bits: gdi.func('int32_t __stdcall GetDIBits(intptr_t dc, intptr_t bitmap, uint32_t start, uint32_t lines, _Out_ uint8_t *out, _Inout_ DESK_INFO *info, uint32_t use)'),
    remove: gdi.func('int32_t __stdcall DeleteObject(intptr_t o)'),
    removeDc: gdi.func('int32_t __stdcall DeleteDC(intptr_t dc)'),
  };
}

// `area` is in real pixels. Returns width, height and then the pixels, or null.
async function desktopPicture({ left, top, width, height }) {
  if (process.platform !== 'win32') return null;
  const w = win32 ??= load();
  const desk = w.shell();
  const r = {};
  if (!Number(desk) || !w.rect(desk, r) || r.right <= r.left) return null;
  const screen = w.screen(0);
  const [all, part] = [w.dc(screen), w.dc(screen)];
  const whole = w.bitmap(screen, r.right - r.left, r.bottom - r.top);
  const piece = w.bitmap(screen, width, height);
  const [oldAll, oldPart] = [w.select(all, whole), w.select(part, piece)];
  const out = Buffer.alloc(8 + width * height * 4);
  out.writeUInt32LE(width, 0);
  out.writeUInt32LE(height, 4);
  try {
    // Away from the main thread, because Windows needs a moment to draw it.
    const drawn = await new Promise((done) => { w.print.async(desk, all, PW_RENDERFULLCONTENT, (err, ok) => done(!err && ok)); });
    if (!drawn || !w.copy(part, 0, 0, width, height, all, left - r.left, top - r.top, SRCCOPY)) return null;
    w.select(part, oldPart);
    const info = { size: 40, width, height: -height, planes: 1, bits: 32, compression: 0, image: 0, x: 0, y: 0, used: 0, important: 0, colors: 0 };
    const pixels = Buffer.alloc(width * height * 4);
    if (!w.bits(part, piece, 0, height, pixels, info, 0)) return null;
    // Some desktops refuse, and give an empty picture.
    if (!pixels.some((v, i) => i % 4 !== 3 && v > 3)) return null;
    pixels.copy(out, 8);
    return out;
  } finally {
    w.select(all, oldAll);
    w.select(part, oldPart);
    [whole, piece].forEach(w.remove);
    [all, part].forEach(w.removeDc);
    w.release(0, screen);
  }
}

module.exports = { desktopPicture };
