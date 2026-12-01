export type Scope = 'global' | 'project';

export type CategoryKind =
  | 'skills'
  | 'agents'
  | 'commands'
  | 'hooks'
  | 'plugins'
  | 'marketplaces'
  | 'rules';

/** Timestamps (ms since epoch), filled in by data/times.ts after loading. */
export interface TimeInfo {
  /** Last modification time (falls back to createdAt when unknown) */
  modifiedAt?: number;
  /** Creation time: earliest known (git first-add, file birth, install, first-seen ledger) */
  createdAt?: number;
  /** Where createdAt came from: git | file | install | ledger */
  createdSource?: string;
}

export interface BaseItem extends TimeInfo {
  id: string;
  name: string;
  description: string;
  scope: Scope;
  filePath: string;
  pluginSource?: string;
  /** All frontmatter fields of the source .md file */
  frontmatter?: Record<string, unknown>;
  /** Markdown body (after frontmatter), possibly truncated */
  content?: string;
  /** Invocation stats (skills and commands only) */
  usage?: SkillUsage;
}

export interface Skill extends BaseItem {
  kind: 'skill';
  license?: string;
  references?: string[];
}

/** How often a skill was invoked, from Claude Code transcripts (see data/usage.ts). */
export interface SkillUsage {
  /** model called the Skill tool */
  auto: number;
  /** user typed /skill */
  manual: number;
  lastUsedAt?: number;
  /** frontmatter disable-model-invocation: the model can't invoke it, so auto is n/a */
  autoDisabled?: boolean;
}

export interface Agent extends BaseItem {
  kind: 'agent';
  model?: string;
}

export interface Command extends BaseItem {
  kind: 'command';
  body: string;
  /** Registered at runtime by a plugin mod module (`$.command.register`), not a .md file */
  mod?: boolean;
}

export interface Hook extends TimeInfo {
  id: string;
  /** Display name: event (+ matcher when specific) */
  name: string;
  /** Searchable summary (source label + note) */
  description: string;
  event: string;
  matcher: string;
  /** command text, or prompt text for prompt hooks */
  command: string;
  hookType: string;
  scope: Scope;
  /** Where it is defined: a settings file, or a plugin's hooks config */
  origin: 'settings' | 'plugin';
  /** settings.json / settings.local.json / hooks.json path */
  filePath: string;
  /** Plugin name for plugin hooks */
  pluginSource?: string;
  /** Who installed it / what it runs: plugin name, "Orca", script file name, or command name */
  sourceLabel: string;
  /** Human-readable note for known sources */
  note?: string;
  /** Resolved path of the script the command runs, if detectable */
  scriptPath?: string;
}

export interface InstalledPlugin extends TimeInfo {
  id: string;
  name: string;
  marketplace: string;
  description: string;
  version: string;
  scope: Scope;
  installPath: string;
  installedAt: string;
  lastUpdated?: string;
  enabled: boolean;
  blocked: boolean;
  author?: { name: string; email?: string };
  skillCount: number;
  agentCount: number;
  commandCount: number;
}

export interface Marketplace extends TimeInfo {
  id: string;
  name: string;
  description?: string;
  sourceType: 'github' | 'directory' | 'unknown';
  repo?: string;
  localPath?: string;
  installLocation: string;
  lastUpdated: string;
  pluginCount: number;
  owner?: { name: string; email?: string };
}

export interface Rule extends TimeInfo {
  id: string;
  scope: Scope;
  filePath: string;
  preview: string;
  wordCount: number;
  lastModified: string;
}

export type AnyItem = Skill | Agent | Command | Hook | InstalledPlugin | Marketplace | Rule;

export interface Category {
  kind: CategoryKind;
  label: string;
  count: number;
}

export interface AppData {
  skills: Skill[];
  agents: Agent[];
  commands: Command[];
  hooks: Hook[];
  plugins: InstalledPlugin[];
  marketplaces: Marketplace[];
  rules: Rule[];
  projectRoot?: string;
}

export type ScopeFilter = 'all' | 'global' | 'project';
export type SortMode = 'default' | 'modified' | 'created';
export type ActivePanel = 'categories' | 'items';

/** A parent-space group: plugin (for skills/agents/commands) or marketplace (for plugins). */
export interface ItemGroup {
  /** null = items with no parent (standalone) */
  name: string | null;
  /** Header color (plugin / marketplace / settings source) */
  color?: string;
  items: AnyItem[];
}
