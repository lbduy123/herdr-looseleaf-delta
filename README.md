# Looseleaf Delta for Herdr

[Looseleaf for Herdr](https://github.com/iampedii/looseleaf) by [Pedram Marandi](https://github.com/iampedii), with a side panel you can drive from the keyboard and full-size diffs in [delta](https://github.com/dandavison/delta). The paper look is all theirs; this repo keeps their commit history and changes how Files and Changes work.

![A file in nvim above its diff in a delta pane, the cmd-enter menu open under the file picked in the Changes tree, and three agents in the sidebar](preview.png)

`cmd-enter` on a file asks where to open it. Here `notebook.ts` is in nvim, in a tab of its own (`T`), with its diff split below (`D`). The sidebar lists the agents: one needs you, one is done, one is working.

## What this adds to Looseleaf

- **Keyboard panels.** `cmd-e` opens Files and `ctrl-shift-g` opens Changes, with the keyboard in it; the same key closes it. `cmd-r` hides the side panel, whichever it shows, and brings it back. Arrows or `hjkl` move, enter opens the file full size, `cmd-enter` opens a menu under it (`F` full screen, `R` split right, `D` split down, `T` new tab), esc goes back.
- **Blue outline** on the side panel that has the keyboard, like the focused terminal's.
- **Changes as a folder tree**, with line counts summed per folder.
- **Diffs in a delta pane** instead of the small preview: every change in one scroll, side by side, GitHub Light colours, opened zoomed at the file you picked. `n` / `N` go to the next / previous file, `q` closes.
- **The panel follows the diff**: it marks the file you have scrolled to.

| | |
|---|---|
| ![The Changes panel with a blue outline and a folder tree](screenshots/changes-keyboard.png) `ctrl-shift-g`: Changes has the keyboard, so it wears the blue outline. Files sit in folders with summed counts | ![The Files panel with a blue outline and a selected file](screenshots/files-keyboard.png) `cmd-e`: Files, walked with the arrows |

![Three files, each in its own nvim, side by side and stacked, with the side panel hidden](screenshots/splits.png)

A split always starts another nvim: `store.ts` opened with `R`, then `theme.ts` with `D`. `cmd-r` has hidden the side panel.

![Every change in a delta pane, with the file on screen marked in the Changes tree](screenshots/diff-panel.png)

Enter opens the diff full size at the picked file, and the panel marks the file you scroll to.

![A side-by-side diff filling the window](screenshots/diff-full.png)

The diff pane with both side columns hidden (`cmd-b` for the sidebar, `cmd-r` for the panel): one scroll through every changed file.

For screenshots of the rest (picker, menus, toasts), see the [original](https://github.com/iampedii/looseleaf#screenshots).

## Install

You need `git` and [delta](https://github.com/dandavison/delta) (`brew install git-delta`). Then ask your agent in Herdr:

> Read ~/.config/herdr-app/AGENTS.md, then add the layout at github.com/lbduy123/herdr-looseleaf-delta

or do it by hand:

1. Copy `layouts/*` to `~/.config/herdr-app/layouts/`, `themes/*` to `~/.config/herdr-app/themes/`, and every folder in `mods/` to `~/.config/herdr-app/mods/`.
2. Merge `keys.json` into `~/.config/herdr-app/keys.json`. Its keys apply only while this layout is shown.
3. Switch with `cmd-shift-l`, or run `herdr-app do layout.switch --name looseleaf-delta`.

**Already using the original Looseleaf?** Most mods have the same names. Don't overwrite: have your agent rename these, or replace the originals on purpose (the original layout then gets the new panels too).

Optional: with Neovim (`nvim`) installed, Files opens files in it, zoomed. Without it, files open read-only in the panel.

Built and checked on Herdr 0.1.21, macOS, in a fresh Herdr home. Light theme only.

**What the mods do on your machine:** `looseleaf-spaces`, `-changes`, `-files` and `-menu` run `git` in your space folders (read-only, plus commit from the Changes panel); `looseleaf-changes` runs `diff.sh` in a terminal (`git`, `delta`, `less`, standard shell tools) and writes small request files under `~/.config/herdr-app/data/looseleaf-changes/`; `looseleaf-files` runs `nvim` in a terminal, with its socket under `data/looseleaf-files/`; `looseleaf-spaces` and `looseleaf-picker` call `hc machine ls`. Nothing reaches the network.

## What's in here

```
layouts/looseleaf-delta.json   the layout tree     layouts/looseleaf-delta.svg   its picture in the layout switcher
themes/looseleaf.json         paper colours, GitHub Light ANSI
mods/looseleaf-*              15 mods (below)
keys.json                     the keys it wants
RECIPE.md                     the brief to rebuild it from scratch
tools/                        the original's scripts that draw the art with Looseleaf's ink engine
screenshots/                  the pictures above
sample/make.sh                the original's sample projects (the pictures add a few files to one)
```

| Mod | Draws |
|---|---|
| `looseleaf-chrome` | The brand strip and the sidebar foot; also holds the shared art (`ink/`), icons and fonts |
| `looseleaf-spaces` | Spaces with avatars, agent icons, worktrees, git ahead/behind, hover tooltips |
| `looseleaf-agents` | Agents grouped by status, with a sort menu |
| `looseleaf-tabs` | Tabs, the + button, Files and Changes |
| `looseleaf-pane` | Each terminal's header |
| `looseleaf-edge` | One torn edge of a page; eight copies frame the terminals and the side panel |
| `looseleaf-changes`, `looseleaf-files` | The side panel |
| `looseleaf-changes-toggle`, `looseleaf-files-toggle` | Nothing: they let a key open a panel and focus it |
| `looseleaf-picker` | "Go to…" |
| `looseleaf-menu`, `looseleaf-new-menu` | Right-click menus and the + menu |
| `looseleaf-toast` | Notifications |
| `looseleaf-workspace-status` | The status bar |

## Looseleaf components used

| Looseleaf component | Where it shows up in Herdr |
|---|---|
| [Paper](https://kevintngo.github.io/looseleaf/#/components/paper) | The terminal page and side panel (paper stock, deckled edge, soft shadow), the sidebar (parchment stock), every menu, the picker and tooltips |
| [Sidebar](https://kevintngo.github.io/looseleaf/#/components/sidebar) | Group labels, ruled menu rows, worktrees hanging on a pencil rule, blue-ink counts |
| [Button](https://kevintngo.github.io/looseleaf/#/components/button) | Outline buttons (Files, Changes, Commit), outline icon buttons (search, sidebar toggle, new space), ghost buttons (status bar, Settings, Add machine) |
| [Tabs](https://kevintngo.github.io/looseleaf/#/components/tabs) | Terminal tabs as outline slips; the open tab takes the highlighter wash and a pen drop line |
| [Button Group](https://kevintngo.github.io/looseleaf/#/components/button-group) | Files and Changes, side by side in the top bar |
| [Avatar](https://kevintngo.github.io/looseleaf/#/components/avatar) | A marker-filled disc with an ink ring for each space, and a status dot (busy when an agent needs you, online when one finished) |
| [Badge](https://kevintngo.github.io/looseleaf/#/components/badge) | "N files" (outline) and "Needs you" (destructive) |
| [Alert](https://kevintngo.github.io/looseleaf/#/components/alert) | Toasts, one drawn slip per tone: default, info, success, warning, destructive |
| [Dropdown Menu](https://kevintngo.github.io/looseleaf/#/components/dropdown-menu) / [Context Menu](https://kevintngo.github.io/looseleaf/#/components/context-menu) | The + menu and the right-click menus for tabs, spaces and terminals |
| [Command](https://kevintngo.github.io/looseleaf/#/components/command) | The "Go to…" picker: the input on a rule that turns blue when focused |
| [Input](https://kevintngo.github.io/looseleaf/#/components/input) | The commit message field |
| [Kbd](https://kevintngo.github.io/looseleaf/#/components/kbd) | Shortcut keycaps in menus and the picker |
| [Separator](https://kevintngo.github.io/looseleaf/#/components/separator) | Pencil rules under headers and between sections, and the dashed rule above Agents |
| [Tooltip](https://kevintngo.github.io/looseleaf/#/components/tooltip) | The slip that shows a cut-off space, worktree or branch name in full |
| [Highlight](https://kevintngo.github.io/looseleaf/#/components/highlight) | The yellow swipe on the selected row and on hover |
| [Icon](https://kevintngo.github.io/looseleaf/#/components/icon) | Every interface icon, drawn by Looseleaf's icon set |
| [Squiggle](https://kevintngo.github.io/looseleaf/#/components/squiggle) / [Doodle](https://kevintngo.github.io/looseleaf/#/components/doodle) | The underline beneath "Herdr" and the `>_` mark on its marker blob |
| [Typography](https://kevintngo.github.io/looseleaf/#/components/typography) | Kevin Sans for the whole interface |

Also taken from Looseleaf's tokens: ink `#2a2420`, pencil `#8e887f`, highlighter `#f8dc4c`, focus blue `#2c4f9e`, paper `#f8f5ee`, pad rule `#b2c3dc`.

## Redrawing the art

The SVGs in `mods/*/ink/` are drawn by Looseleaf's recipes, not by hand. To change a size or add a width:

```sh
git clone https://github.com/kevintngo/looseleaf && cd looseleaf && npm install
cp /path/to/this/repo/tools/*.ts tools/
npx tsx --tsconfig tsconfig.json tools/herdr-ink.ts jobs.json     # buttons, badges, fields, rows, keycaps
npx tsx --tsconfig tsconfig.json tools/herdr-paper.ts jobs.json   # paper sheets
```

A job is `{ "recipe": "button", "params": { "variant": "outline", "size": "sm" }, "w": 132, "h": 26, "layers": ["rest"], "out": "pb-132.svg" }` for `herdr-ink.ts`, or `{ "stock": "paper", "w": 640, "h": 1600, "out": "sheet-640.svg" }` for `herdr-paper.ts`. `RECIPE.md` lists every asset and its sizes.

## Known limits

- The line between split panes and the blue focus outline are straight; Herdr draws those itself.
- The command palette (`cmd-shift-p`), Settings, and the worktree and add-machine dialogs keep Herdr's shape with the paper colours.
- The page edges cover windows up to about 3200 × 1790 points.
- On the collapsed sidebar rail, the page's right edge is cut straight.

## Credits and licence

- [Looseleaf for Herdr](https://github.com/iampedii/looseleaf) by Pedram Marandi, MIT: the layout, theme, art and mods this is built on.
- [Looseleaf](https://github.com/kevintngo/looseleaf) by Kevin Ngo and contributors, MIT: the design, the ink engine that drew the art, the icons and Kevin Sans. See `LICENSE-looseleaf`.
- [Herdr](https://herdr.dev), Apache 2.0: ten of the mods started as copies of its shipped mods (`spaces`, `agents`, `tabs`, `pane`, `picker`, `changes`, `files`, `toast`, `workspace-chrome`, `workspace-status`) and have been changed. See `LICENSE-herdr`.
- [IBM Plex Mono](https://github.com/IBM/plex), SIL Open Font License; the licence sits beside the font.
- [delta](https://github.com/dandavison/delta) by Dan Davison, MIT: draws the diffs. Not included.
- Terminal and diff colours follow GitHub Light.

This repository is MIT licensed; see `LICENSE`. An independent variant, not endorsed by the authors above.
