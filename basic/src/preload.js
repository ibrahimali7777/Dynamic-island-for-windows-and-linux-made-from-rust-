const { contextBridge, ipcRenderer } = require('electron');

const on = (channel) => (fn) => ipcRenderer.on(channel, (_e, ...args) => fn(...args));

contextBridge.exposeInMainWorld('island', {
  state: () => ipcRenderer.invoke('state'),
  search: (query) => ipcRenderer.invoke('search', query),
  copy: (id) => ipcRenderer.invoke('copy', id),
  pin: (id) => ipcRenderer.invoke('pin', id),
  remove: (id) => ipcRenderer.invoke('remove', id),
  clear: () => ipcRenderer.invoke('clear'),
  pause: (value) => ipcRenderer.invoke('pause', value),
  setKeepClear: (value) => ipcRenderer.invoke('keep-clear', value),
  setMoveAside: (value) => ipcRenderer.invoke('move-aside', value),
  panelOpen: (value) => ipcRenderer.send('panel-open', value),
  centre: () => ipcRenderer.invoke('centre'),
  quit: () => ipcRenderer.send('quit'),
  folders: () => ipcRenderer.invoke('folders'),
  addFolder: () => ipcRenderer.invoke('add-folder'),
  openFolder: (index) => ipcRenderer.invoke('open-folder', index),
  removeFolder: (index) => ipcRenderer.invoke('remove-folder', index),
  saveNote: (text) => ipcRenderer.send('note', text),
  setInteractive: (value) => ipcRenderer.send('interactive', value),
  focus: () => ipcRenderer.send('focus'),
  blur: () => ipcRenderer.send('blur'),
  dragStart: (x) => ipcRenderer.send('drag-start', x),
  dragMove: () => ipcRenderer.send('drag-move'),
  dragEnd: () => ipcRenderer.send('drag-end'),
  onCopied: on('copied'),
  onToggle: on('toggle'),
  onCursor: on('cursor'),
});
