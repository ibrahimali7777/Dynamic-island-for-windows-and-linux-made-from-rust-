// Says when Claude Code or Codex is done, or asks something, from the logs those
// programs keep on this computer. Only the end of a log that just changed is read.
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { FOLDER } = require('./chat');

const QUIET_MS = 700; // several lines are often written right after each other
const TAIL = 256 * 1024;
const SHORT = 8; // seconds; the user is still looking at anything that took less
const QUESTIONS = ['AskUserQuestion', 'ExitPlanMode'];

const folderName = (p) => String(p ?? '').split(/[\\/]/).filter(Boolean).pop() ?? '';
const seconds = (v) => Date.parse(v) / 1000 || 0;

// What one log says so far. `read` takes its next line and returns 'done', 'asks' or nothing.
class Turn {
  constructor() { Object.assign(this, { title: '', project: '', start: 0, last: 0, waiting: true }); }

  read(d) {
    const time = seconds(d.timestamp);
    if (d.type === 'ai-title') this.title = String(d.aiTitle ?? '').slice(0, 80);
    if (!time || d.isSidechain) return null;
    if (d.payload) return this.codex(d.payload, time);
    if (d.cwd) this.project = folderName(d.cwd);
    const parts = Array.isArray(d.message?.content) ? d.message.content : [];
    if (d.type === 'user' && !d.isMeta) {
      this.last = time;
      // Answers of tools are written as if the user said them.
      if (!parts.some((p) => p?.type === 'tool_result')) this.start = time;
      this.waiting = false;
    }
    if (d.type !== 'assistant') return null;
    this.last = time;
    if (parts.some((p) => p?.type === 'tool_use' && QUESTIONS.includes(p.name))) return this.stop('asks');
    return d.message?.stop_reason === 'end_turn' ? this.stop('done') : null;
  }

  codex(p, time) {
    if (p.cwd) this.project = folderName(p.cwd);
    this.last = time;
    if (p.type === 'user_message') { this.start = time; this.waiting = false; }
    return p.type === 'task_complete' ? this.stop('done') : null;
  }

  stop(kind) {
    if (this.waiting) return null;
    this.waiting = true;
    return kind === 'asks' || this.last - this.start >= SHORT ? kind : null;
  }
}

class Alerts {
  // `tell` gets { tool, asks, title }.
  constructor(tell, home = os.homedir()) {
    this.tell = tell;
    this.places = [
      { tool: 'Claude Code', folder: path.join(process.env.CLAUDE_CONFIG_DIR || path.join(home, '.claude'), 'projects') },
      { tool: 'Codex', folder: path.join(process.env.CODEX_HOME || path.join(home, '.codex'), 'sessions') },
    ];
    this.logs = new Map();
    this.waits = new Map();
  }

  set(on) {
    if (Boolean(this.on) === on) return;
    this.on = on;
    this.since = Date.now() / 1000;
    if (on) for (const place of this.places) this.watch(place);
    else {
      for (const place of this.places) { place.watcher?.close(); place.watcher = null; clearTimeout(place.again); }
      for (const timer of this.waits.values()) clearTimeout(timer);
      this.waits.clear();
      this.logs.clear();
    }
  }

  watch(place) {
    if (!this.on) return;
    // The program may be installed later, so look again now and then.
    const later = () => { place.watcher?.close(); place.watcher = null; clearTimeout(place.again); place.again = setTimeout(() => this.watch(place), 30_000); place.again.unref?.(); };
    try {
      place.watcher = fs.watch(place.folder, { recursive: true }, (_event, name) => {
        if (!name?.endsWith('.jsonl') || /(^|[\\/])subagents[\\/]/.test(name)) return;
        const file = path.join(place.folder, name);
        clearTimeout(this.waits.get(file));
        this.waits.set(file, setTimeout(() => { this.waits.delete(file); this.look(place.tool, file).catch(() => {}); }, QUIET_MS));
      });
      place.watcher.on('error', later);
    } catch { later(); }
  }

  async look(tool, file) {
    const { size } = await fs.promises.stat(file);
    let log = this.logs.get(file);
    if (!log || size < log.offset) {
      if (this.logs.size > 40) this.logs.clear();
      this.logs.set(file, log = { offset: Math.max(0, size - TAIL), turn: new Turn() });
    }
    if (log.reading) { setTimeout(() => this.look(tool, file).catch(() => {}), QUIET_MS); return; }
    if (size === log.offset) return;
    log.reading = true;
    let news = null;
    const handle = await fs.promises.open(file, 'r');
    try {
      const data = Buffer.alloc(size - log.offset);
      const { bytesRead } = await handle.read(data, 0, data.length, log.offset);
      const end = data.lastIndexOf(10, bytesRead - 1) + 1; // an unfinished line is read next time
      log.offset += end;
      for (const line of data.toString('utf8', 0, end).split('\n')) {
        let entry = null;
        try { entry = JSON.parse(line); } catch { continue; } // the first one may be cut off
        const kind = entry && log.turn.read(entry);
        if (kind) news = log.turn.last >= this.since ? kind : null;
        else if (!log.turn.waiting) news = null; // it went on working
      }
    } finally {
      log.reading = false;
      await handle.close();
    }
    const { title, project } = log.turn;
    if (news && this.on && project !== FOLDER) this.tell({ tool, asks: news === 'asks', title: title || project });
  }
}

module.exports = { Alerts, Turn };
