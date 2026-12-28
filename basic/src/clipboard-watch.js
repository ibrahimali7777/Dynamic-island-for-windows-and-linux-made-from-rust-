// Says when it is safe to read the clipboard. Many Windows apps copy in two
// steps, and reading between them makes their copy fail. Windows keeps a change
// counter that can be checked without touching the clipboard, so wait until it
// has changed and then stayed the same for one check.

function createWatch() {
  if (process.platform !== 'win32') return () => true;
  const counter = require('koffi').load('user32.dll').func('uint32_t __stdcall GetClipboardSequenceNumber()');
  let seen = counter();
  let done = seen;
  return () => {
    const now = counter();
    const quiet = now === seen;
    seen = now;
    if (!quiet || now === done) return false;
    done = now;
    return true;
  };
}

module.exports = { createWatch };
