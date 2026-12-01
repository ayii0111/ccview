import { existsSync, readdirSync, readFileSync } from 'fs';
import { join, basename, dirname, resolve } from 'path';
import { homedir } from 'os';
import type { Command } from '../types.js';
import { parseFrontmatter } from './frontmatter.js';

function loadCommandsFromDir(dir: string, scope: 'global' | 'project', pluginSource?: string): Command[] {
  if (!existsSync(dir)) return [];
  const items: Command[] = [];

  for (const file of readdirSync(dir)) {
    if (!file.endsWith('.md')) continue;
    const filePath = join(dir, file);
    try {
      const { data, content } = parseFrontmatter<{ name?: string; description?: string }>(filePath);
      const name = data.name ?? basename(file, '.md');
      // If no frontmatter description, try to get first non-empty line of body
      const description = data.description ?? content.split('\n').find(l => l.trim() && !l.startsWith('#'))?.trim() ?? '';
      items.push({
        kind: 'command',
        id: `${name}#${scope}${pluginSource ? `#${pluginSource}` : ''}`,
        name,
        description,
        scope,
        filePath,
        pluginSource,
        body: readFileSync(filePath, 'utf-8'),
        frontmatter: data,
        content: content.slice(0, 2000),
      });
    } catch {
      // skip malformed
    }
  }

  return items;
}

/** Read the value of a JS string literal starting at src[i] (', " or `). */
function readStringLiteral(src: string, i: number): string | undefined {
  const quote = src[i];
  if (quote !== "'" && quote !== '"' && quote !== '`') return undefined;
  let out = '';
  for (let j = i + 1; j < src.length; j++) {
    const ch = src[j];
    if (ch === '\\') { out += src[++j] ?? ''; continue; }
    if (ch === quote) return out;
    out += ch;
  }
  return undefined;
}

/** Value of `key:` in an object literal: a string literal, or an identifier bound by `const X = '...'` in src. */
function readProp(obj: string, src: string, key: string): string | undefined {
  const m = new RegExp(`\\b${key}\\s*:\\s*`).exec(obj);
  if (!m) return undefined;
  const at = m.index + m[0].length;
  const lit = readStringLiteral(obj, at);
  if (lit !== undefined) return lit;
  const ident = /^[A-Za-z_$][\w$]*/.exec(obj.slice(at))?.[0];
  if (!ident) return undefined;
  const decl = new RegExp(`\\b(?:const|let|var)\\s+${ident.replace(/\$/g, '\\$')}\\s*(?::[^=]+)?=\\s*`).exec(src);
  return decl ? readStringLiteral(src, decl.index + decl[0].length) : undefined;
}

/** Text of the /* ... *\/ comment at the very top of a source file (after an optional shebang). */
function leadingBlockComment(src: string): string | undefined {
  const m = /^(?:#![^\n]*\n)?\s*\/\*([\s\S]*?)\*\//.exec(src);
  const text = m?.[1].replace(/^\s*\n|\n\s*$/g, '').trimEnd();
  return text || undefined;
}

/**
 * Slash commands a plugin registers at runtime from a mod module
 * (`hooks/hooks.json` → `{ "modules": [...] }`, each calling `$.command.register({ name, description })`).
 * They have no .md file, so they are found by statically scanning the module source.
 */
function loadModCommands(pluginPath: string, pluginSource: string): Command[] {
  const hooksJson = join(pluginPath, 'hooks', 'hooks.json');
  if (!existsSync(hooksJson)) return [];
  let modules: unknown;
  try { modules = JSON.parse(readFileSync(hooksJson, 'utf-8')).modules; } catch { return []; }
  if (!Array.isArray(modules)) return [];

  const items: Command[] = [];
  for (const mod of modules) {
    if (typeof mod !== 'string') continue;
    const filePath = resolve(dirname(hooksJson), mod);
    let src: string;
    try { src = readFileSync(filePath, 'utf-8'); } catch { continue; }

    const re = /\bcommand\.register\s*\(\s*\{/g;
    for (let m; (m = re.exec(src)); ) {
      // Take the object literal up to its matching brace
      const start = m.index + m[0].length - 1;
      let depth = 0, end = start;
      for (let j = start; j < src.length; j++) {
        if (src[j] === '{') depth++;
        else if (src[j] === '}' && --depth === 0) { end = j; break; }
      }
      const obj = src.slice(start, end + 1);
      const name = readProp(obj, src, 'name');
      if (!name) continue;
      const description = readProp(obj, src, 'description') ?? '';
      const argumentHint = readProp(obj, src, 'argumentHint');
      items.push({
        kind: 'command',
        id: `${name}#global#${pluginSource}#mod`,
        name,
        description,
        scope: 'global',
        filePath,
        pluginSource,
        mod: true,
        body: src,
        // Mod commands run locally; the model cannot invoke them
        frontmatter: {
          name,
          description,
          ...(argumentHint ? { 'argument-hint': argumentHint } : {}),
          'disable-model-invocation': true,
        },
        // A leading /* ... */ block is the command's doc: show it (in full) instead of the code
        content: leadingBlockComment(src) ?? src.slice(0, 2000),
      });
    }
  }
  return items;
}

export function loadCommands(pluginInstallPaths: { path: string; name: string }[], projectRoot?: string): Command[] {
  const globalDir = join(homedir(), '.claude', 'commands');
  const results: Command[] = [];

  results.push(...loadCommandsFromDir(globalDir, 'global'));

  for (const { path, name } of pluginInstallPaths) {
    results.push(...loadCommandsFromDir(join(path, 'commands'), 'global', name));
    results.push(...loadModCommands(path, name));
  }

  if (projectRoot) {
    results.push(...loadCommandsFromDir(join(projectRoot, '.claude', 'commands'), 'project'));
  }

  return results;
}
