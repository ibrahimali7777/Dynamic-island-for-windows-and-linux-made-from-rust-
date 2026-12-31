// On Linux only the drawn parts of the window catch the mouse, so the page gets
// ordinary mouse events and tells the app which parts those are.
(() => {
  const send = (parts) => window.__TAURI_INTERNALS__.invoke('set_shape', { parts });
  const { onCursor } = window.island;
  window.island = Object.freeze({
    ...window.island,
    setInteractive: () => {},
    media: null,
    glass: null,
    rest: null,
    chatReady: null,
    setAutoHide: null,
    setStartup: null,
    quit: () => window.__TAURI_INTERNALS__.invoke('quit'),
    show: null,
    hide: null, // there is no tray icon to bring it back with
    onCursor: (fn) => {
      let last = '';
      let gone = false;
      document.addEventListener('mousemove', (e) => {
        const at = `${e.clientX} ${e.clientY}`;
        // After the mouse leaves, WebKit repeats its last position once more.
        if (gone && at === last) return;
        gone = false;
        last = at;
        fn(e.clientX, e.clientY);
      });
      onCursor(() => { gone = true; fn(); }); // the app reports when the mouse leaves
    },
  });
  document.addEventListener('DOMContentLoaded', () => {
    const parts = [document.getElementById('island'), document.getElementById('bubble')];
    let last = '';
    const measure = () => {
      const now = parts.map((p) => p.getBoundingClientRect()).filter((r) => r.width >= 1)
        .map((r) => [Math.floor(r.left), Math.floor(r.top), Math.ceil(r.width), Math.ceil(r.height)]);
      if (JSON.stringify(now) === last) return;
      last = JSON.stringify(now);
      send(now);
    };
    const observer = new ResizeObserver(measure);
    parts.forEach((p) => observer.observe(p));
    window.addEventListener('resize', measure);
    // Typing needs the keyboard; everything else leaves it with the app in use.
    document.addEventListener('mousedown', (e) => { if (e.target.closest('input[type="search"], textarea')) window.island.focus(); });
  });
})();
