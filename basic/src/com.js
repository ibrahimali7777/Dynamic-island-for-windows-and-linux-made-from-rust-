// Calls Windows' own music and sound functions directly, so no extra helper program is
// needed. Each Windows object starts with a table of its functions; `index` is the place
// of a function in that table, from the Windows SDK.
const koffi = require('koffi');

const ole = koffi.load('ole32.dll');
const base = koffi.load('combase.dll');
const api = {
  create: ole.func('int32_t __stdcall CoCreateInstance(void *id, void *outer, uint32_t where, void *type, _Out_ void **out)'),
  factory: base.func('int32_t __stdcall RoGetActivationFactory(void *name, void *type, _Out_ void **out)'),
  makeText: base.func('int32_t __stdcall WindowsCreateString(str16 text, uint32_t length, _Out_ void **out)'),
  readText: base.func('str16 __stdcall WindowsGetStringRawBuffer(void *text, void *length)'),
  freeText: base.func('int32_t __stdcall WindowsDeleteString(void *text)'),
};
const POINTER = koffi.sizeof('void *');
const RELEASE = koffi.proto('uint32_t __stdcall ComRelease(void *self)');
const GET = koffi.proto('int32_t __stdcall ComGet(void *self, _Out_ void **out)');
const GET_NUMBER = koffi.proto('int32_t __stdcall ComGetNumber(void *self, _Out_ int32_t *out)');
const GET_FLOAT = koffi.proto('int32_t __stdcall ComGetFloat(void *self, _Out_ float *out)');
const QUERY = koffi.proto('int32_t __stdcall ComQuery(void *self, void *type, _Out_ void **out)');

function call(self, index, proto, ...args) {
  const table = koffi.decode(self, 0, 'void *');
  return koffi.call(koffi.decode(table, index * POINTER, 'void *'), proto, self, ...args);
}

function check(result, what) {
  if (result < 0) throw new Error(`${what}: 0x${(result >>> 0).toString(16)}`);
}

// Everything taken from Windows is given back when `work` ends.
class Scope {
  constructor() { this.held = []; }

  keep(pointer) { if (pointer) this.held.push(pointer); return pointer; }

  // Asks an object for another object. Gives null if there is none.
  get(self, index) {
    const out = [null];
    check(call(self, index, GET, out), `get ${index}`);
    return this.keep(out[0]);
  }

  text(self, index) {
    const out = [null];
    check(call(self, index, GET, out), `text ${index}`);
    if (!out[0]) return '';
    const text = api.readText(out[0], null);
    api.freeText(out[0]);
    return text ?? '';
  }

  query(self, type) {
    const out = [null];
    check(call(self, 0, QUERY, type, out), 'query');
    return this.keep(out[0]);
  }

  // Waits for something Windows does in the background.
  async wait(operation) {
    const info = this.query(operation, ASYNC_INFO);
    for (let i = 0; i < 150; i++) {
      const status = number(info, 7);
      if (status === 1) return this.get(operation, 8);
      if (status > 1) throw new Error('Windows could not finish it');
      await new Promise((go) => setTimeout(go, 20));
    }
    throw new Error('Windows took too long');
  }

  end() {
    for (const pointer of this.held.reverse()) release(pointer);
    this.held = [];
  }
}

function number(self, index) {
  const out = [0];
  check(call(self, index, GET_NUMBER, out), `number ${index}`);
  return out[0];
}

function float(self, index) {
  const out = [0];
  check(call(self, index, GET_FLOAT, out), `float ${index}`);
  return out[0];
}

const release = (pointer) => { if (pointer) call(pointer, 2, RELEASE); };

function guid(text) {
  const [a, b, c, d, e] = text.split('-');
  const out = Buffer.alloc(16);
  out.writeUInt32LE(parseInt(a, 16), 0);
  out.writeUInt16LE(parseInt(b, 16), 4);
  out.writeUInt16LE(parseInt(c, 16), 6);
  Buffer.from(d + e, 'hex').copy(out, 8);
  return out;
}
const ASYNC_INFO = guid('00000036-0000-0000-c000-000000000046');

function create(id, type) {
  const out = [null];
  check(api.create(id, null, 23, type, out), 'create');
  return out[0];
}

function factory(name, type) {
  const text = [null];
  check(api.makeText(name, name.length, text), 'name');
  const out = [null];
  const result = api.factory(text[0], type, out);
  api.freeText(text[0]);
  check(result, name);
  return out[0];
}

async function using(work) {
  const scope = new Scope();
  try { return await work(scope); } finally { scope.end(); }
}

module.exports = { koffi, call, check, number, float, release, guid, create, factory, using };
