import { readFileSync, writeFileSync, mkdirSync } from 'fs';
import { homedir } from 'os';
import { join } from 'path';
import type { ScopeFilter, SortMode } from './types.js';

/** View toggles remembered across runs (~/.config/ccview/state.json). */
export interface UiState {
  groupMode: boolean;
  usageMode: boolean;
  sortMode: SortMode;
  scopeFilter: ScopeFilter;
  categoryIndex: number;
}

const DEFAULTS: UiState = { groupMode: false, usageMode: false, sortMode: 'default', scopeFilter: 'all', categoryIndex: 0 };

const CONFIG_DIR = process.env.CCVIEW_CONFIG_DIR ?? join(homedir(), '.config', 'ccview');
const STATE_FILE = join(CONFIG_DIR, 'state.json');

export function loadUiState(): UiState {
  try {
    const raw = JSON.parse(readFileSync(STATE_FILE, 'utf-8')) as Partial<UiState>;
    return {
      groupMode: typeof raw.groupMode === 'boolean' ? raw.groupMode : DEFAULTS.groupMode,
      usageMode: typeof raw.usageMode === 'boolean' ? raw.usageMode : DEFAULTS.usageMode,
      sortMode: ['default', 'modified', 'created'].includes(raw.sortMode as string) ? raw.sortMode! : DEFAULTS.sortMode,
      scopeFilter: ['all', 'global', 'project'].includes(raw.scopeFilter as string) ? raw.scopeFilter! : DEFAULTS.scopeFilter,
      categoryIndex: Number.isInteger(raw.categoryIndex) ? raw.categoryIndex! : DEFAULTS.categoryIndex,
    };
  } catch {
    return { ...DEFAULTS };
  }
}

export function saveUiState(state: UiState): void {
  try {
    mkdirSync(CONFIG_DIR, { recursive: true });
    writeFileSync(STATE_FILE, JSON.stringify(state, null, 2) + '\n');
  } catch {
    // best effort
  }
}
