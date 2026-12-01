import React, { useRef, useState } from 'react';
import { Box, Text } from 'ink';
import type { AnyItem, CategoryKind, ItemGroup, Skill, SortMode, TimeInfo } from '../types.js';
import { parentOf, formatAge } from '../parent.js';
import { homedir } from 'os';
import { ScopeBadge } from './ScopeBadge.js';
import { PluginBadge } from './PluginBadge.js';
import { SearchBar } from './SearchBar.js';
import { Clickable } from '../clickable.js';

interface Props {
  items: AnyItem[];
  /** When set, items are shown under group headers (items === groups' items flattened). */
  groups?: ItemGroup[] | null;
  sortMode?: SortMode;
  selectedIndex: number;
  active: boolean;
  category: CategoryKind;
  searchActive: boolean;
  searchQuery: string;
  onSearchChange: (v: string) => void;
  onSearchSubmit: () => void;
  onSearchCancel: () => void;
  visibleCount: number;
  height: number;
  onItemClick?: (index: number) => void;
  onPanelClick?: () => void;
  /** Skills: show auto/manual invocation counts and last-used age */
  usageMode?: boolean;
  /** Set by the panel: scrolls the list viewport by delta rows (mouse wheel) */
  scrollRef?: React.MutableRefObject<((delta: number) => void) | null>;
}

// "n/a-auto   1-man     2d" — counts are padded to the width of "n/a" so the -auto /
// -man labels line up across rows. auto 0 (model never invoked it) is red; n/a when
// the item disables model invocation. Last column: time since last use.
function UsageColumns({ item }: { item: AnyItem }) {
  const u = (item as Skill).usage;
  if (!u) return null;
  const autoText = u.autoDisabled ? 'n/a' : String(u.auto);
  const neverAuto = !u.autoDisabled && u.auto === 0;
  return (
    <Text>
      {u.autoDisabled ? (
        <Text dimColor bold>{autoText.padStart(3)}-auto</Text>
      ) : (
        <>
          <Text color={neverAuto ? 'red' : 'green'} bold={neverAuto}>{autoText.padStart(3)}</Text>
          <Text color="gray">-auto</Text>
        </>
      )}
      <Text color={u.manual === 0 ? 'gray' : 'cyan'}>{String(u.manual).padStart(4)}</Text>
      <Text color="gray">-man</Text>
      <Text color={u.lastUsedAt === undefined ? 'gray' : 'magenta'}>
        {(u.lastUsedAt === undefined ? 'never' : formatAge(u.lastUsedAt)).padStart(7)}
      </Text>
    </Text>
  );
}

const NAME_WIDTH = 31;

/** Display width of a row's left part (marker + name + time + badges), for aligning usage. */
/** Tag on skills listed under Commands (user-only skills) */
const SKILL_TAG = ' [skill]';
const isSkill = (item: AnyItem) => 'kind' in item && item.kind === 'skill';

function leftWidth(item: AnyItem, indent: string, showTime: boolean, showParent: boolean, showSkillTag: boolean): number {
  let w = indent.length + 2 + NAME_WIDTH + (showTime ? 5 : 0);
  const scope = itemScope(item);
  if (scope) w += 1 + scope.length + 2;
  if (showSkillTag && isSkill(item)) w += SKILL_TAG.length;
  const parent = showParent ? parentOf(item) : undefined;
  if (parent) w += 1 + Math.min(parent.name.length, 24) + 2;
  return w;
}

function itemName(item: AnyItem): string {
  if ('name' in item) return (item as { name: string }).name;
  // Rules have no name: show the file path
  if ('wordCount' in item) return item.filePath.replace(homedir(), '~');
  return (item as { id: string }).id;
}

function itemScope(item: AnyItem): 'global' | 'project' | null {
  if ('scope' in item) return (item as { scope: 'global' | 'project' }).scope;
  return null;
}

function itemTime(item: AnyItem, mode: SortMode): number | undefined {
  const t = item as TimeInfo;
  if (mode === 'modified') return t.modifiedAt ?? t.createdAt;
  if (mode === 'created') return t.createdAt;
  return undefined;
}

const CATEGORY_LABELS: Record<CategoryKind, string> = {
  skills: 'SKILLS',
  agents: 'AGENTS',
  commands: 'COMMANDS',
  hooks: 'HOOKS',
  plugins: 'PLUGINS',
  marketplaces: 'MARKETPLACES',
  rules: 'RULES',
};

type Row =
  | { type: 'header'; name: string | null; count: number; color: string }
  | { type: 'item'; item: AnyItem; index: number };

function buildRows(items: AnyItem[], groups: ItemGroup[] | null | undefined): Row[] {
  if (!groups) return items.map((item, index) => ({ type: 'item', item, index }));
  const rows: Row[] = [];
  let index = 0;
  for (const g of groups) {
    rows.push({ type: 'header', name: g.name, count: g.items.length, color: g.color ?? 'magenta' });
    for (const item of g.items) rows.push({ type: 'item', item, index: index++ });
  }
  return rows;
}

export function ItemPanel({
  items,
  groups,
  sortMode = 'default',
  selectedIndex,
  active,
  category,
  searchActive,
  searchQuery,
  onSearchChange,
  onSearchSubmit,
  onSearchCancel,
  visibleCount,
  height,
  onItemClick,
  onPanelClick,
  usageMode = false,
  scrollRef,
}: Props) {
  const rows = buildRows(items, groups);
  const showTime = sortMode !== 'default';
  const showUsage = usageMode && (category === 'skills' || category === 'commands');
  const hooksWithoutTime = showTime && category === 'hooks'
    && items.some(i => itemTime(i, sortMode) === undefined);
  const selectedRow = Math.max(0, rows.findIndex(r => r.type === 'item' && r.index === selectedIndex));

  const showSkillTag = category === 'commands';
  const maxOffset = Math.max(0, rows.length - visibleCount);

  // Scroll offset: re-centred on the selected row whenever the selection (or the list /
  // window) changes; the mouse wheel moves it freely without touching the selection.
  // visibleCount already accounts for all fixed rows (borders, title, spacer, scroll indicator).
  const offsetRef = useRef(0);
  const anchorRef = useRef('');
  const [, rerender] = useState(0);
  const anchor = `${category}|${selectedRow}|${rows.length}|${visibleCount}`;
  if (anchor !== anchorRef.current) {
    anchorRef.current = anchor;
    let o = Math.max(0, Math.min(selectedRow - Math.floor(visibleCount / 2), maxOffset));
    // Show the group header when the first item of a group is at the top edge
    if (o > 0 && o === selectedRow && rows[o - 1]?.type === 'header') o--;
    offsetRef.current = o;
  }
  offsetRef.current = Math.max(0, Math.min(offsetRef.current, maxOffset));
  const scrollOffset = offsetRef.current;

  if (scrollRef) {
    scrollRef.current = (delta: number) => {
      const next = Math.max(0, Math.min(offsetRef.current + delta, maxOffset));
      if (next === offsetRef.current) return;
      offsetRef.current = next;
      rerender(n => n + 1);
    };
  }
  const visible = rows.slice(scrollOffset, scrollOffset + visibleCount);
  const indent = groups ? '  ' : '';
  // Usage starts 2 columns after the widest left part (over all items, so it doesn't
  // move while scrolling)
  const usageColumn = showUsage
    ? Math.max(0, ...items.map(i => leftWidth(i, indent, showTime, !groups, showSkillTag))) + 2
    : 0;

  return (
    <Clickable
      layer={0}
      onClick={() => onPanelClick?.()}
      flexDirection="column"
      flexGrow={1}
      height={height}
      borderStyle={active ? 'bold' : 'single'}
      borderColor={active ? 'blue' : 'gray'}
      borderDimColor={!active}
      paddingX={1}
      overflow="hidden"
    >
      {/* Header row: title + search hint */}
      <Box justifyContent="space-between">
        {/* key: Ink doesn't re-measure when only nested text changes, so remount on focus change */}
        <Text key={`${active}-${hooksWithoutTime}`} wrap="truncate-end">
          <Text bold={active} color={active ? 'blue' : 'gray'}>
            {' '}{active ? '● ' : ''}{CATEGORY_LABELS[category]} ({items.length})
          </Text>
          {hooksWithoutTime && (
            <Text color="gray">  · settings hooks: no time, listed last</Text>
          )}
        </Text>
        {!searchActive && (
          <Text color="gray"> /search </Text>
        )}
      </Box>

      {/* Search bar (shown when active) */}
      {searchActive ? (
        <SearchBar
          value={searchQuery}
          onChange={onSearchChange}
          onSubmit={onSearchSubmit}
          onCancel={onSearchCancel}
        />
      ) : (
        <Text> </Text>
      )}

      {items.length === 0 && (
        <Text color="gray">  (none)</Text>
      )}

      {visible.map((row, visIdx) => {
        if (row.type === 'header') {
          return (
            <Box key={`header-${row.name ?? '-'}-${visIdx + scrollOffset}`}>
              <Text color={row.name ? row.color : 'gray'} bold={!!row.name}>
                {'▾ '}{row.name ?? '(standalone)'}
              </Text>
              <Text color="gray"> ({row.count})</Text>
            </Box>
          );
        }

        const { item, index } = row;
        const isSelected = index === selectedIndex;
        const name = itemName(item);
        const nameWidth = NAME_WIDTH;
        const displayName = name.length > nameWidth - 1 ? name.slice(0, nameWidth - 3) + '..' : name;
        const scope = itemScope(item);
        // In grouped mode the header already shows the parent
        const parent = groups ? undefined : parentOf(item);
        const time = showTime ? itemTime(item, sortMode) : undefined;

        return (
          // One line per item: the left part is clipped instead of wrapping. Usage is a
          // separate block on the right edge, so toggling it doesn't shift the left part.
          <Clickable key={`${item.id}-${index}`} onClick={() => onItemClick?.(index)} height={1}>
            <Box flexGrow={showUsage ? 0 : 1} flexShrink={1} overflow="hidden" width={showUsage ? usageColumn + (isSelected ? 1 : 0) : undefined}>
            <Box flexShrink={0}>
            <Text>{indent}</Text>
            <Text
              color={isSelected ? (active ? 'whiteBright' : 'blue') : active ? undefined : 'gray'}
              backgroundColor={isSelected && active ? 'blue' : undefined}
              bold={isSelected}
            >
              {isSelected ? '▶ ' : '  '}{displayName.padEnd(nameWidth)}
            </Text>
            {showTime && (
              <Text color={time === undefined ? 'gray' : 'magenta'}>
                {' '}{(time === undefined ? '—' : formatAge(time)).padStart(4)}
              </Text>
            )}
            {scope && <Text> </Text>}
            {scope && <ScopeBadge scope={scope} />}
            {showSkillTag && isSkill(item) &&<Text color="yellow">{SKILL_TAG}</Text>}
            {parent && <Text> </Text>}
            {parent && <PluginBadge name={parent.name} color={parent.color} />}
            </Box>
            </Box>
            {showUsage && (
              <Box flexShrink={0}>
                <UsageColumns item={item} />
              </Box>
            )}
          </Clickable>
        );
      })}

      {/* Scroll indicator */}
      {rows.length > visibleCount && (
        <Text color="gray">
          {' '}↑↓ {selectedIndex + 1}/{items.length}
        </Text>
      )}
    </Clickable>
  );
}
