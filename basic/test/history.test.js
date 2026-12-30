const test = require('node:test');
const assert = require('node:assert/strict');
const { History, MAX_ITEMS, MAX_CHARS, MAX_PICTURES } = require('../src/history');

const previews = (h, q) => h.search(q).map((i) => i.preview);

test('newest first, and repeats move to the front', () => {
  const h = new History();
  ['a', 'b', 'a'].forEach((t) => h.add(t));
  assert.deepEqual(previews(h), ['a', 'b']);
});

test('ignores blank and oversized text', () => {
  const h = new History();
  assert.equal(h.add('  \n'), false);
  assert.equal(h.add('x'.repeat(MAX_CHARS + 1)), false);
  assert.equal(h.items.length, 0);
});

test('pinned items stay first, survive the limit and clearing', () => {
  const h = new History();
  h.add('keep');
  h.togglePin(h.items[0].id);
  for (let i = 0; i < MAX_ITEMS + 5; i++) h.add(`t${i}`);
  assert.equal(h.items.length, MAX_ITEMS + 1);
  assert.equal(previews(h)[0], 'keep');
  h.clearUnpinned();
  assert.deepEqual(h.pinnedTexts(), ['keep']);
  assert.deepEqual(previews(new History(h.pinnedTexts())), ['keep']);
});

test('search ignores case; the full text is kept', () => {
  const h = new History();
  const long = `Hello\n   World ${'x'.repeat(500)}`;
  h.add(long);
  h.add('other');
  const [hit] = h.search('WORLD');
  assert.ok(hit.preview.startsWith('Hello World'));
  assert.equal(h.get(hit.id).text, long);
});

test('pictures are listed, found, never pinned, and only a few are kept', () => {
  const h = new History();
  h.add('text');
  for (let i = 0; i < MAX_PICTURES + 3; i++) h.addPicture({ png: Buffer.from([i, 1]), thumb: Buffer.from([i]), width: 640, height: 480 });
  h.addPicture({ png: Buffer.from([9, 1]), thumb: Buffer.from([9]), width: 640, height: 480 }); // known already
  const all = h.search();
  assert.equal(all.filter((i) => i.picture).length, MAX_PICTURES);
  assert.equal(all[0].preview, 'Picture 640 × 480');
  assert.equal(h.get(all[0].id).png[0], 9);
  h.togglePin(all[0].id);
  assert.deepEqual(h.pinnedTexts(), []);
  assert.equal(h.newest(), 'text');
  assert.equal(h.search('picture').length, MAX_PICTURES);
});
