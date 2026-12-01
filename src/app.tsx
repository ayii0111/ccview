import React, { useState, useMemo, useEffect, useRef } from 'react';
import { useInput } from 'ink';
import type {
  AppData,
  AnyItem,
  Category,
  CategoryKind,
  ScopeFilter,
  ActivePanel,
  ItemGroup,
  SortMode,
  TimeInfo,
} from './types.js';
import { parentOf } from './parent.js';
import { Layout } from './components/Layout.js';
import { DetailModal } from './components/DetailModal.js';
import { useMouseScroll } from './hooks/useMouseScroll.js';
import { loadUiState, saveUiState } from './ui-state.js';

const CATEGORY_ORDER: CategoryKind[] = [
  'skills', 'agents', 'commands', 'hooks', 'plugins', 'marketplaces', 'rules',
];

function getItemsForCategory(data: AppData, kind: CategoryKind): AnyItem[] {
  switch (kind) {
    case 'skills': return data.skills as AnyItem[];
    case 'agents': return data.agents as AnyItem[];
    // Skills the model can't invoke are user-only slash commands: list them here too
    case 'commands': return [...data.commands, ...data.skills.filter(s => s.usage?.autoDisabled)] as AnyItem[];
    case 'hooks': return data.hooks as AnyItem[];
    case 'plugins': return data.plugins as AnyItem[];
    case 'marketplaces': return data.marketplaces as AnyItem[];
    case 'rules': return data.rules as AnyItem[];
  }
}

function filterByScope(items: AnyItem[], scope: ScopeFilter): AnyItem[] {
  if (scope === 'all') return items;
  return items.filter(item => 'scope' in item && (item as { scope: string }).scope === scope);
}

// Match rank: position of the query in the name (earlier = better);
// description-only matches rank after every name match. -1 = no match.
const DESC_RANK_BASE = 10_000;

function matchRank(item: AnyItem, q: string): number {
  const name = 'name' in item ? (item as { name: string }).name : item.id;
  const nameIdx = name.toLowerCase().indexOf(q);
  if (nameIdx !== -1) return nameIdx;
  const desc = typeof (item as { description?: string }).description === 'string'
    ? (item as { description: string }).description
    : '';
  const descIdx = desc.toLowerCase().indexOf(q);
  return descIdx === -1 ? -1 : DESC_RANK_BASE + descIdx;
}

/** Filters by query and sorts by match rank (stable). Returns ranks for grouping. */
function filterByQuery(items: AnyItem[], query: string): { items: AnyItem[]; rank: Map<AnyItem, number> | null } {
  if (!query) return { items, rank: null };
  const q = query.toLowerCase();
  const rank = new Map<AnyItem, number>();
  for (const item of items) {
    const r = matchRank(item, q);
    if (r !== -1) rank.set(item, r);
  }
  const matched = items.filter(item => rank.has(item));
  matched.sort((a, b) => rank.get(a)! - rank.get(b)!);
  return { items: matched, rank };
}

const GROUPABLE: CategoryKind[] = ['skills', 'agents', 'commands', 'hooks', 'plugins'];

/** Time used by a sort mode: modified falls back to created; created only uses created. */
function timeOf(item: AnyItem, mode: SortMode): number | undefined {
  const t = item as TimeInfo;
  if (mode === 'modified') return t.modifiedAt ?? t.createdAt;
  if (mode === 'created') return t.createdAt;
  return undefined;
}

/**
 * Sorts by search rank (if searching), then by time (newest first, items without a
 * time last). Stable, so ties keep the loader order.
 */
function sortItems(items: AnyItem[], rank: Map<AnyItem, number> | null, mode: SortMode): AnyItem[] {
  if (mode === 'default') return items; // already rank-sorted by filterByQuery
  return [...items].sort((a, b) => {
    const byRank = rank ? rank.get(a)! - rank.get(b)! : 0;
    if (byRank) return byRank;
    const ta = timeOf(a, mode), tb = timeOf(b, mode);
    if (ta === undefined || tb === undefined) return ta === undefined ? (tb === undefined ? 0 : 1) : -1;
    return tb - ta;
  });
}

// Groups keep their items' (already sorted) order. Group order:
// settings-file hooks last → best search rank → newest item (time sort) →
// standalone first → alphabetical.
function groupByParent(items: AnyItem[], rank: Map<AnyItem, number> | null, mode: SortMode): ItemGroup[] {
  const map = new Map<string | null, { color?: string; bucket: number; items: AnyItem[] }>();
  for (const item of items) {
    const parent = parentOf(item);
    const key = parent?.name ?? null;
    if (!map.has(key)) map.set(key, { color: parent?.color, bucket: parent?.rank ?? 0, items: [] });
    map.get(key)!.items.push(item);
  }
  const bestRank = (g: AnyItem[]) => (rank ? Math.min(...g.map(i => rank.get(i) ?? Infinity)) : 0);
  const newest = (g: AnyItem[]) => Math.max(...g.map(i => timeOf(i, mode) ?? -Infinity));
  return [...map.entries()]
    .sort(([a, ga], [b, gb]) =>
      ga.bucket - gb.bucket
      || bestRank(ga.items) - bestRank(gb.items)
      || (mode !== 'default' ? (newest(gb.items) - newest(ga.items)) || 0 : 0)
      || (a === null ? -1 : b === null ? 1 : a.localeCompare(b)))
    .map(([name, g]) => ({ name, color: g.color, items: g.items }));
}

interface Props {
  data: AppData;
}

export default function App({ data }: Props) {
  const [initial] = useState(loadUiState);
  const [activePanel, setActivePanel] = useState<ActivePanel>('categories');
  const [selectedCategoryIndex, setSelectedCategoryIndex] = useState(
    initial.categoryIndex >= 0 && initial.categoryIndex < CATEGORY_ORDER.length ? initial.categoryIndex : 0
  );
  const [selectedItemIndex, setSelectedItemIndex] = useState(0);
  const [searchActive, setSearchActive] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [scopeFilter, setScopeFilter] = useState<ScopeFilter>(initial.scopeFilter);
  const [modalItem, setModalItem] = useState<AnyItem | null>(null);
  const modalScrollRef = useRef<((delta: number) => void) | null>(null);
  const itemScrollRef = useRef<((delta: number) => void) | null>(null);

  const selectedCategory = CATEGORY_ORDER[selectedCategoryIndex];

  const allItems = useMemo(
    () => getItemsForCategory(data, selectedCategory),
    [data, selectedCategory]
  );

  const [groupMode, setGroupMode] = useState(initial.groupMode);
  const [usageMode, setUsageMode] = useState(initial.usageMode);
  const [sortMode, setSortMode] = useState<SortMode>(initial.sortMode);

  // Remember view toggles for the next run
  useEffect(() => {
    saveUiState({ groupMode, usageMode, sortMode, scopeFilter, categoryIndex: selectedCategoryIndex });
  }, [groupMode, usageMode, sortMode, scopeFilter, selectedCategoryIndex]);
  const grouped = groupMode && GROUPABLE.includes(selectedCategory);

  const { filteredItems, groups } = useMemo(() => {
    const { items: matched, rank } = filterByQuery(filterByScope(allItems, scopeFilter), searchQuery);
    const items = sortItems(matched, rank, sortMode);
    if (!grouped) return { filteredItems: items, groups: null };
    const groups = groupByParent(items, rank, sortMode);
    // Selection indexes follow the grouped display order
    return { filteredItems: groups.flatMap(g => g.items), groups };
  }, [allItems, scopeFilter, searchQuery, grouped, sortMode]);

  // Reset item selection when category, filter, grouping or sorting changes
  useEffect(() => {
    setSelectedItemIndex(0);
  }, [selectedCategory, scopeFilter, searchQuery, grouped, sortMode]);

  const categories: Category[] = CATEGORY_ORDER.map(kind => ({
    kind,
    label: kind,
    count: filterByScope(getItemsForCategory(data, kind), scopeFilter).length,
  }));

  const selectedItem: AnyItem | null = filteredItems[selectedItemIndex] ?? null;

  // Mouse/trackpad scroll — scrolls the items list (not the selection)
  useMouseScroll((direction) => {
    const delta = direction === 'down' ? 1 : -1;
    if (modalItem) modalScrollRef.current?.(delta);
    else itemScrollRef.current?.(delta);
  });

  useInput((input, key) => {
    // Modal open: only handle close / Finder
    if (modalItem) {
      if (key.escape || input === 'q' || key.leftArrow || input === 'h') setModalItem(null);
      return;
    }

    // Search active: Escape cancels
    if (key.escape && searchActive) {
      setSearchActive(false);
      setSearchQuery('');
      return;
    }
    if (searchActive) return;

    if (input === 'q' || key.escape || (key.ctrl && input === 'c')) {
      process.exit(0);
    }

    // Tab toggles; arrows move without wrapping around
    if (key.tab) {
      setActivePanel(p => p === 'categories' ? 'items' : 'categories');
      return;
    }

    // Right: categories → items → open detail
    if (key.rightArrow || input === 'l') {
      if (activePanel === 'items' && selectedItem) setModalItem(selectedItem);
      else setActivePanel('items');
      return;
    }

    if (key.leftArrow || input === 'h') {
      setActivePanel('categories');
      return;
    }

    if (input === 'g') {
      setScopeFilter(s => s === 'all' ? 'global' : s === 'global' ? 'project' : 'all');
      return;
    }

    if (input === 's') {
      setGroupMode(m => !m);
      return;
    }

    if (input === 'u') {
      setUsageMode(m => !m);
      return;
    }

    // t: modified time (falls back to created), T: created time; same key again = default
    if (input === 't' || input === 'T') {
      const mode: SortMode = input === 't' ? 'modified' : 'created';
      setSortMode(m => (m === mode ? 'default' : mode));
      return;
    }

    if (input === '/') {
      setSearchActive(true);
      setActivePanel('items');
      return;
    }

    // Up/down wrap around at both ends (mouse wheel still stops at the ends)
    const wrap = (i: number, n: number) => (n === 0 ? 0 : (i + n) % n);

    if (activePanel === 'categories') {
      if (input === 'j' || key.downArrow) {
        setSelectedCategoryIndex(i => wrap(i + 1, CATEGORY_ORDER.length));
      } else if (input === 'k' || key.upArrow) {
        setSelectedCategoryIndex(i => wrap(i - 1, CATEGORY_ORDER.length));
      } else if (key.return) {
        setActivePanel('items');
      }
    } else {
      if (input === 'j' || key.downArrow) {
        setSelectedItemIndex(i => wrap(i + 1, filteredItems.length));
      } else if (input === 'k' || key.upArrow) {
        setSelectedItemIndex(i => wrap(i - 1, filteredItems.length));
      } else if (key.return && selectedItem) {
        setModalItem(selectedItem);
      }
    }
  });

  if (modalItem) {
    return (
      <DetailModal
        item={modalItem}
        onClose={() => setModalItem(null)}
        scrollRef={modalScrollRef}
      />
    );
  }

  return (
    <Layout
      categories={categories}
      selectedCategoryIndex={selectedCategoryIndex}
      items={filteredItems}
      groups={groups}
      groupMode={groupMode}
      usageMode={usageMode}
      sortMode={sortMode}
      selectedItemIndex={selectedItemIndex}
      activePanel={activePanel}
      category={selectedCategory}
      searchActive={searchActive}
      searchQuery={searchQuery}
      scopeFilter={scopeFilter}
      projectRoot={data.projectRoot}
      onSearchChange={setSearchQuery}
      onSearchSubmit={() => setSearchActive(false)}
      onSearchCancel={() => { setSearchActive(false); setSearchQuery(''); }}
      // Click focuses; clicking the already-focused row enters it (like →)
      onCategoryClick={(i) => {
        if (activePanel === 'categories' && i === selectedCategoryIndex) setActivePanel('items');
        else { setSelectedCategoryIndex(i); setActivePanel('categories'); }
      }}
      onItemClick={(i) => {
        if (activePanel === 'items' && i === selectedItemIndex) setModalItem(filteredItems[i] ?? null);
        else { setSelectedItemIndex(i); setActivePanel('items'); }
      }}
      onPanelClick={setActivePanel}
      itemScrollRef={itemScrollRef}
    />
  );
}
