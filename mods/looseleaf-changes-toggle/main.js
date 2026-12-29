// ctrl-shift-g: shows Changes in the side panel and gives it the keyboard. In the panel the same key closes it
// (keys.json, "mod:looseleaf-changes"). An overlay only so that a key can run it: it closes at once.
import { View, div } from "gpui-kit";
import { closeOverlay, props, run, setShared } from "herdr";

export default class ChangesToggle extends View {
  init() {
    setShared("looseleaf-changes.focus", Date.now());
    run("layout.select", { stack: "panel-body", child: "changes" });
    run("layout.show", { id: "panel" });
    const overlay = props()?.overlay;
    if (overlay) closeOverlay(overlay);
  }

  render() { return div(); }
}
