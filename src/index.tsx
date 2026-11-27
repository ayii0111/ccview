#!/usr/bin/env bun
import React from 'react';
import { render } from 'ink';
import App from './app.js';
import { loadAll } from './data/loader.js';
import { createFilteredStdin } from './mouse-stdin.js';
import { installFlickerFreeStdout } from './flicker-free-stdout.js';

const args = process.argv.slice(2);
const projectIdx = args.indexOf('--project');
const projectRoot = projectIdx !== -1 ? args[projectIdx + 1] : process.cwd();

const data = await loadAll(projectRoot);

// Run in the alternate screen so the frame always starts at row 1 — mouse clicks
// (screen coordinates) can then be mapped to rendered elements.
if (process.stdout.isTTY) {
  process.stdout.write('\x1b[?1049h\x1b[H');
  process.on('exit', () => process.stdout.write('\x1b[?1049l'));
}
installFlickerFreeStdout();
render(<App data={data} />, { stdin: createFilteredStdin() });
