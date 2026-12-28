//! The few Windows functions the island needs, wrapped so the rest stays safe code.

use std::sync::mpsc::Sender;
use windows::core::{w, Result, HSTRING, PCWSTR};
use windows::Win32::Foundation::*;
use windows::Win32::Graphics::Dwm::{DwmGetWindowAttribute, DWMWA_CLOAKED};
use windows::Win32::Graphics::Gdi::{
    CreateRoundRectRgn, GetMonitorInfoW, GetStockObject, MonitorFromPoint, SetWindowRgn, UpdateWindow, BLACK_BRUSH, HBRUSH, MONITORINFO,
    MONITOR_DEFAULTTOPRIMARY,
};
use windows::Win32::Security::Cryptography::{CryptProtectData, CryptUnprotectData, CRYPTPROTECT_UI_FORBIDDEN, CRYPT_INTEGER_BLOB};
use windows::Win32::System::DataExchange::*;
use windows::Win32::System::Memory::*;
use windows::Win32::System::Ole::CF_UNICODETEXT;
use windows::Win32::System::Threading::{CreateMutexW, GetCurrentProcessId};
use windows::Win32::UI::HiDpi::{GetDpiForSystem, GetDpiForWindow};
use windows::Win32::UI::Input::KeyboardAndMouse::*;
use windows::Win32::UI::Shell::*;
use windows::Win32::UI::WindowsAndMessaging::*;

/// Things Windows tells us about.
#[derive(Debug, PartialEq)]
pub enum Event {
    Clipboard,
    Hotkey,
    Layout,
    Fullscreen(bool),
    ShellRestarted,
    Show,
    /// The page opened or closed its panel.
    Panel(bool),
    /// The panel is open, whether or not windows should move for it.
    Open(bool),
}

const STRIP_MESSAGE: u32 = WM_APP + 0x51;
const SUBCLASS_ID: usize = 1;

struct Hook {
    events: Sender<Event>,
    taskbar_created: u32,
    show: u32,
}

/// Runs inside Windows' own message handling, so it only passes the news on.
/// Calling Explorer back from here could freeze both programs.
unsafe extern "system" fn on_message(hwnd: HWND, msg: u32, w: WPARAM, l: LPARAM, _: usize, data: usize) -> LRESULT {
    // SAFETY: `watch` leaks this Hook, so it lives as long as the program.
    let hook = unsafe { &*(data as *const Hook) };
    let event = match msg {
        WM_CLIPBOARDUPDATE => Some(Event::Clipboard),
        WM_HOTKEY => Some(Event::Hotkey),
        WM_DISPLAYCHANGE | WM_DPICHANGED => Some(Event::Layout),
        STRIP_MESSAGE if w.0 as u32 == ABN_POSCHANGED => Some(Event::Layout),
        STRIP_MESSAGE if w.0 as u32 == ABN_FULLSCREENAPP => Some(Event::Fullscreen(l.0 != 0)),
        m if m == hook.taskbar_created => Some(Event::ShellRestarted),
        m if m == hook.show => Some(Event::Show),
        _ => None,
    };
    if let Some(event) = event {
        let _ = hook.events.send(event);
    }
    unsafe { DefSubclassProc(hwnd, msg, w, l) }
}

fn show_message() -> u32 {
    unsafe { RegisterWindowMessageW(w!("DynamicIslandRustShow")) }
}

/// Passed to a copy that takes over from this one.
const AGAIN: &str = "--again";

pub fn start_again() -> bool {
    std::env::current_exe().and_then(|exe| std::process::Command::new(exe).arg(AGAIN).spawn()).is_ok()
}

/// Presses the keyboard's media keys, which every music and video app understands.
pub fn press_media_key(name: &str) {
    let key = match name {
        "previous" => VK_MEDIA_PREV_TRACK,
        "play" => VK_MEDIA_PLAY_PAUSE,
        "next" => VK_MEDIA_NEXT_TRACK,
        "quieter" => VK_VOLUME_DOWN,
        "louder" => VK_VOLUME_UP,
        _ => return,
    };
    let press = |flags| INPUT {
        r#type: INPUT_KEYBOARD,
        Anonymous: INPUT_0 { ki: KEYBDINPUT { wVk: key, dwFlags: KEYEVENTF_EXTENDEDKEY | flags, ..Default::default() } },
    };
    unsafe { SendInput(&[press(KEYBD_EVENT_FLAGS(0)), press(KEYEVENTF_KEYUP)], size_of::<INPUT>() as i32) };
}

/// Returns false, and asks the running copy to appear, if one is already open.
pub fn first_copy() -> bool {
    unsafe {
        // The handle stays open on purpose: Windows closes it when the app ends.
        let mut mutex = CreateMutexW(None, false, w!("DynamicIslandRustRunning"));
        let mut running = mutex.is_ok() && GetLastError() == ERROR_ALREADY_EXISTS;
        // After "Restart", the old copy needs a moment to close.
        for _ in 0..50 {
            if !running || !std::env::args().any(|a| a == AGAIN) {
                break;
            }
            if let Ok(old) = mutex {
                let _ = CloseHandle(old);
            }
            std::thread::sleep(std::time::Duration::from_millis(100));
            mutex = CreateMutexW(None, false, w!("DynamicIslandRustRunning"));
            running = mutex.is_ok() && GetLastError() == ERROR_ALREADY_EXISTS;
        }
        if running {
            let _ = PostMessageW(Some(HWND_BROADCAST), show_message(), WPARAM(0), LPARAM(0));
            return false;
        }
    }
    true
}

pub fn watch(hwnd: HWND, events: Sender<Event>) -> Result<()> {
    unsafe {
        let hook = Hook { events, taskbar_created: RegisterWindowMessageW(w!("TaskbarCreated")), show: show_message() };
        let data = Box::into_raw(Box::new(hook)) as usize;
        SetWindowSubclass(hwnd, Some(on_message), SUBCLASS_ID, data).ok()?;
        AddClipboardFormatListener(hwnd)?;
        if RegisterHotKey(Some(hwnd), 1, MOD_CONTROL | MOD_SHIFT | MOD_NOREPEAT, VK_SPACE.0.into()).is_err() {
            eprintln!("Ctrl+Shift+Space is already used by another app.");
        }
    }
    Ok(())
}

// ---------- Clipboard ----------

struct OpenedClipboard;

impl OpenedClipboard {
    /// Another app can hold the clipboard for a moment, so try a few times.
    fn new(owner: Option<HWND>) -> Result<Self> {
        for _ in 0..9 {
            if unsafe { OpenClipboard(owner) }.is_ok() {
                return Ok(Self);
            }
            std::thread::sleep(std::time::Duration::from_millis(10));
        }
        unsafe { OpenClipboard(owner) }.map(|_| Self)
    }
}

impl Drop for OpenedClipboard {
    fn drop(&mut self) {
        let _ = unsafe { CloseClipboard() };
    }
}

/// The copied text, or None if there is none or a password manager marked it private.
pub fn read_clipboard(max_units: usize) -> Result<Option<String>> {
    unsafe {
        for name in [w!("ExcludeClipboardContentFromMonitorProcessing"), w!("CanIncludeInClipboardHistory"), w!("Clipboard Viewer Ignore")] {
            if IsClipboardFormatAvailable(RegisterClipboardFormatW(name)).is_ok() {
                return Ok(None);
            }
        }
        if IsClipboardFormatAvailable(CF_UNICODETEXT.0.into()).is_err() {
            return Ok(None);
        }
        let _open = OpenedClipboard::new(None)?;
        let memory = HGLOBAL(GetClipboardData(CF_UNICODETEXT.0.into())?.0);
        let units = GlobalSize(memory) / 2;
        let start = GlobalLock(memory) as *const u16;
        if start.is_null() {
            return Ok(None);
        }
        // SAFETY: Windows keeps this block valid until GlobalUnlock; `units` is its size.
        let all = std::slice::from_raw_parts(start, units);
        let end = all.iter().position(|&u| u == 0).unwrap_or(units);
        let text = (end <= max_units).then(|| String::from_utf16_lossy(&all[..end]));
        let _ = GlobalUnlock(memory);
        Ok(text)
    }
}

pub fn write_clipboard(owner: HWND, text: &str) -> Result<()> {
    let units: Vec<u16> = text.encode_utf16().chain([0]).collect();
    unsafe {
        let _open = OpenedClipboard::new(Some(owner))?;
        let memory = GlobalAlloc(GMEM_MOVEABLE, units.len() * 2)?;
        let start = GlobalLock(memory) as *mut u16;
        if start.is_null() {
            let _ = GlobalFree(Some(memory));
            return Err(windows::core::Error::from_thread());
        }
        std::ptr::copy_nonoverlapping(units.as_ptr(), start, units.len());
        let _ = GlobalUnlock(memory);
        EmptyClipboard()?;
        // From here Windows owns the memory, unless this fails.
        if let Err(err) = SetClipboardData(CF_UNICODETEXT.0.into(), Some(HANDLE(memory.0))) {
            let _ = GlobalFree(Some(memory));
            return Err(err);
        }
    }
    Ok(())
}

// ---------- Strip kept clear at the top of the screen ----------

#[derive(Default)]
pub struct Strip {
    active: bool,
    current: RECT,
}

impl Strip {
    fn send(hwnd: HWND, message: u32, rc: RECT) -> (usize, RECT) {
        let mut data = APPBARDATA {
            cbSize: size_of::<APPBARDATA>() as u32,
            hWnd: hwnd,
            uCallbackMessage: STRIP_MESSAGE,
            uEdge: ABE_TOP,
            rc,
            lParam: LPARAM(0),
        };
        (unsafe { SHAppBarMessage(message, &mut data) }, data.rc)
    }

    /// Returns where the strip starts, in real pixels.
    pub fn reserve(&mut self, hwnd: HWND, screen: RECT, height: i32) -> i32 {
        if !self.active {
            if Self::send(hwnd, ABM_NEW, RECT::default()).0 == 0 {
                return screen.top;
            }
            self.active = true;
            self.current = RECT::default();
        }
        // Windows moves the wish below a taskbar docked at the top.
        let wish = RECT { bottom: screen.top + height, ..screen };
        let (_, mut rc) = Self::send(hwnd, ABM_QUERYPOS, wish);
        rc.bottom = rc.top + height;
        // Setting an unchanged position would only make every other bar move again.
        if rc != self.current {
            Self::send(hwnd, ABM_SETPOS, rc);
            self.current = rc;
        }
        rc.top
    }

    pub fn release(&mut self, hwnd: HWND) {
        if self.active {
            self.active = false;
            Self::send(hwnd, ABM_REMOVE, RECT::default());
        }
    }

    /// Explorer forgets every strip when it restarts.
    pub fn forget(&mut self) {
        self.active = false;
    }
}

// ---------- Window ----------

pub fn screen() -> RECT {
    unsafe {
        let mut info = MONITORINFO { cbSize: size_of::<MONITORINFO>() as u32, ..Default::default() };
        let _ = GetMonitorInfoW(MonitorFromPoint(POINT::default(), MONITOR_DEFAULTTOPRIMARY), &mut info);
        info.rcMonitor
    }
}

pub fn scale(hwnd: HWND) -> f64 {
    f64::from(unsafe { GetDpiForWindow(hwnd) }.max(96)) / 96.0
}

pub fn cursor() -> POINT {
    let mut p = POINT::default();
    let _ = unsafe { GetCursorPos(&mut p) };
    p
}

pub fn bounds(hwnd: HWND) -> Option<RECT> {
    let mut r = RECT::default();
    unsafe { IsWindowVisible(hwnd).as_bool() && GetWindowRect(hwnd, &mut r).is_ok() }.then_some(r)
}

pub fn place(hwnd: HWND, x: i32, y: i32, width: i32, height: i32) {
    let _ = unsafe { SetWindowPos(hwnd, Some(HWND_TOPMOST), x, y, width, height, SWP_NOACTIVATE) };
}

pub fn show(hwnd: HWND, visible: bool) {
    let _ = unsafe { ShowWindow(hwnd, if visible { SW_SHOWNOACTIVATE } else { SW_HIDE }) };
}

pub fn foreground() -> HWND {
    unsafe { GetForegroundWindow() }
}

pub fn set_foreground(hwnd: HWND) {
    let _ = unsafe { SetForegroundWindow(hwnd) };
}

/// Other apps' ordinary windows that are not minimized.
fn ordinary_windows() -> Vec<(HWND, RECT)> {
    let mut found = vec![];
    unsafe {
        let mut next = GetTopWindow(None);
        for _ in 0..5000 {
            let Ok(h) = next else { break };
            next = GetWindow(h, GW_HWNDNEXT);
            let style = WINDOW_STYLE(GetWindowLongW(h, GWL_STYLE) as u32);
            let ex_style = WINDOW_EX_STYLE(GetWindowLongW(h, GWL_EXSTYLE) as u32);
            let framed = style.0 & (WS_CAPTION | WS_THICKFRAME).0 != 0;
            let mut owner = 0;
            GetWindowThreadProcessId(h, Some(&mut owner));
            // Without this the island would push itself away.
            if owner == GetCurrentProcessId() || !movable(h) || !framed || ex_style.contains(WS_EX_TOOLWINDOW) || GetWindow(h, GW_OWNER).is_ok() {
                continue;
            }
            let mut cloaked = 0u32;
            let _ = DwmGetWindowAttribute(h, DWMWA_CLOAKED, (&raw mut cloaked).cast(), 4);
            if let Some(rect) = bounds(h).filter(|_| cloaked == 0) {
                found.push((h, rect));
            }
        }
    }
    found
}

fn movable(h: HWND) -> bool {
    unsafe { IsWindowVisible(h).as_bool() && !IsIconic(h).as_bool() }
}

fn put(h: HWND, r: RECT) {
    // Chrome and Edge refuse to be moved while maximized if they are asked first,
    // so the last one skips asking.
    let quiet = SWP_NOZORDER | SWP_NOACTIVATE | SWP_ASYNCWINDOWPOS | SWP_NOSENDCHANGING;
    let _ = unsafe { SetWindowPos(h, None, r.left, r.top, r.right - r.left, r.bottom - r.top, quiet) };
}

fn overlaps(a: RECT, b: RECT) -> bool {
    a.left < b.right && a.right > b.left && a.top < b.bottom && a.bottom > b.top
}

/// True if another app's window reaches into this area.
pub fn covers(area: RECT) -> bool {
    ordinary_windows().into_iter().any(|(_, r)| overlaps(r, area))
}

struct Moved {
    window: HWND,
    from: RECT,
    to: RECT,
    maximized: bool,
}

/// Moves other windows out of the open panel's way, and puts them back afterwards.
/// It moves only those windows. Changing the reserved strip instead would make
/// Windows rearrange the whole desktop, icons included, every time.
#[derive(Default)]
pub struct Aside(Vec<Moved>);

impl Aside {
    pub fn push(&mut self, zone: RECT) {
        let mut work = RECT::default();
        let _ = unsafe { SystemParametersInfoW(SPI_GETWORKAREA, 0, Some((&raw mut work).cast()), Default::default()) };
        for (window, from) in ordinary_windows() {
            if !overlaps(from, zone) {
                continue;
            }
            let maximized = unsafe { IsZoomed(window).as_bool() };
            let mut to = from;
            if maximized {
                // It hangs over the edge a little, and keeps its bottom where it is.
                to.top = zone.bottom - (work.top - from.top).clamp(0, 20);
            } else {
                to.top = zone.bottom;
                to.bottom += to.top - from.top;
            }
            put(window, to);
            self.0.push(Moved { window, from, to, maximized });
        }
    }

    /// Leaves alone any window the user has moved since.
    pub fn put_back(&mut self) {
        for Moved { window, from, to, maximized } in self.0.drain(..) {
            let same = bounds(window).is_some_and(|at| (at.left, at.top) == (to.left, to.top));
            if same && movable(window) && unsafe { IsZoomed(window).as_bool() } == maximized {
                put(window, from);
            }
        }
    }
}

/// Opens a folder in File Explorer.
pub fn open_folder(folder: &std::path::Path) -> bool {
    let done = unsafe { ShellExecuteW(None, w!("explore"), &HSTRING::from(folder), None, None, SW_SHOWNORMAL) };
    done.0 as usize > 32
}

// ---------- Quick-start pill ----------
// The web view takes a moment to start, so Windows draws the resting island until then.

const SPLASH: PCWSTR = w!("DynamicIslandRustSplash");

unsafe extern "system" fn on_splash(hwnd: HWND, msg: u32, w: WPARAM, l: LPARAM) -> LRESULT {
    if msg == WM_TIMER {
        let _ = unsafe { DestroyWindow(hwnd) };
        return LRESULT(0);
    }
    unsafe { DefWindowProcW(hwnd, msg, w, l) }
}

pub fn start_splash(position: f64, window_width: f64) {
    unsafe {
        let class = WNDCLASSW { lpfnWndProc: Some(on_splash), hbrBackground: HBRUSH(GetStockObject(BLACK_BRUSH).0), lpszClassName: SPLASH, ..Default::default() };
        RegisterClassW(&class);
        // Same place and size as the resting island in style.css.
        let screen = screen();
        let scale = f64::from(GetDpiForSystem()) / 96.0;
        let px = |v: f64| (v * scale).round() as i32;
        let (width, height) = (px(108.0), px(30.0));
        let room = f64::from(screen.right - screen.left) - window_width * scale;
        let x = screen.left + (room.max(0.0) * position + (window_width.min(f64::from(screen.right - screen.left) / scale) * scale - f64::from(width)) / 2.0).round() as i32;
        let style = WS_EX_TOPMOST | WS_EX_TOOLWINDOW | WS_EX_NOACTIVATE | WS_EX_TRANSPARENT;
        let Ok(hwnd) = CreateWindowExW(style, SPLASH, w!(""), WS_POPUP, x, screen.top + px(5.0), width, height, None, None, None, None) else {
            return;
        };
        SetWindowRgn(hwnd, Some(CreateRoundRectRgn(0, 0, width + 1, height + 1, height, height)), false);
        let _ = ShowWindow(hwnd, SW_SHOWNOACTIVATE);
        let _ = UpdateWindow(hwnd);
    }
}

/// Leaves a short overlap, so the real island is on screen before this goes.
pub fn end_splash() {
    unsafe {
        if let Ok(hwnd) = FindWindowW(SPLASH, None) {
            SetTimer(Some(hwnd), 1, 200, None);
        }
    }
}

// ---------- Encryption tied to the current Windows user ----------

fn crypt(input: &[u8], protect: bool) -> Result<Vec<u8>> {
    unsafe {
        let data = CRYPT_INTEGER_BLOB { cbData: input.len() as u32, pbData: input.as_ptr() as *mut u8 };
        let mut out = CRYPT_INTEGER_BLOB::default();
        if protect {
            CryptProtectData(&data, PCWSTR::null(), None, None, None, CRYPTPROTECT_UI_FORBIDDEN, &mut out)?;
        } else {
            CryptUnprotectData(&data, None, None, None, None, CRYPTPROTECT_UI_FORBIDDEN, &mut out)?;
        }
        // SAFETY: on success Windows filled `out`, and it is ours to free.
        let result = std::slice::from_raw_parts(out.pbData, out.cbData as usize).to_vec();
        let _ = LocalFree(Some(HLOCAL(out.pbData.cast())));
        Ok(result)
    }
}

pub fn encrypt(data: &[u8]) -> Result<Vec<u8>> {
    crypt(data, true)
}

pub fn decrypt(data: &[u8]) -> Result<Vec<u8>> {
    crypt(data, false)
}

pub fn error_box(text: &str) {
    unsafe { MessageBoxW(None, &HSTRING::from(text), w!("Dynamic Island"), MB_ICONERROR) };
}
