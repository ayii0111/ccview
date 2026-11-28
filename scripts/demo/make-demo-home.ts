#!/usr/bin/env bun
/**
 * Builds a fake HOME with sample Claude Code tools, used to record the README
 * screenshots without exposing anyone's real setup.
 *
 *   bun scripts/demo/make-demo-home.ts /tmp/ccview-demo
 *   HOME=/tmp/ccview-demo bun run src/index.tsx
 */
import { mkdirSync, writeFileSync, utimesSync, rmSync } from 'fs';
import { join, dirname, resolve } from 'path';

const home = process.argv[2] ? resolve(process.argv[2]) : '';
if (!home) {
  console.error('usage: make-demo-home.ts <dir>');
  process.exit(1);
}
rmSync(home, { recursive: true, force: true });

const now = Date.now();
const DAY = 86_400_000;

function file(path: string, content: string, ageDays = 0) {
  const p = join(home, path);
  mkdirSync(dirname(p), { recursive: true });
  writeFileSync(p, content);
  const t = new Date(now - ageDays * DAY);
  utimesSync(p, t, t);
}

function skill(dir: string, name: string, description: string, ageDays: number, extra = '', body = '') {
  file(`${dir}/${name}/SKILL.md`, `---
name: ${name}
description: ${description}
${extra}---

# ${name}

${body || `Instructions for the ${name} skill.`}
`, ageDays);
}

// ── Standalone skills ─────────────────────────────────────────────────────────
skill('.claude/skills', 'pdf-tools', 'Extract text and tables from PDF files, merge or split documents.', 2,
  'allowed-tools: Bash(python3 *), Read\n',
  '## Steps\n\n1. Inspect the PDF with `scripts/inspect.py`.\n2. Extract text or tables.\n3. Write results next to the input file.');
file('.claude/skills/pdf-tools/scripts/inspect.py', 'print("inspect")\n', 2);
file('.claude/skills/pdf-tools/scripts/extract_tables.py', 'print("tables")\n', 2);
file('.claude/skills/pdf-tools/references/formats.md', '# Formats\n', 5);
skill('.claude/skills', 'release-notes', 'Draft release notes from merged pull requests since the last tag.', 9,
  'disable-model-invocation: true\n');
skill('.claude/skills', 'sql-review', 'Review SQL migrations for locking, missing indexes and unsafe defaults.', 40);
skill('.claude/skills', 'changelog-lint', 'Check CHANGELOG entries follow Keep a Changelog.', 75);

// ── Commands ──────────────────────────────────────────────────────────────────
file('.claude/commands/deploy.md', `---
description: Build, tag and deploy the current branch to staging.
---

Run the deploy checklist.
`, 3);
file('.claude/commands/standup.md', `---
description: Summarize yesterday's commits for the daily standup.
disable-model-invocation: true
---

Summarize commits.
`, 20);

// ── A plugin with its own skills, commands and hooks ──────────────────────────
const pluginPath = '.claude/plugins/cache/acme-tools/web-kit/1.2.0';
file(`${pluginPath}/.claude-plugin/plugin.json`, JSON.stringify({
  name: 'web-kit', version: '1.2.0', description: 'Frontend helpers: accessibility audits, bundle size checks.',
  author: { name: 'Acme' },
}, null, 2), 12);
skill(`${pluginPath}/skills`, 'a11y-audit', 'Audit web pages for accessibility issues (WCAG 2.2).', 12);
skill(`${pluginPath}/skills`, 'bundle-size', 'Report JavaScript bundle size changes and their causes.', 12);
file(`${pluginPath}/commands/lighthouse.md`, `---
description: Run Lighthouse against a URL and summarize the scores.
---

Run Lighthouse.
`, 12);
file(`${pluginPath}/hooks/hooks.json`, JSON.stringify({
  hooks: {
    PostToolUse: [{ matcher: 'Edit|Write', hooks: [{ type: 'command', command: 'node ${CLAUDE_PLUGIN_ROOT}/scripts/format-on-save.js' }] }],
  },
}, null, 2), 12);

file('.claude/plugins/installed_plugins.json', JSON.stringify({
  version: 2,
  plugins: {
    'web-kit@acme-tools': [{
      scope: 'user', installPath: join(home, pluginPath), version: '1.2.0',
      installedAt: new Date(now - 30 * DAY).toISOString(), lastUpdated: new Date(now - 12 * DAY).toISOString(),
    }],
  },
}, null, 2));
file('.claude/plugins/known_marketplaces.json', JSON.stringify({
  'acme-tools': {
    source: { source: 'github', repo: 'acme/claude-tools' },
    installLocation: join(home, '.claude/plugins/marketplaces/acme-tools'),
    lastUpdated: new Date(now - 12 * DAY).toISOString(),
  },
}, null, 2));
file('.claude/plugins/marketplaces/acme-tools/.claude-plugin/marketplace.json', JSON.stringify({
  name: 'acme-tools', owner: { name: 'Acme' }, description: 'Acme team plugins', plugins: [{ name: 'web-kit' }],
}, null, 2));

// ── settings.json hooks ───────────────────────────────────────────────────────
file('.claude/settings.json', JSON.stringify({
  enabledPlugins: { 'web-kit@acme-tools': true },
  hooks: {
    PreToolUse: [{ matcher: 'Bash', hooks: [{ type: 'command', command: '~/.claude/hooks/block-rm-rf.sh' }] }],
    Stop: [{ hooks: [{ type: 'command', command: 'afplay /System/Library/Sounds/Glass.aiff' }] }],
  },
}, null, 2));

file('.claude/CLAUDE.md', '# Global rules\n\n- Reply concisely.\n- Run tests before committing.\n', 6);

// ── Transcripts, so the usage view (u) has data ───────────────────────────────
let n = 0;
const lines: string[] = [];
function auto(skillName: string, daysAgo: number) {
  lines.push(JSON.stringify({
    type: 'assistant', uuid: `a${++n}`, timestamp: new Date(now - daysAgo * DAY).toISOString(),
    message: { role: 'assistant', content: [{ type: 'tool_use', id: `toolu_${n}`, name: 'Skill', input: { skill: skillName } }] },
  }));
}
function manual(name: string, daysAgo: number) {
  lines.push(JSON.stringify({
    type: 'user', uuid: `u${++n}`, timestamp: new Date(now - daysAgo * DAY).toISOString(),
    message: { role: 'user', content: `<command-message>${name}</command-message>\n<command-name>/${name}</command-name>` },
  }));
}
for (const d of [0.1, 1, 2, 4, 7, 11]) auto('pdf-tools', d);
manual('pdf-tools', 3);
auto('web-kit:a11y-audit', 5);
auto('web-kit:a11y-audit', 15);
for (const d of [0.5, 2, 6, 13]) manual('deploy', d);
manual('release-notes', 8);
manual('standup', 1);
manual('standup', 2);
auto('web-kit:lighthouse', 9);
file('.claude/projects/-demo-project/session.jsonl', lines.join('\n') + '\n');

console.log(`demo HOME ready: ${home}`);
