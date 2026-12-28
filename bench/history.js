// The same work as rust/examples/bench.rs, so the two can be compared.
const { History } = require('../basic/src/history');

const texts = Array.from({ length: 100 }, (_, i) => `Item ${i} ${'The quick brown fox jumps. '.repeat(400)}`);
const median = (runs) => runs.sort((a, b) => a - b)[runs.length >> 1];
const h = new History();
const add = [];
const search = [];
for (let run = 0; run < 200; run++) {
  // Fresh strings each time, like real copies, so none are the same object.
  const copies = texts.map((t) => Buffer.from(t).toString());
  let start = performance.now();
  for (const c of copies) h.add(c);
  add.push(((performance.now() - start) * 1000) / 100);
  start = performance.now();
  h.search('item 42 the');
  search.push((performance.now() - start) * 1000);
}
console.log(JSON.stringify({ addMicros: +median(add).toFixed(2), searchMicros: +median(search).toFixed(1) }));
