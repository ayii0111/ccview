import React from 'react';
import { Box, Text } from 'ink';
import type { Category, ScopeFilter } from '../types.js';
import { Clickable } from '../clickable.js';

interface Props {
  categories: Category[];
  selectedIndex: number;
  active: boolean;
  height: number;
  scopeFilter?: ScopeFilter;
  onCategoryClick?: (index: number) => void;
  onPanelClick?: () => void;
}

const LABELS: Record<string, string> = {
  skills: 'Skills',
  agents: 'Agents',
  commands: 'Commands',
  hooks: 'Hooks',
  plugins: 'Plugins',
  marketplaces: 'Marketplaces',
  rules: 'Rules',
};

export function CategoryPanel({ categories, selectedIndex, active, height, onCategoryClick, onPanelClick }: Props) {
  return (
    <Clickable
      layer={0}
      onClick={() => onPanelClick?.()}
      flexDirection="column"
      width={22}
      flexShrink={0}
      height={height}
      borderStyle={active ? 'bold' : 'single'}
      borderColor={active ? 'blue' : 'gray'}
      borderDimColor={!active}
      paddingX={1}
      overflow="hidden"
    >
      <Text bold={active} color={active ? 'blue' : 'gray'}> {active ? '● ' : ''}CATEGORIES</Text>
      <Text> </Text>
      {categories.map((cat, i) => {
        const isSelected = i === selectedIndex;
        const label = LABELS[cat.kind] ?? cat.kind;
        const count = String(cat.count).padStart(3);
        return (
          <Clickable key={cat.kind} onClick={() => onCategoryClick?.(i)}>
            <Text
              color={isSelected ? (active ? 'whiteBright' : 'blue') : active ? undefined : 'gray'}
              backgroundColor={isSelected && active ? 'blue' : undefined}
              bold={isSelected}
            >
              {isSelected ? '▶ ' : '  '}{label.padEnd(12)}{count}
            </Text>
          </Clickable>
        );
      })}
    </Clickable>
  );
}
