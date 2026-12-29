// While the island is closed it needs very little memory, but Windows only takes back
// what an app no longer uses when it runs short. This hands it back at once. Whatever
// is needed again returns by itself. The Rust version asks its web engine for the same.
const { app } = require('electron');

const PROCESS_QUERY_LIMITED_INFORMATION = 0x1000;
const PROCESS_SET_QUOTA = 0x100;

let api;
function rest() {
  if (process.platform !== 'win32') return;
  try {
    if (!api) {
      const kernel = require('koffi').load('kernel32.dll');
      api = {
        open: kernel.func('intptr_t __stdcall OpenProcess(uint32_t access, int32_t inherit, uint32_t pid)'),
        empty: kernel.func('int32_t __stdcall K32EmptyWorkingSet(intptr_t process)'),
        close: kernel.func('int32_t __stdcall CloseHandle(intptr_t handle)'),
      };
    }
    // Only the app's own processes.
    for (const { pid } of app.getAppMetrics()) {
      const own = api.open(PROCESS_QUERY_LIMITED_INFORMATION | PROCESS_SET_QUOTA, 0, pid);
      if (!own) continue;
      api.empty(own);
      api.close(own);
    }
  } catch (err) { console.warn('Could not give memory back:', err); }
}

module.exports = { rest };
