const $ = (id) => document.getElementById(id);
const el = $('island');

/* ---------- Island shape ---------- */
let open = false;
let message = '';
let messageTimer;
let hoverTimer;
let dragging = false;
let hovering = false;
let asideTimer;

function render() {
  const live = timer.running;
  const state = open ? 'open' : message ? 'message' : live ? 'live' : 'idle';
  el.dataset.state = state;
  $('message').textContent = message;
  $('bubble').classList.toggle('split', state === 'message' && live);
  $('panel').inert = !open;
  watchUsage();
}

function setOpen(value) {
  clearTimeout(hoverTimer);
  if (open === value) return;
  open = value;
  // Windows wait until the island has opened, so both movements stay smooth.
  clearTimeout(asideTimer);
  asideTimer = setTimeout(() => island.panelOpen(open), open ? 250 : 200);
  if (open) refresh();
  else document.activeElement?.blur();
  render();
}

function flash(text, ms = 1400) {
  clearTimeout(messageTimer);
  message = text;
  render();
  messageTimer = setTimeout(() => { message = ''; render(); }, ms);
}

const isTyping = () => document.hasFocus() && document.activeElement?.matches('input, textarea');

function leave() {
  clearTimeout(hoverTimer);
  island.setInteractive(false);
  if (!isTyping()) hoverTimer = setTimeout(() => setOpen(false), 280);
}

function enter() {
  island.setInteractive(true);
  clearTimeout(hoverTimer);
  // A short delay stops it opening when the mouse only passes by.
  if (!open) hoverTimer = setTimeout(() => setOpen(true), 100);
}

island.onCursor((x, y) => {
  if (dragging) return;
  if (open && x !== undefined && !document.documentElement.classList.contains('low')) {
    el.style.setProperty('--x', `${Math.round(x - el.offsetLeft)}px`);
    el.style.setProperty('--y', `${Math.round(y - el.offsetTop)}px`);
  }
  const over = x !== undefined && Boolean(document.elementFromPoint(x, y)?.closest('#island'));
  if (over === hovering) return;
  hovering = over;
  if (over) enter();
  else leave();
});
window.addEventListener('blur', () => { if (!hovering) setOpen(false); });
document.addEventListener('keydown', (e) => {
  if (e.key === 'Escape') { setOpen(false); island.blur(); }
});
island.onToggle(() => {
  if (open) { setOpen(false); island.blur(); return; }
  showTab('clipboard');
  setOpen(true);
  island.focus();
  $('search').select();
});

// Another window is right behind the island: become a thin line, so its tabs can be seen.
island.onCovered((covered) => el.classList.toggle('tucked', Boolean(covered)));

/* ---------- Slide left or right ---------- */
$('bar').addEventListener('pointerdown', (e) => {
  if (e.button !== 0) return;
  dragging = true;
  clearTimeout(hoverTimer);
  $('bar').setPointerCapture(e.pointerId);
  island.dragStart(e.clientX);
});
$('bar').addEventListener('pointermove', () => { if (dragging) island.dragMove(); });
$('bar').addEventListener('lostpointercapture', () => {
  if (!dragging) return;
  dragging = false;
  island.dragEnd();
});

/* ---------- Tabs ---------- */
const tabs = [...document.querySelectorAll('[role="tab"]')];
let tabNow;
const homePages = ['overview', 'note', 'timer'];
function showTab(name) {
  for (const tab of tabs) {
    tab.setAttribute('aria-selected', tab.dataset.tab === name || Boolean(tab.dataset.also?.split(' ').includes(name)));
    $(tab.dataset.tab).hidden = tab.dataset.tab !== name;
  }
  $('chips').hidden = !homePages.includes(name);
  tabNow = name;
  watchUsage();
}
for (const tab of tabs) tab.addEventListener('click', () => showTab(tab.dataset.tab));
$('to-folders').addEventListener('click', () => showTab('folders'));

function refresh() {
  refreshList();
  refreshFolders();
}

/* ---------- Clipboard ---------- */
const ICONS = {
  pin: 'M5.5 2h5l-.6 4.2L12 8.5H4l2.1-2.3zM8 8.5V14',
  remove: 'M4 4l8 8M12 4l-8 8',
};
let searchCount = 0;

function make(tag, className, text) {
  const node = document.createElement(tag);
  node.className = className;
  if (text !== undefined) node.textContent = text; // never run as HTML
  return node;
}

function iconButton(kind, label, onClick) {
  const button = make('button', 'small');
  button.title = label;
  button.setAttribute('aria-label', label);
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  svg.setAttribute('viewBox', '0 0 16 16');
  const shape = document.createElementNS('http://www.w3.org/2000/svg', 'path');
  shape.setAttribute('d', ICONS[kind]);
  svg.append(shape);
  button.append(svg);
  button.addEventListener('click', onClick);
  return button;
}

function copyRow(item) {
  const row = make('li', '');
  const text = make('button', 'text', item.preview);
  text.addEventListener('click', async () => {
    if (!(await island.copy(item.id))) return;
    setOpen(false);
    flash('Copied');
    island.blur();
  });
  row.append(text);
  return row;
}

async function refreshList() {
  const turn = ++searchCount;
  const query = $('search').value;
  const [items, all] = await Promise.all([island.search(query), island.search('')]);
  if (turn !== searchCount) return; // a newer search has started
  $('list').replaceChildren(...items.map((item) => {
    const row = copyRow(item);
    const pin = iconButton('pin', item.pinned ? 'Unpin' : 'Pin', async () => { await island.pin(item.id); refreshList(); });
    pin.classList.toggle('pinned', item.pinned);
    row.append(pin, iconButton('remove', 'Remove', async () => { await island.remove(item.id); refreshList(); }));
    return row;
  }));
  $('empty').hidden = items.length > 0;
  $('empty').textContent = query.trim() ? 'Nothing matches your search.' : 'Copy some text and it will appear here.';
  // Ids do not follow time once something is copied again, so use the list's own order.
  $('recent-list').replaceChildren(...all.slice(0, 3).map(copyRow));
  $('recent-empty').hidden = all.length > 0;
}

$('list').classList.add('copies');
$('recent-list').classList.add('copies');
$('search').addEventListener('input', refreshList);
$('clear').addEventListener('click', async () => { await island.clear(); refreshList(); });
island.onCopied(() => { flash('Copied'); if (open) refreshList(); });

/* ---------- Folders ---------- */
async function refreshFolders() {
  const query = $('folder-search').value.trim().toLowerCase();
  const names = await island.folders();
  const shown = names.map((name, index) => ({ name, index })).filter((f) => f.name.toLowerCase().includes(query));
  $('folder-list').replaceChildren(...shown.map(({ name, index }) => {
    const item = make('li', '');
    const button = make('button', 'open-folder');
    const art = make('span', 'folder');
    art.append(make('i', ''));
    button.append(art, make('span', 'name', name));
    button.addEventListener('click', async () => {
      if (await island.openFolder(index)) setOpen(false);
      else flash('Not found');
    });
    item.append(button, iconButton('remove', `Remove ${name} from the island`, async () => { await island.removeFolder(index); refreshFolders(); }));
    return item;
  }));
  $('folder-empty').hidden = shown.length > 0;
  $('folder-empty').textContent = query ? 'No folder matches your search.' : 'Add a folder to open it from here.';
}
$('folder-search').addEventListener('input', refreshFolders);
$('add-folder').addEventListener('click', async () => {
  if (!(await island.addFolder())) return;
  showTab('folders');
  setOpen(true);
  refreshFolders();
});
$('folder-list').addEventListener('wheel', (e) => { $('folder-list').scrollLeft += e.deltaY; }, { passive: true });

/* ---------- AI usage ---------- */
let usageTimer;
let toolNow = '';
let tools = [];

const short = (n) => (n >= 1e6 ? `${(n / 1e6).toFixed(2)} M` : n >= 1e3 ? `${(n / 1e3).toFixed(1)} k` : String(n));
const many = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`;
const duration = (seconds) => {
  const minutes = Math.floor(seconds / 60);
  if (minutes < 60) return `${minutes} min`;
  if (minutes < 48 * 60) return `${Math.floor(minutes / 60)} h ${minutes % 60} min`;
  return `${Math.floor(minutes / 1440)} days`;
};

function bar(percent) {
  const track = make('span', 'track');
  const fill = make('i', '');
  fill.style.width = `${percent}%`;
  track.append(fill);
  return track;
}

function sessionRow(s) {
  const row = make('li', s.working ? 'working' : '');
  const words = make('div', 'words');
  const parts = [s.project, duration(s.minutes * 60), `${short(s.tokens)} tokens`];
  if (s.total) parts.push(`${s.done}/${s.total} steps`);
  words.append(make('b', '', s.title), make('small', '', parts.filter(Boolean).join(' · ')));
  if (s.total) words.append(bar((s.done / s.total) * 100));
  const now = make('div', 'now');
  now.append(make('span', '', s.working ? 'working' : 'waiting'));
  if (!s.working) now.append(make('small', '', `${duration(s.ago)} ago`));
  row.append(words, now);
  return row;
}

function limitRow(l) {
  const row = make('div', 'limit');
  const span = l.minutes >= 1440 ? many(Math.round(l.minutes / 1440), 'day') : `${Math.round(l.minutes / 60)} h`;
  const left = l.resets - Date.now() / 1000;
  row.append(make('span', '', `${span} limit`), bar(l.percent),
    make('span', '', `${Math.round(l.percent)}% used${left > 0 ? `, resets in ${duration(left)}` : ''}`));
  return row;
}

function showUsage() {
  const tool = tools.find((t) => t.name === toolNow) ?? tools[0];
  for (const id of ['ai-tools', 'ai-sessions', 'ai-limits', 'ai-totals']) $(id).hidden = !tool;
  $('ai-empty').hidden = Boolean(tool?.sessions.length);
  $('ai-empty').textContent = tool ? 'No sessions in the last 24 hours.'
    : 'Use Claude Code or Codex on this PC and its usage appears here.';
  if (!tool) return;
  $('ai-tools').replaceChildren(...tools.map((t) => {
    const button = make('button', '', t.name);
    button.setAttribute('aria-pressed', t === tool);
    button.addEventListener('click', () => { toolNow = t.name; showUsage(); });
    return button;
  }), make('span', 'label', `${many(tool.sessions.length, 'session')} today`));
  $('ai-sessions').replaceChildren(...tool.sessions.map(sessionRow));
  $('ai-limits').replaceChildren(...tool.limits.map(limitRow));
  $('ai-five').textContent = short(tool.five);
  $('ai-week').textContent = short(tool.week);
  const most = Math.max(1, ...tool.hours);
  $('ai-hours').setAttribute('aria-label', 'Tokens in each of the last 24 hours');
  $('ai-hours').replaceChildren(...tool.hours.map((n) => {
    const column = make('i', '');
    column.style.height = `${n ? Math.max(12, (n / most) * 100) : 5}%`;
    return column;
  }));
}

// The logs are only read while this page is on screen.
function watchUsage() {
  const wanted = open && tabNow === 'ai';
  if (!wanted) { clearTimeout(usageTimer); usageTimer = 0; return; }
  if (usageTimer) return;
  usageTimer = -1;
  readUsage();
}
async function readUsage() {
  try { tools = await island.usage(); showUsage(); } catch (err) { console.warn(err); }
  if (usageTimer) usageTimer = setTimeout(readUsage, 5000);
}

/* ---------- Music and battery ---------- */
$('media').hidden = !island.media;
for (const button of document.querySelectorAll('[data-media]')) {
  button.addEventListener('click', () => island.media(button.dataset.media));
}
navigator.getBattery?.().then((battery) => {
  const show = () => {
    // A desktop PC without a battery reports a full one that is always charging.
    $('battery').hidden = battery.charging && battery.level === 1 && battery.chargingTime === 0;
    $('battery').textContent = `${Math.round(battery.level * 100)}%`;
    $('battery').classList.toggle('charging', battery.charging);
    $('battery').title = battery.charging ? 'Charging' : 'Battery';
  };
  show();
  for (const change of ['levelchange', 'chargingchange', 'chargingtimechange']) battery.addEventListener(change, show);
}).catch(() => {});

/* ---------- Settings ---------- */
let startedLow = false;
function showPower(power) {
  document.documentElement.classList.toggle('low', power === 'low');
  for (const b of document.querySelectorAll('[data-power]')) b.setAttribute('aria-pressed', b.dataset.power === power);
  $('restart').hidden = !island.restart || (power === 'low') === startedLow;
  $('restart').textContent = power === 'low' ? 'Restart to save more memory' : 'Restart for smoother graphics';
}
for (const button of document.querySelectorAll('[data-power]')) {
  button.addEventListener('click', () => { showPower(button.dataset.power); island.setPower(button.dataset.power); });
}
$('restart').addEventListener('click', () => { saveNote(); island.restart(); });
$('recording').addEventListener('change', () => island.pause(!$('recording').checked));
$('keep-clear').addEventListener('change', () => island.setKeepClear($('keep-clear').checked));
$('move-aside').addEventListener('change', () => island.setMoveAside($('move-aside').checked));
$('centre').addEventListener('click', () => island.centre());
$('quit').addEventListener('click', () => { saveNote(); island.quit(); });

/* ---------- Note ---------- */
let noteTimer;
function saveNote() {
  if (!noteTimer) return;
  clearTimeout(noteTimer);
  noteTimer = null;
  island.saveNote($('note-text').value);
}
$('note-text').addEventListener('input', () => { clearTimeout(noteTimer); noteTimer = setTimeout(saveNote, 400); });
window.addEventListener('pagehide', saveNote);

/* ---------- Timer ---------- */
const timer = { total: 25 * 60_000, left: 25 * 60_000, endsAt: 0, running: false };

function renderTimer() {
  const seconds = Math.ceil(timer.left / 1000);
  const text = `${String(Math.floor(seconds / 60)).padStart(2, '0')}:${String(seconds % 60).padStart(2, '0')}`;
  $('timer-time').textContent = text;
  $('live-time').textContent = text;
  $('focus-time').textContent = text;
  const action = timer.running ? 'Pause' : timer.left < timer.total ? 'Resume' : 'Start';
  $('timer-go').textContent = action;
  $('focus-go').textContent = action;
  for (const ring of document.querySelectorAll('.progress')) {
    ring.style.strokeDashoffset = 100 - (timer.left / timer.total) * 100;
  }
}

function resetTimer(ms = timer.total) {
  Object.assign(timer, { total: ms, left: ms, running: false });
  renderTimer();
  render();
}

function chime() {
  const audio = new AudioContext();
  [660, 880].forEach((pitch, i) => {
    const tone = audio.createOscillator();
    const volume = audio.createGain();
    const start = audio.currentTime + i * 0.22;
    tone.frequency.value = pitch;
    volume.gain.setValueAtTime(0.15, start);
    volume.gain.exponentialRampToValueAtTime(0.001, start + 0.5);
    tone.connect(volume).connect(audio.destination);
    tone.start(start);
    tone.stop(start + 0.5);
    if (i === 1) tone.onended = () => audio.close();
  });
}

function tick() {
  $('clock').textContent = new Date().toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
  if (!timer.running) return;
  timer.left = Math.max(0, timer.endsAt - Date.now());
  if (timer.left > 0) return renderTimer();
  resetTimer();
  flash("Time's up", 6000);
  chime();
}

function toggleTimer() {
  if (timer.running) timer.left = Math.max(0, timer.endsAt - Date.now());
  else timer.endsAt = Date.now() + timer.left;
  timer.running = !timer.running;
  renderTimer();
  render();
}
$('timer-go').addEventListener('click', toggleTimer);
$('focus-go').addEventListener('click', toggleTimer);
$('timer-reset').addEventListener('click', () => resetTimer());
for (const button of document.querySelectorAll('[data-minutes]')) {
  button.addEventListener('click', () => {
    document.querySelector('.chosen')?.classList.remove('chosen');
    button.classList.add('chosen');
    resetTimer(button.dataset.minutes * 60_000);
  });
}

/* ---------- Start ---------- */
showTab('overview');
island.state().then((state) => {
  $('note-text').value = state.note;
  $('recording').checked = !state.paused;
  $('keep-clear').checked = state.keepClear;
  $('move-aside').checked = state.moveAside;
  startedLow = state.startedLow;
  // Until something is chosen, a PC with little memory gets the light version.
  const small = (navigator.deviceMemory ?? 8) <= 4 || navigator.hardwareConcurrency <= 2;
  if (!state.power) island.setPower(small ? 'low' : 'high');
  showPower(state.power ?? (small ? 'low' : 'high'));
  setTimeout(() => { if (!open) island.panelOpen(false); }, 3000); // give back what starting needed
});
renderTimer();
render();
tick();
setInterval(tick, 250);
