import { View, div, svg } from "gpui-kit";
import { v_flex, h_flex, InputState, Input, Scrollbar, ScrollHandle } from "gpui-base";
import { spaces, panes, focused, exec, watchFolder, run, nextCommand, terminals, appHome, notify, readTextFile, shared, terminalRows, openOverlay } from "herdr";
import { sheet, rule, swipe, badge, field, button, INK, PENCIL, RED, GREEN, underRow } from "./panel.js";

// The tab's diff pane (diff.sh, showing delta); its request file names the repo, the file to open at and the order.
const request = (tab) => `${appHome()}/data/looseleaf-changes/${tab}`;
const isViewer = (terminal) => terminals().some(x => x.address === terminal && x.argv?.some(a => String(a).endsWith("looseleaf-changes/diff.sh")));
const viewer = (tab) => panes().find(p => p.tab === tab && p.terminal && isViewer(p.terminal));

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

// Moves a running terminal's pane right of or below the pane that had the keyboard before it.
async function move(cx, terminal, place) {
  run("terminal.park", { terminal });
  // Asked for while the old pane is still there, the new one never comes.
  for (let step = 0; step < 100 && panes().some(p => p.terminal === terminal); step++) await cx.sleep(20);
  run("terminal.keep", { terminal, place });
}

// Zooms a pane once it is there (it may still be opening). A tab's only pane has nothing to zoom over.
async function zoom(cx, find) {
  for (let step = 0; step < 30; step++) {
    const p = find();
    if (p) return run(p.zoomed ? "pane.focus" : "pane.zoom", { pane: p.pane });
    await cx.sleep(100);
  }
}

// Makes a tab in the shown space without showing it, and gives its id (none: it never came).
async function newTab(cx, folder) {
  const space = spaces().find(s => s.active), had = new Set(space.tabs.map(t => t.id));
  run("tab.new", { space: space.id, folder, focus: false });
  for (let step = 0; step < 100; step++) {
    const tab = spaces().find(s => s.id === space.id)?.tabs.find(t => !had.has(t.id));
    if (tab) return tab.id;
    await cx.sleep(20);
  }
  throw new Error("The new tab did not open");
}

// Shows a tab made by newTab once `find` gives its pane, which fills it.
async function showTab(cx, tab, find) {
  let p = find();
  for (let step = 0; !p && step < 100; step++) { await cx.sleep(50); p = find(); }
  if (p && !p.zoomed) run("pane.zoom", { pane: p.pane });
  run("tab.select", { id: tab });
  if (p) run("pane.focus", { pane: p.pane });
}

const last = new Map(); // tab -> the place before its diff pane took the keyboard: the list stays there
function location() {
  const space = spaces().find((s) => s.active), f = focused();
  const pane = f?.pane ? panes().find(p => p.pane === f.pane) : null;
  if (pane?.terminal && last.has(f.tab) && isViewer(pane.terminal)) return last.get(f.tab);
  const on = f?.pane === null ? (f.terminal?.includes("/") ? f.terminal.split("/")[0] : null) : space?.machine ?? null;
  const at = { cwd: pane?.cwd || f?.cwd || space?.folder, on };
  if (f?.tab) last.set(f.tab, at);
  return at;
}
const key = () => JSON.stringify(location());
// Reads write nothing under .git (no index refresh or lock, no fsmonitor cookie):
// the folder watch would see it, and every refresh would start the next one.
const READ = ["--no-optional-locks", "-c", "core.fsmonitor=false", "-c", "diff.autoRefreshIndex=false"];

// The changed files as the rows of a folder tree, folders first; a chain of folders holding
// nothing else is one row (src/app/ui). Folder rows add up their files' lines.
function treeRows(files, closed) {
  const folder = (path) => ({ path, dirs: new Map(), files: [], add: 0, del: 0 }), root = folder("");
  for (const f of files) {
    let node = root;
    for (const name of f.path.split("/").slice(0, -1)) {
      if (!node.dirs.has(name)) node.dirs.set(name, folder(`${node.path}${name}/`));
      node = node.dirs.get(name);
      node.add += f.add; node.del += f.del;
    }
    node.files.push(f);
  }
  const out = [], byName = (a, b) => a.name.localeCompare(b.name);
  const walk = (node, depth, parent) => {
    const dirs = [...node.dirs].map(([name, dir]) => {
      while (!dir.files.length && dir.dirs.size === 1) { const [[next, only]] = dir.dirs; name += `/${next}`; dir = only; }
      return { name, dir };
    });
    for (const { name, dir } of dirs.sort(byName)) {
      const open = !closed.has(dir.path);
      out.push({ path: dir.path, name, depth, parent, dir: true, open, add: dir.add, del: dir.del });
      if (open) walk(dir, depth + 1, dir.path);
    }
    for (const file of node.files.map(f => ({ path: f.path, name: f.path.split("/").pop(), depth, parent, file: f, add: f.add, del: f.del })).sort(byName)) out.push(file);
  };
  walk(root, 0, null);
  return out;
}

const PLACES = { right: "right", down: "down", tab: "tab" }; // else zoomed

export default class Changes extends View {
  init(_props, cx) {
    this.files = []; this.message = ""; this.handle = cx.focus_handle();
    this.scroll = ScrollHandle.new(); this.rows = []; this.closed = new Set(); this.selected = null;
    // pane.go (cmd-alt-right) reaches this panel and sends "focus" (mod.json: focusable).
    // "close" is ctrl-shift-g while this panel has the keyboard (keys.json).
    cx.spawn(async (cx) => {
      for (;;) {
        const command = await nextCommand();
        if (command === "focus") { this.handle.focus(); cx.notify(); }
        else if (command === "back") this.keepFocus(cx); // the menu closed without a choice
        else if (command === "ask") this.askPlace();
        else if (command.startsWith("open:")) { if (this.asking) this.pick(this.asking, cx, PLACES[command.slice(5)]); }
        else if (command === "close") {
          const pane = focused()?.pane;
          if (!await goBeside(cx, "left") && pane) run("pane.focus", { pane });
          run("layout.hide", { id: "panel" });
        }
      }
    });
    cx.timer.every(300, (cx) => this.follow(cx));
    this.input = InputState.new({ placeholder: "Commit message" });
    this.input.on("change", (_e, cx) => {
      const hadMessage = Boolean(this.message.trim());
      this.message = this.input.value();
      if (hadMessage !== Boolean(this.message.trim())) cx.notify();
    });
    this.input.on("submit", (_e, cx) => this.commit(cx));
    this.input.on("focus", (_e, cx) => { this.typing = true; cx.notify(); });
    this.input.on("blur", (_e, cx) => { this.typing = false; cx.notify(); });
    this.refresh(cx);
    cx.timer.every(10000, (cx) => this.refresh(cx));
    // Losing the keyboard draws nothing by itself: look, so the outline goes with it.
    cx.timer.every(100, (cx) => { if (this.held() !== this.outlined) { this.outlined = this.held(); cx.notify(); } });
  }

  watch(root, cx) {
    if (this.on || this.watched === root) return;
    this.watched = root;
    cx.spawn(async (cx) => {
      try {
        while (this.watched === root) {
          await watchFolder(root);
          if (this.watched === root) this.refresh(cx);
        }
      } catch { this.watched = null; }
    });
  }

  refresh(cx) {
    if (this.loading || this.busy) return;
    const { cwd, on } = location(), context = key();
    if (context !== this.context) {
      this.context = context; this.root = null; this.files = []; this.open = null; this.closed = new Set(); this.selected = null;
      this.message = ""; this.input.set_value(""); this.error = null; this.note = null; this.watched = null; this.limited = false;
    }
    if (!cwd) return;
    this.loading = true;
    cx.spawn(async (cx) => {
      try {
        const top = await exec("git", ["rev-parse", "--show-toplevel"], { cwd, on });
        if (key() !== context) return;
        if (top.code !== 0) { this.root = null; this.files = []; this.open = null; this.error = "Not a git repository"; return; }
        const root = top.stdout.trim(), git = (args) => exec("git", [...READ, ...args], { cwd: root, on });
        const status = await git(["status", "--porcelain=v1", "-z", "--no-renames", "--untracked-files=all"]);
        if (status.code !== 0) throw new Error(status.stderr);
        const head = await git(["rev-parse", "--verify", "HEAD"]);
        const stats = {};
        const results = head.code === 0 ? [await git(["diff", "HEAD", "--numstat", "-z", "--no-renames"])] : [await git(["diff", "--cached", "--numstat", "-z", "--no-renames"]), await git(["diff", "--numstat", "-z", "--no-renames"])];
        for (const result of results) {
          if (result.code !== 0) throw new Error(result.stderr);
          for (const entry of result.stdout.split("\0")) {
            const [a, d, ...parts] = entry.split("\t");
            if (!parts.length) continue;
            const path = parts.join("\t"), old = stats[path] ?? { add: 0, del: 0 };
            stats[path] = { add: old.add + (Number(a) || 0), del: old.del + (Number(d) || 0), binary: a === "-" };
          }
        }
        const files = [];
        const entries = status.stdout.split("\0").filter(Boolean);
        for (const entry of entries.slice(0, 1000)) {
          const xy = entry.slice(0, 2), path = entry.slice(3), fresh = xy === "??";
          const conflict = xy.includes("U") || xy === "AA" || xy === "DD";
          const s = conflict ? "U" : xy.includes("D") ? "D" : fresh || xy.includes("A") ? "A" : "M";
          const stat = stats[path] ?? { add: 0, del: 0 };
          files.push({ path, status: s, fresh, ...stat });
        }
        if (key() !== context) return;
        this.root = root; this.on = on; this.files = files; this.limited = entries.length > 1000; this.error = null;
        this.watch(root, cx);
        if (this.open && !files.some((f) => f.path === this.open)) this.open = null;
      } catch (e) { if (key() === context) this.error = String(e); }
      finally { this.loading = false; cx.notify(); }
    });
  }

  // ctrl-shift-g (looseleaf-changes-toggle) asks for the keyboard; its closing popup may take it back, so make sure it stuck.
  takeFocus(cx) {
    const asked = shared("looseleaf-changes.focus");
    if (!asked || asked === this.asked) return;
    this.asked = asked;
    if (Date.now() - asked <= 2000) this.keepFocus(cx);
  }

  // Takes the keyboard, and again if a closing popup gives it to the pane after that.
  keepFocus(cx) {
    cx.spawn(async (cx) => {
      for (let step = 0, held = 0; step < 10 && held < 2; step++) {
        await cx.sleep(50);
        if (this.handle.is_focused()) held++;
        else { held = 0; this.handle.focus(); }
      }
      if (!await goBeside(cx, "right")) this.handle.focus();
      cx.notify();
    });
  }

  // Marks the file at the top of the diff pane: its prompt ends with the top line's number,
  // and diff.sh lists the line each file starts at.
  follow(cx) {
    const tab = focused()?.tab, terminal = tab && viewer(tab)?.terminal;
    if (!terminal) { this.followed = null; return; }
    const total = terminalRows(terminal, 0, 1)?.total;
    const prompt = total ? terminalRows(terminal, total - 1, 1)?.rows[0]?.cells.map(c => c.text || " ").join("") : "";
    const line = Number(/ line (\d+)\s*$/.exec(prompt ?? "")?.[1]), at = `${terminal} ${line}`;
    if (!line || at === this.followed) return;
    this.followed = at;
    cx.spawn(async (cx) => {
      const starts = await readTextFile(`${request(tab)}.files`).catch(() => null);
      const path = starts?.split("\n").map(l => l.split("\t")).filter(([n]) => n && Number(n) <= line).pop()?.[1];
      if (!path || this.followed !== at || path === this.open || !this.files.some(f => f.path === path)) return;
      this.open = this.selected = path;
      const row = this.rows.findIndex(r => r.path === path || (r.dir && !r.open && path.startsWith(r.path)));
      if (row >= 0) { this.selected = this.rows[row].path; this.scroll.scroll_to_item(row); }
      cx.notify();
    });
  }

  activate(row, cx) {
    this.selected = row.path;
    if (row.file) return this.pick(row.file, cx);
    if (!this.closed.delete(row.path)) this.closed.add(row.path);
    cx.notify();
  }

  // Arrows or hjkl move, enter opens, escape goes back to the panes (from the commit message: to the list).
  key(e, cx) {
    if (this.typing) {
      if (e.key === "escape") { this.typing = false; this.handle.focus(); cx.stop_propagation(); cx.notify(); }
      return;
    }
    const { platform, control, alt, shift } = e.modifiers;
    if (platform || control || alt || shift) return;
    const k = { j: "down", k: "up", h: "left", l: "right" }[e.key] ?? e.key;
    if (!["up", "down", "left", "right", "enter", "escape"].includes(k)) return;
    cx.stop_propagation();
    if (k === "escape") return run("pane.go", { direction: "left" });
    const rows = this.rows, at = rows.findIndex(r => r.path === this.selected), row = rows[at];
    const select = (i) => {
      const to = Math.max(0, Math.min(rows.length - 1, i));
      if (rows[to]) { this.selected = rows[to].path; this.scroll.scroll_to_item(to); }
    };
    if (!row) select(0);
    else if (k === "down") select(at + 1);
    else if (k === "up") select(at - 1);
    else if (k === "left") {
      if (row.dir && row.open) this.activate(row, cx);
      else if (row.parent) select(rows.findIndex(r => r.path === row.parent));
    } else if (k === "right" && row.dir && row.open) select(at + 1);
    else this.activate(row, cx);
    cx.notify();
  }

  row(row, tone) {
    const { path, name, depth, dir, open, file, add, del } = row, id = `change-${path}`;
    const selected = this.selected === path && this.handle.is_focused(), shown = file ? this.open === path : !open && Boolean(this.open?.startsWith(path));
    return h_flex().id(id).h(28).flex_none().pl(8 + depth * 18).pr(8).gap(7).items_center().cursor_pointer()
      .when(selected || (shown && !this.handle.is_focused()), (e) => swipe(e))
      .when(!selected && (this.hover === id || (shown && this.handle.is_focused())), (e) => swipe(e, true))
      .on_hover((h, cx) => { this.hover = h ? id : (this.hover === id ? null : this.hover); cx.notify(); })
      .on_click((_e, cx) => this.activate(row, cx))
      .child(dir ? svg(`mods/looseleaf-files/chevron-${open ? "down" : "right"}.svg`).size(16).flex_none().text_color(PENCIL)
        : div().w(16).flex_none().text_center().text_size(12.5).font_weight(700).text_color(tone(file.status)).child(file.status))
      .when(Boolean(dir), (e) => e.child(svg(`mods/looseleaf-files/${open ? "folder-open" : "folder"}.svg`).size(16).flex_none().text_color("#a4502a")))
      .child(div().flex_1().min_w(0).truncate().when(Boolean(dir), (e) => e.font_weight(700)).child(name))
      .when(add > 0, (e) => e.child(div().flex_none().text_size(12.5).text_color(GREEN).child(`+${add}`)))
      .when(del > 0, (e) => e.child(div().flex_none().text_size(12.5).text_color(RED).child(`−${del}`)));
  }

  // cmd-enter (keys.json) on a file: a menu under it asks how to open its diff; its choice comes back as "open:<full, right, down or tab>".
  askPlace() {
    const file = this.typing ? null : this.rows.find(r => r.path === this.selected)?.file;
    if (!file) return;
    this.asking = file;
    const at = underRow(this.scroll, this.rows.findIndex(r => r.file === file), 164);
    openOverlay({ mod: "looseleaf-menu", kind: "popup", frame: "none", width: 268, height: 164, at, props: { tab: "open", target: { mod: "looseleaf-changes" } } });
  }

  // Shows every change in the tab's diff pane (one per tab, zoomed, or split at `place`; "tab": in a new one), scrolled to this file.
  pick(file, cx, place) {
    let tab = focused()?.tab;
    const root = this.root;
    if (!tab || !root) return;
    if (this.on) return notify({ title: "Changes", body: "The delta pane only works for folders on this computer.", level: "warning" });
    this.open = file.path; this.note = null;
    const order = treeRows(this.files, new Set()).filter(r => r.file).map(r => r.path);
    cx.spawn(async (cx) => {
      try {
        if (place === "tab") {
          const at = location();
          tab = await newTab(cx, root);
          last.set(tab, at); // the list stays as it is there
        }
        const r = await exec("sh", ["-c", 'mkdir -p "${1%/*}" && r=$1 && shift && printf "%s\\n" "$@" >"$r.tmp" && mv -f "$r.tmp" "$r"', "sh", request(tab), root, file.path, ...order]);
        if (r.code !== 0) throw new Error(r.stderr.trim());
        if (place === "tab") {
          run("pane.split", { pane: panes().find(p => p.tab === tab)?.pane, direction: "right", argv: ["sh", `${appHome()}/mods/looseleaf-changes/diff.sh`, request(tab)] });
          await showTab(cx, tab, () => viewer(tab));
        } else if (!viewer(tab) && Date.now() - (this.opened ?? 0) > 1500) { // a second click before the new pane is listed
          this.opened = Date.now();
          run("terminal.open", { argv: ["sh", `${appHome()}/mods/looseleaf-changes/diff.sh`, request(tab)], folder: root, place: place ?? "right" });
          if (!place) run("pane.zoom"); // the new pane, in the same draw: its split never shows
        } else if (place) {
          const p = viewer(tab);
          if (p && panes().some(x => x.tab === tab && x.pane !== p.pane)) await move(cx, p.terminal, place);
        }
        if (!place) await zoom(cx, () => viewer(tab));
      } catch (e) { this.note = `Cannot show this diff: ${e}`; }
      cx.notify();
    });
    cx.notify();
  }

  commit(cx) {
    if (!this.message.trim() || !this.root || this.busy || this.loading || this.context !== key()) return;
    const root = this.root, on = this.on, context = this.context, message = this.message.trim();
    this.busy = true; this.note = null;
    cx.spawn(async (cx) => {
      try {
        for (const args of [["add", "-A"], ["commit", "-m", message]]) {
          const r = await exec("git", args, { cwd: root, on });
          if (r.code !== 0) throw new Error((r.stderr || r.stdout).trim());
        }
        if (key() === context) { this.message = ""; this.input.set_value(""); }
      } catch (e) { if (key() === context) this.note = `Commit failed: ${e}`; }
      finally { this.busy = false; this.refresh(cx); cx.notify(); }
    });
    cx.notify();
  }

  // Looseleaf on a Paper sheet: a bold hand title with an outline badge, pencil rules between
  // the parts, the highlighter swipe on the open file, a drawn input frame and outline button.
  held() { return Boolean(this.handle.is_focused() || this.typing); }

  render(cx) {
    if (key() !== this.context) this.refresh(cx);
    const add = this.files.reduce((n, f) => n + f.add, 0), del = this.files.reduce((n, f) => n + f.del, 0);
    const enabled = Boolean(this.message.trim() && this.root && !this.busy && !this.loading);
    const tone = (s) => s === "A" ? GREEN : s === "D" || s === "U" ? RED : "#a4502a";
    this.rows = treeRows(this.files, this.closed);
    this.takeFocus(cx);
    const frame = field(this, "fieldW", this.typing);
    return sheet(this, "changes", v_flex().id("changes").size_full().min_h(0).text_color(INK).text_size(13.5).track_focus(this.handle)
      .on_key_down((e, cx) => this.key(e, cx))
      .on_mouse_down("left", (_e, cx) => { this.handle.focus(); cx.notify(); })
      .child(h_flex().h(42).flex_none().px(14).gap(9).items_center()
        .child(div().text_size(15.5).font_weight(700).child("Changes"))
        .child(badge(`${this.files.length} ${this.files.length === 1 ? "file" : "files"}`))
        .child(div().flex_1()).child(div().text_size(13).font_semibold().text_color(GREEN).child(`+${add}`)).child(div().text_size(13).font_semibold().text_color(RED).child(`−${del}`)))
      .child(rule())
      // overflow_y_scrollbar() wraps the list, so its flex sizing never reached the panel's layout.
      .child(div().flex_1().min_h(44).relative()
        .child(v_flex().id("changes-list").absolute().inset_0().overflow_y_scroll().p(6).track_scroll(this.scroll).children(this.rows.map((row) => this.row(row, tone))).when(!this.files.length, (e) => e.child(div().p(8).text_color(PENCIL).child(this.error || (this.loading ? "Loading changes…" : this.root ? "Nothing to commit — a clean page" : "No folder")))))
        .child(Scrollbar.vertical("changes-list").absolute().inset_0()))
      .when(this.limited, el => el.child(div().px(12).py(4).text_size(12).text_color(PENCIL).child("Showing the first 1,000 changed files")))
      .when(Boolean(this.note), (e) => e.child(div().px(12).pb(6).text_size(12.5).text_color(RED).child(this.note)))
      .child(rule())
      .child(h_flex().flex_none().px(12).py(11).gap(12).items_center()
        .child(div().id("commit-message").relative().flex_1().min_w(0).h(32).px(10).flex().items_center().cursor_text()
          .on_size_change(frame.measure).on_mouse_down("left", (_e, cx) => cx.stop_propagation())
          .child(frame.art)
          .child(Input.new(this.input).relative().h_full().text_size(13.5).text_color(INK)))
        .child(button(this, "commit", this.busy ? "Committing…" : "Commit", { enabled, onClick: (_e, cx) => this.commit(cx) }))), this.held());
  }
}
