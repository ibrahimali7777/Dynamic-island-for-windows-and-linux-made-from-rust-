const { app, BrowserWindow, ClipboardItem, Menu, Tray, clipboard, dialog, globalShortcut, ipcMain, nativeImage, powerMonitor, screen, session, shell } = require('electron');
const { createHash } = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');
const { pathToFileURL } = require('node:url');
const { History } = require('./history');
const store = require('./store');
const { Strip } = require('./strip');
const { rest } = require('./rest');
const { Aside } = require('./aside');
const { Usage } = require('./usage');
const { media } = require('./media');
const { Chat } = require('./chat');
const { pictureBehind } = require('./desktop');
const { Song } = require('./song');
const { Volume, watchPower } = require('./levels');
const { Alerts } = require('./alerts');
const { createWatch } = require('./clipboard-watch');

const clipboardReady = createWatch();

const WIDTH = 500;
const HEIGHT = 300;
const NEAR = 150; // how close to the window the mouse is watched closely
const STRIP = 50; // height kept clear for the island
const PANEL = { width: 460, height: 256 }; // the open panel in style.css, with a small gap below
const SHORTCUT = 'Control+Shift+Space';
const STARTUP = 'Dynamic Island'; // its name in the list of apps that start with Windows
const POLL_MS = 100;
const CARE_MS = 1500; // how often it makes sure that it is still where it belongs
const MAX_SIDE = 12_000; // of a copied picture, in pixels
const PAGE = pathToFileURL(path.join(__dirname, 'index.html')).href;
// Password managers add these formats to copies that must not be recorded.
const PRIVATE_FORMATS = [
  'ExcludeClipboardContentFromMonitorProcessing',
  'CanIncludeInClipboardHistory',
  'Clipboard Viewer Ignore',
].map((name) => `electron application/osclipboard;format="${name}"`);

// The island never needs the internet, so no address can be looked up at all.
app.commandLine.appendSwitch('host-resolver-rules', 'MAP * ~NOTFOUND');
app.commandLine.appendSwitch('disable-background-networking');
// One helper program less, which saves memory.
app.commandLine.appendSwitch('enable-features', 'NetworkServiceInProcess2');

if (!app.isPackaged && process.env.ISLAND_DATA_DIR) app.setPath('userData', process.env.ISLAND_DATA_DIR);
if (!app.requestSingleInstanceLock()) app.exit(0);
if (process.argv.includes('--quit')) app.exit(0); // none was running

// Drawing such a small window needs no graphics card, and its software would take
// a lot of memory.
app.disableHardwareAcceleration();
app.commandLine.appendSwitch('disable-software-rasterizer');

let win;
let tray;
let history;
let paused = false;
let lastText = '';
let checking = false;
let retry = false;
let saved;
let strip;
let stripTop = 0;
let aside;
let closed = false; // to the background: only the small notch stays
let hiddenByFullscreen = false;
let drag = null;
let lastCursor = { at: 0 };
let cursorInside = false;
let panelOpen = false;
let quitting = false;
let chat;
let coverChecked = 0;
let lastPicture = ''; // tells it apart from the next one
let ownPicture = false; // the next picture is one it copied itself
let doubts = 0; // checks in a row that found something wrong
let repairs = 0; // of the strip, since the screens last changed
let settling = [];
const send = (name, ...values) => { if (alive()) win.webContents.send(name, ...values); };
const song = new Song((now) => send('song', now));
const volume = new Volume((level) => send('level', level));
const alerts = new Alerts((alert) => send('alert', alert));
const usage = new Usage();
const timers = [];
// Events can still arrive while quitting, after the window is gone.
const alive = () => Boolean(win) && !win.isDestroyed();

function save() {
  saved.pinned = history.pinnedTexts();
  store.save(saved);
}

// `position` runs from 0 (far left) to 1 (far right); 0.5 is the centre.
function wanted() {
  const { x, y, width, height } = screen.getPrimaryDisplay().bounds;
  const w = Math.min(WIDTH, width);
  return {
    x: Math.round(x + (width - w) * saved.position),
    y: y + stripTop,
    width: w,
    height: Math.min(HEIGHT, height),
  };
}
const place = () => win.setBounds(wanted());

// The whole main screen in real pixels.
function wholeScreen() {
  const { bounds, scaleFactor } = screen.getPrimaryDisplay();
  return { left: 0, top: 0, right: Math.round(bounds.width * scaleFactor), bottom: Math.round(bounds.height * scaleFactor) };
}

function layout() {
  if (!alive()) return;
  stripTop = 0;
  if (saved.keepClear && !saved.autoHide && !closed) {
    const { bounds, scaleFactor } = screen.getPrimaryDisplay();
    // The main display always starts at 0,0 on Windows.
    const top = strip.reserve({
      left: 0, top: 0, right: Math.round(bounds.width * scaleFactor), height: Math.round(STRIP * scaleFactor),
    });
    stripTop = Math.round(top / scaleFactor);
  } else {
    strip.listen();
  }
  place();
}

// The open panel in real pixels.
function panelZone() {
  const { scaleFactor, workArea } = screen.getPrimaryDisplay();
  const b = win.getBounds();
  const left = b.x + (b.width - PANEL.width) / 2;
  return {
    left: Math.round(left * scaleFactor),
    right: Math.round((left + PANEL.width) * scaleFactor),
    top: Math.round(b.y * scaleFactor),
    bottom: Math.round((b.y + PANEL.height) * scaleFactor),
    workTop: Math.round(workArea.y * scaleFactor),
  };
}

function updateVisibility() {
  if (!alive()) return;
  if (hiddenByFullscreen) win.hide();
  else win.showInactive();
}

// A screen was added, removed or changed, or the PC woke up. Windows rearranges things
// for a while after that and can forget the strip, the place and the size, so everything
// is set again now and a few times later.
function settle() {
  if (!alive()) return;
  settling.forEach(clearTimeout);
  repairs = 0;
  const again = () => {
    if (!alive()) return;
    strip.renew();
    layout();
    win.setAlwaysOnTop(true, 'screen-saver');
    hiddenByFullscreen = aside.fullscreen(wholeScreen());
    updateVisibility();
  };
  again();
  settling = [400, 1500, 4000].map((ms) => setTimeout(() => { again(); send('desktop'); }, ms));
}

// Windows does not always say when a full-screen app is gone, moves windows around when
// screens or desktops change, and may leave one behind. So look now and then, and only
// act when the same thing is wrong twice in a row.
function care() {
  if (!alive() || drag || panelOpen || process.platform !== 'win32') return;
  const own = Number(win.getNativeWindowHandle().readBigUInt64LE());
  const at = win.getBounds();
  const goal = wanted();
  const { workArea, scaleFactor, bounds } = screen.getPrimaryDisplay();
  const stuck = hiddenByFullscreen && !aside.fullscreen(wholeScreen());
  const gone = !hiddenByFullscreen && (!win.isVisible() || aside.cloaked(own) || aside.buried(own));
  const astray = ['x', 'y', 'width', 'height'].some((k) => Math.abs(at[k] - goal[k]) > 2);
  const lost = !hiddenByFullscreen && repairs < 5 && strip.lost((workArea.y - bounds.y) * scaleFactor);
  if (!(stuck || gone || astray || lost)) { doubts = 0; return; }
  if (++doubts < 2) return;
  doubts = 0;
  if (lost) { repairs++; strip.renew(true); }
  if (stuck) hiddenByFullscreen = false;
  if (gone) { win.hide(); win.setAlwaysOnTop(false); win.setAlwaysOnTop(true, 'screen-saver'); }
  layout();
  updateVisibility();
}

function setClosed(value) {
  closed = value;
  layout();
  updateVisibility();
  win.webContents.send('closed', closed);
}

function setInteractive(on) {
  win.setIgnoreMouseEvents(!on); // when off, clicks reach the window below
}

async function checkClipboard() {
  if (checking || !(retry || clipboardReady())) return;
  retry = false;
  checking = true;
  try {
    const text = await clipboard.readText();
    if (!text) { await checkPicture(); return; }
    lastPicture = '';
    if (text === lastText) return;
    const isPrivate = (await Promise.all(PRIVATE_FORMATS.map((f) => clipboard.has(f)))).includes(true);
    lastText = text;
    if (!alive() || paused || isPrivate) return;
    if (history.add(text)) win.webContents.send('copied');
  } catch (err) {
    // Another app can hold the clipboard for a moment; the next check retries.
    retry = true;
    console.warn('Clipboard is busy:', err.message);
  } finally {
    checking = false;
  }
}

// A copied picture, such as a screenshot.
async function checkPicture() {
  const [item] = await clipboard.read();
  if (!item?.types.includes('image/png')) return;
  lastText = '';
  if (paused || (await Promise.all(PRIVATE_FORMATS.map((f) => clipboard.has(f)))).includes(true)) return;
  const png = Buffer.from(await (await item.getType('image/png')).arrayBuffer());
  const mark = createHash('sha256').update(png).digest('hex');
  if (mark === lastPicture) return;
  lastPicture = mark;
  if (ownPicture) { ownPicture = false; return; }
  const image = nativeImage.createFromBuffer(png);
  const { width, height } = image.getSize();
  if (!alive() || !width || !height || Math.max(width, height) > MAX_SIDE) return;
  const small = Math.min(1, 96 / Math.min(width, height));
  const thumb = image.resize({ width: Math.max(1, Math.round(width * small)), height: Math.max(1, Math.round(height * small)), quality: 'good' }).toPNG();
  if (history.addPicture({ png, thumb, width, height })) send('copied', true, !item.types.includes('text/html')); // a web page also says where its picture is from
}

// Tells the page where the mouse is, so it can open and close the island.
// Clicks pass through the window, so normal mouse events do not reach it.
// It looks often while the mouse is near, so a quick press is not missed.
function trackCursor() {
  if (!alive()) return;
  const near = checkCursor();
  setTimeout(trackCursor, near ? 10 : 50);
}

// The island makes itself tiny while another window is behind it, so tabs stay visible.
function checkCover() {
  if (panelOpen || Date.now() - coverChecked < 120) return;
  coverChecked = Date.now();
  const { scaleFactor } = screen.getPrimaryDisplay();
  const b = win.getBounds();
  const middle = b.x + b.width / 2;
  const area = { left: middle - 54, right: middle + 54, top: b.y + 14, bottom: b.y + 37 };
  for (const side in area) area[side] = Math.round(area[side] * scaleFactor);
  const covered = aside.covers(area);
  if (covered !== null) win.webContents.send('covered', covered);
}

function checkCursor() {
  if (drag || !win.isVisible()) return false;
  checkCover();
  const p = screen.getCursorScreenPoint();
  const b = win.getBounds();
  const inside = p.x >= b.x && p.x < b.x + b.width && p.y >= b.y && p.y < b.y + b.height;
  // The island can change under a mouse that is still, so repeat now and then.
  // While the panel is open the page only needs to know when the mouse has left it.
  const since = Date.now() - lastCursor.at;
  const changed = since >= 50 || (!panelOpen && (p.x !== lastCursor.x || p.y !== lastCursor.y));
  if (inside && changed) {
    lastCursor = { x: p.x, y: p.y, at: Date.now() };
    win.webContents.send('cursor', p.x - b.x, p.y - b.y);
  }
  if (!inside && cursorInside) win.webContents.send('cursor');
  cursorInside = inside;
  return p.x >= b.x - NEAR && p.x < b.x + b.width + NEAR && p.y < b.y + b.height + NEAR;
}

function toggle() {
  if (!alive()) return;
  hiddenByFullscreen = false;
  if (closed) setClosed(false);
  else updateVisibility();
  win.webContents.send('toggle');
}

const startup = () => app.isPackaged && Boolean(app.getLoginItemSettings().launchItems?.some((i) => i.name === STARTUP));

function createTray() {
  const size = 16;
  const pixels = Buffer.alloc(size * size * 4);
  for (let y = 4; y < 12; y++) {
    for (let x = 0; x < size; x++) {
      const dx = Math.max(4 - x - 0.5, x + 0.5 - 12, 0);
      if (Math.hypot(dx, y + 0.5 - 8) <= 4) pixels.fill(255, (y * size + x) * 4, (y * size + x) * 4 + 4);
    }
  }
  tray = new Tray(nativeImage.createFromBitmap(pixels, { width: size, height: size }));
  tray.setToolTip('Dynamic Island');
  tray.on('click', () => setClosed(false));
  tray.setContextMenu(Menu.buildFromTemplate([
    { label: 'Open or close', click: () => setClosed(!closed) },
    { type: 'separator' },
    { label: 'Quit', click: () => app.quit() },
  ]));
}

function lockDown() {
  session.defaultSession.setPermissionRequestHandler((_wc, _permission, answer) => answer(false));
  session.defaultSession.setPermissionCheckHandler(() => false);
  app.on('web-contents-created', (_e, contents) => {
    contents.on('will-navigate', (e) => e.preventDefault());
    contents.on('will-attach-webview', (e) => e.preventDefault());
    contents.setWindowOpenHandler(() => ({ action: 'deny' }));
  });
}

// Only the island's own page may talk to this process.
const trusted = (e) => alive() && e.senderFrame?.url === PAGE && e.sender === win.webContents;
const handle = (name, fn) => ipcMain.handle(name, (e, ...args) => {
  if (!trusted(e)) throw new Error('Not allowed');
  return fn(...args);
});
const listen = (name, fn) => ipcMain.on(name, (e, ...args) => { if (trusted(e)) fn(...args); });

// Only what is chosen in Settings is looked at.
function watchNews() {
  song.set(saved.songs);
  volume.set(saved.levels);
  alerts.set(saved.alerts);
}

function handleMessages() {
  handle('state', () => ({ note: saved.note, paused, keepClear: saved.keepClear, moveAside: saved.moveAside, autoHide: saved.autoHide, bigNotch: saved.bigNotch, power: saved.power, pace: saved.pace, startup: startup(), songs: saved.songs, levels: saved.levels, alerts: saved.alerts, song: song.now }));
  handle('usage', () => usage.read());
  listen('media', (name) => media(name));
  handle('cover', () => song.cover());
  handle('picture', (id) => history.get(id)?.thumb ?? null);
  handle('option', (name, on) => {
    if (!['songs', 'levels', 'alerts'].includes(name)) return;
    saved[name] = Boolean(on);
    watchNews();
    save();
  });
  handle('power', (value) => {
    if (value !== 'low' && value !== 'high') return;
    saved.power = value;
    save();
  });
  handle('pace', (value) => {
    if (!['slow', 'normal', 'fast', 'off'].includes(value)) return;
    saved.pace = value;
    save();
  });
  handle('notch', (original) => { saved.bigNotch = Boolean(original); save(); });
  handle('auto-hide', (on) => { saved.autoHide = Boolean(on); layout(); save(); });
  handle('startup', (on) => { if (app.isPackaged) app.setLoginItemSettings({ openAtLogin: Boolean(on), name: STARTUP }); });
  listen('rest', rest);
  listen('hide', () => setClosed(true));
  listen('show', () => { if (closed) setClosed(false); });
  handle('glass', () => {
    const { scaleFactor } = screen.getPrimaryDisplay();
    const b = win.getBounds();
    return pictureBehind(Number(win.getNativeWindowHandle().readBigUInt64LE()), {
      left: Math.round(b.x * scaleFactor), top: Math.round(b.y * scaleFactor),
      width: Math.round(b.width * scaleFactor), height: Math.round(b.height * scaleFactor),
    });
  });
  const tell = (event) => {
    if (event.limits) { usage.claudeLimits = saved.limits = event.limits; save(); }
    else if (alive()) win.webContents.send('chat', event);
  };
  handle('chat-ready', () => chat.ready());
  listen('ask', (text, copied, fresh) => {
    // Only the newest copied text, and only when the user asks about it.
    const newest = copied ? history.newest() : null;
    if (copied && newest === null) { tell({ done: true, problem: 'Copy some text first.' }); return; }
    chat.ask(String(text).slice(0, 8000), newest, Boolean(fresh), tell);
  });
  listen('stop-chat', () => chat.stop());
  handle('check-limits', () => chat.checkLimits(tell));
  handle('copy-text', async (text) => { lastText = String(text); await clipboard.writeText(lastText); });
  listen('open-claude', () => shell.openExternal('https://claude.ai/'));
  handle('search', (query) => history.search(String(query)));
  handle('copy', async (id) => {
    const item = history.get(id);
    if (!item) return false;
    if (item.png) {
      ownPicture = true;
      await clipboard.write([new ClipboardItem({ 'image/png': new Blob([item.png], { type: 'image/png' }) })]);
      history.addPicture(item);
      return true;
    }
    lastText = item.text;
    await clipboard.writeText(item.text);
    history.add(item.text);
    return true;
  });
  handle('pin', (id) => { history.togglePin(id); save(); });
  handle('remove', (id) => { history.remove(id); save(); });
  handle('clear', () => history.clearUnpinned());
  handle('pause', (on) => { paused = Boolean(on); });
  handle('keep-clear', (on) => { saved.keepClear = Boolean(on); layout(); save(); });
  handle('move-aside', (on) => { saved.moveAside = Boolean(on); aside.set(saved.moveAside); save(); });
  listen('panel-open', (open) => { panelOpen = Boolean(open); aside.set(panelOpen && saved.moveAside); });
  handle('centre', () => { saved.position = 0.5; place(); save(); });
  handle('folders', () => saved.folders.map((f) => path.basename(f) || f));
  handle('add-folder', async () => {
    const { filePaths } = await dialog.showOpenDialog({ title: 'Add a folder', properties: ['openDirectory'] });
    if (!filePaths[0] || !alive()) return false;
    saved.folders = [filePaths[0], ...saved.folders.filter((f) => f !== filePaths[0])];
    save();
    return true;
  });
  handle('open-folder', async (index) => {
    const folder = saved.folders[index];
    // Only ever opens folders, never a program.
    if (!folder || !fs.statSync(folder, { throwIfNoEntry: false })?.isDirectory()) return false;
    return (await shell.openPath(folder)) === '';
  });
  handle('remove-folder', (index) => { saved.folders = saved.folders.filter((_f, i) => i !== index); save(); });
  listen('note', (text) => { saved.note = String(text).slice(0, 200_000); save(); });
  listen('interactive', (on) => setInteractive(Boolean(on)));
  listen('focus', () => win.focus());
  listen('blur', () => win.blur());

  // `x` is where the page was pressed; the mouse may have moved on since.
  listen('drag-start', (x) => {
    if (!Number.isFinite(x)) return;
    drag = { cursorX: win.getBounds().x + x, position: saved.position };
  });
  listen('drag-move', () => {
    if (!drag) return;
    const room = screen.getPrimaryDisplay().bounds.width - WIDTH;
    if (room <= 0) return;
    const moved = (screen.getCursorScreenPoint().x - drag.cursorX) / room;
    saved.position = Math.min(1, Math.max(0, drag.position + moved));
    place();
  });
  listen('drag-end', () => { drag = null; save(); });
}

app.whenReady().then(() => {
  lockDown();
  saved = store.load();
  chat = new Chat(app.getPath('userData'));
  usage.claudeLimits = saved.limits;
  saved.folders ??= [...new Set(['desktop', 'documents', 'downloads'].map((name) => app.getPath(name)))];
  history = new History(saved.pinned);
  handleMessages();

  win = new BrowserWindow({
    width: WIDTH,
    height: HEIGHT,
    show: false,
    frame: false,
    transparent: true,
    resizable: false,
    maximizable: false,
    minimizable: false,
    skipTaskbar: true,
    hasShadow: false,
    title: 'Dynamic Island',
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      backgroundThrottling: false, // keep the timer exact
      spellcheck: false, // it would download dictionaries
    },
  });
  win.setAlwaysOnTop(true, 'screen-saver');
  setInteractive(false);
  strip = new Strip(win, {
    onMoved: layout,
    onFullscreen: (on) => { hiddenByFullscreen = on; updateVisibility(); },
    onShellRestart: settle,
  });
  aside = new Aside(panelZone);
  layout();
  win.loadFile(path.join(__dirname, 'index.html'));
  win.once('ready-to-show', updateVisibility);
  win.webContents.once('did-finish-load', () => {
    timers.push(setInterval(checkClipboard, POLL_MS), setInterval(care, CARE_MS));
    watchNews();
    trackCursor();
  });

  createTray();
  if (!globalShortcut.register(SHORTCUT, toggle)) {
    console.warn(`${SHORTCUT} is already used by another app.`);
  }
  screen.on('display-metrics-changed', (_e, _display, changed) => {
    // Reserving the strip changes the work area itself; ignore that echo.
    if (changed.some((c) => c !== 'workArea')) settle();
  });
  screen.on('display-metrics-changed', () => { if (alive()) win.webContents.send('desktop'); });
  screen.on('display-added', settle);
  screen.on('display-removed', settle);
  for (const news of ['resume', 'unlock-screen']) powerMonitor.on(news, settle);
  watchPower(win, { onScreenOn: settle, onBrightness: (level) => { if (saved.levels) send('level', level); } });
  if (process.platform === 'win32') {
    // A new wallpaper, or a desktop with another one.
    let wallpaper;
    win.hookWindowMessage(0x1a, (what) => {
      if (what.readUInt32LE() !== 0x14) return;
      clearTimeout(wallpaper);
      wallpaper = setTimeout(() => send('desktop'), 1200);
    });
  }
  // Closing leaves the small notch. "Quit" is in the menu of its icon near the clock.
  win.on('query-session-end', () => { quitting = true; });
  win.on('close', (e) => {
    if (!quitting) { e.preventDefault(); setClosed(true); return; }
    strip.release();
    aside.putBack();
    chat.stop();
  });
  win.on('closed', () => {
    timers.forEach(clearInterval);
    song.set(false);
    volume.set(false);
    alerts.set(false);
    // Normally gone long before this; it makes sure nothing can keep the app alive.
    setTimeout(() => app.exit(0), 1500).unref();
  });
});

// Starting it again shows it, and `--quit` ends it, for installers and scripts.
app.on('second-instance', (_e, args) => {
  if (args.includes('--quit')) app.quit();
  else if (alive()) setClosed(false);
});
app.on('before-quit', () => { quitting = true; });
app.on('window-all-closed', () => app.quit());
