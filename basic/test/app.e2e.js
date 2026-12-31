// Runs the real app. Needs Playwright; on Linux: xvfb-run node test/app.e2e.js
const { _electron } = require('playwright');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const shots = process.env.SHOTS;
const data = fs.mkdtempSync(path.join(os.tmpdir(), 'island-'));
// A made-up Claude Code log, so nothing real is read.
const project = path.join(data, 'claude', 'projects', 'shop');
fs.mkdirSync(project, { recursive: true });
fs.writeFileSync(path.join(project, 'one.jsonl'), [
  { type: 'assistant', timestamp: new Date().toISOString(), cwd: '/work/shop', message: { id: 'a', stop_reason: 'tool_use', usage: { output_tokens: 128400 } } },
  { type: 'ai-title', aiTitle: '<b>Add checkout</b>' },
].map((l) => `${JSON.stringify(l)}\n`).join(''));
// A stand-in for Claude Code, so nothing is asked online.
const bin = path.join(data, 'bin');
fs.mkdirSync(bin);
fs.writeFileSync(path.join(bin, 'claude'), `#!${process.execPath}
let asked = '';
process.stdin.on('data', (d) => { asked += d; }).on('end', () => {
  const say = (o) => console.log(JSON.stringify(o));
  const windows = { five_hour: { utilization: 0.16, resetsAt: Date.now() / 1000 + 9000 }, seven_day: { utilization: 0.29, resetsAt: Date.now() / 1000 + 280000 } };
  const again = process.argv.includes('--resume') ? 'again ' : '';
  for (const text of ['<b>You said ', again, asked.trim()]) say({ type: 'stream_event', event: { delta: { type: 'text_delta', text } } });
  say({ type: 'rate_limit_event', rate_limit_info: { unifiedWindows: windows } });
  say({ type: 'result', is_error: false, session_id: 'one' });
});
`, { mode: 0o755 });
const launch = () => _electron.launch({
  executablePath: require('electron'),
  args: [...(process.platform === 'linux' ? ['--no-sandbox'] : []), path.join(__dirname, '..')],
  env: { ...process.env, PATH: `${bin}${path.delimiter}${process.env.PATH}`, ISLAND_DATA_DIR: data, CLAUDE_CONFIG_DIR: path.join(data, 'claude'), CODEX_HOME: path.join(data, 'codex') },
});

// Never hang: say which step froze.
let step = 'start';
let frozen;
const at = (name) => {
  step = name;
  console.log(`  ${name}`);
  clearTimeout(frozen);
  frozen = setTimeout(() => { console.error(`FROZEN during: ${step}`); process.exit(1); }, 45_000).unref();
};

(async () => {
  at('launch');
  let app = await launch();
  at('first window');
  let page = await app.firstWindow();
  page.setDefaultTimeout(8000);
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
  const state = (s) => page.waitForSelector(`#island[data-state="${s}"]`);
  const copy = (t) => app.evaluate(({ clipboard }, text) => clipboard.writeText(text), t);
  const shot = async (name) => {
    if (!shots) return;
    await page.waitForTimeout(600);
    await page.screenshot({ path: path.join(shots, `${name}.png`) });
  };
  // The app reads the real cursor, so make it follow Playwright's mouse.
  await app.evaluate(({ screen, BrowserWindow }) => {
    screen.getCursorScreenPoint = () => {
      const b = BrowserWindow.getAllWindows()[0].getBounds();
      return { x: b.x + (global.cursor || [0, 290])[0] + (global.cursorShift || 0), y: b.y + (global.cursor || [0, 290])[1] };
    };
  });

  const follow = (p) => {
    const move = p.mouse.move.bind(p.mouse);
    p.mouse.move = async (x, y) => { await app.evaluate((_e, c) => { global.cursor = c; }, [x, y]); await move(x, y); };
  };
  follow(page);
  at('notch');
  // Hiding it at the top leaves a small notch, which opens it.
  const switchHiding = async () => {
    await page.click('nav [data-tab=settings]'); await page.waitForTimeout(300);
    await page.click('#auto-hide'); // a used switch must not keep it open
    await page.mouse.move(250, 290); await state('idle');
  };
  await page.mouse.move(250, 20); await state('open');
  await switchHiding();
  await page.waitForFunction(() => getComputedStyle(document.getElementById('bar')).opacity === '0'
    && getComputedStyle(document.getElementById('handle')).opacity === '1');
  await page.mouse.move(250, 4); await state('open');
  await switchHiding();
  await page.waitForFunction(() => document.getElementById('island').getBoundingClientRect().top >= 0);

  at('copying');
  await state('idle'); await shot('1-idle');
  for (const t of ['Meeting is at 5 pm tomorrow', 'https://example.com/report', '<img src=x onerror=alert(1)>', 'my-email@example.com']) {
    await copy(t); await state('message'); await page.waitForTimeout(500);
  }
  await shot('2-copied'); await state('idle');

  at('song, volume, news and pictures');
  const send = (name, value) => app.evaluate(({ BrowserWindow }, [n, v]) => BrowserWindow.getAllWindows()[0].webContents.send(n, v), [name, value]);
  const song = { title: '<b>Slow Orbit</b>', artist: 'Paper Comets', playing: true, cover: false };
  await send('song', song); await state('card');
  assert.equal(await page.locator('#card-title').textContent(), song.title); await shot('2-song');
  await state('song');
  await send('level', { kind: 'volume', value: 40, muted: false }); await state('wide');
  await page.getByText('40', { exact: true }).waitFor(); await shot('2-volume'); await state('song');
  await send('alert', { tool: 'Claude Code', asks: false, title: 'Add checkout' }); await state('card');
  await page.getByText('Claude is done').waitFor(); await shot('2-claude'); await state('song');
  await send('song', null); await state('idle');
  const picture = await app.evaluate(async ({ clipboard, nativeImage, ClipboardItem }) => {
    const image = nativeImage.createFromBitmap(Buffer.alloc(60 * 40 * 4, 180), { width: 60, height: 40 });
    await clipboard.write([new ClipboardItem({ 'image/png': new Blob([image.toPNG()], { type: 'image/png' }) })]);
    return image.getSize();
  });
  await state('card'); await page.locator('#card-title', { hasText: 'Screenshot' }).waitFor();
  assert.ok(await page.evaluate(() => document.getElementById('card-picture').getContext('2d').getImageData(80, 50, 1, 1).data[3] > 100), 'the screenshot is shown');
  await shot('2-screenshot'); await page.mouse.move(250, 20); await state('open');
  assert.ok(await page.locator('#clipboard').isVisible(), 'pointing at a screenshot opens the list');
  await page.locator('#list .thumb').first().waitFor(); await shot('2-screenshot-list');
  await page.mouse.move(0, 290); await page.waitForSelector('#island:not([data-state="open"])'); await state('idle');
  await copy('text after the picture'); await state('message'); await state('idle');
  await page.mouse.move(250, 20); await state('open');
  await page.click('nav [data-tab=clipboard]');
  await page.click('#list li:has(.thumb) .text'); await state('message');
  assert.deepEqual(await app.evaluate(async ({ clipboard, nativeImage }) => {
    const [item] = await clipboard.read();
    return nativeImage.createFromBuffer(Buffer.from(await (await item.getType('image/png')).arrayBuffer())).getSize();
  }), picture, 'a picture can be copied again');
  await page.mouse.move(250, 290); await state('idle');
  await page.mouse.move(250, 20); await state('open');
  await page.locator('#list li:has(.thumb)').hover(); await page.locator('#list li:has(.thumb)').getByTitle('Remove').click();
  await page.locator('#list li', { hasText: 'text after the picture' }).hover(); await page.locator('#list li', { hasText: 'text after the picture' }).getByTitle('Remove').click();
  await page.waitForFunction(() => document.querySelectorAll('#list li').length === 4);
  await page.click('nav [data-tab=overview]');
  await shot('3-home');
  await page.click('nav [data-tab=clipboard]');
  // Text copied before the app started may be listed too, so look at the newest four.
  await page.waitForSelector('#list li:nth-child(4)');
  assert.deepEqual((await page.locator('#list .text').allTextContents()).slice(0, 4),
    ['my-email@example.com', '<img src=x onerror=alert(1)>', 'https://example.com/report', 'Meeting is at 5 pm tomorrow']);
  await page.locator('#list li').nth(0).hover();
  await page.locator('#list li').nth(0).getByTitle('Pin').click();
  await page.waitForSelector('#list .pinned'); await shot('4-clipboard');

  at('search');
  await page.fill('#search', 'MEETING');
  await page.waitForFunction(() => document.querySelectorAll('#list li').length === 1);
  await page.click('#list .text'); await state('message');
  assert.equal(await app.evaluate(({ clipboard }) => clipboard.readText()), 'Meeting is at 5 pm tomorrow');
  await page.mouse.move(250, 290); await state('idle');

  await page.mouse.move(250, 20); await state('open');
  await page.fill('#search', '');
  at('pause and private copies');
  await page.click('[data-tab=settings]'); await shot('5-settings');
  await page.click('#recording'); await copy('secret password'); await page.waitForTimeout(900);
  await page.click('#recording'); await page.waitForTimeout(600);
  assert.equal(await page.getByText('secret password').count(), 0, 'paused copies are not stored');

  await app.evaluate(({ clipboard, ClipboardItem }) => clipboard.write([new ClipboardItem({
    'text/plain': 'from a password manager',
    'electron application/osclipboard;format="ExcludeClipboardContentFromMonitorProcessing"': new Blob(['1']),
  })]));
  await page.waitForTimeout(1000);
  assert.equal(await app.evaluate(({ clipboard }) => clipboard.readText()), 'from a password manager');
  assert.equal(await page.getByText('from a password manager').count(), 0, 'private copies are not stored');

  at('note and timer');
  await page.click('[data-tab=folders]');
  assert.deepEqual(await page.locator('#folder-list .name').allTextContents(), (await app.evaluate(({ app: a }) =>
    ['desktop', 'documents', 'downloads'].map((n) => a.getPath(n)))).filter((f, i, all) => all.indexOf(f) === i).map((f) => path.basename(f)));
  await app.evaluate(({ dialog, shell }) => {
    dialog.showOpenDialog = async () => ({ filePaths: [process.cwd()] });
    shell.openPath = async (p) => { global.opened = p; return ''; };
  });
  await page.click('#add-folder');
  await page.getByText('basic', { exact: true }).waitFor(); await shot('6-folders');
  await page.click('#folder-list li:nth-child(1) .open-folder'); await state('idle');
  assert.ok(await app.evaluate(() => global.opened === process.cwd()));
  await page.mouse.move(250, 290); await page.waitForTimeout(300);
  await page.mouse.move(250, 20); await state('open');
  await page.click('nav [data-tab=overview]');
  await page.click('[data-tab=note]'); await page.fill('#note-text', 'Call the client'); await page.waitForTimeout(600); await shot('7-note');
  await page.click('[data-tab=timer]'); await shot('8-timer');
  await page.click('#timer-go'); await page.mouse.move(250, 290); await state('live'); await shot('9-live');
  await copy('split'); await page.waitForSelector('#bubble.split'); await shot('9-split');

  at('usage, long copies and PC type');
  await state('live');
  await copy(`{ "app": "BubuOS", ${'"a": 1, '.repeat(100)} }`); await state('message');
  await page.mouse.move(250, 20); await state('open');
  await page.click('nav [data-tab=overview]'); await page.waitForTimeout(600);
  const right = (id) => page.evaluate((i) => document.querySelector(i).getBoundingClientRect().right, id);
  assert.ok((await right('#recent')) <= (await right('#panel')) - 10, 'long copies stay inside the panel');
  await page.click('[data-tab=ai]');
  await page.getByText('<b>Add checkout</b>').waitFor();
  await page.locator('#ai-limits').getByText('128.4 k').first().waitFor();
  const fits = () => page.evaluate(() => { const box = document.getElementById('ai-limits'); return box.scrollHeight <= box.clientHeight; });
  assert.ok(await fits(), 'both token rows are visible');
  await page.waitForSelector('#stage .figure[data-pose] svg');
  await shot('10-claude');
  if (process.platform !== 'win32') { // the stand-in is a script, which Windows cannot start directly
    await page.click('#check-limits');
    await page.locator('#ai-limits').getByText('84% left').waitFor();
    await page.locator('#ai-limits').getByText('71% left').waitFor(); assert.ok(await fits(), 'both limits are visible'); await shot('11-limits');
    at('chat');
    await page.click('nav [data-tab=chat]');
    await page.fill('#chat-text', 'hello'); await page.keyboard.press('Enter');
    await page.getByText('<b>You said hello', { exact: true }).waitFor(); await shot('12-chat');
    await page.fill('#chat-text', 'more'); await page.click('#chat-send');
    await page.getByText('<b>You said again more', { exact: true }).waitFor();
    await page.locator('.copy-answer').nth(1).click();
    assert.equal(await app.evaluate(({ clipboard }) => clipboard.readText()), '<b>You said again more');
    await page.click('#chat-new');
    await page.click('[data-ask] >> nth=2');
    await page.getByText('You said Summarize this').waitFor();
  }
  await page.click('[data-tab=settings]');
  // One step of the wheel glides through places on the way, and ends exactly there.
  const stops = await page.evaluate(() => new Promise((done) => {
    const box = document.getElementById('settings');
    const seen = [];
    box.scrollTop = 0;
    box.addEventListener('scroll', () => seen.push(box.scrollTop));
    box.dispatchEvent(new WheelEvent('wheel', { deltaY: 50, cancelable: true }));
    setTimeout(() => { box.scrollTop = 0; done(seen); }, 900);
  }));
  assert.ok(stops.length >= 4 && stops.at(-1) === 50, `the wheel glides: ${stops}`);
  // It works everywhere on the page: on a row, on one with buttons, and between two of them.
  const rows = await page.$$eval('#settings > *', (all) => all.slice(0, 3).map((row) => { const r = row.getBoundingClientRect(); return [r.left + 90, r.top + r.height / 2, r.bottom + 2]; }));
  for (const [x, y] of [...rows.map(([left, middle]) => [left, middle]), ...rows.map(([left, , gap]) => [left, gap])]) {
    await page.mouse.move(x, y);
    await page.mouse.wheel(0, 60);
    await page.waitForFunction(() => document.getElementById('settings').scrollTop === 60).catch(() => assert.fail(`the wheel does nothing at ${x}, ${y}`));
    await page.evaluate(() => { document.getElementById('settings').scrollTop = 0; });
    await page.waitForTimeout(120);
  }
  for (const [name, value] of [['slow', '1.7'], ['off', '0'], ['normal', '1']]) {
    await page.click(`[data-pace=${name}]`);
    assert.equal(await page.evaluate(() => document.documentElement.style.getPropertyValue('--pace')), value, `animation speed ${name}`);
  }
  const notch = () => page.evaluate(() => { const { width, height } = getComputedStyle(document.getElementById('handle')); return `${width} ${height}`; });
  assert.equal(await notch(), '76px 13px');
  await page.click('[data-notch=original]');
  assert.equal(await notch(), '185px 32px', "Apple's size");
  assert.ok(await page.evaluate(() => island.state().then((s) => s.bigNotch)), 'the size is remembered');
  await page.click('[data-notch=small]');
  assert.equal(await notch(), '76px 13px');
  await page.click('[data-power=low]'); await page.waitForSelector('html.low');
  assert.equal(await page.evaluate(() => {
    const island = document.getElementById('island');
    const glass = island.classList.contains('lens');
    island.classList.add('lens'); // as when it was made of glass before
    const { backgroundColor } = getComputedStyle(document.querySelector('.skin[data-for="open"]'));
    island.classList.toggle('lens', glass);
    return backgroundColor;
  }), 'rgb(0, 0, 0)', 'low-end mode is plain black');
  await page.click('[data-power=high]'); await page.waitForSelector('html:not(.low)');
  await page.click('[data-power=low]');
  // Another window right behind the island.
  await app.evaluate(({ BrowserWindow }) => { global.covered = setInterval(() => BrowserWindow.getAllWindows()[0].webContents.send('covered', true), 20); });
  await page.mouse.move(250, 290); await state('live');
  await page.waitForFunction(() => getComputedStyle(document.getElementById('bar')).opacity === '0');
  await page.waitForFunction(() => getComputedStyle(document.getElementById('handle')).pointerEvents === 'auto');
  await page.mouse.move(250, 2); await state('open'); // the thin line opens it too
  await page.waitForFunction(() => document.getElementById('island').getBoundingClientRect().top >= 0);
  await page.mouse.move(250, 290); await state('live');
  await app.evaluate(({ BrowserWindow }) => { clearInterval(global.covered); BrowserWindow.getAllWindows()[0].webContents.send('covered', false); });
  await page.waitForFunction(() => document.getElementById('island').getBoundingClientRect().top >= 0);

  at('dragging');
  // Slide the island to the right, and check it stops at the screen edge.
  const left = () => app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].getBounds().x);
  const drag = async (by) => {
    await page.mouse.move(250, 20); await state('open');
    const from = await left();
    await page.mouse.down();
    await app.evaluate((_e, n) => { global.cursorShift = n; }, by);
    await page.mouse.move(255, 20);
    // Let go only once the app has caught up; it may be busy moving windows.
    for (let i = 0; i < 40 && (await left()) === from; i++) { await page.mouse.move(255 + (i % 2), 20); await page.waitForTimeout(50); }
    await page.waitForTimeout(150);
    await page.mouse.up();
    await app.evaluate(() => { global.cursorShift = 0; });
  };
  const before = await left();
  const screenWidth = await app.evaluate(({ screen }) => screen.getPrimaryDisplay().bounds.width);
  assert.equal(before, (screenWidth - 500) / 2, 'starts in the centre');
  // On Windows the computer's real mouse interrupts a simulated drag, so drag.ps1
  // tests it there with real mouse input instead.
  if (process.platform !== 'win32') {
    await drag(5000);
    await page.mouse.move(250, 290); await state('live');
    assert.equal(await left(), screenWidth - 500);
  }

  at('timer end');
  // Finish the timer early by moving the page's clock forward.
  await page.evaluate(() => { const now = Date.now; Date.now = () => now() + 25 * 60_000; });
  await page.getByText("Time's up").waitFor();
  assert.deepEqual(errors, []);
  at('lockdown');
  // The page must not be able to leave, open windows or reach the internet.
  const online = await page.evaluate(() => fetch('https://example.com').then(() => true, () => false));
  assert.equal(online, false);
  assert.equal(await page.evaluate(() => window.open('https://example.com')), null);
  at('closing');
  // Closing leaves the notch, and it keeps working in the background; only Quit ends it.
  const pill = (shown) => page.waitForFunction((want) => (getComputedStyle(document.getElementById('bar')).opacity === '1') === want
    && (getComputedStyle(document.getElementById('handle')).opacity === '0') === want, shown);
  await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].close());
  await pill(false);
  assert.ok(await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].isVisible()));
  await copy('copied while closed'); await state('message'); await page.waitForSelector('#island:not([data-state="message"])');
  await pill(false);
  await page.mouse.move(250, 4); await state('open'); // the notch opens it
  await page.mouse.move(250, 290); await page.waitForSelector('#island:not([data-state="open"])');
  await pill(false);
  assert.ok(await page.evaluate(() => window.island.search('copied while closed').then((r) => r.length === 1)));
  await app.evaluate(({ app: a }) => a.emit('second-instance', {}, []));
  await pill(true);
  await app.evaluate(({ app: a }) => { setTimeout(() => a.quit(), 50); });
  await app.waitForEvent('close');

  if (process.platform === 'win32') {
    const raw = fs.readFileSync(path.join(data, 'island.json'), 'utf8');
    assert.ok(raw.includes('encrypted') && !raw.includes('Call the client'), 'saved data is encrypted');
  }

  at('second launch');
  app = await launch(); page = await app.firstWindow();
  await app.evaluate(({ screen, BrowserWindow }) => {
    screen.getCursorScreenPoint = () => {
      const b = BrowserWindow.getAllWindows()[0].getBounds();
      return { x: b.x + 250, y: b.y + 25 };
    };
  });
  await state('open');
  await page.waitForSelector('#list li', { state: 'attached' });
  const kept = await page.locator('#list .text').allTextContents();
  assert.equal(kept[0], 'my-email@example.com');
  assert.ok(!kept.includes('https://example.com/report'), 'unpinned history is gone after a restart');
  assert.equal(await page.locator('#folder-list .name').first().textContent(), 'basic', 'added folders are kept');
  assert.equal(await page.inputValue('#note-text'), 'Call the client');
  await page.waitForSelector('html.low'); // the choice is kept
  at('second close');
  await app.evaluate(({ app: a }) => { setTimeout(() => a.quit(), 50); });
  await app.waitForEvent('close');
  fs.rmSync(data, { recursive: true, force: true });
  console.log('App test passed');
})().catch((err) => { console.error(err); process.exit(1); });
