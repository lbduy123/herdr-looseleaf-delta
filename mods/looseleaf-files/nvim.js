// Files open in plain nvim, each in a pane of its own. The same file is in the Files panel and Go to File,
// which share those nvims. It listens on a socket, the way a file gets into one that runs already.
import { panes, terminals, exec, run, appHome, notify } from "herdr";

// argv: sh -c START looseleaf-nvim <socket> <nvim's arguments>, in a tab of its own after the login shell Herdr adds.
const MARK = "looseleaf-nvim";
const START = 'mkdir -p "${1%/*}"; s=$1; shift; exec nvim --listen "$s" --cmd "set title titlestring=nvim\\ ·\\ %t" "$@"';
const gone = new Set(); // terminals whose nvim was quit: in a tab of its own the shell stays
const listens = (socket) => exec("test", ["-S", socket]).then((r) => r.code === 0);
function socketOf(p) {
  const argv = (p.terminal && !gone.has(p.terminal) && terminals().find((x) => x.address === p.terminal)?.argv) || [];
  return argv[argv.indexOf(MARK) + 1 || -1];
}
// The tab's nvim to reuse: the one last in use there, else the newest.
async function nvimIn(tab) {
  const all = panes().filter((p) => p.tab === tab && socketOf(p)), at = all.findIndex((p) => p.focused);
  if (at >= 0) all.push(...all.splice(at, 1));
  for (const p of all.reverse()) {
    if (await listens(socketOf(p))) return p;
    gone.add(p.terminal);
  }
}

// Ours, or the herdr-nvim mod's (its own keys still open that one).
export const isNvim = (p) => p.mod === "herdr-nvim" || Boolean(socketOf(p)) || Boolean(terminals().find((x) => x.address === p.terminal)?.labels?.["herdr-nvim.sidebar"]);

export const hasNvim = () => exec("nvim", ["--version"]).then((r) => r.code === 0, () => false);

// Opens `file` (absolute; `at`: { line, column }) in the shown tab's nvim, which fills the tab.
// With a `place`, always in a new nvim: split "right" or "down", or alone in a new "tab". False: it could not.
let busy = false; // a second click before the new pane is listed would start another
export async function openInNvim(cx, tab, root, file, place, at = {}) {
  if (busy) return false;
  busy = true;
  try {
    const nvim = place ? null : await nvimIn(tab);
    if (!nvim) {
      const jump = at.line ? [`+call cursor(${at.line},${at.column || 1})`] : [];
      const socket = `${appHome()}/data/looseleaf-files/${Date.now().toString(36)}.sock`;
      const argv = ["sh", "-c", START, MARK, socket, ...jump, "--", file];
      if (place === "tab") {
        // Shown once nvim is up: the login shell takes a moment.
        run("tab.new", { name: file.split("/").pop(), folder: root, argv, focus: false });
        for (let step = 0; !await listens(socket) && step < 100; step++) await cx.sleep(30);
        run("tab.select", { id: panes().find((p) => socketOf(p) === socket)?.tab });
        return true;
      }
      run("terminal.open", { argv, folder: root, place: place ?? "right" });
      if (!place) run("pane.zoom"); // the new pane, in the same draw: its split never shows
      for (let step = 0; !panes().some((p) => socketOf(p) === socket) && step < 100; step++) await cx.sleep(20);
      return true;
    }
    run(nvim.zoomed ? "pane.focus" : "pane.zoom", { pane: nvim.pane });
    // As typed keys, so nvim asks what it has to (a swap file) as usual, and nothing here waits for the answer.
    // While it is asking, nothing is sent: a key would be the answer.
    // :drop, unlike :edit, also takes the file that is open with unsaved changes.
    const quoted = `'${file.replace(/'/g, "''").replace(/</g, "<lt>")}'`, jump = at.line ? ` | call cursor(${at.line},${at.column || 1})` : "";
    const keys = `<C-\\><C-N><Cmd>execute 'drop ' . fnameescape(${quoted})${jump}<CR>`;
    const lua = `local c = vim.fn.sockconnect("pipe", ${JSON.stringify(socketOf(nvim))}, { rpc = true })
      local m = vim.rpcrequest(c, "nvim_get_mode")
      if m.blocking or m.mode == "r?" or m.mode == "rm" then io.stdout:write("asking") else vim.rpcrequest(c, "nvim_input", ${JSON.stringify(keys)}) end`;
    const r = await exec("nvim", ["--clean", "--headless", "-c", `lua ${lua.replace(/\s*\n\s*/g, " ")}`, "-c", "qa!"], { timeout: 5000 });
    if (r.stdout.includes("asking")) throw new Error("nvim is waiting for an answer. Give it one, then open the file again.");
    if (r.code !== 0 || r.stderr.includes("Error")) throw new Error((r.stderr || r.stdout).trim().slice(-400));
    return true;
  } catch (e) {
    notify({ title: "Cannot open in nvim", body: String(e?.message ?? e), level: "error" });
    return false;
  } finally { busy = false; }
}
