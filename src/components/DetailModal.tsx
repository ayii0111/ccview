import React, { useState, useRef, useEffect, useLayoutEffect } from 'react';
import { Box, Text, useInput, measureElement, type DOMElement } from 'ink';
import { useTerminalSize } from '../hooks/useTerminalSize.js';
import { homedir } from 'os';
import { execSync } from 'child_process';
import type { AnyItem, Skill, Agent, Command, Hook, InstalledPlugin, Marketplace, Rule, TimeInfo } from '../types.js';
import { formatDateTime, isHook } from '../parent.js';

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

type KindColor = 'green' | 'blue' | 'yellow' | 'red' | 'magenta' | 'cyan' | 'white';

function kindLabel(item: AnyItem): { label: string; color: KindColor } {
  if ('kind' in item) {
    if ((item as { kind: string }).kind === 'skill')   return { label: 'skill',   color: 'green' };
    if ((item as { kind: string }).kind === 'agent')   return { label: 'agent',   color: 'blue' };
    if ((item as { kind: string }).kind === 'command') return { label: 'command', color: 'yellow' };
  }
  if ('event' in item && !('pluginCount' in item) && !('wordCount' in item)) return { label: 'hook',        color: 'red' };
  if ('marketplace' in item && !('pluginCount' in item))                     return { label: 'plugin',      color: 'magenta' };
  if ('pluginCount' in item)                                                  return { label: 'marketplace', color: 'cyan' };
  if ('wordCount' in item)                                                    return { label: 'rule',        color: 'white' };
  return { label: 'item', color: 'white' };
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
      <Box flexGrow={1} flexShrink={1} overflow="hidden">
        <Text color={valueColor ?? 'white'} wrap="truncate-middle">{value}</Text>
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
    <Box paddingX={2} marginTop={1}>
      <Text wrap="wrap" color="white">{text}</Text>
    </Box>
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

// ─── Detail bodies ────────────────────────────────────────────────────────────

function SkillBody({ item }: { item: Skill }) {
  return (
    <>
      {item.description && <Description text={item.description} />}
      <Section title="Details">
        <Field label="scope"  value={item.scope} valueColor={item.scope === 'global' ? 'cyan' : 'yellow'} />
        {item.license      && <Field label="license"    value={item.license} />}
        <Field label="path"   value={shortPath(item.filePath)} />
        {item.pluginSource && <Field label="plugin"     value={item.pluginSource} />}
        {item.references && item.references.length > 0 &&
          <Field label="references" value={item.references.join(', ')} />}
      </Section>
    </>
  );
}

function AgentBody({ item }: { item: Agent }) {
  return (
    <>
      {item.description && <Description text={item.description} />}
      <Section title="Details">
        <Field label="scope" value={item.scope} valueColor={item.scope === 'global' ? 'cyan' : 'yellow'} />
        {item.model      && <Field label="model"  value={item.model} />}
        <Field label="path"  value={shortPath(item.filePath)} />
        {item.pluginSource && <Field label="plugin" value={item.pluginSource} />}
      </Section>
    </>
  );
}

function CommandBody({ item }: { item: Command }) {
  const preview = item.body.replace(/^---[\s\S]*?---\n/, '').trim().slice(0, 600);
  return (
    <>
      {item.description && <Description text={item.description} />}
      <Section title="Details">
        <Field label="scope" value={item.scope} valueColor={item.scope === 'global' ? 'cyan' : 'yellow'} />
        <Field label="path"  value={shortPath(item.filePath)} />
        {item.pluginSource && <Field label="plugin" value={item.pluginSource} />}
      </Section>
      <Section title="Preview">
        <Box paddingX={2} marginTop={1}>
          <Text wrap="wrap" color="gray">{preview}</Text>
        </Box>
      </Section>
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
        <Field label="path"     value={shortPath(item.installPath)} />
      </Section>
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
        <Field label="location" value={shortPath(item.installLocation)} />
      </Section>
    </>
  );
}

function RuleBody({ item }: { item: Rule }) {
  return (
    <>
      <Section title="Details">
        <Field label="scope"    value={item.scope} valueColor={item.scope === 'global' ? 'cyan' : 'yellow'} />
        <Field label="path"     value={shortPath(item.filePath)} />
        <Field label="words"    value={String(item.wordCount)} />
        <Field label="modified" value={new Date(item.lastModified).toLocaleDateString()} />
      </Section>
      <Section title="Preview">
        <Box paddingX={2} marginTop={1}>
          <Text wrap="wrap" color="gray">{item.preview.slice(0, 600)}</Text>
        </Box>
      </Section>
    </>
  );
}

// ─── Modal ────────────────────────────────────────────────────────────────────

// Rows used by the modal's fixed chrome (everything except the scrollable body):
//   border(2) + paddingY(2) + title badge(3) + top divider(2) + bottom divider(2) + actions(4)
const CHROME_ROWS = 15;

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

  // Cap at 88 cols; always leave at least 2 chars margin on each side
  const modalWidth = Math.min(cols, 88);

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

  useEffect(() => { setScroll(0); setExpanded(false); }, [item]);
  useEffect(() => { setScroll(s => Math.min(s, maxScroll)); }, [maxScroll]);

  useEffect(() => {
    if (!scrollRef) return;
    scrollRef.current = scrollBy;
    return () => { scrollRef.current = null; };
  });

  useInput((input, key) => {
    if (key.escape || input === 'q') onClose();
    if ((input === 'o' || input === 'f') && path) {
      try { execSync(`open -R "${path}"`, { stdio: 'ignore' }); } catch { /* ignore */ }
    }
    if (input === 'e' && expandable) setExpanded(x => !x);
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
      paddingY={1}
      flexShrink={0}
    >
      {/* ── Title bar ── */}
      <Box paddingX={2} gap={2} overflow="hidden">
        <Box borderStyle="single" borderColor={typeColor} paddingX={1}>
          <Text color={typeColor} bold>{typeLabel}</Text>
        </Box>
        <Text bold color="white">{title}</Text>
        {scope && (
          <Text color={scope === 'global' ? 'cyan' : 'yellow'} dimColor>
            [{scope}]
          </Text>
        )}
      </Box>

      {/* ── Divider ── */}
      <Box marginTop={1}>
        <Divider width={modalWidth - 6} />
      </Box>

      {/* ── Body (scrollable viewport) ── */}
      <Box height={viewportHeight} flexShrink={0} overflow="hidden" flexDirection="column">
        <Box ref={contentRef} flexDirection="column" flexShrink={0} marginTop={-scroll}>
          {'kind' in item && item.kind === 'skill'   && <SkillBody   item={item as Skill} />}
          {'kind' in item && item.kind === 'agent'   && <AgentBody   item={item as Agent} />}
          {'kind' in item && item.kind === 'command' && <CommandBody item={item as Command} />}
          {isHook(item) && <HookBody item={item} expanded={expanded} />}
          {'marketplace' in item && !('pluginCount' in item) && <PluginBody       item={item as InstalledPlugin} />}
          {'pluginCount' in item                             && <MarketplaceBody  item={item as Marketplace} />}
          {'wordCount' in item                               && <RuleBody         item={item as Rule} />}
          <TimeSection item={item} />
        </Box>
      </Box>

      {/* ── Actions ── */}
      <Box marginTop={1}>
        <Divider width={modalWidth - 6} />
      </Box>
      <Box paddingX={2} marginTop={1} gap={3}>
        <Box borderStyle="single" borderColor="gray" paddingX={2}>
          <Text><Text color="yellow" bold>Esc</Text><Text color="gray"> close</Text></Text>
        </Box>
        {path && (
          <Box borderStyle="single" borderColor="gray" paddingX={2}>
            <Text><Text color="yellow" bold>o</Text><Text color="gray"> show in Finder</Text></Text>
          </Box>
        )}
        {expandable && (
          <Box borderStyle="single" borderColor="gray" paddingX={2}>
            <Text><Text color="yellow" bold>e</Text><Text color="gray"> {expanded ? 'collapse' : 'expand'}</Text></Text>
          </Box>
        )}
        {maxScroll > 0 && (
          <Box alignItems="center">
            <Text color="gray">
              <Text color="yellow" bold>j/k</Text> scroll {Math.round((scroll / maxScroll) * 100)}%
            </Text>
          </Box>
        )}
      </Box>
    </Box>
  );
}
