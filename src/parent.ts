import { basename } from 'path';
import type { AnyItem, Hook } from './types.js';

export interface Parent {
  name: string;
  color: string;
  /** Group order bucket: 0 = normal, 1 = settings-file hooks (no times, listed last) */
  rank: number;
}

export function isHook(item: AnyItem): item is Hook {
  return 'event' in item && 'origin' in item;
}

/**
 * Parent space of an item:
 * - skills/agents/commands/plugin hooks → plugin
 * - plugins → marketplace
 * - settings-file hooks → "<settings file> · <source>" (e.g. "settings.json · Orca")
 */
export function parentOf(item: AnyItem): Parent | null {
  if (isHook(item) && item.origin === 'settings') {
    return { name: `${basename(item.filePath)} · ${item.sourceLabel}`, color: 'blueBright', rank: 1 };
  }
  if ('pluginSource' in item) {
    const name = (item as { pluginSource?: string }).pluginSource;
    return name ? { name, color: 'magenta', rank: 0 } : null;
  }
  if ('marketplace' in item && !('pluginCount' in item)) {
    const name = (item as { marketplace?: string }).marketplace;
    return name ? { name, color: 'green', rank: 0 } : null;
  }
  return null;
}

/** Compact age: 45m, 5h, 3d, 2mo, 1y */
export function formatAge(t: number, now = Date.now()): string {
  const min = Math.max(0, (now - t) / 60000);
  if (min < 60) return `${Math.floor(min)}m`;
  const h = min / 60;
  if (h < 24) return `${Math.floor(h)}h`;
  const d = h / 24;
  if (d < 30) return `${Math.floor(d)}d`;
  if (d < 365) return `${Math.floor(d / 30)}mo`;
  return `${Math.floor(d / 365)}y`;
}

export function formatDateTime(t: number): string {
  const d = new Date(t);
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
}
