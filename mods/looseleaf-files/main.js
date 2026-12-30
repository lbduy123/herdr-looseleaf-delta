// A lazy file browser for the focused pane's folder, with bounded read-only previews.
import { View, div, svg } from "gpui-kit";
import { v_flex, h_flex, Editor, EditorState, ScrollHandle } from "gpui-base";
import { spaces, panes, focused, exec, readTextFile, watchFolder, theme, settings, window, terminals, appHome, notify, run, nextCommand, shared } from "herdr";
import { sheet, rule, swipe, INK, PENCIL, RED, GREEN } from "./panel.js";

const last = new Map(); // tab -> the pane last focused beside its nvim: the tree stays on that pane's folder
const isNvim = (p) => p?.mod === "herdr-nvim" || Boolean(terminals().find(x => x.address === p?.terminal)?.labels?.["herdr-nvim.sidebar"]);
function location() {
  const space = spaces().find(s => s.active), f = focused();
  let pane = f?.pane ? panes().find(p => p.pane === f.pane) : null;
  if (pane && isNvim(pane)) {
    const others = panes().filter(p => p.tab === f.tab && !isNvim(p));
    pane = others.find(p => p.pane === last.get(f.tab)) ?? others.find(p => p.cwd) ?? pane;
  } else if (pane) last.set(f.tab, pane.pane);
  const on = f?.pane === null ? (f.terminal?.includes("/") ? f.terminal.split("/")[0] : null) : space?.machine ?? null;
  return { cwd: pane?.cwd || f?.cwd || space?.folder, on, space: space?.id };
}
const key = () => JSON.stringify(location());

// A mod in the focused pane (a chat) drops its outline, and gets the keyboard back, only through pane.go,
// which picks the nearest pane or panel. If that moved to another pane, go back and answer false.
async function goBeside(cx, direction) {
  const pane = panes().find(p => p.pane === focused()?.pane);
  if (!pane?.mod || pane.zoomed) return false;
  run("pane.go", { direction });
  await cx.sleep(100);
  if (focused()?.pane === pane.pane) return true;
  run("pane.focus", { pane: pane.pane });
  await cx.sleep(100); // Herdr takes the keyboard as the focus moves back
  return false;
}

// A pane being opened, { tab, had: its panes before }: the draw that first sees the new one zooms it
// (zoomNew, called by render). herdr-nvim makes the pane, so its split can show for that one draw.
let opening = null;
const expect = (tab) => { opening = { tab, had: new Set(panes().filter(p => p.tab === tab).map(p => p.pane)) }; };
function zoomNew() {
  const p = opening && !opening.zoomed && panes().find(x => x.tab === opening.tab && !opening.had.has(x.pane));
  if (!p) return;
  opening.zoomed = true;
  if (!p.zoomed) run("pane.zoom", { pane: p.pane });
}

// Zooms a pane once it is there (it may still be opening). A tab's only pane has nothing to zoom over.
async function zoom(cx, find) {
  for (let step = 0; step < 30; step++) {
    if (opening?.zoomed) return; // a second pane.zoom would undo it
    const p = find();
    if (p) return run(p.zoomed ? "pane.focus" : "pane.zoom", { pane: p.pane });
    await cx.sleep(100);
  }
}

// A click on a file opens it in the tab's nvim, zoomed (herdr-nvim's launcher, its documented way in for other mods).
async function openInNvim(file, cx) {
  const { tab } = focused() ?? {};
  if (!tab) return notify({ title: "Files", body: "Open a tab first.", level: "warning" });
  const nvim = panes().find(p => p.tab === tab && isNvim(p));
  if (!nvim) expect(tab);
  else if (!nvim.zoomed) run("pane.zoom", { pane: nvim.pane });
  try {
    const r = await exec(`${appHome()}/mods/herdr-nvim/bin/herdr-nvim`, ["open", "--tab", tab, file]);
    if (r.code !== 0) notify({ title: "Cannot open in nvim", body: (r.stderr || r.stdout).trim().slice(-400), level: "error" });
    else await zoom(cx, () => panes().find(p => p.tab === tab && isNvim(p)));
  } catch (e) { notify({ title: "Cannot open in nvim", body: String(e), level: "error" }); }
  finally { opening = null; }
}
const LANG = { ts: "js", tsx: "js", mts: "js", cts: "js", jsx: "js", mjs: "js", toml: "yaml", jsonc: "json", svelte: "html", vue: "html" };
const PER_FOLDER = 500, TOTAL = 5000;

async function directory(path, on) {
  const windowsDirectory = async () => {
    // Windows PowerShell otherwise uses the console code page; exec decodes UTF-8.
    // Links keep directory attributes even when dangling; check their target.
    // Other reparse points (OneDrive's folders) have no LinkType and are folders.
    // PowerShell reads curly single quotes as quotes too, so they're doubled like '.
    const r = await exec("powershell", ["-NoProfile", "-Command", "[Console]::OutputEncoding = [System.Text.UTF8Encoding]::new($false); & { param($p) @(Get-ChildItem -LiteralPath $p -Force -ErrorAction Stop | Where-Object Name -ne '.git' | Select-Object -First 501 | ForEach-Object { @{ name=$_.Name; dir=($_.PSIsContainer -and (-not ($_.Attributes -band [IO.FileAttributes]::ReparsePoint) -or -not $_.LinkType -or ($_.Target -and [IO.Directory]::Exists(([IO.Path]::Combine([IO.Path]::GetDirectoryName($_.FullName), $_.Target[0])))))) } }) | ConvertTo-Json -Compress } '" + path.replace(/['‘’‚‛]/g, "$&$&") + "'"], { on });
    if (r.code !== 0) throw new Error(r.stderr || "Cannot list this folder");
    const result = JSON.parse(r.stdout || "[]");
    return Array.isArray(result) ? result : [result];
  };
  if (!on && window()?.platform === "windows") return windowsDirectory();
  const script = 'n=0; for p in "$1"/* "$1"/.[!.]* "$1"/..?*; do [ -e "$p" ] || [ -L "$p" ] || continue; name=${p##*/}; [ "$name" = .git ] && continue; if [ -d "$p" ]; then kind=d; else kind=f; fi; printf "%s\\0%s\\0" "$kind" "$name"; n=$((n+1)); [ "$n" -gt 500 ] && break; done; test -d "$1"';
  let r;
  try { r = await exec("sh", ["-c", script, "files", path], { on }); }
  catch (e) {
    if (on && String(e).includes("cannot start sh: program not found")) return windowsDirectory();
    throw e;
  }
  if (r.code !== 0) throw new Error(r.stderr || "Cannot list this folder");
  const fields = r.stdout.split("\0"), out = [];
  for (let i = 0; i + 1 < fields.length; i += 2) out.push({ name: fields[i + 1], dir: fields[i] === "d" });
  return out;
}

export default class Files extends View {
  init(_props, cx) {
    this.saved = new Map();
    this.handle = cx.focus_handle(); this.scroll = ScrollHandle.new(); this.order = []; this.selected = null;
    // pane.go (cmd-alt-right) reaches this panel and sends "focus" (mod.json: focusable).
    // "close" is cmd-e while this panel has the keyboard (keys.json).
    cx.spawn(async cx => {
      for (;;) {
        const command = await nextCommand();
        if (command === "focus") { this.handle.focus(); cx.notify(); }
        else if (command === "close") {
          const pane = focused()?.pane;
          if (!await goBeside(cx, "left") && pane) run("pane.focus", { pane });
          run("layout.hide", { id: "panel" });
        }
      }
    });
    this.entries = new Map(); this.folders = new Set(); this.pending = new Set(); this.marks = {};
    this.refresh(cx);
    cx.timer.every(10000, cx => this.refresh(cx));
    // Losing the keyboard draws nothing by itself: look, so the outline goes with it.
    cx.timer.every(100, (cx) => { if (this.held() !== this.outlined) { this.outlined = this.held(); cx.notify(); } });
  }

  watch(root, cx) {
    if (this.on || this.watched === root) return;
    this.watched = root;
    const context = this.context;
    cx.spawn(async cx => {
      try { while (this.context === context) { await watchFolder(root); if (this.current(context)) this.refresh(cx); } }
      catch { if (this.context === context) this.watched = null; }
    });
  }

  current(context) {
    return this.context === context && key() === context.key;
  }

  async loadFolder(path, context) {
    const { on, cwd: root } = context;
    const entries = await directory(path ? `${root}/${path}` : root, on);
    if (!this.current(context) || (path && !this.folders.has(path))) return;
    const used = [...this.entries.entries()].filter(([p]) => p !== path).reduce((n, [, e]) => n + e.length, 0);
    this.entries.set(path, entries.slice(0, Math.max(0, Math.min(PER_FOLDER, TOTAL - used))).sort((a, b) => Number(b.dir) - Number(a.dir) || a.name.localeCompare(b.name)));
    if (entries.length > PER_FOLDER || used + entries.length > TOTAL) this.limited = true;
  }

  refresh(cx) {
    const { cwd, on } = location(), next = key();
    if (next !== this.context?.key) {
      if (this.context) this.saved.set(this.context.key, { folders: this.folders, file: this.file });
      const saved = this.saved.get(next);
      this.context = { key: next, cwd, on }; this.root = cwd; this.on = on; this.entries = new Map(); this.folders = new Set(saved?.folders);
      this.pending = new Set(); this.marks = {}; this.show(null); this.watched = null; this.error = null; this.limited = false;
      this.loading = false;
      if (saved?.file) this.show(saved.file, cx);
    }
    if (!cwd || this.loading) return;
    const context = this.context;
    this.loading = true;
    this.limited = false;
    cx.spawn(async cx => {
      try {
        for (const path of ["", ...this.folders]) {
          if (!this.current(context)) return;
          await this.loadFolder(path, context);
        }
        const top = await exec("git", ["rev-parse", "--show-toplevel"], { cwd, on }).catch(() => null);
        const marks = {};
        if (top?.code === 0) {
          // Writes nothing under .git (index lock, fsmonitor cookie): the folder watch would refresh again.
          const status = await exec("git", ["--no-optional-locks", "-c", "core.fsmonitor=false", "status", "--porcelain=v1", "-z", "--no-renames", "--untracked-files=all"], { cwd, on }).catch(() => null);
          if (status?.code === 0) for (const entry of status.stdout.split("\0").filter(Boolean).slice(0, TOTAL)) {
            const xy = entry.slice(0, 2);
            marks[`${top.stdout.trim()}/${entry.slice(3)}`] = xy === "??" || xy.includes("A") ? "A" : xy.includes("U") ? "U" : xy.includes("D") ? "D" : "M";
          }
        }
        if (!this.current(context)) return;
        this.marks = marks; this.error = null; this.watch(cwd, cx);
      } catch (e) { if (this.current(context)) this.error = String(e); }
      finally { if (this.context === context) this.loading = false; cx.notify(); }
    });
  }

  toggle(path, cx) {
    if (this.folders.has(path)) {
      for (const folder of [...this.folders]) if (folder === path || folder.startsWith(path + "/")) {
        this.folders.delete(folder);
        this.entries.delete(folder);
      }
    } else {
      this.folders.add(path);
      if (!this.entries.has(path) && !this.pending.has(path)) {
        const context = this.context;
        this.pending.add(path);
        cx.spawn(async cx => {
          try { await this.loadFolder(path, context); }
          catch (e) { if (this.current(context)) this.error = String(e); }
          finally { if (this.context === context) this.pending.delete(path); cx.notify(); }
        });
      }
    }
    cx.notify();
  }

  show(path, cx) {
    this.code?.release(); this.code = null; this.file = path; this.fileError = null;
    if (!path || !cx) return;
    const context = this.context, root = this.root, on = this.on;
    cx.spawn(async cx => {
      try {
        const text = await readTextFile(`${root}/${path}`, { on });
        if (this.file !== path || !this.current(context)) return;
        if (text === null) { this.fileError = "This file is no longer available"; return; }
        if (text.includes("\0")) { this.fileError = "Binary file · no text preview"; return; }
        const t = theme(), ext = path.includes(".") ? path.split(".").pop() : "txt";
        this.code = EditorState.new({ language: LANG[ext] ?? ext, readonly: true,
          value: text.length > 400000 ? text.slice(0, 400000) + "\n… (file truncated)" : text,
          font_family: settings().font_family, font_size: 12,
          syntax: { keyword: t.ansi5, string: t.ansi2, comment: t.dim, function: t.ansi4, type: t.ansi3, number: t.ansi1, constant: t.ansi6 } });
      } catch { if (this.file === path && this.current(context)) this.fileError = "Cannot preview this file (binary, too large, or unreadable)"; }
      finally { cx.notify(); }
    });
  }

  // cmd-e (looseleaf-files-toggle) asks for the keyboard; its closing popup may take it back, so make sure it stuck.
  takeFocus(cx) {
    const asked = shared("looseleaf-files.focus");
    if (!asked || asked === this.asked) return;
    this.asked = asked;
    if (Date.now() - asked > 2000) return;
    cx.spawn(async cx => {
      for (let step = 0, held = 0; step < 10 && held < 2; step++) {
        await cx.sleep(50);
        if (this.handle.is_focused()) held++;
        else { held = 0; this.handle.focus(); }
      }
      if (!await goBeside(cx, "right")) this.handle.focus();
      cx.notify();
    });
  }

  open(row, cx) {
    if (row.dir) this.toggle(row.path, cx);
    else if (this.on) this.show(row.path, cx);
    else cx.spawn(async cx => {
      // herdr-nvim is optional: without it, the panel's own read-only view.
      const nvim = await readTextFile(`${appHome()}/mods/herdr-nvim/mod.json`).catch(() => null);
      if (nvim) return openInNvim(`${this.root}/${row.path}`, cx);
      this.show(row.path, cx); cx.notify();
    });
  }

  // Arrows or hjkl move, enter opens, escape goes back to the panes.
  key(e, cx) {
    const { platform, control, alt, shift } = e.modifiers;
    if (platform || control || alt || shift) return;
    const k = { j: "down", k: "up", h: "left", l: "right" }[e.key] ?? e.key;
    if (!["up", "down", "left", "right", "enter", "escape"].includes(k)) return;
    cx.stop_propagation();
    if (this.file) {
      if (k === "left" || k === "escape") { this.show(null); cx.notify(); }
      return;
    }
    if (k === "escape") return run("pane.go", { direction: "left" });
    const at = this.order.findIndex(r => r.path === this.selected), row = this.order[at];
    const select = i => {
      const next = this.order[Math.max(0, Math.min(this.order.length - 1, i))];
      if (next) { this.selected = next.path; this.scroll.scroll_to_item(this.order.indexOf(next)); }
    };
    if (!row) select(0);
    else if (k === "down") select(at + 1);
    else if (k === "up") select(at - 1);
    else if (k === "left") {
      if (row.dir && this.folders.has(row.path)) this.toggle(row.path, cx);
      else if (row.path.includes("/")) select(this.order.findIndex(r => r.path === row.path.slice(0, row.path.lastIndexOf("/"))));
    } else if (k === "right" && row.dir && this.folders.has(row.path)) {
      if (this.order[at + 1]?.path.startsWith(row.path + "/")) select(at + 1);
    } else this.open(row, cx);
    cx.notify();
  }

  rows(prefix, depth, out, t) {
    if (out.length >= TOTAL || depth > 40) return out;
    for (const entry of this.entries.get(prefix) ?? []) {
      if (out.length >= TOTAL) break;
      const path = prefix ? `${prefix}/${entry.name}` : entry.name, open = this.folders.has(path), mark = this.marks[`${this.root}/${path}`];
      const id = `file-${path}`, row = { path, dir: entry.dir }, selected = this.selected === path && this.handle.is_focused();
      this.order.push(row);
      out.push(h_flex().id(id).h(28).flex_none().pl(8 + depth * 18).pr(8).gap(7).items_center().cursor_pointer()
        .when(selected, el => swipe(el))
        .when(!selected && this.hover === id, el => swipe(el, true))
        .on_hover((h, cx) => { this.hover = h ? id : (this.hover === id ? null : this.hover); cx.notify(); })
        .on_click((_e, cx) => { this.selected = path; this.open(row, cx); })
        .child(entry.dir ? svg(`mods/looseleaf-files/chevron-${open ? "down" : "right"}.svg`).size(16).flex_none().text_color(PENCIL) : div().w(16).flex_none())
        .child(svg(`mods/looseleaf-files/${entry.dir ? (open ? "folder-open" : "folder") : "file"}.svg`).size(16).flex_none().text_color(entry.dir ? "#a4502a" : "#4a423b"))
        .child(div().flex_1().min_w(0).truncate().when(entry.dir, el => el.font_weight(700)).child(entry.name))
        .when(Boolean(mark), el => el.child(div().text_size(12.5).font_weight(700).text_color(mark === "A" ? GREEN : mark === "D" || mark === "U" ? RED : "#a4502a").child(mark))));
      if (entry.dir && open) this.rows(path, depth + 1, out, t);
    }
    return out;
  }

  held() { return Boolean(this.handle.is_focused()); }

  render(cx) {
    zoomNew();
    if (key() !== this.context?.key) this.refresh(cx);
    const t = theme();
    this.order = [];
    this.takeFocus(cx);
    return sheet(this, "files", v_flex().id("files").size_full().min_h(0).text_color(INK).text_size(13.5)
      .track_focus(this.handle).on_key_down((e, cx) => this.key(e, cx))
      .on_mouse_down("left", (_e, cx) => { this.handle.focus(); cx.notify(); })
      .child(h_flex().h(42).flex_none().px(14).gap(8).items_center()
        .when(Boolean(this.file), el => el.child(div().id("files-back").size(24).flex().items_center().justify_center().cursor_pointer().text_color(PENCIL)
          .when(this.hover === "files-back", e => swipe(e))
          .on_hover((h, cx) => { this.hover = h ? "files-back" : (this.hover === "files-back" ? null : this.hover); cx.notify(); })
          .on_click((_e, cx) => { this.show(null); cx.notify(); }).child(svg("mods/looseleaf-files/arrow-left.svg").size(16))))
        .child(div().text_size(15.5).font_weight(700).child("Files"))
        .child(div().flex_1().min_w(0).truncate().text_right().text_size(12.5).text_color(PENCIL).child(this.file ?? this.root?.split(/[\\/]/).pop() ?? "")))
      .child(rule())
      .when(!this.file, el => el.child(v_flex().id("files-tree").flex_1().min_h(0).overflow_y_scrollbar().track_scroll(this.scroll).p(6).children(this.rows("", 0, [], t))
        .when(Boolean(this.error) || !this.entries.get("")?.length, el => el.child(div().p(8).text_size(13).text_color(PENCIL).child(this.error || (this.loading ? "Loading files…" : this.root ? "No files" : "No folder"))))
        .when(this.limited, el => el.child(div().p(8).text_size(12).text_color(PENCIL).child("File list limited to 500 entries per folder and 5,000 total")))))
      .when(Boolean(this.file), el => el.child(this.code ? Editor.new(this.code).flex_1().min_h(0).mb(6) : div().p(12).text_color(PENCIL).child(this.fileError || "Loading file…"))), this.held());
  }
}
