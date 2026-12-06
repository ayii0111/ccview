import React from 'react';
import { Box, Text } from 'ink';
import type { AnyItem, Category, CategoryKind, ItemGroup, ScopeFilter, SortMode } from '../types.js';
import { CategoryPanel } from './CategoryPanel.js';
import { ItemPanel } from './ItemPanel.js';
import { StatusBar } from './StatusBar.js';
import { useTerminalSize } from '../hooks/useTerminalSize.js';

interface Props {
  categories: Category[];
  selectedCategoryIndex: number;
  items: AnyItem[];
  groups: ItemGroup[] | null;
  groupMode: boolean;
  usageMode: boolean;
  sortMode: SortMode;
  selectedItemIndex: number;
  activePanel: 'categories' | 'items';
  category: CategoryKind;
  searchActive: boolean;
  searchQuery: string;
  scopeFilter: ScopeFilter;
  projectRoot?: string;
  onSearchChange: (v: string) => void;
  onSearchSubmit: () => void;
  onSearchCancel: () => void;
  onCategoryClick?: (index: number) => void;
  onItemClick?: (index: number) => void;
  onPanelClick?: (panel: 'categories' | 'items') => void;
  itemScrollRef?: React.MutableRefObject<((delta: number) => void) | null>;
}

export function Layout({
  categories,
  selectedCategoryIndex,
  items,
  groups,
  groupMode,
  usageMode,
  sortMode,
  selectedItemIndex,
  activePanel,
  category,
  searchActive,
  searchQuery,
  scopeFilter,
  projectRoot,
  onSearchChange,
  onSearchSubmit,
  onSearchCancel,
  onCategoryClick,
  onItemClick,
  onPanelClick,
  itemScrollRef,
}: Props) {
  const { cols, rows } = useTerminalSize();

  // Layout heights: header(1) + panels + statusbar(1), kept 1 row below terminal height.
  // If output height >= rows, Ink switches to a clear-terminal render path that bypasses
  // log-update's diff state; switching back to the (shorter) modal then mis-erases lines
  // and re-opening the same modal is skipped as "unchanged output".
  const panelHeight = Math.max(12, rows - 3);
  // Rows consumed by fixed panel chrome:
  //   borders(2) + title(1) + spacer-or-search(1) + scroll-indicator(1) = 5
  const visibleCount = Math.max(4, panelHeight - 5);

  const scopeLabel = scopeFilter === 'all' ? 'all' : scopeFilter;
  const projectName = projectRoot ? projectRoot.split(/[\\/]/).filter(Boolean).pop() : null;

  return (
    <Box flexDirection="column" width={cols}>
      {/* Header */}
      <Box paddingX={1}>
        <Text bold color="cyan">ccview </Text>
        <Text color="gray">Claude Code Browser  </Text>
        {projectName && <Text color="gray">· {projectName}  </Text>}
        <Text color={scopeFilter === 'all' ? 'gray' : 'yellow'}>scope: {scopeLabel}  </Text>
        {groupMode && <Text color="green">group: space  </Text>}
        {usageMode && <Text color="cyan">usage  </Text>}
        {sortMode !== 'default' && <Text color="magenta">sort: {sortMode} time</Text>}
      </Box>

      {/* Main panels */}
      <Box flexDirection="row" height={panelHeight}>
        <CategoryPanel
          categories={categories}
          selectedIndex={selectedCategoryIndex}
          active={activePanel === 'categories'}
          height={panelHeight}
          onCategoryClick={onCategoryClick}
          onPanelClick={() => onPanelClick?.('categories')}
        />
        <ItemPanel
          onItemClick={onItemClick}
          usageMode={usageMode}
          onPanelClick={() => onPanelClick?.('items')}
          items={items}
          groups={groups}
          sortMode={sortMode}
          selectedIndex={selectedItemIndex}
          active={activePanel === 'items'}
          category={category}
          searchActive={searchActive}
          searchQuery={searchQuery}
          onSearchChange={onSearchChange}
          onSearchSubmit={onSearchSubmit}
          onSearchCancel={onSearchCancel}
          visibleCount={visibleCount}
          height={panelHeight}
          scrollRef={itemScrollRef}
        />
      </Box>

      {/* Status bar */}
      <StatusBar searchActive={searchActive} scopeFilter={scopeFilter} />
    </Box>
  );
}
