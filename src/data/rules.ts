import { existsSync, readFileSync, realpathSync, statSync } from 'fs';
import { dirname, join, resolve } from 'path';
import { homedir } from 'os';
import type { Rule } from '../types.js';

function loadRule(filePath: string, scope: 'global' | 'project'): Rule | null {
  if (!existsSync(filePath)) return null;
  try {
    const content = readFileSync(filePath, 'utf-8');
    const stat = statSync(filePath);
    return {
      id: `${scope}#${filePath}`,
      scope,
      filePath,
      preview: content.slice(0, 500),
      wordCount: content.split(/\s+/).filter(Boolean).length,
      lastModified: stat.mtime.toISOString(),
    };
  } catch {
    return null;
  }
}

/** Directories from `start` up to `home` (inclusive), nearest first; up to / if start is outside home. */
function ancestors(start: string, home: string): string[] {
  const dirs: string[] = [];
  let dir = resolve(start);
  const stop = resolve(home);
  for (;;) {
    dirs.push(dir);
    if (dir === stop) break;
    const parent = dirname(dir);
    if (parent === dir) break; // filesystem root
    dir = parent;
  }
  return dirs;
}

/**
 * The global ~/.claude/CLAUDE.md, then every CLAUDE.md (and .claude/CLAUDE.md,
 * CLAUDE.local.md) from the working directory up to the home directory, nearest first.
 */
export function loadRules(projectRoot?: string, cwd: string = process.cwd(), home: string = homedir()): Rule[] {
  const results: Rule[] = [];
  const seen = new Set<string>();
  const add = (filePath: string, scope: 'global' | 'project') => {
    let key = filePath;
    try { key = realpathSync(filePath); } catch { /* missing */ }
    if (seen.has(key)) return;
    const rule = loadRule(filePath, scope);
    if (!rule) return;
    seen.add(key);
    results.push(rule);
  };

  add(join(home, '.claude', 'CLAUDE.md'), 'global');

  for (const dir of ancestors(projectRoot ?? cwd, home)) {
    add(join(dir, 'CLAUDE.md'), 'project');
    add(join(dir, '.claude', 'CLAUDE.md'), 'project');
    add(join(dir, 'CLAUDE.local.md'), 'project');
  }

  return results;
}
