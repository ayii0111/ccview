// Debug helper: prints loaded items with their modified/created times.
// Usage: CCVIEW_CONFIG_DIR=/tmp/x bun run scripts/dump-times.ts [category]
import { loadAll } from '../src/data/loader.js';

const data = await loadAll(process.cwd());
const only = process.argv[2];
const fmt = (t?: number) => (t ? new Date(t).toISOString().slice(0, 16).replace('T', ' ') : '-'.padEnd(16));

for (const [cat, items] of Object.entries(data)) {
  if (!Array.isArray(items) || (only && cat !== only)) continue;
  console.log(`== ${cat} (${items.length})`);
  for (const it of items as any[]) {
    const name = it.name ?? it.id;
    const parent = it.pluginSource ?? it.marketplace ?? (it.origin === 'settings' ? `settings · ${it.sourceLabel}` : '');
    console.log(`  ${fmt(it.modifiedAt)}  ${fmt(it.createdAt)} ${(it.createdSource ?? '').padEnd(7)} ${String(name).padEnd(34)} ${parent}`);
  }
}
