// Reserves a strip at the top of the screen, the way the Windows taskbar does,
// so maximized windows start below the island instead of underneath it.
// Uses the documented Windows "appbar" feature. Does nothing on other systems.

const ABM_NEW = 0;
const ABM_REMOVE = 1;
const ABM_QUERYPOS = 2;
const ABM_SETPOS = 3;
const ABE_TOP = 1;
const ABN_POSCHANGED = 1;
const ABN_FULLSCREENAPP = 2;
const CALLBACK_MESSAGE = 0x8000 + 0x51; // private to this window

class Strip {
  constructor(win, { onMoved, onFullscreen, onShellRestart }) {
    this.supported = process.platform === 'win32';
    this.active = false; // Windows tells us about full-screen apps
    this.held = false; // and keeps the strip clear
    if (!this.supported) return;

    const koffi = require('koffi');
    const rect = koffi.struct('RECT', { left: 'int32', top: 'int32', right: 'int32', bottom: 'int32' });
    const data = koffi.struct('APPBARDATA', {
      cbSize: 'uint32', hWnd: 'uintptr_t', uCallbackMessage: 'uint32', uEdge: 'uint32', rc: rect, lParam: 'intptr_t',
    });
    this.size = koffi.sizeof(data);
    this.message = koffi.load('shell32.dll').func('uintptr_t __stdcall SHAppBarMessage(uint32_t message, _Inout_ APPBARDATA *data)');
    this.hwnd = win.getNativeWindowHandle().readBigUInt64LE();
    // A tool window never gets a button on the taskbar, also not after it was hidden.
    const user = koffi.load('user32.dll');
    const [GWL_EXSTYLE, WS_EX_TOOLWINDOW, WS_EX_APPWINDOW] = [-20, 0x80, 0x40000];
    const style = user.func('int32_t __stdcall GetWindowLongW(uintptr_t h, int32_t index)')(this.hwnd, GWL_EXSTYLE);
    user.func('int32_t __stdcall SetWindowLongW(uintptr_t h, int32_t index, int32_t value)')(this.hwnd, GWL_EXSTYLE, (style | WS_EX_TOOLWINDOW) & ~WS_EX_APPWINDOW);

    win.hookWindowMessage(CALLBACK_MESSAGE, (wParam, lParam) => {
      const event = wParam.readUInt32LE();
      const fullscreen = lParam.readUInt32LE() !== 0;
      // Explorer may be waiting for this message to return. Calling it back from
      // here could freeze both programs, so always answer later.
      if (event === ABN_POSCHANGED) {
        clearTimeout(this.moved);
        this.moved = setTimeout(() => { if (this.active) onMoved(); }, 100);
      }
      if (event === ABN_FULLSCREENAPP) setImmediate(() => { if (this.active) onFullscreen(fullscreen); });
    });
    // Explorer forgets every strip when it restarts, and announces it this way.
    const register = user.func('uint32_t __stdcall RegisterWindowMessageW(str16 name)');
    win.hookWindowMessage(register('TaskbarCreated'), () => {
      this.active = this.held = false;
      setTimeout(onShellRestart, 500);
    });
  }

  data(rc = { left: 0, top: 0, right: 0, bottom: 0 }) {
    return { cbSize: this.size, hWnd: this.hwnd, uCallbackMessage: CALLBACK_MESSAGE, uEdge: ABE_TOP, rc, lParam: 0 };
  }

  // Takes and returns real pixels. Returns where the strip starts.
  reserve({ left, top, right, height }) {
    if (!this.supported) return top;
    if (!this.active) this.listen();
    if (!this.active) return top;
    this.held = true;
    const data = this.data({ left, top, right, bottom: top + height });
    this.message(ABM_QUERYPOS, data); // moves it below a taskbar docked at the top
    data.rc.bottom = data.rc.top + height;
    // Setting an unchanged position would only make every other bar move again.
    const wanted = JSON.stringify(data.rc);
    if (wanted !== this.current) {
      this.message(ABM_SETPOS, data);
      this.current = wanted;
    }
    return data.rc.top;
  }

  // Only asks to be told about full-screen apps, without keeping any place clear.
  listen() {
    if (!this.supported || (this.active && !this.held)) return;
    this.release();
    this.active = Boolean(Number(this.message(ABM_NEW, this.data())));
    this.current = '';
  }

  release() {
    if (!this.active) return;
    this.active = this.held = false;
    clearTimeout(this.moved);
    this.message(ABM_REMOVE, this.data());
  }
}

module.exports = { Strip };
