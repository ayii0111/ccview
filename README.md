# ccview

> **Fork notice:** this is a modified fork of [onmyway133/ccview](https://github.com/onmyway133/ccview) by Khoa Pham, released under the MIT License (see [LICENSE](LICENSE)). It is not the official version.

A terminal UI for browsing every Claude Code tool on your machine — skills, agents, commands, hooks, plugins, marketplaces and rules — without opening a Claude session. On top of the original, this fork adds grouping by plugin, time sorting, usage statistics (which skills actually get used), a richer detail view, mouse support and Vim-style keys.

![ccview demo](images/demo.gif)

## Features

### Browse everything in one place

Pick a category on the left and its items appear on the right. Global tools (`~/.claude/`) and the current project's tools (`.claude/`) are shown together, tagged `[global]` / `[project]`, with the owning plugin shown as a badge.

![Main screen](images/main.png)

### Group by plugin — `s`

Items are grouped under the plugin they come from (plugins are grouped by marketplace, hooks by plugin or by the script `settings.json` runs). Standalone items go first.

![Grouped by plugin](images/group.png)

### Usage: which skills actually get used — `u`

For skills and commands, shows how many times each was invoked **by the model** (`-auto`) and **by you** typing `/name` (`-man`), plus how long ago it was last used.

- `0-auto` (red): the model has never picked this skill on its own — its description may need work, or it may not be needed.
- `n/a-auto`: the skill sets `disable-model-invocation: true`, so the model can't invoke it anyway.

![Usage columns](images/usage.png)

Usage is read from Claude Code's session transcripts (`~/.claude/projects/**/*.jsonl`). Claude Code deletes old transcripts (after 30 days by default), so ccview copies every invocation into its own record (`~/.config/ccview/usage.json`) and the history keeps growing beyond that limit.

### Sort by time — `t` / `T`

- `t`: last modified (falls back to creation time)
- `T`: creation time only

Press the same key again to return to the default order. An age column (`2d`, `1mo`…) appears next to each item.

![Sorted by modified time](images/sort.png)

Creation time is the earliest of: the git commit that first added the file, the file's creation time, the plugin install time, and the first time ccview saw it. Because reinstalling a plugin resets its install time, ccview remembers the earliest value it has seen (`~/.config/ccview/first-seen.json`). To use git history for plugins, list the folders that contain their source repos in `~/.config/ccview/config.json`:

```json
{ "sourceRoots": ["~/projects"] }
```

### Detail view — `Enter` / `→` / `l`

Shows the description, where the item belongs (scope, plugin), all frontmatter fields, the full path, the content, and its times. For skills, the whole skill folder is listed as a tree.

![Detail view](images/detail.png)
![Detail view: file tree](images/detail-files.png)

In the detail view:

- **Click the path** (or press `y`) to copy it.
- `c` opens it in VS Code — for a skill, the whole skill folder plus `SKILL.md`, so you can browse and edit everything.
- `o` reveals it in Finder.

### Hooks you can read

Hooks from `settings.json` and from plugins are listed together. Each is named by its event and matcher, grouped by where it comes from, and the detail view explains what triggers it and what it runs (`e` expands long commands).

![Hooks](images/hooks.png)

### Small things

- **Mouse:** click to select, click again to open; the scroll wheel moves the list or scrolls the detail view.
- **Remembers your view:** grouping, usage, sorting, scope and the selected category are restored next time (`~/.config/ccview/state.json`).
- **Search** (`/`) ranks results by where the match is — names starting with the query come first.
- **Readable in light and dark themes:** the focused panel has a bold blue border and a `●` marker.

## Install

This fork is not published to npm. Install it from source (requires [Bun](https://bun.sh)):

```bash
git clone https://github.com/ayii0111/ccview.git
cd ccview
bun install
bun run build
bun link                        # registers @ayii0111/ccview
bun link -g @ayii0111/ccview    # puts `ccview` on your PATH
```

The original version is available on npm as `@onmyway133/ccview`.

## Usage

```bash
# Run from inside a project — its .claude/ tools are picked up automatically
cd your-project
ccview

# Or point at a specific project
ccview --project /path/to/project
```

Global tools from `~/.claude/` are always shown. If the current directory (or `--project`) contains a `.claude/` folder or `CLAUDE.md`, project tools are shown alongside them.

## Key Bindings

### Main screen

| Key | Action |
|-----|--------|
| `h` `j` `k` `l` / arrow keys | Move. `l`/`→` goes from categories to items, then opens the detail view. Up/down wrap around. |
| `Tab` | Switch between the category and item panels |
| `Enter` | Open the detail view |
| `/` | Search (`Esc` cancels) |
| `g` | Scope: all → global → project |
| `s` | Group by plugin |
| `u` | Show usage (skills and commands) |
| `t` / `T` | Sort by modified / created time |
| Mouse | Click to select, click again to open; wheel to scroll |
| `q` / `Esc` / `Ctrl+C` | Quit |

### Detail view

| Key | Action |
|-----|--------|
| `Esc` / `h` / `←` / `q` | Close |
| `j` `k` / arrows / wheel | Scroll (`Space`/`d` and `u` page, `g`/`G` top and bottom) |
| `y` or click the path | Copy the path |
| `c` | Open in VS Code |
| `o` | Reveal in Finder |
| `e` | Expand a long hook command |

## What It Shows

| Category | Source |
|----------|--------|
| **Skills** | `~/.claude/skills/`, project `.claude/skills/`, plugin install paths |
| **Agents** | `~/.claude/agents/`, project `.claude/agents/`, plugin install paths |
| **Commands** | `~/.claude/commands/`, project `.claude/commands/`, plugin install paths |
| **Hooks** | `settings.json` / `settings.local.json` (global and project), plugin `hooks/hooks.json` |
| **Plugins** | `~/.claude/plugins/installed_plugins.json` |
| **Marketplaces** | `~/.claude/plugins/known_marketplaces.json` |
| **Rules** | `CLAUDE.md` files (global and project) |

## Files ccview writes

Everything lives in `~/.config/ccview/` (override with `CCVIEW_CONFIG_DIR`):

| File | Purpose |
|------|---------|
| `state.json` | Your last view settings |
| `usage.json` | Skill and command invocations collected from transcripts |
| `first-seen.json` | Earliest known creation time of each item |
| `config.json` | Your settings (`sourceRoots`) — written by you, not by ccview |

## Development

```bash
bun run dev      # run from source
bun test
bun run build
```

The screenshots are recorded with [VHS](https://github.com/charmbracelet/vhs) against a sample setup, not a real one:

```bash
bun scripts/demo/make-demo-home.ts .demo/home
bun run build
vhs scripts/demo/screens.tape
```

## License

MIT — see [LICENSE](LICENSE). Original work © Khoa Pham; modifications © ayii0111.
