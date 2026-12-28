const $ = (id) => document.getElementById(id);
const el = $('island');

/* ---------- Island shape ---------- */
let open = false;
let message = '';
let messageTimer;
let hoverTimer;
let dragging = false;
let hovering = false;

function render() {
  const live = timer.running;
  const state = open ? 'open' : message ? 'message' : live ? 'live' : 'idle';
  el.dataset.state = state;
  $('message').textContent = message;
  el.classList.toggle('timing', live);
  $('bubble').classList.toggle('split', state === 'message' && live);
  $('panel').inert = !open;
}

function setOpen(value) {
  clearTimeout(hoverTimer);
  if (open === value) return;
  open = value;
  if (open) refreshList();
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
  if (!open) hoverTimer = setTimeout(() => setOpen(true), 60);
}

island.onCursor((x, y) => {
  if (dragging) return;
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

/* ---------- Slide left or right ---------- */
$('bar').addEventListener('pointerdown', (e) => {
  if (e.button !== 0) return;
  dragging = true;
  clearTimeout(hoverTimer);
  $('bar').setPointerCapture(e.pointerId);
  island.dragStart();
});
$('bar').addEventListener('pointermove', () => { if (dragging) island.dragMove(); });
$('bar').addEventListener('lostpointercapture', () => {
  if (!dragging) return;
  dragging = false;
  island.dragEnd();
});

/* ---------- Tabs ---------- */
const tabs = [...document.querySelectorAll('[role="tab"]')];
function showTab(name) {
  for (const tab of tabs) {
    const active = tab.dataset.tab === name;
    tab.setAttribute('aria-selected', active);
    $(tab.dataset.tab).hidden = !active;
  }
}
for (const tab of tabs) tab.addEventListener('click', () => showTab(tab.dataset.tab));

/* ---------- Clipboard ---------- */
const ICONS = {
  pin: 'M5.5 2h5l-.6 4.2L12 8.5H4l2.1-2.3zM8 8.5V14',
  remove: 'M4 4l8 8M12 4l-8 8',
};
let paused = false;
let searchCount = 0;

function iconButton(kind, label, onClick) {
  const button = document.createElement('button');
  button.className = 'icon';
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

async function refreshList() {
  const turn = ++searchCount;
  const query = $('search').value;
  const items = await island.search(query);
  if (turn !== searchCount) return; // a newer search has started
  $('list').replaceChildren(...items.map((item) => {
    const row = document.createElement('li');
    const text = document.createElement('button');
    text.className = 'text';
    text.textContent = item.preview; // textContent: copied HTML is never run
    text.addEventListener('click', async () => {
      if (!(await island.copy(item.id))) return;
      setOpen(false);
      flash('Copied');
      island.blur();
    });
    const pin = iconButton('pin', item.pinned ? 'Unpin' : 'Pin', async () => { await island.pin(item.id); refreshList(); });
    pin.classList.toggle('pinned', item.pinned);
    const remove = iconButton('remove', 'Remove', async () => { await island.remove(item.id); refreshList(); });
    row.append(text, pin, remove);
    return row;
  }));
  $('empty').hidden = items.length > 0;
  $('empty').textContent = query.trim() ? 'Nothing matches your search.' : 'Copy some text and it will appear here.';
}

function renderPause() {
  $('pause').textContent = paused ? 'Resume' : 'Pause';
  $('pause').setAttribute('aria-pressed', paused);
}
$('search').addEventListener('input', refreshList);
$('clear').addEventListener('click', async () => { await island.clear(); refreshList(); });
$('pause').addEventListener('click', async () => {
  paused = !paused;
  await island.pause(paused);
  renderPause();
});
island.onCopied(() => { flash('Copied'); if (open) refreshList(); });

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
  $('timer-go').textContent = timer.running ? 'Pause' : timer.left < timer.total ? 'Resume' : 'Start';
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

$('timer-go').addEventListener('click', () => {
  if (timer.running) timer.left = Math.max(0, timer.endsAt - Date.now());
  else timer.endsAt = Date.now() + timer.left;
  timer.running = !timer.running;
  renderTimer();
  render();
});
$('timer-reset').addEventListener('click', () => resetTimer());
for (const button of document.querySelectorAll('[data-minutes]')) {
  button.addEventListener('click', () => {
    document.querySelector('.chosen')?.classList.remove('chosen');
    button.classList.add('chosen');
    resetTimer(button.dataset.minutes * 60_000);
  });
}

/* ---------- Start ---------- */
island.state().then((state) => {
  $('note-text').value = state.note;
  paused = state.paused;
  renderPause();
});
renderTimer();
render();
tick();
setInterval(tick, 250);
