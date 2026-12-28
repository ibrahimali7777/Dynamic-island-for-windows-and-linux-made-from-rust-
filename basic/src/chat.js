// Chat and limits, using the Claude Code that the user installed. It runs as it is
// and signs in by itself; the island never sees a password or a sign-in.
const { spawn } = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const FOLDER = 'Dynamic Island Chat'; // its own folder, which also marks these sessions
const MAX_COPIED = 20_000;
const SYSTEM = 'You answer inside a small desktop panel. Be brief and friendly. Write plain text without Markdown.';
const SIGN_IN = 'Claude Code is not signed in. Open a terminal, run "claude" and sign in once, then try again.';

// Where its installers put it: the normal installer, npm, and anywhere on the PATH.
function findClaude() {
  const name = process.platform === 'win32' ? 'claude.exe' : 'claude';
  const places = (process.env.PATH ?? '').split(path.delimiter).filter((p) => path.isAbsolute(p)).map((p) => path.join(p, name));
  places.push(path.join(os.homedir(), '.local', 'bin', name));
  if (process.env.APPDATA) places.push(path.join(process.env.APPDATA, 'npm', 'node_modules', '@anthropic-ai', 'claude-code', 'bin', name));
  return places.find((p) => fs.statSync(p, { throwIfNoEntry: false })?.isFile()) ?? null;
}

// What one line of Claude Code's answer means: { text }, { limits }, { done, problem, session } or null.
function readLine(line) {
  let d;
  try { d = JSON.parse(line); } catch { return null; }
  const delta = d?.event?.delta;
  if (d?.type === 'stream_event' && delta?.type === 'text_delta' && !d.parent_tool_use_id) return { text: String(delta.text) };
  if (d?.type === 'rate_limit_event') {
    const windows = d.rate_limit_info?.unifiedWindows ?? {};
    const limits = [['five_hour', 300], ['seven_day', 10080]].filter(([key]) => Number.isFinite(windows[key]?.utilization)).map(([key, minutes]) => ({
      minutes, percent: Math.min(100, Math.max(0, windows[key].utilization * 100)), resets: Number(windows[key].resetsAt) || 0,
    }));
    return limits.length ? { limits } : null;
  }
  if (d?.type === 'result') {
    if (!d.is_error) return { done: true, session: d.session_id };
    const problem = String(d.result ?? '') || 'Claude could not answer.';
    return { done: true, problem: /log ?in|sign ?in|authenticat/i.test(problem) ? SIGN_IN : problem.slice(0, 400) };
  }
  return null;
}

class Chat {
  constructor(home) {
    this.folder = path.join(home, FOLDER);
    this.session = null;
  }

  ready() { return Boolean(findClaude()); }

  // Runs Claude Code once. It gets no tools and no settings, so it can only talk.
  run(prompt, model, session, tell) {
    const program = findClaude();
    if (!program) { tell({ done: true, problem: 'Claude Code was not found on this PC.' }); return null; }
    fs.mkdirSync(this.folder, { recursive: true });
    const child = spawn(program, ['-p', '--output-format', 'stream-json', '--verbose', '--include-partial-messages',
      '--tools', '', '--strict-mcp-config', '--setting-sources', '', '--disable-slash-commands',
      '--model', model, '--system-prompt', SYSTEM, ...session], { cwd: this.folder, windowsHide: true, stdio: ['pipe', 'pipe', 'ignore'] });
    let rest = '';
    let finished = false;
    const say = (event) => { if (finished) return; finished = Boolean(event.done); tell(event); };
    child.stdout.setEncoding('utf8');
    child.stdout.on('data', (chunk) => {
      const lines = (rest + chunk).split('\n');
      rest = lines.pop();
      for (const line of lines) { const event = readLine(line); if (event) say(event); }
    });
    child.on('error', () => say({ done: true, problem: 'Claude Code could not start.' }));
    child.on('close', () => say({ done: true, problem: child.stopped ? 'Stopped.' : 'Claude Code stopped without an answer.' }));
    child.stdin.on('error', () => {}); // it may close before reading everything
    child.stdin.end(prompt);
    return child;
  }

  ask(text, copied, fresh, tell) {
    this.stop();
    const prompt = copied === null ? text : `${text}\n\nThe text:\n${copied.slice(0, MAX_COPIED)}`;
    if (fresh) this.session = null;
    const turn = this.turn = (this.turn ?? 0) + 1;
    this.child = this.run(prompt, 'sonnet', this.session ? ['--resume', this.session] : [], (event) => {
      if (this.turn !== turn) return; // an older question that was stopped
      if (event.session) this.session = event.session;
      tell(event);
    });
  }

  stop() {
    if (!this.child || this.child.exitCode !== null) return;
    this.child.stopped = true;
    this.child.kill();
  }

  // Claude Code reports the limits with every answer, so the shortest question is enough.
  checkLimits(tell) {
    return new Promise((done) => {
      let found = false;
      this.run('Reply with only: OK', 'haiku', ['--no-session-persistence'], (event) => {
        if (event.limits) { found = true; tell(event); }
        if (event.done) done(event.problem ? 'Could not check' : found ? '' : 'No limits reported');
      });
    });
  }
}

module.exports = { Chat, readLine, FOLDER };
