import React from 'react';
import { Text } from 'ink';

export function PluginBadge({ name, color = 'magenta' }: { name: string; color?: string }) {
  const short = name.length > 24 ? name.slice(0, 22) + '..' : name;
  return <Text color={color}>[{short}]</Text>;
}
