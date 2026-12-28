const { app, BrowserWindow, Menu, Tray, clipboard, globalShortcut, ipcMain, nativeImage, screen } = require('electron');
const fs = require('node:fs');
const path = require('node:path');
const { History } = require('./history');

const WIDTH = 480;
const HEIGHT = 480;
const SHORTCUT = 'Control+Shift+Space';
const POLL_MS = 400;
// Password managers add this format to copies that must not be recorded.
const PRIVATE_FORMAT = 'electron application/osclipboard;format="ExcludeClipboardContentFromMonitorProcessing"';

if (process.env.ISLAND_DATA_DIR) app.setPath('userData', process.env.ISLAND_DATA_DIR);
if (!app.requestSingleInstanceLock()) app.exit(0);

let win;
let tray;
let history;
let paused = false;
let lastText = '';
let checking = false;
let saved = { pinned: [], note: '', position: 0.5 };
let drag = null;
let interactive = false;

const dataFile = () => path.join(app.getPath('userData'), 'island.json');

function load() {
  try {
    const data = JSON.parse(fs.readFileSync(dataFile(), 'utf8'));
    if (Array.isArray(data.pinned)) saved.pinned = data.pinned.filter((t) => typeof t === 'string');
    if (typeof data.note === 'string') saved.note = data.note;
    if (data.position >= 0 && data.position <= 1) saved.position = data.position;
  } catch (err) {
    if (err.code === 'ENOENT') return;
    console.error('Could not read saved data:', err.message);
    // Keep the unreadable file so the next save does not destroy it.
    try { fs.renameSync(dataFile(), `${dataFile()}.broken`); } catch {}
  }
}

function save() {
  saved.pinned = history.pinnedTexts();
  const temp = `${dataFile()}.tmp`;
  try {
    fs.writeFileSync(temp, JSON.stringify(saved));
    fs.renameSync(temp, dataFile());
  } catch (err) {
    console.error('Could not save:', err.message);
  }
}

// `position` runs from 0 (far left) to 1 (far right); 0.5 is the centre.
function place() {
  const { x, y, width } = screen.getPrimaryDisplay().bounds;
  win.setBounds({
    x: Math.round(x + (width - WIDTH) * saved.position),
    y,
    width: WIDTH,
    height: HEIGHT,
  });
}

function setInteractive(on) {
  interactive = on;
  // When off, clicks pass through to the window below; movement still arrives.
  win.setIgnoreMouseEvents(!on, { forward: true });
}

async function checkClipboard() {
  if (checking) return;
  checking = true;
  try {
    const text = await clipboard.readText();
    if (text === lastText) return;
    const isPrivate = await clipboard.has(PRIVATE_FORMAT);
    lastText = text;
    if (paused || isPrivate) return;
    if (history.add(text)) win.webContents.send('copied');
  } catch (err) {
    // Another app can hold the clipboard for a moment; the next check retries.
    console.warn('Clipboard is busy:', err.message);
  } finally {
    checking = false;
  }
}

// The page can miss the mouse leaving the window, so double-check from here.
function checkCursor() {
  if (!interactive || drag) return;
  const p = screen.getCursorScreenPoint();
  const b = win.getBounds();
  const inside = p.x >= b.x && p.x < b.x + b.width && p.y >= b.y && p.y < b.y + b.height;
  if (!inside) win.webContents.send('cursor-left');
}

function toggle() {
  if (!win.isVisible()) win.showInactive();
  win.webContents.send('toggle');
}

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
  tray.setContextMenu(Menu.buildFromTemplate([
    { label: 'Show or hide', click: () => (win.isVisible() ? win.hide() : win.showInactive()) },
    { label: 'Move back to centre', click: () => { saved.position = 0.5; place(); save(); } },
    { type: 'separator' },
    { label: 'Quit', click: () => app.quit() },
  ]));
}

function handleMessages() {
  ipcMain.handle('state', () => ({ note: saved.note, paused }));
  ipcMain.handle('search', (_e, query) => history.search(String(query)));
  ipcMain.handle('copy', async (_e, id) => {
    const item = history.get(id);
    if (!item) return false;
    lastText = item.text;
    await clipboard.writeText(item.text);
    history.add(item.text);
    return true;
  });
  ipcMain.handle('pin', (_e, id) => { history.togglePin(id); save(); });
  ipcMain.handle('remove', (_e, id) => { history.remove(id); save(); });
  ipcMain.handle('clear', () => history.clearUnpinned());
  ipcMain.handle('pause', (_e, on) => { paused = Boolean(on); });
  ipcMain.on('note', (_e, text) => { saved.note = String(text); save(); });
  ipcMain.on('interactive', (_e, on) => setInteractive(Boolean(on)));
  ipcMain.on('focus', () => win.focus());
  ipcMain.on('blur', () => win.blur());

  ipcMain.on('drag-start', () => {
    drag = { cursorX: screen.getCursorScreenPoint().x, position: saved.position };
  });
  ipcMain.on('drag-move', () => {
    if (!drag) return;
    const room = screen.getPrimaryDisplay().bounds.width - WIDTH;
    if (room <= 0) return;
    const moved = (screen.getCursorScreenPoint().x - drag.cursorX) / room;
    saved.position = Math.min(1, Math.max(0, drag.position + moved));
    place();
  });
  ipcMain.on('drag-end', () => { drag = null; save(); });
}

app.whenReady().then(() => {
  load();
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
    },
  });
  win.setAlwaysOnTop(true, 'screen-saver');
  setInteractive(false);
  place();
  win.loadFile(path.join(__dirname, 'index.html'));
  win.once('ready-to-show', () => win.showInactive());
  win.webContents.once('did-finish-load', () => {
    setInterval(checkClipboard, POLL_MS);
    setInterval(checkCursor, 200);
  });

  createTray();
  if (!globalShortcut.register(SHORTCUT, toggle)) {
    console.warn(`${SHORTCUT} is already used by another app.`);
  }
  screen.on('display-metrics-changed', place);
  screen.on('display-added', place);
  screen.on('display-removed', place);
  app.on('second-instance', () => win.showInactive());
});

app.on('window-all-closed', () => app.quit());
