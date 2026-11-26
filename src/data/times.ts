import { existsSync, readFileSync, writeFileSync, mkdirSync, readdirSync, statSync, realpathSync } from 'fs';
import { join, dirname, basename, relative, resolve } from 'path';
import { homedir } from 'os';
import { spawnSync } from 'child_process';
import type { AppData, AnyItem, TimeInfo } from '../types.js';

/**
 * Fills modifiedAt / createdAt on every item.
 *
 * modifiedAt: file mtime (skills: newest file in the skill dir), plugin lastUpdated, …
 * createdAt:  earliest of all known candidates — git first-add time, file birth time,
 *             install time — and a persistent ledger of the earliest value ever seen
 *             (~/.config/ccview/first-seen.json) that only ever moves earlier.
 *             Reinstalling a plugin resets its files' birth/install times, but the ledger
 *             keeps the original value.
 *
 * Git lookups only run for items not yet in the ledger, so they cost time once.
 * Plugin sources are located through `sourceRoots` in ~/.config/ccview/config.json:
 * a local git repo whose directory name matches the plugin's source repo name.
 */

const CONFIG_DIR = process.env.CCVIEW_CONFIG_DIR ?? join(homedir(), '.config', 'ccview');
const LEDGER_PATH = join(CONFIG_DIR, 'first-seen.json');
const CONFIG_PATH = join(CONFIG_DIR, 'config.json');

type Candidate = { at: number; source: string };

// ─── fs helpers ───────────────────────────────────────────────────────────────

function safeStat(p: string) {
  try { return statSync(p); } catch { return null; }
}

/** Newest mtime among files in a directory (bounded walk). */
function newestMtime(dir: string, depth = 3, budget = { n: 300 }): number | undefined {
  let newest: number | undefined;
  let entries: string[];
  try { entries = readdirSync(dir); } catch { return undefined; }
  for (const name of entries) {
    if (budget.n-- <= 0) break;
    if (name === 'node_modules' || name === '.git' || name === '.DS_Store') continue;
    const p = join(dir, name);
    const st = safeStat(p);
    if (!st) continue;
    const t = st.isDirectory() ? (depth > 0 ? newestMtime(p, depth - 1, budget) : undefined) : st.mtimeMs;
    if (t !== undefined && (newest === undefined || t > newest)) newest = t;
  }
  return newest;
}

function birth(p: string): number | undefined {
  const st = safeStat(p);
  if (!st) return undefined;
  // Some filesystems report 0 for unknown birth time
  return st.birthtimeMs > 0 ? st.birthtimeMs : undefined;
}

function parseDate(s?: string): number | undefined {
  if (!s) return undefined;
  const t = Date.parse(s);
  return Number.isNaN(t) ? undefined : t;
}

function readJson<T>(p: string): T | null {
  try { return JSON.parse(readFileSync(p, 'utf-8')) as T; } catch { return null; }
}

// ─── git ──────────────────────────────────────────────────────────────────────

function findGitRoot(start: string): string | undefined {
  let dir = start;
  for (let i = 0; i < 40; i++) {
    if (existsSync(join(dir, '.git'))) return dir;
    const parent = dirname(dir);
    if (parent === dir) return undefined;
    dir = parent;
  }
  return undefined;
}

/** Oldest commit time (ms) that added anything under `path` in `repo`. */
function gitFirstAdded(repo: string, path: string): number | undefined {
  const r = spawnSync('git', ['-C', repo, 'log', '--diff-filter=A', '--format=%at', '--', path], {
    encoding: 'utf-8',
    timeout: 3000,
  });
  if (r.status !== 0 || !r.stdout) return undefined;
  const lines = r.stdout.trim().split('\n').filter(Boolean);
  const oldest = Number(lines[lines.length - 1]);
  return Number.isFinite(oldest) && oldest > 0 ? oldest * 1000 : undefined;
}

/** Local repos under configured source roots, indexed by directory name. */
function buildRepoIndex(): Map<string, string[]> {
  const index = new Map<string, string[]>();
  const config = readJson<{ sourceRoots?: string[] }>(CONFIG_PATH);
  const roots = (config?.sourceRoots ?? []).map(r => resolve(r.replace(/^~(?=$|\/)/, homedir())));

  const walk = (dir: string, depth: number) => {
    if (existsSync(join(dir, '.git'))) {
      const name = basename(dir);
      index.set(name, [...(index.get(name) ?? []), dir]);
    }
    if (depth <= 0) return;
    let entries: string[];
    try { entries = readdirSync(dir); } catch { return; }
    for (const name of entries) {
      if (name.startsWith('.') || name === 'node_modules') continue;
      const p = join(dir, name);
      if (safeStat(p)?.isDirectory()) walk(p, depth - 1);
    }
  };
  for (const root of roots) walk(root, 4);
  return index;
}

// ─── plugin → local source repo ───────────────────────────────────────────────

interface PluginSource {
  installPath: string;
  installedAt?: number;
  /** Local repo dir + sub path where the plugin's files live */
  repoDir?: string;
}

type MarketplaceSource = string | { source?: string; repo?: string; url?: string; path?: string };

function resolvePluginSources(data: AppData, repoIndex: () => Map<string, string[]>): Map<string, PluginSource> {
  const result = new Map<string, PluginSource>();
  const known = readJson<Record<string, { installLocation?: string; source?: { repo?: string; url?: string } }>>(
    join(homedir(), '.claude', 'plugins', 'known_marketplaces.json'),
  ) ?? {};

  for (const plugin of data.plugins) {
    const info: PluginSource = { installPath: plugin.installPath, installedAt: parseDate(plugin.installedAt) };
    result.set(plugin.name, info);

    const market = known[plugin.marketplace];
    if (!market?.installLocation) continue;
    const manifest = readJson<{ plugins?: { name: string; source?: MarketplaceSource }[] }>(
      join(market.installLocation, '.claude-plugin', 'marketplace.json'),
    );
    const src = manifest?.plugins?.find(p => p.name === plugin.name)?.source;
    if (!src) continue;

    let repoName: string | undefined;
    let subPath = '';
    if (typeof src === 'string') {
      // Relative path inside the marketplace repo
      const marketRepo = market.source?.repo ?? market.source?.url;
      repoName = marketRepo ? basename(marketRepo).replace(/\.git$/, '') : undefined;
      subPath = src.replace(/^\.\//, '');
    } else if (src.repo) {
      repoName = basename(src.repo).replace(/\.git$/, '');
    } else if (src.url) {
      repoName = basename(src.url).replace(/\.git$/, '');
      subPath = src.path ?? '';
    }
    if (!repoName) continue;

    const candidates = repoIndex().get(repoName);
    if (candidates?.length === 1) info.repoDir = join(candidates[0], subPath);
  }
  return result;
}

// ─── per-item description ─────────────────────────────────────────────────────

interface TimeSpec {
  key: string;
  modified?: number;
  /** Cheap creation candidates */
  created: Candidate[];
  /** Expensive candidates (git), only evaluated when the ledger has no entry */
  lazyCreated?: () => Candidate | undefined;
}

function fileGitCandidate(path: string): Candidate | undefined {
  let real: string;
  try { real = realpathSync(path); } catch { return undefined; }
  const root = findGitRoot(dirname(real));
  if (!root) return undefined;
  const at = gitFirstAdded(root, relative(root, real) || '.');
  return at ? { at, source: 'git' } : undefined;
}

function pluginFileGitCandidate(path: string, plugin?: PluginSource): Candidate | undefined {
  if (!plugin?.repoDir) return undefined;
  const rel = relative(plugin.installPath, path);
  if (rel.startsWith('..')) return undefined;
  const root = findGitRoot(plugin.repoDir);
  if (!root) return undefined;
  const at = gitFirstAdded(root, relative(root, join(plugin.repoDir, rel)) || '.');
  return at ? { at, source: 'git' } : undefined;
}

function describe(category: string, item: AnyItem, plugins: Map<string, PluginSource>): TimeSpec | null {
  const pluginName = 'pluginSource' in item ? (item as { pluginSource?: string }).pluginSource : undefined;
  const plugin = pluginName ? plugins.get(pluginName) : undefined;
  const installCandidate: Candidate[] = plugin?.installedAt ? [{ at: plugin.installedAt, source: 'install' }] : [];

  const fileSpec = (key: string, path: string, modified: number | undefined, birthPath = path): TimeSpec => {
    const b = birth(birthPath);
    return {
      key,
      modified,
      created: [...(b ? [{ at: b, source: 'file' }] : []), ...installCandidate],
      lazyCreated: () => (plugin ? pluginFileGitCandidate(path, plugin) : fileGitCandidate(path)),
    };
  };

  switch (category) {
    case 'skills': {
      const skill = item as { name: string; filePath: string };
      const dir = dirname(skill.filePath);
      return fileSpec(`skills|${pluginName ?? ''}|${skill.name}`, dir, newestMtime(dir), skill.filePath);
    }
    case 'agents':
    case 'commands': {
      const it = item as { name: string; filePath: string };
      return fileSpec(`${category}|${pluginName ?? ''}|${it.name}`, it.filePath, safeStat(it.filePath)?.mtimeMs);
    }
    case 'rules': {
      const rule = item as { filePath: string };
      return fileSpec(`rules||${rule.filePath}`, rule.filePath, safeStat(rule.filePath)?.mtimeMs);
    }
    case 'hooks': {
      const hook = item as { origin: string; filePath: string; event: string; id: string };
      if (hook.origin !== 'plugin') return null; // settings hooks have no per-hook time
      const idx = hook.id.split('#').slice(-2).join('#');
      return fileSpec(`hooks|${pluginName}|${hook.event}#${idx}`, hook.filePath, safeStat(hook.filePath)?.mtimeMs);
    }
    case 'plugins': {
      const p = item as { name: string; marketplace: string; installedAt: string; lastUpdated?: string };
      const installed = parseDate(p.installedAt);
      const src = plugins.get(p.name);
      return {
        key: `plugins|${p.marketplace}|${p.name}`,
        modified: parseDate(p.lastUpdated) ?? installed,
        created: installed ? [{ at: installed, source: 'install' }] : [],
        lazyCreated: () => {
          if (!src?.repoDir) return undefined;
          const root = findGitRoot(src.repoDir);
          const at = root ? gitFirstAdded(root, relative(root, src.repoDir) || '.') : undefined;
          return at ? { at, source: 'git' } : undefined;
        },
      };
    }
    case 'marketplaces': {
      const m = item as { name: string; installLocation: string; lastUpdated: string };
      const b = birth(m.installLocation);
      return {
        key: `marketplaces||${m.name}`,
        modified: parseDate(m.lastUpdated),
        created: b ? [{ at: b, source: 'file' }] : [],
      };
    }
  }
  return null;
}

// ─── main ─────────────────────────────────────────────────────────────────────

export function applyTimes(data: AppData): void {
  const ledger: Record<string, Candidate> = readJson<Record<string, Candidate>>(LEDGER_PATH) ?? {};
  let ledgerChanged = false;

  let repoIndexCache: Map<string, string[]> | undefined;
  const repoIndex = () => (repoIndexCache ??= buildRepoIndex());
  const plugins = resolvePluginSources(data, repoIndex);

  const categories: [string, AnyItem[]][] = [
    ['skills', data.skills], ['agents', data.agents], ['commands', data.commands],
    ['hooks', data.hooks], ['plugins', data.plugins], ['marketplaces', data.marketplaces],
    ['rules', data.rules],
  ];

  for (const [category, items] of categories) {
    for (const item of items) {
      const spec = describe(category, item, plugins);
      if (!spec) continue;

      const candidates = [...spec.created];
      const recorded = ledger[spec.key];
      if (recorded && typeof recorded.at === 'number') candidates.push(recorded);
      else {
        const lazy = spec.lazyCreated?.();
        if (lazy) candidates.push(lazy);
      }

      const earliest = candidates.reduce<Candidate | undefined>(
        (best, c) => (!best || c.at < best.at ? c : best), undefined);

      const t = item as TimeInfo;
      t.modifiedAt = spec.modified ?? earliest?.at;
      if (earliest) {
        t.createdAt = earliest.at;
        t.createdSource = earliest.source;
        if (!recorded || earliest.at < recorded.at) {
          ledger[spec.key] = earliest;
          ledgerChanged = true;
        }
      }
    }
  }

  if (ledgerChanged) {
    try {
      mkdirSync(CONFIG_DIR, { recursive: true });
      writeFileSync(LEDGER_PATH, JSON.stringify(ledger, null, 2));
    } catch { /* read-only home: times still work for this run */ }
  }
}
