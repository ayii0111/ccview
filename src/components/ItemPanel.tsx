import React from 'react';
import { Box, Text } from 'ink';
import type { AnyItem, CategoryKind, ItemGroup, SortMode, TimeInfo } from '../types.js';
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
}: Props) {
  const rows = buildRows(items, groups);
  const showTime = sortMode !== 'default';
  const hooksWithoutTime = showTime && category === 'hooks'
    && items.some(i => itemTime(i, sortMode) === undefined);
  const selectedRow = Math.max(0, rows.findIndex(r => r.type === 'item' && r.index === selectedIndex));

  // Keep selected row centered in the visible window.
  // visibleCount already accounts for all fixed rows (borders, title, spacer, scroll indicator).
  let scrollOffset = Math.max(
    0,
    Math.min(
      selectedRow - Math.floor(visibleCount / 2),
      Math.max(0, rows.length - visibleCount)
    )
  );
  // Show the group header when the first item of a group is at the top edge
  if (scrollOffset > 0 && scrollOffset === selectedRow && rows[scrollOffset - 1]?.type === 'header') {
    scrollOffset--;
  }
  const visible = rows.slice(scrollOffset, scrollOffset + visibleCount);
  const indent = groups ? '  ' : '';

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
        const displayName = name.length > 30 ? name.slice(0, 28) + '..' : name;
        const scope = itemScope(item);
        // In grouped mode the header already shows the parent
        const parent = groups ? undefined : parentOf(item);
        const time = showTime ? itemTime(item, sortMode) : undefined;

        return (
          <Clickable key={`${item.id}-${index}`} onClick={() => onItemClick?.(index)}>
            <Text>{indent}</Text>
            <Text
              color={isSelected ? (active ? 'whiteBright' : 'blue') : active ? undefined : 'gray'}
              backgroundColor={isSelected && active ? 'blue' : undefined}
              bold={isSelected}
            >
              {isSelected ? '▶ ' : '  '}{displayName.padEnd(31)}
            </Text>
            {showTime && (
              <Text color={time === undefined ? 'gray' : 'magenta'}>
                {' '}{(time === undefined ? '—' : formatAge(time)).padStart(4)}
              </Text>
            )}
            {scope && <Text> </Text>}
            {scope && <ScopeBadge scope={scope} />}
            {parent && <Text> </Text>}
            {parent && <PluginBadge name={parent.name} color={parent.color} />}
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
