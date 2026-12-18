#!/usr/bin/env node
// Dune team audit logger: a Claude Code command hook, wired to every event in .claude/settings.json.
// Appends one redacted JSON line per event to <project>/.claude/logs/team-YYYY-MM-DD.jsonl.
//
// Design rules
// - Fail-open: never prints to stdout, never exits non-zero, never blocks Claude Code.
// - Metadata only: commands, paths and errors (redacted and clipped), plus sizes and hashes of
//   written content. File contents and tool output are never stored.
// - Bounded work: input capped at 32 MB, stdin read times out after 5 s, regexes run on clipped text.
// - Its own failures go to .claude/logs/hook-errors.log, so the logger is debuggable too.
//
// DUNE_LOG=off disables it. DUNE_LOG=verbose keeps longer command and error text and stderr tails.

import { appendFileSync, mkdirSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { homedir, tmpdir } from 'node:os';
import { isAbsolute, join, relative, sep } from 'node:path';

const T0 = Date.now();
const MODE = (process.env.DUNE_LOG || 'on').toLowerCase();
const VERBOSE = MODE === 'verbose';
const CMD_CLIP = VERBOSE ? 2000 : 300;
const ERR_CLIP = VERBOSE ? 2000 : 500;
const MAX_INPUT = 32 * 1024 * 1024;
const READ_TIMEOUT_MS = 5000;
const MAX_LINE = 8192;

// ---------- redaction ----------
const KEYS = String.raw`password|passwd|pwd|secret|token|api[_-]?key|apikey|access[_-]?key|private[_-]?key|client[_-]?secret|auth[_-]?token|session[_-]?(?:id|token)|credentials?|conn(?:ection)?[_-]?string|database[_-]?url|db[_-]?url|dsn`;
const RULES = [
  [/-----BEGIN [A-Z0-9 ]*PRIVATE KEY-----[\s\S]*?(?:-----END [A-Z0-9 ]*PRIVATE KEY-----|$)/g, '[REDACTED:private-key]'],
  [/\b([a-z][a-z0-9+.-]{1,15}:\/\/)[^\s:@/?#]+:[^\s@/?#]+@/gi, '$1[REDACTED]@'],
  [/\b(authorization|proxy-authorization|x-api-key|api-key|cookie|set-cookie)(["']?\s*[:=]\s*["']?)(?!\[REDACTED)[^\r\n"']+/gi, '$1$2[REDACTED]'],
  [/\bbearer\s+(?!\[REDACTED)[A-Za-z0-9._~+/-]+=*/gi, 'Bearer [REDACTED]'],
  [/\bsk-ant-[A-Za-z0-9_-]{8,}/g, '[REDACTED:anthropic-key]'],
  [/\bsk-[A-Za-z0-9_-]{20,}/g, '[REDACTED:secret-key]'],
  [/\b(?:gh[pousr]_[A-Za-z0-9]{20,}|github_pat_[A-Za-z0-9_]{20,})/g, '[REDACTED:github-token]'],
  [/\bglpat-[A-Za-z0-9_-]{20,}/g, '[REDACTED:gitlab-token]'],
  [/\b(?:AKIA|ASIA)[0-9A-Z]{16}\b/g, '[REDACTED:aws-key-id]'],
  [/\bxox[abposr]-[A-Za-z0-9-]{10,}/g, '[REDACTED:slack-token]'],
  [/\b(?:sk|rk|pk)_(?:live|test)_[A-Za-z0-9]{10,}/g, '[REDACTED:stripe-key]'],
  [/\bwhsec_[A-Za-z0-9]{20,}/g, '[REDACTED:webhook-secret]'],
  [/\bAIza[0-9A-Za-z_-]{35}\b/g, '[REDACTED:google-key]'],
  [/\bnpm_[A-Za-z0-9]{36}\b/g, '[REDACTED:npm-token]'],
  [/\beyJ[A-Za-z0-9_-]{6,}\.[A-Za-z0-9_-]{6,}\.[A-Za-z0-9_-]{6,}/g, '[REDACTED:jwt]'],
  [new RegExp(String.raw`((?:^|[^A-Za-z0-9])[A-Za-z0-9_.-]*?(?:${KEYS})[A-Za-z0-9_.-]*["']?\s*[:=]\s*)(?!\[REDACTED)("[^"]*"|'[^']*'|[^\s,;&"'}\]]+)`, 'gi'), '$1[REDACTED]'],
  [/(--?(?:password|passwd|pass|token|secret|api-key|apikey|client-secret|auth-token)(?:=|\s+))(?!\[REDACTED)("[^"]*"|'[^']*'|\S+)/gi, '$1[REDACTED]'],
  [/((?:^|\s)(?:-u|--user|--proxy-user)(?:=|\s+)["']?[^\s:"']+:)(?!\[REDACTED)[^\s"']+/g, '$1[REDACTED]'],
  [/(\b(?:mysql|mysqldump|mariadb)\b[^\n|;&]*?\s-p)(?!\[REDACTED)([^\s-][^\s]*)/g, '$1[REDACTED]'],
];
const redact = (s) => RULES.reduce((acc, [re, to]) => acc.replace(re, to), s);
const clip = (s, n) => (s.length > n ? `${s.slice(0, n)}…[+${s.length - n}]` : s);
// Redact a bounded window, then clip: a secret can't be half-cut before the patterns see it.
const safe = (v, n) => {
  const s = asText(v);
  return s === undefined ? undefined : clip(redact(s.slice(0, n * 4 + 256)), n);
};

// ---------- helpers ----------
function asText(v) {
  if (v === undefined || v === null) return undefined;
  if (typeof v === 'string') return v;
  try { return JSON.stringify(v); } catch { return String(v); }
}

function tilde(p) {
  if (typeof p !== 'string' || !p) return undefined;
  const home = homedir();
  return home && p.toLowerCase().startsWith(home.toLowerCase()) ? `~${p.slice(home.length)}` : p;
}

function relPath(p, root) {
  if (typeof p !== 'string' || !p) return undefined;
  let out = p;
  if (root && isAbsolute(p)) {
    const r = relative(root, p);
    if (r === '') out = '.';
    else if (!r.startsWith('..') && !isAbsolute(r)) out = r;
  }
  return safe(tilde(out).split(sep).join('/'), 200);
}

function stats(s) {
  if (typeof s !== 'string') return {};
  return { lines: s ? s.split('\n').length : 0, bytes: Buffer.byteLength(s), sha: createHash('sha256').update(s).digest('hex').slice(0, 12) };
}

function cleanUrl(u) {
  if (typeof u !== 'string') return undefined;
  try {
    const x = new URL(u);
    return clip(`${x.protocol}//${x.host}${x.pathname}${x.search ? '?…' : ''}`, 200);
  } catch { return safe(u, 200); }
}

const STATUS_RE = /^[\s>*_`#-]*(STATUS|VERDICT|RESULT)[\s*_`]*:[\s*_`]*([A-Z][A-Z_]+)/m;
function statusOf(msg) {
  if (typeof msg !== 'string') return undefined;
  const m = msg.slice(0, 8192).match(STATUS_RE);
  return m ? `${m[1]}: ${m[2]}` : undefined;
}
// The first meaningful line after the status line (usually "Summary: ...").
function firstLine(msg) {
  if (typeof msg !== 'string') return undefined;
  const line = msg.slice(0, 4096).split('\n').map((l) => l.trim()).find((l) => l && !STATUS_RE.test(l));
  return line ? safe(line, 160) : undefined;
}

const COMMON = new Set(['session_id', 'prompt_id', 'transcript_path', 'cwd', 'scratchpad_dir', 'permission_mode', 'effort', 'hook_event_name', 'agent_id', 'agent_type']);
const extraKeys = (i) => Object.keys(i).filter((k) => !COMMON.has(k) && !k.startsWith('_')).slice(0, 12);

function summarize(tool, ti, root) {
  if (!ti || typeof ti !== 'object') return undefined;
  switch (tool) {
    case 'Bash': case 'PowerShell': case 'Monitor':
      return { cmd: safe(ti.command, CMD_CLIP), bg: ti.run_in_background || undefined };
    case 'Read':
      return { path: relPath(ti.file_path, root), from: ti.offset, n: ti.limit };
    case 'Write':
      return { path: relPath(ti.file_path, root), ...stats(ti.content) };
    case 'Edit':
      return { path: relPath(ti.file_path, root), ...stats(ti.new_string), del: stats(ti.old_string).lines, all: ti.replace_all || undefined };
    case 'MultiEdit':
      return { path: relPath(ti.file_path, root), edits: Array.isArray(ti.edits) ? ti.edits.length : undefined };
    case 'NotebookEdit':
      return { path: relPath(ti.notebook_path, root) };
    case 'Grep':
      return { pattern: safe(ti.pattern, 120), path: relPath(ti.path, root), glob: safe(ti.glob, 80) };
    case 'Glob':
      return { pattern: safe(ti.pattern, 120), path: relPath(ti.path, root) };
    case 'WebFetch':
      return { url: cleanUrl(ti.url) };
    case 'WebSearch':
      return { q: safe(ti.query, 160) };
    case 'Agent': case 'Task':
      return { type: ti.subagent_type, desc: safe(ti.description, 120), prompt_b: typeof ti.prompt === 'string' ? Buffer.byteLength(ti.prompt) : undefined, bg: ti.run_in_background, model: ti.model };
    case 'SendMessage':
      return { to: safe(ti.to, 80) };
    case 'TodoWrite':
      return { todos: Array.isArray(ti.todos) ? ti.todos.length : undefined };
    case 'Skill':
      return { skill: safe(ti.skill ?? ti.command, 80) };
    default:
      return { keys: Object.keys(ti).slice(0, 8) };
  }
}

function resultInfo(tool, tr) {
  if (tr === undefined || tr === null) return undefined;
  const o = { b: (asText(tr) || '').length };
  if (typeof tr !== 'object') return o;
  if (tool === 'Bash' || tool === 'PowerShell') {
    const code = tr.exitCode ?? tr.exit_code ?? tr.returnCode ?? tr.code;
    if (Number.isInteger(code)) o.exit = code;
    if (tr.backgroundTaskId || tr.background_task_id) o.task = tr.backgroundTaskId || tr.background_task_id;
    if (VERBOSE && typeof tr.stderr === 'string' && tr.stderr.trim()) o.stderr = safe(tr.stderr.trim().split('\n').slice(-3).join(' | '), 300);
  }
  if (tr.interrupted) o.intr = true;
  return o;
}

function prune(o) {
  for (const k of Object.keys(o)) {
    const v = o[k];
    if (v === undefined || v === null || v === '' || (typeof v === 'object' && !Array.isArray(v) && Object.keys(prune(v)).length === 0)) delete o[k];
  }
  return o;
}

// ---------- record ----------
// Field names follow Claude Code's hook input schemas, checked against v2.1.302.
function build(i, root) {
  const ev = i.hook_event_name || 'Unknown';
  const r = { ts: new Date(T0).toISOString(), ev, sid: i.session_id, agent: i.agent_type || 'main', aid: i.agent_id };
  if (i._salvaged) Object.assign(r, { salvaged: i._salvaged, in_b: i._bytes });
  if (i.tool_name) Object.assign(r, { tool: i.tool_name, tuid: i.tool_use_id });
  const tool = () => summarize(i.tool_name, i.tool_input, root);
  switch (ev) {
    case 'SessionStart':
      Object.assign(r, { src: i.source, model: i.model, perm: i.permission_mode, tp: tilde(i.transcript_path) });
      break;
    case 'PreToolUse':
      Object.assign(r, { in: tool(), perm: i.permission_mode });
      break;
    case 'PostToolUse':
      Object.assign(r, { ok: true, in: tool(), out: resultInfo(i.tool_name, i.tool_response), ms: Number.isFinite(i.duration_ms) ? i.duration_ms : undefined });
      break;
    case 'PostToolUseFailure':
      Object.assign(r, {
        ok: false, in: tool(), err: safe(i.error ?? i.tool_response?.error ?? i.tool_response, ERR_CLIP),
        etype: i.error_type, intr: i.is_interrupt || undefined, timeout: i.is_timeout || undefined,
        ms: Number.isFinite(i.duration_ms) ? i.duration_ms : undefined,
      });
      break;
    case 'PermissionDenied':
      Object.assign(r, { in: tool(), reason: safe(i.reason, ERR_CLIP) });
      break;
    case 'SubagentStart':
      break;
    case 'SubagentStop': case 'Stop': {
      const m = asText(i.last_assistant_message);
      Object.assign(r, { status: statusOf(m), last: firstLine(m), tp: tilde(i.agent_transcript_path), reentry: i.stop_hook_active || undefined });
      break;
    }
    case 'StopFailure':
      Object.assign(r, { err: safe(i.error, 120), msg: safe(i.error_details, ERR_CLIP) });
      break;
    default:
      r.keys = extraKeys(i);
  }
  r.hk = Date.now() - T0;
  return prune(r);
}

// When stdin isn't one JSON object (truncated or corrupt), keep what can be identified.
function salvage(text, err, bytes) {
  const head = text.slice(0, 65536);
  const pick = (k) => {
    const m = head.match(new RegExp(`"${k}"\\s*:\\s*"((?:[^"\\\\]|\\\\.){0,300})"`));
    if (!m) return undefined;
    try { return JSON.parse(`"${m[1]}"`); } catch { return m[1]; }
  };
  return {
    hook_event_name: pick('hook_event_name') || 'Unknown', session_id: pick('session_id'), agent_type: pick('agent_type'),
    agent_id: pick('agent_id'), tool_name: pick('tool_name'), tool_use_id: pick('tool_use_id'), cwd: pick('cwd'),
    _salvaged: err ? String(err.message).slice(0, 120) : 'input was not a JSON object', _bytes: bytes,
  };
}

// ---------- io ----------
function readStdin() {
  return new Promise((resolve) => {
    const chunks = [];
    let bytes = 0;
    let done = false;
    const finish = () => {
      if (done) return;
      done = true;
      clearTimeout(timer);
      resolve({ text: Buffer.concat(chunks).toString('utf8'), bytes });
    };
    const timer = setTimeout(finish, READ_TIMEOUT_MS);
    process.stdin.on('data', (c) => { bytes += c.length; if (bytes <= MAX_INPUT) chunks.push(c); });
    process.stdin.on('end', finish);
    process.stdin.on('error', finish);
  });
}

const localDate = (ms) => {
  const d = new Date(ms);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};
const logDir = (root) => join(root, '.claude', 'logs');

function write(root, rec) {
  let line = JSON.stringify(rec);
  if (line.length > MAX_LINE) {
    delete rec.in; delete rec.out; rec.trunc = true;
    line = JSON.stringify(rec).slice(0, MAX_LINE);
  }
  mkdirSync(logDir(root), { recursive: true });
  appendFileSync(join(logDir(root), `team-${localDate(T0)}.jsonl`), `${line}\n`, 'utf8');
}

function noteError(e, root) {
  const msg = `${new Date().toISOString()} ${e && e.stack ? e.stack.split('\n').slice(0, 3).join(' | ') : String(e)}\n`;
  for (const dir of [root && logDir(root), tmpdir()].filter(Boolean)) {
    try { mkdirSync(dir, { recursive: true }); appendFileSync(join(dir, dir === tmpdir() ? 'dune-hook-errors.log' : 'hook-errors.log'), msg); return; } catch { /* try the next location */ }
  }
}

async function main() {
  if (MODE === 'off') return;
  if (process.stdin.isTTY) {
    process.stderr.write('log-event.mjs is a Claude Code hook: it reads one event as JSON on stdin.\nTo read the log, run: node .claude/hooks/team-log.mjs summary\n');
    return;
  }
  let root = process.env.CLAUDE_PROJECT_DIR || process.cwd();
  try {
    const { text, bytes } = await readStdin();
    let input;
    let parseError;
    try { input = JSON.parse(text); } catch (e) { parseError = e; }
    if (!input || typeof input !== 'object' || Array.isArray(input)) input = salvage(text, parseError, bytes);
    root = process.env.CLAUDE_PROJECT_DIR || input.cwd || process.cwd();
    write(root, build(input, root));
  } catch (e) {
    noteError(e, root);
  }
}

main().catch(() => {}).finally(() => process.exit(0));
