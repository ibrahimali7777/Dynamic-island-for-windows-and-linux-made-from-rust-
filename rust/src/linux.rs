//! The Linux side. The island is a "dock" window, the kind desktops use for panels,
//! so the desktop itself keeps it on top, below full-screen apps, and out of the
//! way of maximized windows. It runs through X11 (XWayland on Wayland desktops),
//! because Wayland gives ordinary apps no way to place a window.

use gtk::gdk::{self, prelude::*};
use gtk::gio;
use gtk::prelude::*;
use island_core::{History, Preview, Tool, Usage, MAX_CHARS};
use serde::{Deserialize, Serialize};
use std::fs;
use std::io::{Read, Write};
use std::os::unix::fs::{DirBuilderExt, OpenOptionsExt};
use std::os::unix::net::{UnixListener, UnixStream};
use std::path::{Path, PathBuf};
use std::sync::{Mutex, MutexGuard};
use std::time::{Duration, SystemTime, UNIX_EPOCH};
use tauri::webview::{NewWindowResponse, WebviewWindowBuilder};
use tauri::{AppHandle, Emitter, Manager, State, WebviewUrl, WebviewWindow};

const WIDTH: i32 = 500;
const HEIGHT: i32 = 300;
const STRIP: i32 = 50; // height kept clear for the island
const PANEL_HEIGHT: i32 = 256; // the open panel in style.css, with a small gap below
const NOTE_CHARS: usize = 200_000;
/// Password managers add this to copies that must not be recorded.
const PRIVATE_FORMAT: &str = "x-kde-passwordManagerHint";

#[derive(Serialize, Deserialize)]
#[serde(default)]
struct Saved {
    pinned: Vec<String>,
    note: String,
    position: f64, // 0 is far left, 1 is far right
    keep_clear: bool,
    move_aside: bool,
    folders: Option<Vec<PathBuf>>,
    power: Option<Power>, // None until chosen
}

/// How strong the user's PC is.
#[derive(Serialize, Deserialize, Clone, Copy)]
#[serde(rename_all = "lowercase")]
enum Power {
    Low,
    High,
}

impl Default for Saved {
    fn default() -> Self {
        Self { pinned: vec![], note: String::new(), position: 0.5, keep_clear: true, move_aside: true, folders: None, power: None }
    }
}

struct Island {
    file: PathBuf,
    saved: Saved,
    history: History,
    paused: bool,
    own_copy: Option<String>,
    drag: Option<(i32, f64)>,
    panel_open: bool,
    /// Height of the desktop's own top bar.
    bar: i32,
}

type Shared<'a> = State<'a, Mutex<Island>>;

fn lock<'a>(state: &'a Shared) -> MutexGuard<'a, Island> {
    state.lock().unwrap_or_else(|e| e.into_inner())
}

fn monitor() -> Option<gdk::Monitor> {
    let display = gdk::Display::default()?;
    display.primary_monitor().or_else(|| display.monitor(0))
}

fn pointer_x() -> Option<i32> {
    Some(gdk::Display::default()?.default_seat()?.pointer()?.position().1)
}

impl Island {
    fn load(file: PathBuf) -> Self {
        let mut saved = match fs::read(&file) {
            Ok(json) => serde_json::from_slice(&json).unwrap_or_else(|_| {
                // Keep the unreadable file so the next save does not destroy it.
                let _ = fs::rename(&file, file.with_extension("broken"));
                Saved::default()
            }),
            Err(_) => Saved::default(),
        };
        if !(0.0..=1.0).contains(&saved.position) {
            saved.position = 0.5;
        }
        let history = History::new(saved.pinned.clone());
        Self { file, saved, history, paused: false, own_copy: None, drag: None, panel_open: false, bar: 0 }
    }

    /// The file can only be read by its owner.
    fn save(&mut self) {
        self.saved.pinned = self.history.pinned_texts();
        let result = (|| -> Result<(), Box<dyn std::error::Error>> {
            let temp = self.file.with_extension("tmp");
            let _ = fs::remove_file(&temp);
            let mut out = fs::OpenOptions::new().write(true).create_new(true).mode(0o600).open(&temp)?;
            out.write_all(&serde_json::to_vec(&self.saved)?)?;
            Ok(fs::rename(&temp, &self.file)?)
        })();
        if let Err(err) = result {
            eprintln!("Could not save: {err}");
        }
    }

    fn place(&self, window: &gtk::ApplicationWindow) {
        let Some(screen) = monitor().map(|m| m.geometry()) else { return };
        let room = f64::from((screen.width() - WIDTH).max(0));
        window.move_(screen.x() + (room * self.saved.position).round() as i32, screen.y() + self.bar);
    }

    /// Asks the desktop to keep maximized windows below the island.
    fn reserve(&self, window: &gtk::ApplicationWindow) {
        let (Some(surface), Some(monitor)) = (window.window(), monitor()) else { return };
        let screen = monitor.geometry();
        let scale = surface.scale_factor();
        let height = if self.panel_open { PANEL_HEIGHT } else { STRIP };
        let top = if self.saved.keep_clear { (screen.y() + self.bar + height) * scale } else { 0 };
        // left, right, top, bottom, then the start and end of each along its edge
        let mut strut = [0; 12];
        strut[2] = top as _;
        strut[8] = (screen.x() * scale) as _;
        strut[9] = ((screen.x() + screen.width()) * scale - 1) as _;
        for (name, values) in [("_NET_WM_STRUT_PARTIAL", &strut[..]), ("_NET_WM_STRUT", &strut[..4])] {
            let (name, kind) = (gdk::Atom::intern(name), gdk::Atom::intern("CARDINAL"));
            gdk::property_change(&surface, &name, &kind, 32, gdk::PropMode::Replace, gdk::ChangeData::ULongs(values));
        }
    }
}

// ---------- Commands the page can call ----------

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct PageState {
    note: String,
    paused: bool,
    keep_clear: bool,
    move_aside: bool,
    power: Option<Power>,
}

#[tauri::command]
fn state(island: Shared) -> PageState {
    let island = lock(&island);
    PageState { note: island.saved.note.clone(), paused: island.paused, keep_clear: island.saved.keep_clear, move_aside: island.saved.move_aside, power: island.saved.power }
}

#[tauri::command]
fn search(island: Shared, query: String) -> Vec<Preview> {
    lock(&island).history.search(&query)
}

#[tauri::command]
fn copy(island: Shared, id: u32) -> bool {
    let mut guard = lock(&island);
    let Some(text) = guard.history.text(id).map(str::to_owned) else { return false };
    guard.own_copy = Some(text.clone());
    guard.history.add(text.clone());
    drop(guard);
    gtk::Clipboard::get(&gdk::SELECTION_CLIPBOARD).set_text(&text);
    true
}

#[tauri::command]
fn pin(island: Shared, id: u32) {
    let mut island = lock(&island);
    island.history.toggle_pin(id);
    island.save();
}

#[tauri::command]
fn remove(island: Shared, id: u32) {
    let mut island = lock(&island);
    island.history.remove(id);
    island.save();
}

#[tauri::command]
fn clear(island: Shared) {
    lock(&island).history.clear_unpinned();
}

#[tauri::command]
fn pause(island: Shared, on: bool) {
    lock(&island).paused = on;
}

#[tauri::command]
fn save_note(island: Shared, text: String) {
    let mut island = lock(&island);
    island.saved.note = text.chars().take(NOTE_CHARS).collect();
    island.save();
}

#[tauri::command]
fn set_keep_clear(window: WebviewWindow, island: Shared, on: bool) {
    let mut island = lock(&island);
    island.saved.keep_clear = on;
    if let Ok(window) = window.gtk_window() {
        island.reserve(&window);
    }
    island.save();
}

#[tauri::command]
fn set_move_aside(window: WebviewWindow, island: Shared, on: bool) {
    let mut island = lock(&island);
    island.saved.move_aside = on;
    island.panel_open = on; // the switch is inside the open panel
    if let Ok(window) = window.gtk_window() {
        island.reserve(&window);
    }
    island.save();
}

#[tauri::command]
fn set_power(island: Shared, value: Power) {
    let mut island = lock(&island);
    island.saved.power = Some(value);
    island.save();
}

/// Runs off the main thread, because a week of logs can take a moment.
#[tauri::command(async)]
fn usage(usage: State<Mutex<Usage>>) -> Vec<Tool> {
    let now = SystemTime::now().duration_since(UNIX_EPOCH).unwrap_or_default().as_secs_f64();
    usage.lock().unwrap_or_else(|e| e.into_inner()).read(now)
}

#[tauri::command]
fn panel_open(window: WebviewWindow, island: Shared, open: bool) {
    let mut island = lock(&island);
    let open = open && island.saved.move_aside;
    if open != island.panel_open {
        island.panel_open = open;
        if let Ok(window) = window.gtk_window() {
            island.reserve(&window);
        }
    }
}

#[tauri::command]
fn centre(window: WebviewWindow, island: Shared) {
    let mut island = lock(&island);
    island.saved.position = 0.5;
    if let Ok(window) = window.gtk_window() {
        island.place(&window);
    }
    island.save();
}

#[tauri::command]
fn quit(app: AppHandle) {
    app.exit(0);
}

#[tauri::command]
fn folders(island: Shared) -> Vec<String> {
    let name = |f: &PathBuf| f.file_name().unwrap_or(f.as_os_str()).to_string_lossy().into_owned();
    lock(&island).saved.folders.iter().flatten().map(name).collect()
}

/// The picker keeps the app running while it is open, so nothing is locked meanwhile.
#[tauri::command]
fn add_folder(island: Shared) -> bool {
    let picker = gtk::FileChooserNative::new(
        Some("Add a folder"), None::<&gtk::Window>, gtk::FileChooserAction::SelectFolder, Some("Add"), None,
    );
    let chosen = picker.run() == gtk::ResponseType::Accept;
    let Some(folder) = picker.filename().filter(|_| chosen) else { return false };
    let mut island = lock(&island);
    let folders = island.saved.folders.get_or_insert_default();
    folders.retain(|f| *f != folder);
    folders.insert(0, folder);
    island.save();
    true
}

/// Only ever opens folders, never a program.
#[tauri::command]
fn open_folder(island: Shared, index: usize) -> bool {
    let folder = lock(&island).saved.folders.as_ref().and_then(|f| f.get(index)).cloned();
    folder.filter(|f| f.is_dir()).is_some_and(|f| {
        gio::AppInfo::launch_default_for_uri(&gio::File::for_path(f).uri(), None::<&gio::AppLaunchContext>).is_ok()
    })
}

#[tauri::command]
fn remove_folder(island: Shared, index: usize) {
    let mut island = lock(&island);
    if let Some(folders) = island.saved.folders.as_mut().filter(|f| index < f.len()) {
        folders.remove(index);
        island.save();
    }
}

/// The parts of the window that are drawn. Clicks anywhere else reach the window below.
#[tauri::command]
fn set_shape(window: WebviewWindow, parts: Vec<[i32; 4]>) {
    let Ok(window) = window.gtk_window() else { return };
    let region = gtk::cairo::Region::create();
    for [x, y, width, height] in parts {
        let _ = region.union_rectangle(&gtk::cairo::RectangleInt::new(x, y, width, height));
    }
    window.input_shape_combine_region(Some(&region));
}

/// The island takes the keyboard only for typing, so copying leaves your app in charge.
#[tauri::command]
fn focus(window: WebviewWindow) {
    if let Ok(window) = window.gtk_window() {
        window.set_accept_focus(true);
        window.present_with_time(gdk::ffi::GDK_CURRENT_TIME as u32);
    }
}

/// Hiding for an instant makes the desktop give the keyboard back to the last app.
#[tauri::command]
fn blur(window: WebviewWindow, island: Shared) {
    let Ok(window) = window.gtk_window() else { return };
    let active = window.is_active();
    if active {
        window.hide();
    }
    window.set_accept_focus(false);
    if active {
        window.show();
        let island = lock(&island);
        island.place(&window);
        island.reserve(&window);
    }
}

/// `x` is where the page was pressed; the mouse may have moved on since.
#[tauri::command]
fn drag_start(window: WebviewWindow, island: Shared, x: f64) {
    let Ok(window) = window.gtk_window() else { return };
    let mut island = lock(&island);
    island.drag = Some((window.position().0 + x.round() as i32, island.saved.position));
}

#[tauri::command]
fn drag_move(window: WebviewWindow, island: Shared) {
    let mut island = lock(&island);
    let (Some((from, position)), Some(now), Some(monitor)) = (island.drag, pointer_x(), monitor()) else { return };
    let room = monitor.geometry().width() - WIDTH;
    if room > 0 {
        island.saved.position = (position + f64::from(now - from) / f64::from(room)).clamp(0.0, 1.0);
        if let Ok(window) = window.gtk_window() {
            island.place(&window);
        }
    }
}

#[tauri::command]
fn drag_end(window: WebviewWindow, island: Shared) {
    drag_move(window, island.clone()); // the last movement may not have arrived
    let mut island = lock(&island);
    island.drag = None;
    island.save();
}

// ---------- Clipboard ----------

fn on_copied(window: &WebviewWindow, text: String) {
    let state = window.state::<Mutex<Island>>();
    let mut island = lock(&state);
    let own = island.own_copy.take().is_some_and(|t| t == text);
    if !own && !island.paused && text.len() <= MAX_CHARS * 4 && island.history.add(text) {
        let _ = window.emit("copied", ());
    }
}

fn watch_clipboard(window: WebviewWindow) {
    let clipboard = gtk::Clipboard::get(&gdk::SELECTION_CLIPBOARD);
    clipboard.connect_owner_change(move |clipboard, _| {
        let window = window.clone();
        clipboard.request_contents(&gdk::Atom::intern(PRIVATE_FORMAT), move |clipboard, hint| {
            if hint.length() >= 0 {
                return; // it is -1 when the copy does not have this format
            }
            clipboard.request_text(move |_, text| {
                if let Some(text) = text {
                    on_copied(&window, text.to_owned());
                }
            });
        });
    });
}

// ---------- Starting ----------

/// Starting the app again opens the running island instead. Returns None in that case.
fn only_copy() -> std::io::Result<Option<UnixListener>> {
    let folder = std::env::var_os("XDG_RUNTIME_DIR").map(PathBuf::from).filter(|p| p.is_dir());
    let Some(folder) = folder else { return Err(std::io::Error::other("XDG_RUNTIME_DIR is not set")) };
    let path = folder.join("dynamic-island.sock");
    if let Ok(mut running) = UnixStream::connect(&path) {
        let _ = running.write_all(b"toggle");
        return Ok(None);
    }
    let _ = fs::remove_file(&path); // left behind by a crash
    UnixListener::bind(&path).map(Some)
}

fn listen(socket: UnixListener, window: WebviewWindow) {
    for stream in socket.incoming().flatten() {
        let _ = stream.set_read_timeout(Some(Duration::from_secs(1)));
        let mut message = String::new();
        if stream.take(16).read_to_string(&mut message).is_ok() && message == "toggle" {
            let _ = window.emit("toggle", ());
        }
    }
}

fn private_folder(folder: &Path) -> std::io::Result<()> {
    fs::DirBuilder::new().recursive(true).mode(0o700).create(folder)
}

fn setup(app: &mut tauri::App, socket: Option<UnixListener>) -> Result<(), Box<dyn std::error::Error>> {
    let folder = app.path().app_data_dir()?;
    private_folder(&folder)?;
    let mut island = Island::load(folder.join("island.json"));
    let paths = app.path();
    island.saved.folders.get_or_insert_with(|| {
        [paths.desktop_dir(), paths.document_dir(), paths.download_dir()].into_iter().flatten().collect()
    });
    // Measured before the island reserves anything itself.
    island.bar = monitor().map_or(0, |m| (m.workarea().y() - m.geometry().y()).max(0));
    app.manage(Mutex::new(island));
    app.manage(Mutex::new(Usage::new(&app.path().home_dir()?)));

    let window = WebviewWindowBuilder::new(app, "island", WebviewUrl::default())
        .title("Dynamic Island")
        .inner_size(f64::from(WIDTH), f64::from(HEIGHT))
        .decorations(false)
        .transparent(true)
        .resizable(false)
        .always_on_top(true)
        .skip_taskbar(true)
        .focused(false)
        .visible(false)
        .initialization_script(concat!(include_str!("bridge.js"), include_str!("bridge-linux.js")))
        .on_navigation(|url| url.scheme() == "tauri" && url.host_str() == Some("localhost"))
        .on_new_window(|_, _| NewWindowResponse::Deny)
        .build()?;

    let gtk_window = window.gtk_window()?;
    gtk_window.set_type_hint(gdk::WindowTypeHint::Dock);
    gtk_window.set_accept_focus(false);
    gtk_window.stick();
    gtk_window.show_all();
    // Until the page reports its shape, nothing in the window catches clicks.
    set_shape(window.clone(), vec![]);
    let layout = {
        let window = window.clone();
        move || {
            let state = window.state::<Mutex<Island>>();
            let island = lock(&state);
            if let Ok(window) = window.gtk_window() {
                island.place(&window);
                island.reserve(&window);
            }
        }
    };
    layout();
    if let Some(screen) = gdk::Screen::default() {
        let again = layout.clone();
        screen.connect_monitors_changed(move |_| again());
        screen.connect_size_changed(move |_| layout());
    }
    watch_clipboard(window.clone());
    let page = window.clone();
    window.with_webview(move |webview| {
        webview.inner().connect_leave_notify_event(move |_, _| {
            let _ = page.emit("cursor", ());
            gtk::glib::Propagation::Proceed
        });
    })?;
    if let Some(socket) = socket {
        std::thread::spawn(move || listen(socket, window));
    }
    Ok(())
}

pub fn run() {
    let socket = match only_copy() {
        Ok(None) => return,
        Ok(socket) => socket,
        Err(err) => {
            eprintln!("Cannot check for a running island: {err}");
            None
        }
    };
    std::env::set_var("GDK_BACKEND", "x11");
    // WebKit's faster drawing path shows a blank window with some graphics drivers.
    if std::env::var_os("WEBKIT_DISABLE_DMABUF_RENDERER").is_none() {
        std::env::set_var("WEBKIT_DISABLE_DMABUF_RENDERER", "1");
    }
    let result = tauri::Builder::default()
        .invoke_handler(tauri::generate_handler![
            set_keep_clear, set_move_aside, set_power, usage, panel_open, centre, quit, folders, add_folder, open_folder, remove_folder, set_shape,
            state, search, copy, pin, remove, clear, pause, save_note, focus, blur, drag_start, drag_move, drag_end
        ])
        .setup(move |app| setup(app, socket))
        .run(tauri::generate_context!());
    if let Err(err) = result {
        eprintln!("The island could not start: {err}");
        std::process::exit(1);
    }
}
