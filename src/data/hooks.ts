import { existsSync, readFileSync } from 'fs';
import { join, basename, isAbsolute } from 'path';
import { homedir } from 'os';
import type { Hook, Scope } from '../types.js';

interface HookEntry {
  type?: string;
  command?: string;
  prompt?: string;
  url?: string;
  [key: string]: unknown;
}

interface MatcherGroup {
  matcher?: string;
  hooks?: HookEntry[];
}

type HooksConfig = Record<string, MatcherGroup[]>;

interface Origin {
  origin: 'settings' | 'plugin';
  filePath: string;
  scope: Scope;
  pluginSource?: string;
  /** Plugin install path, for resolving ${CLAUDE_PLUGIN_ROOT} */
  pluginRoot?: string;
}

// ─── Source detection ─────────────────────────────────────────────────────────

const KNOWN_SOURCES: { test: (cmd: string) => boolean; label: string; note: string }[] = [
  {
    test: cmd => cmd.includes('ORCA_AGENT_HOOK') || cmd.includes('.orca/agent-hooks'),
    label: 'Orca',
    note: 'Installed by Orca: reports Claude agent status to the Orca app',
  },
];

// Path-like tokens: contain a slash, stop at shell separators/quotes
const PATH_TOKEN = /[^\s"'`;|&()<>]*\/[^\s"'`;|&()<>]+/g;

function expandPath(p: string, pluginRoot?: string): string {
  let out = p;
  if (pluginRoot) out = out.replace(/\$\{?CLAUDE_PLUGIN_ROOT\}?/g, pluginRoot);
  out = out.replace(/\$\{?HOME\}?/g, homedir()).replace(/^~(?=\/)/, homedir());
  return out;
}

/** Finds the script a hook command runs: the first path-like token that looks like a file. */
function detectScript(command: string, pluginRoot?: string): string | undefined {
  const tokens = command.match(PATH_TOKEN) ?? [];
  let fallback: string | undefined;
  for (const token of tokens) {
    if (token.startsWith('/dev/')) continue;
    const resolved = expandPath(token, pluginRoot);
    if (isAbsolute(resolved) && existsSync(resolved)) return resolved;
    if (!fallback && /\.[a-z0-9]{1,5}$/i.test(token)) fallback = resolved;
  }
  return fallback;
}

/** First real command word, skipping env assignments and wrappers. */
function commandName(command: string): string {
  const words = command.trim().split(/\s+/);
  for (const w of words) {
    if (/^[A-Za-z_][A-Za-z0-9_]*=/.test(w)) continue;
    if (['command', 'exec', 'env', 'sudo', 'nohup'].includes(w)) continue;
    const word = w.replace(/^["']|["']$/g, '');
    return word.length > 24 ? word.slice(0, 22) + '..' : word;
  }
  return 'command';
}

function describeSource(entry: HookEntry, text: string, origin: Origin) {
  const known = KNOWN_SOURCES.find(s => s.test(text));
  const scriptPath = entry.type === 'command' || !entry.type ? detectScript(text, origin.pluginRoot) : undefined;

  if (origin.origin === 'plugin') {
    return { sourceLabel: origin.pluginSource!, note: known?.note, scriptPath };
  }
  if (known) return { sourceLabel: known.label, note: known.note, scriptPath: undefined };
  if (scriptPath) return { sourceLabel: basename(scriptPath), scriptPath };
  if (entry.type && entry.type !== 'command') return { sourceLabel: entry.type, scriptPath };
  return { sourceLabel: commandName(text), scriptPath };
}

// ─── Loading ──────────────────────────────────────────────────────────────────

function hookText(h: HookEntry): string {
  if (typeof h.command === 'string') return h.command;
  if (typeof h.prompt === 'string') return h.prompt;
  if (typeof h.url === 'string') return h.url;
  return JSON.stringify(h);
}

function hooksFromConfig(config: HooksConfig | undefined, origin: Origin): Hook[] {
  if (!config || typeof config !== 'object') return [];
  const results: Hook[] = [];

  for (const [event, groups] of Object.entries(config)) {
    if (!Array.isArray(groups)) continue;
    groups.forEach((group, gi) => {
      if (!Array.isArray(group?.hooks)) return;
      group.hooks.forEach((h, hi) => {
        const text = hookText(h);
        if (!text) return;
        const matcher = group.matcher ?? '';
        const { sourceLabel, note, scriptPath } = describeSource(h, text, origin);
        const specific = matcher && matcher !== '*';
        results.push({
          id: `${origin.filePath}#${event}#${gi}#${hi}`,
          name: specific ? `${event} ${matcher}` : event,
          description: [sourceLabel, note].filter(Boolean).join(' — '),
          event,
          matcher,
          command: text,
          hookType: h.type ?? 'command',
          scope: origin.scope,
          origin: origin.origin,
          filePath: origin.filePath,
          pluginSource: origin.pluginSource,
          sourceLabel,
          note,
          scriptPath,
        });
      });
    });
  }
  return results;
}

function readJson<T>(filePath: string): T | null {
  if (!existsSync(filePath)) return null;
  try {
    return JSON.parse(readFileSync(filePath, 'utf-8')) as T;
  } catch {
    return null;
  }
}

function loadSettingsHooks(filePath: string, scope: Scope): Hook[] {
  const settings = readJson<{ hooks?: HooksConfig }>(filePath);
  return hooksFromConfig(settings?.hooks, { origin: 'settings', filePath, scope });
}

/** Plugin hooks: hooks/hooks.json, plus a `hooks` field in plugin.json (path or inline). */
function loadPluginHooks(pluginRoot: string, pluginName: string): Hook[] {
  const results: Hook[] = [];
  const base: Omit<Origin, 'filePath'> = { origin: 'plugin', scope: 'global', pluginSource: pluginName, pluginRoot };

  const defaultFile = join(pluginRoot, 'hooks', 'hooks.json');
  const seen = new Set<string>();
  const addFile = (file: string) => {
    if (seen.has(file)) return;
    seen.add(file);
    const json = readJson<{ hooks?: HooksConfig }>(file);
    results.push(...hooksFromConfig(json?.hooks, { ...base, filePath: file }));
  };

  addFile(defaultFile);

  const manifestPath = join(pluginRoot, '.claude-plugin', 'plugin.json');
  const manifest = readJson<{ hooks?: unknown }>(manifestPath);
  const extra = manifest?.hooks;
  const refs = Array.isArray(extra) ? extra : extra ? [extra] : [];
  for (const ref of refs) {
    if (typeof ref === 'string') addFile(join(pluginRoot, ref.replace(/^\.\//, '')));
    else if (ref && typeof ref === 'object') {
      const inline = (ref as { hooks?: HooksConfig }).hooks ?? (ref as HooksConfig);
      results.push(...hooksFromConfig(inline, { ...base, filePath: manifestPath }));
    }
  }

  return results;
}

export function loadHooks(pluginInstallPaths: { path: string; name: string }[], projectRoot?: string): Hook[] {
  const results: Hook[] = [];

  for (const { path, name } of pluginInstallPaths) {
    results.push(...loadPluginHooks(path, name));
  }

  const claudeDir = join(homedir(), '.claude');
  results.push(...loadSettingsHooks(join(claudeDir, 'settings.json'), 'global'));
  results.push(...loadSettingsHooks(join(claudeDir, 'settings.local.json'), 'global'));
  // Skip project files when the project is the home directory (same files as global)
  if (projectRoot && join(projectRoot, '.claude') !== claudeDir) {
    results.push(...loadSettingsHooks(join(projectRoot, '.claude', 'settings.json'), 'project'));
    results.push(...loadSettingsHooks(join(projectRoot, '.claude', 'settings.local.json'), 'project'));
  }

  return results;
}
