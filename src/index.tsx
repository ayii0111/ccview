#!/usr/bin/env bun
import React from 'react';
import { realpathSync } from 'fs';
import { resolve } from 'path';
import { homedir } from 'os';
import { render } from 'ink';
import App from './app.js';
import { loadAll } from './data/loader.js';
import { createFilteredStdin } from './mouse-stdin.js';
import { installFlickerFreeStdout } from './flicker-free-stdout.js';

const args = process.argv.slice(2);
const projectIdx = args.indexOf('--project');
const rawProjectRoot = projectIdx !== -1 ? args[projectIdx + 1] : process.cwd();

// The home directory is not a project: ~/.claude is the user (global) scope, so
// treating ~ as a project root would load every ~/.claude item a second time.
function resolveProjectRoot(dir: string | undefined): string | undefined {
  if (!dir) return undefined;
  const real = (p: string) => { try { return realpathSync(resolve(p)); } catch { return resolve(p); } };
  return real(dir) === real(homedir()) ? undefined : dir;
}
const projectRoot = resolveProjectRoot(rawProjectRoot);

const data = await loadAll(projectRoot);

// Run in the alternate screen so the frame always starts at row 1 — mouse clicks
// (screen coordinates) can then be mapped to rendered elements.
if (process.stdout.isTTY) {
  process.stdout.write('\x1b[?1049h\x1b[H');
  process.on('exit', () => process.stdout.write('\x1b[?1049l'));
}
installFlickerFreeStdout();
render(<App data={data} />, { stdin: createFilteredStdin() });
