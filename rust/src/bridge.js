// Gives the shared page the same `island` functions that Electron's preload.js does.
(() => {
  const call = (name, args) => window.__TAURI_INTERNALS__.invoke(name, args);
  const on = (event) => (fn) => {
    const handler = window.__TAURI_INTERNALS__.transformCallback(({ payload }) => fn(...(payload ?? [])));
    call('plugin:event|listen', { event, target: { kind: 'Any' }, handler });
  };
  window.island = Object.freeze({
    state: () => call('state'),
    search: (query) => call('search', { query }),
    copy: (id) => call('copy', { id }),
    pin: (id) => call('pin', { id }),
    remove: (id) => call('remove', { id }),
    clear: () => call('clear'),
    pause: (on) => call('pause', { on }),
    saveNote: (text) => call('save_note', { text }),
    setInteractive: (on) => call('set_interactive', { on }),
    focus: () => call('focus'),
    blur: () => call('blur'),
    dragStart: () => call('drag_start'),
    dragMove: () => call('drag_move'),
    dragEnd: () => call('drag_end'),
    onCopied: on('copied'),
    onToggle: on('toggle'),
    onCursor: on('cursor'),
  });
})();
