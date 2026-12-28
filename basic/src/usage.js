// Reads how much Claude Code and Codex were used, from the logs those programs
// keep on this computer. It only takes token counts, session names, project folder
// names and limits. Nothing is sent anywhere.
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const { FOLDER } = require('./chat');

const BUCKET = 10 * 60; // seconds
const DAY = 24 * 3600;
const WEEK = 7 * DAY;
const CHUNK = 1 << 20;
const MAX_SESSIONS = 8;

const number = (v) => (Number.isFinite(v) && v > 0 ? v : 0);
const seconds = (v) => Date.parse(v) / 1000 || 0;

const newLog = () => ({ offset: 0, rest: Buffer.alloc(0), buckets: new Map(), title: '', first: '', activity: '', project: '', start: 0, last: 0, waiting: false, done: 0, total: 0, lastId: '', lastTokens: 0, seen: 0, limits: null });

function count(log, time, tokens) {
  const key = Math.floor(time / BUCKET);
  log.buckets.set(key, (log.buckets.get(key) ?? 0) + tokens);
}

// The start of the first question, for sessions without a name of their own.
function firstWords(content) {
  const text = typeof content === 'string' ? content : Array.isArray(content) ? content.find((p) => p?.type === 'text')?.text : '';
  const line = String(text ?? '').trim().split('\n')[0].trim().slice(0, 80);
  return line.startsWith('<') ? '' : line; // written by a program, not by a person
}

// What it is doing now, such as "Bash · Run the tests".
function activity(tool) {
  const input = tool.input ?? {};
  const file = String(input.file_path ?? '').split(/[\\/]/).pop();
  const about = [input.description, file, input.command, input.pattern].find((v) => typeof v === 'string' && v) ?? '';
  return `${tool.name}${about ? ` · ${about.split('\n')[0].slice(0, 60)}` : ''}`;
}

function readClaude(log, d) {
  if (d.type === 'ai-title' || d.type === 'summary') log.title = String(d.aiTitle ?? d.summary ?? '').slice(0, 80);
  const time = seconds(d.timestamp);
  if (time && (d.type === 'user' || d.type === 'assistant')) {
    log.start ||= time;
    log.last = time;
    log.waiting = d.type === 'assistant' && d.message?.stop_reason === 'end_turn';
    if (d.cwd) log.project = String(d.cwd).split(/[\\/]/).filter(Boolean).pop() ?? '';
    if (d.type === 'user' && !d.isMeta) log.first ||= firstWords(d.message?.content);
  }
  if (d.type !== 'assistant' || !time) return;
  const u = d.message?.usage;
  if (u) {
    // One answer is written on several lines that repeat its totals. Text read
    // again from the cache is left out, because it would hide the real work.
    const tokens = number(u.input_tokens) + number(u.cache_creation_input_tokens) + number(u.output_tokens);
    const id = String(d.message.id ?? '');
    count(log, time, id && id === log.lastId ? tokens - log.lastTokens : tokens);
    log.lastId = id;
    log.lastTokens = tokens;
  }
  for (const part of Array.isArray(d.message?.content) ? d.message.content : []) {
    if (part?.type === 'tool_use' && typeof part.name === 'string') log.activity = activity(part);
    if (part?.type === 'tool_use' && part.name === 'TodoWrite' && Array.isArray(part.input?.todos)) {
      log.total = part.input.todos.length;
      log.done = part.input.todos.filter((t) => t?.status === 'completed').length;
    }
  }
}

function readCodex(log, d) {
  const time = seconds(d.timestamp);
  const p = d.payload;
  if (!p || !time) return;
  log.start ||= time;
  log.last = time;
  if (p.cwd) log.project = String(p.cwd).split(/[\\/]/).filter(Boolean).pop() ?? '';
  if (p.type === 'user_message') { log.waiting = false; log.title ||= String(p.message ?? '').trim().split('\n')[0].slice(0, 80); }
  if (p.type === 'task_complete') log.waiting = true;
  if (p.type !== 'token_count') return;
  const all = p.info?.total_token_usage;
  if (all) {
    const now = number(all.input_tokens) - number(all.cached_input_tokens) + number(all.output_tokens);
    if (now > log.seen) count(log, time, now - log.seen);
    log.seen = now;
  }
  const limits = [p.rate_limits?.primary, p.rate_limits?.secondary].filter((l) => Number.isFinite(l?.used_percent)).map((l) => ({
    minutes: number(l.window_minutes),
    percent: Math.min(100, Math.max(0, l.used_percent)),
    resets: number(l.resets_at) || (number(l.resets_in_seconds) ? time + l.resets_in_seconds : 0),
  }));
  if (limits.length) log.limits = { time, list: limits };
}

// Reads only what was added since the last time.
async function readNew(file, log, size, use) {
  if (size < log.offset) Object.assign(log, newLog());
  if (size === log.offset) return;
  const handle = await fs.promises.open(file, 'r');
  try {
    const chunk = Buffer.alloc(Math.min(CHUNK, size - log.offset));
    while (log.offset < size) {
      const { bytesRead } = await handle.read(chunk, 0, chunk.length, log.offset);
      if (!bytesRead) break;
      log.offset += bytesRead;
      let data = Buffer.concat([log.rest, chunk.subarray(0, bytesRead)]);
      let end;
      while ((end = data.indexOf(10)) >= 0) {
        try { use(log, JSON.parse(data.toString('utf8', 0, end))); } catch { /* not a complete entry */ }
        data = data.subarray(end + 1);
      }
      log.rest = Buffer.from(data);
    }
  } finally {
    await handle.close();
  }
}

async function findLogs(folder, depth, oldest, found = []) {
  let items = [];
  try { items = await fs.promises.readdir(folder, { withFileTypes: true }); } catch { return found; }
  for (const item of items) {
    const full = path.join(folder, item.name);
    if (item.isDirectory() && depth > 0) await findLogs(full, depth - 1, oldest, found);
    else if (item.isFile() && item.name.endsWith('.jsonl')) {
      const info = await fs.promises.stat(full).catch(() => null);
      if (info && info.mtimeMs / 1000 >= oldest) found.push({ file: full, size: info.size });
    }
  }
  return found;
}

function report(name, logs, now, known) {
  const hours = Array(24).fill(0);
  let five = 0;
  let week = 0;
  const sessions = [];
  let limits = null;
  for (const [file, log] of logs) {
    let tokens = 0;
    for (const [key, n] of log.buckets) {
      const age = now - key * BUCKET;
      tokens += n;
      if (age < WEEK) week += n;
      if (age < 5 * 3600) five += n;
      if (age >= 0 && age < DAY) hours[23 - Math.floor(age / 3600)] += n;
    }
    if (log.limits && log.limits.time > (limits?.time ?? 0)) limits = log.limits;
    // Helpers started by a session count towards the totals, but are not sessions.
    if (!log.last || now - log.last > DAY || /[\\/]subagents[\\/]/.test(file)) continue;
    if (log.project === FOLDER) continue; // the island's own chat
    const ago = Math.max(0, now - log.last);
    sessions.push({
      title: log.title || log.first || log.project || name, activity: log.activity, project: log.project, minutes: Math.floor((log.last - log.start) / 60),
      tokens, ago: Math.floor(ago), working: !log.waiting && ago < 180, done: log.done, total: log.total,
    });
  }
  sessions.sort((a, b) => a.ago - b.ago);
  return {
    name, five, week, hours, sessions: sessions.slice(0, MAX_SESSIONS),
    limits: (limits?.list ?? known).map((l) => ({ ...l, percent: l.resets && l.resets < now ? 0 : l.percent })),
  };
}

class Usage {
  constructor(home = os.homedir()) {
    this.tools = [
      { name: 'Claude Code', folder: path.join(process.env.CLAUDE_CONFIG_DIR || path.join(home, '.claude'), 'projects'), use: readClaude, logs: new Map() },
      { name: 'Codex', folder: path.join(process.env.CODEX_HOME || path.join(home, '.codex'), 'sessions'), use: readCodex, logs: new Map() },
    ];
    this.claudeLimits = []; // Claude Code's logs do not hold them; its answers do
  }

  // Several requests at once share one reading.
  read(now = Date.now() / 1000) {
    this.reading ??= this.readAll(now).finally(() => { this.reading = null; });
    return this.reading;
  }

  async readAll(now) {
    const result = [];
    for (const tool of this.tools) {
      const files = await findLogs(tool.folder, 3, now - WEEK);
      const current = new Set(files.map((f) => f.file));
      for (const file of tool.logs.keys()) if (!current.has(file)) tool.logs.delete(file);
      for (const { file, size } of files) {
        if (!tool.logs.has(file)) tool.logs.set(file, newLog());
        await readNew(file, tool.logs.get(file), size, tool.use).catch(() => {});
      }
      if (files.length) result.push(report(tool.name, tool.logs, now, tool.use === readClaude ? this.claudeLimits : []));
    }
    return result;
  }
}

module.exports = { Usage };
