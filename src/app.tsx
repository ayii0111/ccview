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
} from './types.js';
import { Layout } from './components/Layout.js';
import { DetailModal } from './components/DetailModal.js';
import { useMouseScroll } from './hooks/useMouseScroll.js';

const CATEGORY_ORDER: CategoryKind[] = [
  'skills', 'agents', 'commands', 'hooks', 'plugins', 'marketplaces', 'rules',
];

function getItemsForCategory(data: AppData, kind: CategoryKind): AnyItem[] {
  switch (kind) {
    case 'skills': return data.skills as AnyItem[];
    case 'agents': return data.agents as AnyItem[];
    case 'commands': return data.commands as AnyItem[];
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

const GROUPABLE: CategoryKind[] = ['skills', 'agents', 'commands', 'plugins'];

// Parent space: plugin for skills/agents/commands, marketplace for plugins.
function parentOf(item: AnyItem): string | null {
  if ('pluginSource' in item) return (item as { pluginSource?: string }).pluginSource ?? null;
  if ('marketplace' in item && !('pluginCount' in item)) return (item as { marketplace: string }).marketplace || null;
  return null;
}

// Item order is kept within a group (already rank-sorted when searching).
// With a search rank: groups ordered by their best-ranked item; ties fall back to the default.
// Default: standalone (no parent) first, then alphabetically.
function groupByParent(items: AnyItem[], rank: Map<AnyItem, number> | null): ItemGroup[] {
  const map = new Map<string | null, AnyItem[]>();
  for (const item of items) {
    const key = parentOf(item);
    if (!map.has(key)) map.set(key, []);
    map.get(key)!.push(item);
  }
  const best = (g: AnyItem[]) => (rank ? Math.min(...g.map(i => rank.get(i) ?? Infinity)) : 0);
  return [...map.entries()]
    .sort(([a, ga], [b, gb]) =>
      best(ga) - best(gb) || (a === null ? -1 : b === null ? 1 : a.localeCompare(b)))
    .map(([name, items]) => ({ name, items }));
}

interface Props {
  data: AppData;
}

export default function App({ data }: Props) {
  const [activePanel, setActivePanel] = useState<ActivePanel>('categories');
  const [selectedCategoryIndex, setSelectedCategoryIndex] = useState(0);
  const [selectedItemIndex, setSelectedItemIndex] = useState(0);
  const [searchActive, setSearchActive] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [scopeFilter, setScopeFilter] = useState<ScopeFilter>('all');
  const [modalItem, setModalItem] = useState<AnyItem | null>(null);
  const modalScrollRef = useRef<((delta: number) => void) | null>(null);

  const selectedCategory = CATEGORY_ORDER[selectedCategoryIndex];

  const allItems = useMemo(
    () => getItemsForCategory(data, selectedCategory),
    [data, selectedCategory]
  );

  const [groupMode, setGroupMode] = useState(false);
  const grouped = groupMode && GROUPABLE.includes(selectedCategory);

  const { filteredItems, groups } = useMemo(() => {
    const { items, rank } = filterByQuery(filterByScope(allItems, scopeFilter), searchQuery);
    if (!grouped) return { filteredItems: items, groups: null };
    const groups = groupByParent(items, rank);
    // Selection indexes follow the grouped display order
    return { filteredItems: groups.flatMap(g => g.items), groups };
  }, [allItems, scopeFilter, searchQuery, grouped]);

  // Reset item selection when category, filter or grouping changes
  useEffect(() => {
    setSelectedItemIndex(0);
  }, [selectedCategory, scopeFilter, searchQuery, grouped]);

  const categories: Category[] = CATEGORY_ORDER.map(kind => ({
    kind,
    label: kind,
    count: filterByScope(getItemsForCategory(data, kind), scopeFilter).length,
  }));

  const selectedItem: AnyItem | null = filteredItems[selectedItemIndex] ?? null;

  // Mouse/trackpad scroll — always scrolls the items panel
  useMouseScroll((direction) => {
    const delta = direction === 'down' ? 1 : -1;
    if (modalItem) {
      modalScrollRef.current?.(delta);
      return;
    }
    setSelectedItemIndex(i =>
      Math.max(0, Math.min(i + delta, filteredItems.length - 1))
    );
  });

  useInput((input, key) => {
    // Modal open: only handle close / Finder
    if (modalItem) {
      if (key.escape || input === 'q') setModalItem(null);
      return;
    }

    // Search active: Escape cancels
    if (key.escape && searchActive) {
      setSearchActive(false);
      setSearchQuery('');
      return;
    }
    if (searchActive) return;

    if (input === 'q' || (key.ctrl && input === 'c')) {
      process.exit(0);
    }

    // Tab toggles; arrows move without wrapping around
    if (key.tab) {
      setActivePanel(p => p === 'categories' ? 'items' : 'categories');
      return;
    }

    if (key.rightArrow) {
      setActivePanel('items');
      return;
    }

    if (key.leftArrow) {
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
    />
  );
}
