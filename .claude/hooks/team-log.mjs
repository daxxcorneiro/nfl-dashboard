#!/usr/bin/env node
// Dune team log: read the audit log the hooks write, validate the team setup, and test the logger.
//
//   node .claude/hooks/team-log.mjs summary            per-agent calls, failures, tool time, last status
//   node .claude/hooks/team-log.mjs runs               each agent run: status, duration, transcript path
//   node .claude/hooks/team-log.mjs tail [-n 40]       latest events, one line each
//   node .claude/hooks/team-log.mjs failures [-n 20]   failed tool calls, permission denials, API errors
//   node .claude/hooks/team-log.mjs slow [-n 10]       slowest tool calls
//   node .claude/hooks/team-log.mjs doctor             check this folder's team setup
//   node .claude/hooks/team-log.mjs selftest           exercise the logger end to end
//
// Filters: --days N (default 1 = today) | --date YYYY-MM-DD | --all | --agent NAME | --session ID

import { appendFileSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs';
import { spawn, spawnSync } from 'node:child_process';
import { homedir, tmpdir } from 'node:os';
import { basename, dirname, join, relative, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

const HOOKS = dirname(fileURLToPath(import.meta.url));
const ROOT = dirname(dirname(HOOKS));
const LOGS = join(ROOT, '.claude', 'logs');
const LOGGER = join(HOOKS, 'log-event.mjs');
const TEAM = ['leto', 'stilgar', 'jessica', 'thufir', 'duncan'];
const WIRED_EVENTS = ['SessionStart', 'PreToolUse', 'PostToolUse', 'PostToolUseFailure', 'PermissionDenied', 'SubagentStart', 'SubagentStop', 'Stop', 'StopFailure'];

// ---------- args ----------
const argv = process.argv.slice(2);
let cmd = argv[0] && !argv[0].startsWith('-') ? argv.shift() : 'summary';
const opt = { days: 1, all: false };
for (let k = 0; k < argv.length; k++) {
  const [a, v] = [argv[k], argv[k + 1]];
  if (a === '--all') opt.all = true;
  else if (a === '--days') { opt.days = Math.max(1, parseInt(v, 10) || 1); k++; }
  else if (a === '--date') { opt.date = v; k++; }
  else if (a === '--agent') { opt.agent = v; k++; }
  else if (a === '--session') { opt.session = v; k++; }
  else if (a === '-n' || a === '--n') { opt.n = Math.max(1, parseInt(v, 10) || 1); k++; }
  else if (a === '-h' || a === '--help') cmd = 'help';
}

// ---------- formatting ----------
const say = (s = '') => process.stdout.write(`${s}\n`);
const p2 = (n) => String(n).padStart(2, '0');
const localDate = (d) => `${d.getFullYear()}-${p2(d.getMonth() + 1)}-${p2(d.getDate())}`;
const dayOffset = (k) => { const d = new Date(); d.setDate(d.getDate() - k); return localDate(d); };
const multiDay = () => opt.all || opt.date || opt.days > 1;
const when = (ts) => { const d = new Date(ts); const t = `${p2(d.getHours())}:${p2(d.getMinutes())}:${p2(d.getSeconds())}`; return multiDay() ? `${localDate(d).slice(5)} ${t}` : t; };
const dur = (ms) => (ms === undefined || ms === null ? '' : ms < 1000 ? `${Math.round(ms)}ms` : ms < 60000 ? `${(ms / 1000).toFixed(1)}s` : `${(ms / 60000).toFixed(1)}m`);
const pad = (s, n) => String(s ?? '').padEnd(n).slice(0, n);
const rel = (p) => relative(ROOT, p).split(sep).join('/') || '.';
const expand = (p) => (typeof p === 'string' && p.startsWith('~') ? join(homedir(), p.slice(1)) : p);
const ago = (ts) => { const s = Math.round((Date.now() - Date.parse(ts)) / 1000); return s < 90 ? `${s}s ago` : s < 5400 ? `${Math.round(s / 60)} min ago` : s < 172800 ? `${Math.round(s / 3600)} h ago` : `${Math.round(s / 86400)} days ago`; };
const scope = () => (opt.all ? 'in all logs' : opt.date ? `on ${opt.date}` : opt.days > 1 ? `in the last ${opt.days} days` : `today (${dayOffset(0)})`);
const LABEL = { PreToolUse: 'start', PostToolUse: 'done', PostToolUseFailure: 'FAILED', PermissionDenied: 'DENIED', SubagentStart: 'agent+', SubagentStop: 'agent-', SessionStart: 'session', Stop: 'turn-end', StopFailure: 'API-ERROR' };

function what(e) {
  const i = e.in || {};
  if (i.cmd) return i.cmd;
  if (i.path) return i.lines !== undefined ? `${i.path} (${i.lines} lines, sha ${i.sha})` : i.path;
  if (i.pattern) return i.path ? `${i.pattern} in ${i.path}` : i.pattern;
  if (i.url) return i.url;
  if (i.q) return i.q;
  if (i.type) return `${i.type}: ${i.desc ?? ''}`;
  if (i.to) return `to ${i.to}`;
  return i.keys ? `{${i.keys.join(', ')}}` : '';
}

function line(e) {
  let detail = what(e);
  if (e.ev === 'PostToolUseFailure') detail = `${detail} -> ${e.err ?? '(no error text)'}`;
  else if (e.ev === 'PermissionDenied') detail = `${detail} -> ${e.reason ?? '(no reason given)'}`;
  else if (e.ev === 'StopFailure') detail = `${e.err ?? ''} ${e.msg ?? ''}`.trim();
  else if (e.status || e.last) detail = `${e.status ?? ''} ${e.last ?? ''}`.trim();
  else if (e.ev === 'SessionStart') detail = `source=${e.src ?? '?'}${e.model ? ` model=${e.model}` : ''}`;
  else if (e.ev === 'SubagentStart') detail = 'started';
  else if (e.salvaged) detail = `unreadable hook input (${e.salvaged})`;
  if (failed(e) && e.ev === 'PostToolUse') detail = `${detail} -> exit ${e.out.exit}`;
  const label = failed(e) && e.ev === 'PostToolUse' ? 'FAILED' : LABEL[e.ev] ?? e.ev;
  say(`${when(e.ts)}  ${pad(e.agent, 8)} ${pad(label, 9)} ${pad(e.tool, 11)} ${pad(dur(e.dur), 6)} ${String(detail).replace(/\s+/g, ' ')}`);
}

// A tool call failed if Claude Code reported a failure, or a shell command finished with a non-zero exit code.
const failed = (e) => e.ev === 'PostToolUseFailure' || (e.ev === 'PostToolUse' && Number.isInteger(e.out?.exit) && e.out.exit !== 0);

// ---------- loading ----------
function logFiles(dir = LOGS) {
  if (!existsSync(dir)) return [];
  const files = readdirSync(dir).filter((f) => /^team-\d{4}-\d{2}-\d{2}\.jsonl$/.test(f)).sort();
  if (opt.all) return files.map((f) => join(dir, f));
  const keep = new Set(opt.date ? [`team-${opt.date}.jsonl`] : Array.from({ length: opt.days }, (_, k) => `team-${dayOffset(k)}.jsonl`));
  return files.filter((f) => keep.has(f)).map((f) => join(dir, f));
}

function readEvents(files) {
  const events = [];
  let bad = 0;
  for (const f of files) {
    for (const raw of readFileSync(f, 'utf8').split(/\r?\n/)) {
      if (!raw.trim()) continue;
      try { events.push(JSON.parse(raw)); } catch { bad++; }
    }
  }
  events.sort((a, b) => (a.ts < b.ts ? -1 : a.ts > b.ts ? 1 : 0));
  return { events, bad };
}

function load() {
  const { events, bad } = readEvents(logFiles());
  let ev = events.filter((e) => e.ev !== 'Doctor');
  if (opt.agent) ev = ev.filter((e) => e.agent === opt.agent);
  if (opt.session) ev = ev.filter((e) => String(e.sid ?? '').startsWith(opt.session));
  // Pair each tool call's start and finish by tool_use_id to get its duration.
  const pre = new Map();
  for (const e of ev) {
    if (e.ev === 'PreToolUse' && e.tuid) pre.set(e.tuid, e);
    else if ((e.ev === 'PostToolUse' || e.ev === 'PostToolUseFailure') && e.tuid) {
      const p = pre.get(e.tuid);
      if (p) p.done = true;
      e.dur = e.ms ?? (p ? Date.parse(e.ts) - Date.parse(p.ts) : undefined);
      e.in ??= p?.in;
    }
  }
  return { ev, bad };
}

const hookErrors = () => {
  const f = join(LOGS, 'hook-errors.log');
  return existsSync(f) ? readFileSync(f, 'utf8').split(/\r?\n/).filter(Boolean) : [];
};
const noEvents = () => say(`No events ${scope()}. Start a Claude Code session in this folder; if nothing appears, run: node .claude/hooks/team-log.mjs doctor`);

// ---------- commands ----------
function summary() {
  const { ev, bad } = load();
  if (!ev.length) return noEvents();
  const by = new Map();
  const stat = (a) => by.get(a) ?? by.set(a, { runs: 0, calls: 0, fails: 0, denied: 0, ms: 0, status: '', seen: '' }).get(a);
  const sessions = new Set();
  const apiErrors = [];
  const failing = new Map();
  for (const e of ev) {
    const s = stat(e.agent ?? 'main');
    s.seen = e.ts;
    if (e.sid) sessions.add(e.sid);
    if (e.ev === 'PostToolUse' || e.ev === 'PostToolUseFailure') {
      s.calls++;
      s.ms += e.dur > 0 ? e.dur : 0;
      if (failed(e)) {
        s.fails++;
        const key = `${e.agent}: ${e.tool} ${what(e)}`.slice(0, 110);
        failing.set(key, (failing.get(key) ?? 0) + 1);
      }
    } else if (e.ev === 'PermissionDenied') s.denied++;
    else if (e.ev === 'SubagentStart' || e.ev === 'SessionStart') s.runs++;
    else if ((e.ev === 'SubagentStop' || e.ev === 'Stop') && e.status) s.status = e.status;
    else if (e.ev === 'StopFailure') apiErrors.push(e);
  }
  say(`Dune team log, ${scope()}: ${ev.length} events, ${sessions.size} session(s)`);
  say();
  say(`${pad('agent', 10)}${pad('runs', 6)}${pad('calls', 7)}${pad('fails', 7)}${pad('denied', 8)}${pad('tool time', 11)}${pad('last status', 31)}last seen`);
  const order = [...by.keys()].sort((a, b) => (TEAM.indexOf(a) + 1 || 99) - (TEAM.indexOf(b) + 1 || 99) || a.localeCompare(b));
  for (const a of order) {
    const s = by.get(a);
    say(`${pad(a, 10)}${pad(s.runs, 6)}${pad(s.calls, 7)}${pad(s.fails, 7)}${pad(s.denied, 8)}${pad(dur(s.ms), 11)}${pad(s.status || '-', 31)}${when(s.seen)}`);
  }
  if (failing.size) {
    say();
    say('Most frequent failures:');
    for (const [k, n] of [...failing].sort((x, y) => y[1] - x[1]).slice(0, 5)) say(`  ${n}x ${k}`);
  }
  if (apiErrors.length) {
    say();
    say(`API errors: ${apiErrors.length}, last ${when(apiErrors.at(-1).ts)} ${apiErrors.at(-1).err ?? ''} ${apiErrors.at(-1).msg ?? ''}`.trim());
  }
  const he = hookErrors();
  say();
  say(`Unreadable log lines: ${bad}. Logger errors: ${he.length}${he.length ? ` (last: ${he.at(-1).slice(0, 140)})` : ''}.`);
  say('Details: failures | runs | slow | tail --agent <name>');
}

function runs() {
  const { ev } = load();
  if (!ev.length) return noEvents();
  const sessionTp = new Map(ev.filter((e) => e.ev === 'SessionStart' && e.tp).map((e) => [e.sid, expand(e.tp)]));
  const open = new Map();
  const done = [];
  for (const e of ev) {
    if (e.ev === 'SubagentStart' && e.aid) open.set(e.aid, { start: e, calls: 0, fails: 0 });
    else if (e.aid && open.has(e.aid)) {
      const r = open.get(e.aid);
      if (e.ev === 'PostToolUse' || e.ev === 'PostToolUseFailure') r.calls++;
      if (failed(e)) r.fails++;
      if (e.ev === 'SubagentStop') { r.stop = e; done.push(r); open.delete(e.aid); }
    }
  }
  const all = [...done, ...open.values()].sort((a, b) => (a.start.ts < b.start.ts ? -1 : 1)).slice(-(opt.n ?? 20));
  if (!all.length) {
    say(`No subagent runs ${scope()}.`);
    return sessions(ev);
  }
  for (const r of all) {
    const { start, stop } = r;
    const span = stop ? dur(Date.parse(stop.ts) - Date.parse(start.ts)) : 'running?';
    const status = stop ? `${stop.status ?? '(no status line)'}${stop.last ? `  ${stop.last}` : ''}` : '(still running, or its stop was not logged)';
    say(`${when(start.ts)}  ${pad(start.agent, 8)} ${pad(span, 8)} ${pad(`${r.calls} call${r.calls === 1 ? '' : 's'}`, 10)} ${pad(`${r.fails} failed`, 9)} ${status}`);
    const main = sessionTp.get(start.sid);
    const tp = expand(stop?.tp) ?? (main ? join(dirname(main), basename(main, '.jsonl'), 'subagents', `agent-${start.aid}.jsonl`) : undefined);
    say(`          transcript: ${tp ? `${tp}${existsSync(tp) ? '' : '  (not found on this machine)'}` : 'unknown (no SessionStart logged for this session)'}`);
  }
  say();
  sessions(ev);
}

function sessions(ev) {
  for (const e of ev.filter((x) => x.ev === 'SessionStart')) say(`session ${String(e.sid).slice(0, 8)}  started ${when(e.ts)} (${e.src ?? '?'}, ${e.agent})  transcript: ${expand(e.tp) ?? 'unknown'}`);
}

function tail() {
  const { ev } = load();
  if (!ev.length) return noEvents();
  // A finished call's start line adds nothing; keep start lines only for calls still running.
  ev.filter((e) => !(e.ev === 'PreToolUse' && e.done)).slice(-(opt.n ?? 40)).forEach(line);
}

function failures() {
  const { ev } = load();
  const f = ev.filter((e) => failed(e) || ['PermissionDenied', 'StopFailure'].includes(e.ev) || e.salvaged);
  if (!f.length) say(`No failures, denials or API errors ${scope()}.`);
  else f.slice(-(opt.n ?? 20)).forEach(line);
  const he = hookErrors();
  if (he.length) { say(); say(`Logger errors (${he.length}), latest:`); he.slice(-3).forEach((l) => say(`  ${l.slice(0, 200)}`)); }
}

function slow() {
  const { ev } = load();
  const timed = ev.filter((e) => e.dur > 0).sort((a, b) => b.dur - a.dur).slice(0, opt.n ?? 10);
  if (!timed.length) return say(`No timed tool calls ${scope()}.`);
  timed.forEach(line);
}

// ---------- doctor ----------
const COLORS = new Set(['red', 'blue', 'green', 'yellow', 'purple', 'orange', 'pink', 'cyan']);
const FIELDS = new Set(['name', 'description', 'tools', 'disallowedTools', 'model', 'permissionMode', 'maxTurns', 'autoCompactWindow', 'skills', 'mcpServers', 'hooks', 'memory', 'background', 'omitClaudeMd', 'effort', 'isolation', 'color', 'initialPrompt', 'experimental']);
const BUILTIN_AGENTS = new Set(['claude', 'general-purpose', 'Explore', 'Plan', 'statusline-setup', 'claude-code-guide']);
const unquote = (v) => (typeof v === 'string' ? v.trim().replace(/^(["'])(.*)\1$/, '$2') : v);

// A small frontmatter check aimed at the mistakes that make Claude Code skip an agent silently.
function checkAgent(file) {
  const problems = [];
  const warnings = [];
  const lines = readFileSync(file, 'utf8').replace(/^﻿/, '').split(/\r?\n/);
  if (lines[0] !== '---') return { problems: ['frontmatter must start on line 1 with ---'], warnings };
  const end = lines.indexOf('---', 1);
  if (end < 0) return { problems: ['no closing --- after the frontmatter'], warnings };
  const fm = {};
  lines.slice(1, end).forEach((l, k, body) => {
    const m = l.match(/^([A-Za-z][A-Za-z0-9_]*):(?:\s+(.*))?$/);
    if (!m) return;
    const key = m[1];
    const v = (m[2] ?? '').trim();
    fm[key] = v || (/^\s/.test(body[k + 1] ?? '') ? '(block)' : '');
    if (!FIELDS.has(key)) warnings.push(`unknown field "${key}" (Claude Code ignores it)`);
    if (v && !/^["'|>]/.test(v)) {
      if (/:\s/.test(v)) problems.push(`"${key}" has an unquoted ": " (wrap the value in double quotes)`);
      if (/^[*&!%@`]/.test(v)) problems.push(`"${key}" starts with a YAML special character (quote it)`);
      if (/\s#/.test(v)) warnings.push(`"${key}" contains " #", which YAML reads as the start of a comment`);
    }
  });
  const name = unquote(fm.name);
  if (!name) problems.push('no name, so Claude Code skips the file');
  else if (name.startsWith('-') || name.includes(':') || name.length > 256) problems.push(`invalid name "${name}"`);
  if (!unquote(fm.description)) problems.push('no description, so Claude Code skips the agent');
  if (fm.color && !COLORS.has(unquote(fm.color))) warnings.push(`color "${fm.color}" isn't one of ${[...COLORS].join(', ')}`);
  if (fm.model && !/^(inherit|sonnet|opus|haiku|fable|claude-[a-z0-9.[\]-]+)$/.test(unquote(fm.model))) warnings.push(`unusual model "${fm.model}"`);
  if (fm.maxTurns && !/^\d+$/.test(fm.maxTurns)) problems.push('maxTurns must be a whole number');
  if (fm.memory && !/^(user|project|local)$/.test(unquote(fm.memory))) problems.push('memory must be user, project or local');
  return { name, problems, warnings };
}

function doctor() {
  const out = [];
  const add = (level, check, detail, fix) => out.push({ level, check, detail, fix });

  const major = parseInt(process.versions.node.split('.')[0], 10);
  add(major >= 18 ? 'OK' : 'FAIL', 'Node.js', `v${process.versions.node}`, major >= 18 ? undefined : 'Install Node.js 18 or newer (Windows: winget install OpenJS.NodeJS.LTS)');

  const settingsPath = join(ROOT, '.claude', 'settings.json');
  let settings;
  if (!existsSync(settingsPath)) add('FAIL', 'settings.json', 'missing', 'Copy .claude/settings.json from the kit');
  else {
    try { settings = JSON.parse(readFileSync(settingsPath, 'utf8')); add('OK', 'settings.json', 'valid JSON'); } catch (e) { add('FAIL', 'settings.json', `invalid JSON: ${e.message}`, 'Fix the JSON; a trailing comma is the usual cause'); }
  }
  if (settings) {
    const wired = WIRED_EVENTS.filter((ev) => (settings.hooks?.[ev] ?? []).some((g) => (g.hooks ?? []).some((h) => JSON.stringify(h).includes('log-event.mjs'))));
    const missing = WIRED_EVENTS.filter((e) => !wired.includes(e));
    add(missing.length ? 'WARN' : 'OK', 'Audit hooks', `${wired.length}/${WIRED_EVENTS.length} events wired`, missing.length ? `Not logged: ${missing.join(', ')}` : undefined);
    if (settings.disableAllHooks) add('WARN', 'Hooks', 'disableAllHooks is true, so nothing is logged', 'Remove disableAllHooks to turn the audit log back on');
    const p = settings.permissions ?? {};
    add('OK', 'Permission rules', `${p.deny?.length ?? 0} deny, ${p.ask?.length ?? 0} ask, ${p.allow?.length ?? 0} allow${p.disableBypassPermissionsMode === 'disable' ? ', bypass mode off' : ''}`);
  }
  add(existsSync(LOGGER) ? 'OK' : 'FAIL', 'Logger script', rel(LOGGER), existsSync(LOGGER) ? undefined : 'Restore .claude/hooks/log-event.mjs from the kit');

  const agentsDir = join(ROOT, '.claude', 'agents');
  const seen = new Map();
  for (const f of existsSync(agentsDir) ? readdirSync(agentsDir).filter((x) => x.endsWith('.md')).sort() : []) {
    const r = checkAgent(join(agentsDir, f));
    add(r.problems.length ? 'FAIL' : r.warnings.length ? 'WARN' : 'OK', `Agent ${f}`, r.name ? `name: ${r.name}` : 'unnamed', [...r.problems, ...r.warnings].join('; ') || undefined);
    if (r.name) seen.set(r.name, (seen.get(r.name) ?? 0) + 1);
  }
  for (const n of TEAM) if (!seen.has(n)) add('FAIL', `Agent ${n}`, 'missing', `Restore .claude/agents/${n}.md from the kit`);
  for (const [n, c] of seen) if (c > 1) add('FAIL', `Agent ${n}`, `defined ${c} times`, 'Keep one file per name; Claude Code picks one at random');
  if (settings?.agent) {
    const ok = seen.has(settings.agent) || BUILTIN_AGENTS.has(settings.agent);
    add(ok ? 'OK' : 'FAIL', 'Default agent', ok ? `${settings.agent}: sessions in this folder start as ${settings.agent}` : `"${settings.agent}" not found`, ok ? undefined : 'Fix "agent" in .claude/settings.json');
  } else add('INFO', 'Default agent', 'none set', 'Start the manager with: claude --agent leto');

  const playbook = join(ROOT, '.claude', 'team', 'PLAYBOOK.md');
  add(existsSync(playbook) ? 'OK' : 'FAIL', 'Playbook', rel(playbook), existsSync(playbook) ? undefined : 'Restore .claude/team/PLAYBOOK.md from the kit');
  const claudeMd = join(ROOT, 'CLAUDE.md');
  const mdText = existsSync(claudeMd) ? readFileSync(claudeMd, 'utf8') : '';
  const imported = /^@\.claude\/team\/PLAYBOOK\.md\s*$/m.test(mdText);
  add(imported ? 'OK' : 'WARN', 'CLAUDE.md', imported ? 'imports the playbook' : 'does not import the playbook', imported ? undefined : 'Add a line @.claude/team/PLAYBOOK.md to CLAUDE.md so every agent loads it automatically');
  const blanks = (mdText.match(/^- [^:\n]+: \(not set\)\s*$/gm) ?? []).length;
  if (mdText) add(blanks ? 'INFO' : 'OK', 'Project facts', blanks ? `${blanks} still blank` : 'filled in', blanks ? 'Leto fills them on the first run' : undefined);

  try {
    mkdirSync(LOGS, { recursive: true });
    appendFileSync(join(LOGS, `team-${dayOffset(0)}.jsonl`), `${JSON.stringify({ ts: new Date().toISOString(), ev: 'Doctor', agent: 'cli' })}\n`);
    add('OK', 'Log folder', `${rel(LOGS)} is writable`);
  } catch (e) { add('FAIL', 'Log folder', e.message, 'Check the folder permissions'); }
  const he = hookErrors();
  add(he.length ? 'WARN' : 'OK', 'Logger errors', he.length ? `${he.length} in hook-errors.log` : 'none', he.length ? `Latest: ${he.at(-1).slice(0, 160)}` : undefined);
  const newest = (() => {
    const files = existsSync(LOGS) ? readdirSync(LOGS).filter((f) => /^team-\d{4}-\d{2}-\d{2}\.jsonl$/.test(f)).sort().reverse() : [];
    for (const f of files) {
      const e = readEvents([join(LOGS, f)]).events.filter((x) => x.ev !== 'Doctor').at(-1);
      if (e) return e;
    }
    return undefined;
  })();
  if (newest) add('OK', 'Hook activity', `last event ${ago(newest.ts)} (${newest.ev}, ${newest.agent})`);
  else add('WARN', 'Hook activity', 'no hook events logged yet', 'Start a Claude Code session in this folder and accept the trust prompt. If this stays empty, run /hooks in that session and confirm node is on PATH.');

  const git = existsSync(join(ROOT, '.git'));
  add(git ? 'OK' : 'INFO', 'Git', git ? 'repository found' : 'not a git repository', git ? undefined : 'Leto will suggest git init: reviews and rollback work better with git');
  for (const g of ['.claude/logs/.gitignore', '.team/runs/.gitignore']) {
    const there = existsSync(join(ROOT, ...g.split('/')));
    add(there ? 'OK' : 'WARN', 'Git ignore', `${g} ${there ? 'present' : 'missing'}`, there ? undefined : `Restore ${g} so logs and run notes stay out of commits`);
  }

  say(`Dune team doctor: ${ROOT}`);
  for (const r of out) say(`${pad(r.level, 5)} ${pad(r.check, 22)} ${r.detail}${r.fix ? `\n${' '.repeat(28)}-> ${r.fix}` : ''}`);
  const n = (lvl) => out.filter((r) => r.level === lvl).length;
  say(`\n${n('OK')} ok, ${n('WARN')} warning(s), ${n('FAIL')} failure(s).`);
  process.exitCode = n('FAIL') ? 1 : 0;
}

// ---------- selftest ----------
async function selftest() {
  const tmp = mkdtempSync(join(tmpdir(), 'dune selftest-'));
  const results = [];
  const check = (ok, name, detail = '') => results.push({ ok: Boolean(ok), name, detail });
  const env = { ...process.env, CLAUDE_PROJECT_DIR: tmp, DUNE_LOG: 'on' };
  // Fake secrets, assembled at runtime so secret scanners don't flag this file.
  const fake = {
    github: 'gh' + 'p_' + 'A1b2C3d4E5f6G7h8I9j0K1l2M3n4O5p6Q7r8',
    anthropic: 'sk-' + 'ant-' + 'api03-' + 'x'.repeat(40),
    aws: 'AK' + 'IA' + 'ABCDEFGHIJKLMNOP',
    jwtSignature: 'dozjgNryP4J3jVmNHl0w5N_XgL0n3I9PlFUP0THsR8U',
    stripe: 'sk' + '_live_' + 'Z'.repeat(24),
    password: 'hunter2' + '-not-real',
    pemBody: 'MIIEvQIBADANBgkqhkiG9w0BAQEFAASC',
  };
  const jwt = `ey${'JhbGciOiJIUzI1NiJ9'}.${'eyJzdWIiOiIxMjM0NTY3ODkwIn0'}.${fake.jwtSignature}`;
  const pem = `-----BEGIN ${'PRIVATE KEY'}-----\n${fake.pemBody}\n-----END ${'PRIVATE KEY'}-----`;
  const base = (ev, extra = {}) => ({ session_id: 'selftest-0001', transcript_path: join(tmp, 'selftest-0001.jsonl'), cwd: tmp, hook_event_name: ev, permission_mode: 'default', ...extra });
  const curl = { command: `curl -H "Authorization: Bearer ${jwt}" "https://admin:${fake.password}@api.example.com/v1?token=${fake.github}" && export ANTHROPIC_API_KEY=${fake.anthropic}` };
  const write = { file_path: join(tmp, 'src', 'app.ts'), content: 'const a = 1;\nexport default a;\n' };
  const thufir = { agent_type: 'thufir', agent_id: 'agent-a1' };
  const cases = [
    base('SessionStart', { source: 'startup', model: 'test-model' }),
    base('PreToolUse', { tool_name: 'Bash', tool_use_id: 't1', tool_input: curl }),
    base('PostToolUse', { tool_name: 'Bash', tool_use_id: 't1', tool_input: curl, tool_response: { stdout: 'ok', stderr: '', interrupted: false }, duration_ms: 1500 }),
    base('PreToolUse', { tool_name: 'Write', tool_use_id: 't2', tool_input: write }),
    base('PostToolUse', { tool_name: 'Write', tool_use_id: 't2', tool_input: write, tool_response: { type: 'create' } }),
    base('PreToolUse', { tool_name: 'Bash', tool_use_id: 't3', tool_input: { command: 'npm test' } }),
    base('PostToolUseFailure', { tool_name: 'Bash', tool_use_id: 't3', tool_input: { command: 'npm test' }, error: `Exit code 1: 401 for ${fake.stripe}; password=${fake.password}\n${pem}`, is_interrupt: false, duration_ms: 2300 }),
    base('SubagentStart', thufir),
    base('PreToolUse', { ...thufir, tool_name: 'Grep', tool_use_id: 't4', tool_input: { pattern: fake.aws, path: tmp } }),
    base('PostToolUse', { ...thufir, tool_name: 'Grep', tool_use_id: 't4', tool_input: { pattern: fake.aws, path: tmp }, tool_response: { numFiles: 0 } }),
    base('SubagentStop', { ...thufir, last_assistant_message: '**VERDICT:** APPROVED_WITH_FIXES\nSummary: fixed an off-by-one in pagination.' }),
    base('PermissionDenied', { tool_name: 'Bash', tool_use_id: 't5', tool_input: { command: 'git push origin main' }, reason: 'Denied by auto mode' }),
    base('StopFailure', { error: 'rate_limit', error_details: 'Usage limit reached until 3 PM' }),
    base('Stop', { last_assistant_message: 'RESULT: READY (branch team/selftest, uncommitted)\nWhat you got: a test.' }),
  ];
  const run = (input, extraEnv = {}) => {
    const t = Date.now();
    const r = spawnSync(process.execPath, [LOGGER], { input, env: { ...env, ...extraEnv }, encoding: 'utf8', timeout: 20000 });
    return { status: r.status, stdout: r.stdout, ms: Date.now() - t };
  };
  try {
    let clean = true;
    let total = 0;
    for (const c of cases) {
      const r = run(JSON.stringify(c));
      total += r.ms;
      if (r.status !== 0 || r.stdout) clean = false;
    }
    check(clean, `All ${cases.length} event types exit 0 and print nothing`, `avg ${Math.round(total / cases.length)} ms per hook call`);
    const bad = run('this is not json {');
    check(bad.status === 0 && !bad.stdout, 'Malformed input still exits 0');
    const big = run(JSON.stringify(base('PostToolUse', { tool_name: 'Read', tool_use_id: 't6', tool_input: { file_path: join(tmp, 'big.txt') }, tool_response: { type: 'text', file: { content: 'y'.repeat(3 * 1024 * 1024) } } })));
    check(big.status === 0 && big.ms < 5000, 'A 3 MB event is handled quickly', `${big.ms} ms`);
    run(JSON.stringify(base('PreToolUse', { tool_name: 'Bash', tool_use_id: 'off', tool_input: { command: 'echo off' } })), { DUNE_LOG: 'off' });
    await Promise.all(Array.from({ length: 25 }, (_, k) => new Promise((resolve) => {
      const p = spawn(process.execPath, [LOGGER], { env, stdio: ['pipe', 'ignore', 'ignore'] });
      p.on('close', resolve);
      p.on('error', resolve);
      p.stdin.end(JSON.stringify(base('PreToolUse', { tool_name: 'Read', tool_use_id: `c${k}`, tool_input: { file_path: join(tmp, `f${k}.ts`) } })));
    })));

    const dir = join(tmp, '.claude', 'logs');
    const files = existsSync(dir) ? readdirSync(dir).filter((f) => f.endsWith('.jsonl')).map((f) => join(dir, f)) : [];
    const raw = files.map((f) => readFileSync(f, 'utf8')).join('');
    const lines = raw.split('\n').filter(Boolean);
    const recs = [];
    let unparsable = 0;
    for (const l of lines) { try { recs.push(JSON.parse(l)); } catch { unparsable++; } }
    const expected = cases.length + 2 + 25;
    check(lines.length === expected && unparsable === 0, 'One valid JSON line per event, none interleaved', `${lines.length}/${expected} lines, ${unparsable} unparsable`);
    const leaked = Object.entries(fake).filter(([, v]) => raw.includes(v)).map(([k]) => k);
    check(!leaked.length, 'No secret reaches the log', leaked.length ? `leaked: ${leaked.join(', ')}` : `${Object.keys(fake).length} secret types masked`);
    const w = recs.find((r) => r.ev === 'PostToolUse' && r.tuid === 't2');
    check(w?.in?.path === 'src/app.ts' && /^[0-9a-f]{12}$/.test(w?.in?.sha ?? '') && !raw.includes('export default a'), 'Writes log path, size and hash, never content', w?.in ? JSON.stringify(w.in) : 'record missing');
    const f = recs.find((r) => r.ev === 'PostToolUseFailure');
    check(f?.ok === false && f?.ms === 2300 && /\[REDACTED/.test(f?.err ?? ''), 'Failures keep duration and a redacted error message', f?.err?.replace(/\s+/g, ' ').slice(0, 70));
    check(recs.find((r) => r.ev === 'PostToolUse' && r.tuid === 't1')?.ms === 1500, "Claude Code's own tool duration is recorded");
    const stop = recs.find((r) => r.ev === 'SubagentStop');
    check(stop?.status === 'VERDICT: APPROVED_WITH_FIXES' && stop?.agent === 'thufir' && stop?.aid === 'agent-a1' && /^Summary:/.test(stop?.last ?? ''), 'Subagent verdict, summary and identity captured', stop?.status);
    check(recs.find((r) => r.ev === 'Stop')?.status === 'RESULT: READY', "Leto's RESULT line captured");
    const sf = recs.find((r) => r.ev === 'StopFailure');
    check(sf?.err === 'rate_limit' && /Usage limit/.test(sf?.msg ?? ''), 'API errors captured with their details', sf ? `${sf.err}: ${sf.msg}` : 'record missing');
    check(recs.some((r) => r.ev === 'Unknown' && r.salvaged), 'Malformed input is logged as unreadable');
    const bigRec = recs.find((r) => r.tuid === 't6');
    check(bigRec?.out?.b > 3e6 && JSON.stringify(bigRec).length < 8192, 'Large tool output is measured, not stored', bigRec ? `${bigRec.out.b} chars measured` : 'record missing');
    check(!recs.some((r) => r.tuid === 'off'), 'DUNE_LOG=off disables logging');
    check(Array.from({ length: 25 }, (_, k) => `c${k}`).every((id) => recs.some((r) => r.tuid === id)), '25 parallel hook calls all logged');
    check(recs.some((r) => r.ev === 'PreToolUse' && r.tuid === 't1') && recs.some((r) => r.ev === 'PostToolUse' && r.tuid === 't1'), 'Start and finish pair up for durations');
  } finally {
    rmSync(tmp, { recursive: true, force: true }); // removes only the temp folder this test created
  }
  say('Dune team logger selftest');
  for (const r of results) say(`${r.ok ? 'PASS' : 'FAIL'}  ${r.name}${r.detail ? ` (${r.detail})` : ''}`);
  const failed = results.filter((r) => !r.ok).length;
  say(`\n${results.length - failed}/${results.length} passed.`);
  process.exitCode = failed ? 1 : 0;
}

function help() {
  const lines = readFileSync(fileURLToPath(import.meta.url), 'utf8').split('\n').slice(1, 13);
  say(lines.map((l) => l.replace(/^\/\/ ?/, '')).join('\n'));
}

const COMMANDS = { summary, runs, tail, failures, slow, doctor, selftest, help };
if (!COMMANDS[cmd]) { say(`Unknown command "${cmd}".`); help(); process.exitCode = 2; } else await COMMANDS[cmd]();
