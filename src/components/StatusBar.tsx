import React from 'react';
import { Box, Text } from 'ink';
import type { ScopeFilter } from '../types.js';

interface Props {
  searchActive: boolean;
  scopeFilter: ScopeFilter;
  modalOpen?: boolean;
}

function Key({ k, label }: { k: string; label: string }) {
  return (
    <Box flexShrink={0}>
      <Text color="gray" wrap="truncate">
        <Text color="blue" bold>{k}</Text>:{label}
      </Text>
    </Box>
  );
}

export function StatusBar({ searchActive, modalOpen }: Props) {
  if (modalOpen) {
    return (
      <Box paddingX={1} gap={3}>
        <Key k="Esc" label="close" />
        <Key k="o" label="show in Finder" />
      </Box>
    );
  }

  if (searchActive) {
    return (
      <Box paddingX={1} gap={3}>
        <Text color="gray">Type to filter</Text>
        <Key k="Esc" label="cancel" />
        <Key k="↵" label="confirm" />
      </Box>
    );
  }

  return (
    <Box paddingX={1} gap={2} height={1} overflow="hidden">
      <Key k="Tab" label="panel" />
      <Key k="hjkl" label="move" />
      <Key k="/" label="search" />
      <Key k="g" label="scope" />
      <Key k="s" label="group" />
      <Key k="u" label="usage" />
      <Key k="t/T" label="time sort" />
      <Key k="↵/→/l" label="detail" />
      <Key k="q/Esc" label="quit" />
    </Box>
  );
}
