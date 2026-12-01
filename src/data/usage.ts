import { readFileSync, writeFileSync, mkdirSync, readdirSync, statSync, openSync, readSync, closeSync } from 'fs';
import { homedir } from 'os';
import { join } from 'path';
import type { AppData, SkillUsage } from '../types.js';

/**
 * Skill usage, collected from Claude Code transcripts (~/.claude/projects/**\/*.jsonl).
 *
 *   auto   — the model called the Skill tool       ({"type":"tool_use","name":"Skill","input":{"skill":"x"}})
 *   manual — the user typed /x                      (user message "<command-name>/x</command-name>")
 *
 * Claude Code deletes old transcripts (cleanupPeriodDays, default 30), so every event is
 * kept in ccview's own ledger (~/.config/ccview/usage.json) and survives that cleanup.
 * Transcripts are append-only: each file is read from the offset reached last time.
 */

interface UsageEvent { skill: string; at: number; kind: 'auto' | 'manual' }

interface Ledger {
  version: 1;
  /** bytes already scanned per transcript file */
  offsets: Record<string, number>;
  /** event id (tool_use id / message uuid) → event; ids make re-scans idempotent */
  events: Record<string, UsageEvent>;
}

const CONFIG_DIR = process.env.CCVIEW_CONFIG_DIR ?? join(homedir(), '.config', 'ccview');
const LEDGER_FILE = join(CONFIG_DIR, 'usage.json');
const PROJECTS_DIR = process.env.CCVIEW_PROJECTS_DIR ?? join(homedir(), '.claude', 'projects');

function loadLedger(): Ledger {
  try {
    const l = JSON.parse(readFileSync(LEDGER_FILE, 'utf-8')) as Ledger;
    if (l.version === 1 && l.offsets && l.events) return l;
  } catch { /* fresh */ }
  return { version: 1, offsets: {}, events: {} };
}

function listTranscripts(dir: string, out: string[] = []): string[] {
  let entries;
  try { entries = readdirSync(dir, { withFileTypes: true }); } catch { return out; }
  for (const e of entries) {
    const p = join(dir, e.name);
    if (e.isDirectory()) listTranscripts(p, out);
    else if (e.name.endsWith('.jsonl')) out.push(p);
  }
  return out;
}

function readFrom(file: string, offset: number, size: number): string {
  const fd = openSync(file, 'r');
  try {
    const buf = Buffer.alloc(size - offset);
    readSync(fd, buf, 0, buf.length, offset);
    return buf.toString('utf8');
  } finally {
    closeSync(fd);
  }
}

const COMMAND_NAME = /<command-name>\/([^<\s]+)<\/command-name>/;

function parseLine(line: string, events: Record<string, UsageEvent>) {
  // Cheap pre-filter before JSON.parse
  const maybeAuto = line.includes('"name":"Skill"');
  const maybeManual = line.includes('<command-name>/');
  if (!maybeAuto && !maybeManual) return;
  let rec: any;
  try { rec = JSON.parse(line); } catch { return; }
  const at = Date.parse(rec.timestamp);
  if (!Number.isFinite(at)) return;
  const content = rec.message?.content;

  if (rec.type === 'assistant' && Array.isArray(content)) {
    for (const c of content) {
      if (c?.type === 'tool_use' && c.name === 'Skill' && typeof c.input?.skill === 'string' && c.id) {
        events[c.id] = { skill: c.input.skill.replace(/^\//, ''), at, kind: 'auto' };
      }
    }
  } else if (rec.type === 'user' && rec.uuid) {
    // Only the user's own prompt (string or text parts) — not tool results quoting it
    const text = typeof content === 'string'
      ? content
      : Array.isArray(content) ? content.filter((c: any) => c?.type === 'text').map((c: any) => c.text).join('\n') : '';
    const m = text.match(COMMAND_NAME);
    if (m) events[rec.uuid] = { skill: m[1], at, kind: 'manual' };
  }
}

/** Scan new transcript content into the ledger and return it. */
function updateLedger(): Ledger {
  const ledger = loadLedger();
  let changed = false;
  for (const file of listTranscripts(PROJECTS_DIR)) {
    let size: number;
    try { size = statSync(file).size; } catch { continue; }
    let offset = ledger.offsets[file] ?? 0;
    if (size < offset) offset = 0; // rewritten file: rescan (ids dedupe)
    if (size === offset) continue;
    let text: string;
    try { text = readFrom(file, offset, size); } catch { continue; }
    // Only consume complete lines; a partial last line is read next time
    const end = text.lastIndexOf('\n');
    if (end < 0) continue;
    for (const line of text.slice(0, end).split('\n')) parseLine(line, ledger.events);
    ledger.offsets[file] = offset + Buffer.byteLength(text.slice(0, end + 1), 'utf8');
    changed = true;
  }
  if (changed) {
    try {
      mkdirSync(CONFIG_DIR, { recursive: true });
      writeFileSync(LEDGER_FILE, JSON.stringify(ledger));
    } catch { /* best effort */ }
  }
  return ledger;
}

/** Attach usage stats to every skill and command (commands are also invocable via the Skill tool). */
export function applyUsage(data: AppData): void {
  const ledger = updateLedger();
  const bySkill = new Map<string, SkillUsage>();
  for (const e of Object.values(ledger.events)) {
    const u = bySkill.get(e.skill) ?? { auto: 0, manual: 0 };
    u[e.kind]++;
    if (u.lastUsedAt === undefined || e.at > u.lastUsedAt) u.lastUsedAt = e.at;
    bySkill.set(e.skill, u);
  }
  for (const s of [...data.skills, ...data.commands]) {
    // Plugin skills are invoked as "plugin:name"; standalone ones and mod commands by bare name
    const key = s.pluginSource && !('mod' in s && s.mod) ? `${s.pluginSource}:${s.name}` : s.name;
    const u = bySkill.get(key) ?? { auto: 0, manual: 0 };
    const fm = s.frontmatter ?? {};
    s.usage = { ...u, autoDisabled: fm['disable-model-invocation'] === true || fm['disable-model-invocation'] === 'true' };
  }
}
