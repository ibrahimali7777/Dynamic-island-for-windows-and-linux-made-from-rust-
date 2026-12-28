const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

delete process.env.CLAUDE_CONFIG_DIR;
delete process.env.CODEX_HOME;
const { Usage } = require('../src/usage');

// The same made-up logs are used by the Rust version's test.
const fixture = JSON.parse(fs.readFileSync(path.join(__dirname, 'usage-fixture.json'), 'utf8'));

function write(home, files) {
  for (const [name, lines] of Object.entries(files)) {
    const file = path.join(home, name);
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.appendFileSync(file, lines.map((l) => (typeof l === 'string' ? l : JSON.stringify(l)) + '\n').join(''));
  }
}

test('reads usage, and only what is new the second time', async () => {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'usage-'));
  const usage = new Usage(home);
  assert.deepEqual(await usage.read(fixture.now), []);
  write(home, fixture.files);
  assert.deepEqual(await usage.read(fixture.now), fixture.first);
  write(home, fixture.added);
  assert.deepEqual((await usage.read(fixture.now))[0], fixture.second);
});
