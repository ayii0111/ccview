import React, { useState, useRef, useEffect, useLayoutEffect, createContext, useContext } from 'react';
import { Box, Text, useInput, measureElement, type DOMElement } from 'ink';
import { useTerminalSize } from '../hooks/useTerminalSize.js';
import { homedir } from 'os';
import { execSync, spawn } from 'child_process';
import { mouse } from '../mouse-stdin.js';
import { absoluteRect } from '../clickable.js';
import type { AnyItem, Skill, Agent, Command, Hook, InstalledPlugin, Marketplace, Rule, TimeInfo } from '../types.js';
import { formatDateTime, isHook } from '../parent.js';
import { basename, dirname, join } from 'path';
import { readdirSync } from 'fs';

const IS_WINDOWS = process.platform === 'win32';

function copyToClipboard(text: string): void {
  // clip.exe reads UTF-16LE when given a BOM, so non-ASCII paths survive.
  if (IS_WINDOWS) execSync('clip', { input: Buffer.from('﻿' + text, 'utf16le'), stdio: ['pipe', 'ignore', 'ignore'] });
  else execSync('pbcopy', { input: text, stdio: ['pipe', 'ignore', 'ignore'] });
}

function revealInFileManager(path: string): void {
  if (IS_WINDOWS) {
    spawn('explorer', [`/select,"${path}"`], { windowsVerbatimArguments: true, detached: true, stdio: 'ignore' })
      .on('error', () => {}).unref();
  } else {
    execSync(`open -R "${path}"`, { stdio: 'ignore' });
  }
}

function openInVSCode(args: string[]): void {
  // On Windows `code` is a .cmd shim, which only runs through a shell.
  const child = IS_WINDOWS
    ? spawn('code', args.map(a => `"${a}"`), { shell: true, detached: true, stdio: 'ignore', windowsHide: true })
    : spawn('code', args, { detached: true, stdio: 'ignore' });
  child.on('error', () => {}).unref();
}

function isSkill(item: AnyItem): item is Skill {
  return 'kind' in item && item.kind === 'skill';
}

// ─── File tree ────────────────────────────────────────────────────────────────

const TREE_IGNORE = new Set(['.git', 'node_modules', '.DS_Store', '__pycache__']);
const TREE_MAX_LINES = 300;

/** `tree`-style lines for a directory (dirs first, then files, alphabetical). */
function buildTree(dir: string): { lines: { prefix: string; name: string; isDir: boolean }[]; truncated: boolean } {
  const lines: { prefix: string; name: string; isDir: boolean }[] = [];
  let truncated = false;
  const walk = (d: string, prefix: string) => {
    let entries;
    try { entries = readdirSync(d, { withFileTypes: true }); } catch { return; }
    entries = entries
      .filter(e => !TREE_IGNORE.has(e.name))
      .sort((a, b) => Number(b.isDirectory()) - Number(a.isDirectory()) || a.name.localeCompare(b.name));
    entries.forEach((e, i) => {
      if (lines.length >= TREE_MAX_LINES) { truncated = true; return; }
      const last = i === entries.length - 1;
      const isDir = e.isDirectory();
      lines.push({ prefix: prefix + (last ? '└── ' : '├── '), name: isDir ? e.name + '/' : e.name, isDir });
      if (isDir) walk(join(d, e.name), prefix + (last ? '    ' : '│   '));
    });
  };
  walk(dir, '');
  return { lines, truncated };
}

function FilesSection({ dir }: { dir: string }) {
  const [tree] = useState(() => buildTree(dir));
  const fileCount = tree.lines.filter(l => !l.isDir).length;
  return (
    <Section title={`Files (${fileCount}${tree.truncated ? '+' : ''})`}>
      <Box paddingX={2}>
        <Text color="blue" bold>{dirname(dir) === dir ? dir : basename(dir)}/</Text>
      </Box>
      {tree.lines.map((l, i) => (
        <Box key={i} paddingX={2}>
          <Text wrap="truncate-end">
            <Text color="gray">{l.prefix}</Text>
            <Text color={l.isDir ? 'blue' : undefined} bold={l.isDir}>{l.name}</Text>
          </Text>
        </Box>
      ))}
      {tree.truncated && (
        <Box paddingX={2}><Text color="gray">… (more than {TREE_MAX_LINES} entries)</Text></Box>
      )}
    </Section>
  );
}

// ─── Helpers ──────────────────────────────────────────────────────────────────

function shortPath(p: string) {
  return p.replace(homedir(), '~');
}

function itemPath(item: AnyItem): string | null {
  if ('filePath' in item) return (item as { filePath: string }).filePath;
  if ('installPath' in item) return (item as { installPath: string }).installPath;
  if ('installLocation' in item) return (item as { installLocation: string }).installLocation;
  return null;
}

function itemTitle(item: AnyItem): string {
  if (isHook(item)) return item.name;
  if ('name' in item) return (item as { name: string }).name;
  return item.id;
}

type KindColor = 'green' | 'blue' | 'yellow' | 'red' | 'magenta' | 'cyan' | 'gray';

function kindLabel(item: AnyItem): { label: string; color: KindColor } {
  if ('kind' in item) {
    if ((item as { kind: string }).kind === 'skill')   return { label: 'skill',   color: 'green' };
    if ((item as { kind: string }).kind === 'agent')   return { label: 'agent',   color: 'blue' };
    if ((item as { kind: string }).kind === 'command') return { label: 'command', color: 'yellow' };
  }
  if ('event' in item && !('pluginCount' in item) && !('wordCount' in item)) return { label: 'hook',        color: 'red' };
  if ('marketplace' in item && !('pluginCount' in item))                     return { label: 'plugin',      color: 'magenta' };
  if ('pluginCount' in item)                                                  return { label: 'marketplace', color: 'cyan' };
  if ('wordCount' in item)                                                    return { label: 'rule',        color: 'gray' };
  return { label: 'item', color: 'gray' };
}

// ─── Layout primitives ────────────────────────────────────────────────────────

// A single label + value row. Value truncates if it overflows.
function Field({ label, value, valueColor }: {
  label: string;
  value: string;
  valueColor?: KindColor | 'cyan' | 'yellow';
}) {
  return (
    <Box paddingX={2}>
      <Box width={16} flexShrink={0}>
        <Text color="gray">{label}</Text>
      </Box>
      {/* No overflow="hidden" here: Ink applies only the innermost clip, so a nested
          clip would override the scroll viewport's and draw over the header. */}
      <Box flexGrow={1} flexShrink={1}>
        <Text color={valueColor} wrap="truncate-middle">{value}</Text>
      </Box>
    </Box>
  );
}

// A titled group of fields with a dim heading.
function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <Box flexDirection="column" marginTop={1}>
      <Box paddingX={2}>
        <Text color="gray" dimColor>{title}</Text>
      </Box>
      {children}
    </Box>
  );
}

// Description block — prominent, wraps naturally.
function Description({ text }: { text: string }) {
  return (
    <Section title="Description">
      <Box paddingX={2}>
        <Text wrap="wrap">{text}</Text>
      </Box>
    </Section>
  );
}

// A divider that fills the given inner width exactly (one row, no wrapping).
function Divider({ width }: { width: number }) {
  return (
    <Box paddingX={2} overflow="hidden">
      <Text color="gray">{'─'.repeat(Math.max(1, width))}</Text>
    </Box>
  );
}

// Full item path, wrapped (never truncated). Click it, or press y, to copy.
interface PathCtxValue {
  path: string | null;
  copied: boolean;
  boxRef: React.RefObject<DOMElement>;
}
const PathCtx = createContext<PathCtxValue>({ path: null, copied: false, boxRef: { current: null } });

function PathSection() {
  const { path, copied, boxRef } = useContext(PathCtx);
  if (!path) return null;
  return (
    <Box flexDirection="column" marginTop={1}>
      <Box paddingX={2}>
        <Text color="gray" dimColor>Path</Text>
        <Text color={copied ? 'green' : 'gray'}>
          {copied ? '  ✓ copied' : '  (click or y to copy)'}
        </Text>
      </Box>
      <Box ref={boxRef} paddingX={2}>
        <Text wrap="wrap" color="blue" underline>{path}</Text>
      </Box>
    </Box>
  );
}

// ─── Detail bodies ────────────────────────────────────────────────────────────

function formatFrontmatterValue(v: unknown): string {
  if (v === null || v === undefined) return '';
  if (v instanceof Date) return formatDateTime(v.getTime());
  if (Array.isArray(v)) return v.map(formatFrontmatterValue).join(', ');
  if (typeof v === 'object') return JSON.stringify(v);
  return String(v).trim();
}

// Every frontmatter field except description (shown above as the description block).
function FrontmatterSection({ data }: { data?: Record<string, unknown> }) {
  const entries = Object.entries(data ?? {}).filter(([k]) => k !== 'description');
  if (entries.length === 0) return null;
  // Widen the key column for long keys (e.g. disable-model-invocation) so they don't wrap
  const keyWidth = Math.min(30, Math.max(16, ...entries.map(([k]) => k.length + 2)));
  return (
    <Section title="Frontmatter">
      {entries.map(([k, v]) => (
        <Box key={k} paddingX={2}>
          <Box width={keyWidth} flexShrink={0}>
            <Text color="gray">{k}</Text>
          </Box>
          <Box flexGrow={1} flexShrink={1}>
            <Text wrap="wrap">{formatFrontmatterValue(v)}</Text>
          </Box>
        </Box>
      ))}
    </Section>
  );
}

// Always the full text: the modal body scrolls
function ContentSection({ text }: { text?: string }) {
  if (!text) return null;
  const shown = text;
  return (
    <Section title="Content">
      <Box paddingX={2} marginTop={1}>
        <Text wrap="wrap" color="gray">{shown}</Text>
      </Box>
    </Section>
  );
}

function BelongsToSection({ item }: { item: Skill | Agent | Command }) {
  return (
    <Section title="Belongs to">
      <Field label="scope" value={item.scope} valueColor={item.scope === 'global' ? 'cyan' : 'yellow'} />
      {item.pluginSource && <Field label="plugin" value={item.pluginSource} valueColor="magenta" />}
    </Section>
  );
}

// Skills, agents and commands share one layout
function MarkdownItemBody({ item }: { item: Skill | Agent | Command }) {
  return (
    <>
      {item.description && <Description text={item.description} />}
      <BelongsToSection item={item} />
      <FrontmatterSection data={item.frontmatter} />
      <PathSection />
      <ContentSection text={item.content} />
    </>
  );
}

// Long hook commands are collapsed to this many characters until expanded with `e`
export const HOOK_COMMAND_PREVIEW = 160;

function HookBody({ item, expanded }: { item: Hook; expanded: boolean }) {
  const long = item.command.length > HOOK_COMMAND_PREVIEW;
  const shown = long && !expanded ? item.command.slice(0, HOOK_COMMAND_PREVIEW) + ' …' : item.command;
  const commandTitle = item.hookType === 'command' ? 'Command' : item.hookType;
  return (
    <>
      {item.note && <Description text={item.note} />}
      <Section title="Source">
        {item.origin === 'plugin'
          ? <Field label="plugin"   value={item.pluginSource ?? ''} valueColor="magenta" />
          : <Field label="installed by" value={item.sourceLabel} valueColor="cyan" />}
        <Field label="defined in" value={shortPath(item.filePath)} />
        {item.scriptPath && <Field label="script" value={shortPath(item.scriptPath)} />}
      </Section>
      <Section title="Trigger">
        <Field label="event"   value={item.event}              valueColor="red" />
        <Field label="matcher" value={item.matcher || '(any)'} />
        <Field label="type"    value={item.hookType} />
        <Field label="scope"   value={item.scope}              valueColor={item.scope === 'global' ? 'cyan' : 'yellow'} />
      </Section>
      <Section title={long ? `${commandTitle} (${item.command.length} chars${expanded ? '' : ', e to expand'})` : commandTitle}>
        <Box paddingX={2} marginTop={1}>
          <Text wrap="wrap" color="gray">{shown}</Text>
        </Box>
      </Section>
    </>
  );
}

function TimeSection({ item }: { item: AnyItem }) {
  const t = item as TimeInfo;
  if (t.modifiedAt === undefined && t.createdAt === undefined) return null;
  const sourceLabel: Record<string, string> = {
    git: 'git first commit', file: 'file creation', install: 'plugin install', ledger: 'first seen',
  };
  return (
    <Section title="Time">
      {t.modifiedAt !== undefined && <Field label="modified" value={formatDateTime(t.modifiedAt)} />}
      {t.createdAt !== undefined && (
        <Field
          label="created"
          value={`${formatDateTime(t.createdAt)}${t.createdSource ? `  (${sourceLabel[t.createdSource] ?? t.createdSource})` : ''}`}
        />
      )}
    </Section>
  );
}

function PluginBody({ item }: { item: InstalledPlugin }) {
  const statusColor: KindColor = item.blocked ? 'red' : item.enabled ? 'green' : 'yellow';
  const statusLabel = item.blocked ? 'blocked' : item.enabled ? 'enabled' : 'disabled';
  return (
    <>
      {item.description && <Description text={item.description} />}
      <Section title="Details">
        <Field label="version"     value={item.version} />
        <Field label="marketplace" value={item.marketplace} />
        <Field label="status"      value={statusLabel} valueColor={statusColor} />
        {item.author && <Field label="author"  value={item.author.name} />}
        <Field label="installed"   value={new Date(item.installedAt).toLocaleDateString()} />
        {item.lastUpdated && <Field label="updated" value={new Date(item.lastUpdated).toLocaleDateString()} />}
      </Section>
      <Section title="Contents">
        <Field label="skills"   value={String(item.skillCount)} />
        <Field label="agents"   value={String(item.agentCount)} />
        <Field label="commands" value={String(item.commandCount)} />
      </Section>
      <PathSection />
    </>
  );
}

function MarketplaceBody({ item }: { item: Marketplace }) {
  return (
    <>
      {item.description && <Description text={item.description} />}
      <Section title="Details">
        <Field label="source"   value={item.sourceType} />
        {item.repo       && <Field label="repo"     value={item.repo} />}
        {item.localPath  && <Field label="local"    value={item.localPath} />}
        <Field label="plugins"  value={String(item.pluginCount)} />
        {item.owner      && <Field label="owner"    value={item.owner.name} />}
        {item.lastUpdated && <Field label="updated" value={new Date(item.lastUpdated).toLocaleDateString()} />}
      </Section>
      <PathSection />
    </>
  );
}

function RuleBody({ item }: { item: Rule }) {
  return (
    <>
      <Section title="Details">
        <Field label="scope"    value={item.scope} valueColor={item.scope === 'global' ? 'cyan' : 'yellow'} />
        <Field label="words"    value={String(item.wordCount)} />
        <Field label="modified" value={new Date(item.lastModified).toLocaleDateString()} />
      </Section>
      <PathSection />
      <Section title="Content">
        <Box paddingX={2} marginTop={1}>
          <Text wrap="wrap" color="gray">{item.preview}</Text>
        </Box>
      </Section>
    </>
  );
}

// ─── Modal ────────────────────────────────────────────────────────────────────

// Rows used by the modal's fixed chrome (everything except the scrollable body):
//   border(2) + title badge(3) + top divider(1) + bottom divider(2) + key hints(1)
const CHROME_ROWS = 9;

function Key({ k, label }: { k: string; label: string }) {
  return (
    <Text color="gray">
      <Text color="blue" bold>{k}</Text>:{label}
    </Text>
  );
}

interface Props {
  item: AnyItem;
  onClose: () => void;
  /** App's mouse-scroll handler calls this while the modal is open. */
  scrollRef?: React.MutableRefObject<((delta: number) => void) | null>;
}

export function DetailModal({ item, onClose, scrollRef }: Props) {
  const { cols, rows } = useTerminalSize();
  const path = itemPath(item);
  const { label: typeLabel, color: typeColor } = kindLabel(item);
  const title = itemTitle(item);
  const scope = 'scope' in item ? (item as { scope: string }).scope : null;

  // Full terminal width, so long lines (e.g. doc comments) keep their own line breaks
  const modalWidth = cols;

  // Keep total modal height below terminal rows (Ink renders from the bottom otherwise),
  // and scroll the body inside a fixed viewport.
  const maxViewport = Math.max(3, rows - 1 - CHROME_ROWS);
  const contentRef = useRef<DOMElement>(null);
  const [contentHeight, setContentHeight] = useState<number | null>(null);
  const [scroll, setScroll] = useState(0);

  useLayoutEffect(() => {
    if (!contentRef.current) return;
    const { height } = measureElement(contentRef.current);
    if (height !== contentHeight) setContentHeight(height);
  });

  const viewportHeight = contentHeight === null ? maxViewport : Math.min(contentHeight, maxViewport);
  const maxScroll = Math.max(0, (contentHeight ?? 0) - viewportHeight);
  const scrollBy = (delta: number) => setScroll(s => Math.max(0, Math.min(s + delta, maxScroll)));

  const [expanded, setExpanded] = useState(false);
  const expandable = isHook(item) && item.command.length > HOOK_COMMAND_PREVIEW;

  const [copied, setCopied] = useState(false);
  const pathBoxRef = useRef<DOMElement>(null);
  const viewportRef = useRef<DOMElement>(null);

  const copyPath = () => {
    if (!path) return;
    try {
      copyToClipboard(path);
      setCopied(true);
    } catch { /* ignore */ }
  };
  useEffect(() => {
    if (!copied) return;
    const t = setTimeout(() => setCopied(false), 1500);
    return () => clearTimeout(t);
  }, [copied]);

  // Clicking the path (inside the visible part of the viewport) copies it
  const copyRef = useRef(copyPath);
  copyRef.current = copyPath;
  useEffect(() => {
    const onClick = (x: number, y: number) => {
      const r = absoluteRect(pathBoxRef.current);
      const v = absoluteRect(viewportRef.current);
      if (!r || !v) return;
      const inside = (b: typeof r) => x >= b.x && x < b.x + b.width && y >= b.y && y < b.y + b.height;
      if (inside(r) && inside(v)) copyRef.current();
    };
    mouse.on('click', onClick);
    return () => { mouse.off('click', onClick); };
  }, []);

  const openInCode = () => {
    if (!path) return;
    // Skills: open the skill directory as the workspace plus SKILL.md, so the
    // whole structure is browsable/editable in VS Code
    const args = isSkill(item) ? [dirname(path), path] : [path];
    try { openInVSCode(args); } catch { /* ignore */ }
  };

  useEffect(() => { setScroll(0); setExpanded(false); setCopied(false); }, [item]);
  useEffect(() => { setScroll(s => Math.min(s, maxScroll)); }, [maxScroll]);

  useEffect(() => {
    if (!scrollRef) return;
    scrollRef.current = scrollBy;
    return () => { scrollRef.current = null; };
  });

  useInput((input, key) => {
    if (key.escape || input === 'q' || key.leftArrow || input === 'h') onClose();
    if ((input === 'o' || input === 'f') && path) {
      try { revealInFileManager(path); } catch { /* ignore */ }
    }
    if (input === 'e' && expandable) setExpanded(x => !x);
    if (input === 'c') openInCode();
    if (input === 'y') copyPath();
    const page = Math.max(1, viewportHeight - 1);
    if (input === 'j' || key.downArrow) scrollBy(1);
    else if (input === 'k' || key.upArrow) scrollBy(-1);
    else if (input === ' ' || input === 'd' || key.pageDown) scrollBy(page);
    else if (input === 'u' || key.pageUp) scrollBy(-page);
    else if (input === 'g') setScroll(0);
    else if (input === 'G') setScroll(maxScroll);
  });

  return (
    <Box
      flexDirection="column"
      borderStyle="round"
      borderColor="cyan"
      width={modalWidth}
      overflow="hidden"
      flexShrink={0}
    >
      {/* ── Title bar ── */}
      <Box paddingX={2} gap={2} overflow="hidden" alignItems="center">
        <Box borderStyle="single" borderColor={typeColor} paddingX={1}>
          <Text color={typeColor} bold>{typeLabel}</Text>
        </Box>
        <Text bold>{title}</Text>
        {scope && (
          <Text color={scope === 'global' ? 'cyan' : 'yellow'} dimColor>
            [{scope}]
          </Text>
        )}
      </Box>

      {/* ── Divider ── */}
      <Divider width={modalWidth - 6} />

      {/* ── Body (scrollable viewport) ── */}
      <Box ref={viewportRef} height={viewportHeight} flexShrink={0} overflow="hidden" flexDirection="column">
        <PathCtx.Provider value={{ path, copied, boxRef: pathBoxRef }}>
        <Box ref={contentRef} flexDirection="column" flexShrink={0} marginTop={-scroll}>
          {'kind' in item && <MarkdownItemBody item={item as Skill | Agent | Command} />}
          {isHook(item) && <HookBody item={item} expanded={expanded} />}
          {'marketplace' in item && !('pluginCount' in item) && <PluginBody       item={item as InstalledPlugin} />}
          {'pluginCount' in item                             && <MarketplaceBody  item={item as Marketplace} />}
          {'wordCount' in item                               && <RuleBody         item={item as Rule} />}
          <TimeSection item={item} />
          {isSkill(item) && <FilesSection dir={dirname(item.filePath)} />}
        </Box>
        </PathCtx.Provider>
      </Box>

      {/* ── Key hints ── */}
      <Box marginTop={1}>
        <Divider width={modalWidth - 6} />
      </Box>
      <Box paddingX={2} gap={3}>
        <Key k="Esc/←/h" label="close" />
        {path && <Key k="o" label="Finder" />}
        {path && <Key k="c" label="VS Code" />}
        {path && <Key k="y" label="copy path" />}
        {expandable && <Key k="e" label={expanded ? 'collapse' : 'expand'} />}
        {maxScroll > 0 && <Key k="j/k" label={`scroll ${Math.round((scroll / maxScroll) * 100)}%`} />}
      </Box>
    </Box>
  );
}
