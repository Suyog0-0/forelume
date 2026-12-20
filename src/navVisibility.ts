/**
 * The site's navigation steps aside while someone reads down Simple Weather, and comes back when they scroll up,
 * reach the top, or bring the pointer to the top edge. CSS keeps it in place while it is hovered or focused.
 */
import { useEffect } from "react";
import { wasSynced } from "./components/world/journeyStore";

const HIDE_AFTER = 14;
const SHOW_AFTER = 26; // a little more than hiding takes, so a wobble cannot make it flicker

export function useQuietNavigation(enabled: boolean) {
  useEffect(() => {
    const root = document.documentElement;
    if (!enabled) return;
    let last = window.scrollY, run = 0, peeking = false;
    // "top": shown over the opening view; hidden; or, without a word, shown over whatever has been scrolled to.
    const show = (on: boolean) => { if (!on) root.dataset.nav = "hidden"; else if (window.scrollY < 8) root.dataset.nav = "top"; else delete root.dataset.nav; };
    show(last < 8);
    const onScroll = () => {
      const y = window.scrollY, dy = y - last;
      last = y;
      if (y < 8) { run = 0; show(true); return; }
      if (wasSynced(y) || dy === 0) { if (root.dataset.nav === "top") show(true); return; } // taken somewhere else, not scrolled there
      run = Math.sign(dy) === Math.sign(run) ? run + dy : dy;
      if (run > HIDE_AFTER) { peeking = false; show(false); } else if (run < -SHOW_AFTER) { peeking = false; show(true); }
    };
    const onPointer = (e: PointerEvent) => {
      if (e.pointerType !== "mouse") return;
      if (e.clientY < 14 && root.dataset.nav === "hidden") { peeking = true; show(true); }
      else if (peeking && e.clientY > 150) { peeking = false; show(window.scrollY < 8); }
    };
    window.addEventListener("scroll", onScroll, { passive: true });
    window.addEventListener("pointermove", onPointer, { passive: true });
    return () => {
      window.removeEventListener("scroll", onScroll);
      window.removeEventListener("pointermove", onPointer);
      delete root.dataset.nav;
    };
  }, [enabled]);
}
