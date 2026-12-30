const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

// The same made-up logs are used by the Rust version.
const fixture = require('./alerts-fixture.json');

test('knows when an answer is finished and when there is a question', () => {
  const { Turn } = require('../src/alerts');
  const turn = new Turn();
  assert.deepEqual(fixture.lines.map((l) => turn.read(l)), fixture.news);
  assert.equal(turn.title, fixture.title);
  assert.equal(turn.project, fixture.project);
  const codex = new Turn();
  assert.deepEqual(fixture.codex.map((l) => codex.read(l)), fixture.codexNews);
});

test('tells once, only about what is new, and not about helpers', async () => {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'alerts-'));
  process.env.CLAUDE_CONFIG_DIR = path.join(home, 'claude');
  process.env.CODEX_HOME = path.join(home, 'codex');
  const { Alerts } = require('../src/alerts');
  const folder = path.join(home, 'claude', 'projects', 'shop');
  fs.mkdirSync(path.join(folder, 'one', 'subagents'), { recursive: true });
  const log = path.join(folder, 'one.jsonl');
  const at = (ago) => new Date(Date.now() - ago * 1000).toISOString();
  const line = (type, ago, message) => `${JSON.stringify({ type, timestamp: at(ago), cwd: '/work/shop', message })}\n`;
  const done = { stop_reason: 'end_turn', content: [{ type: 'text' }] };
  fs.writeFileSync(log, line('user', 900, { content: 'old' }) + line('assistant', 800, done));
  const told = [];
  const alerts = new Alerts((a) => told.push(a));
  alerts.set(true);
  const wait = (ms) => new Promise((go) => setTimeout(go, ms));
  await wait(200);
  fs.appendFileSync(log, line('user', 60, { content: 'new' }));
  await wait(1100);
  assert.deepEqual(told, []);
  fs.appendFileSync(log, line('assistant', -1, done));
  fs.writeFileSync(path.join(folder, 'one', 'subagents', 'two.jsonl'), line('user', 60, { content: 'new' }) + line('assistant', -1, done));
  await wait(1300);
  alerts.set(false);
  assert.deepEqual(told, [{ tool: 'Claude Code', asks: false, title: 'shop' }]);
  fs.rmSync(home, { recursive: true, force: true });
});
