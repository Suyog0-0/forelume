/**
 * The site's navigation steps aside while the Simple Weather journey goes on, and comes back when it goes back, is at its start,
 * or the pointer comes to the top edge. In the journey it follows which way the film runs, not the scroll position, which the journey
 * itself moves about; on the page below it follows the scrolling. CSS keeps it in place while it is hovered, focused or its menu is open.
 */
import { useEffect } from "react";
import { FILM } from "./journey";
import { journey, wasSynced } from "./components/world/journeyStore";

const HIDE_AFTER = 14;
const SHOW_AFTER = 26; // a little more than hiding takes, so a wobble cannot make it flicker

export function useQuietNavigation(enabled: boolean) {
  useEffect(() => {
    const root = document.documentElement;
    if (!enabled) return;
    let last = window.scrollY, run = 0, peeking = false, film = journey.get().film;
    const flying = () => !journey.get().noScene && journey.get().film < FILM;
    const atTop = () => (flying() ? film < 0.02 : window.scrollY < 8);
    // "top": shown over the opening view; hidden; or, without a word, shown over whatever has been scrolled to.
    const show = (on: boolean) => {
      const next = !on ? "hidden" : atTop() ? "top" : undefined;
      if (next === root.dataset.nav) return;
      if (next) root.dataset.nav = next; else delete root.dataset.nav;
    };
    show(atTop());
    const onFilm = () => {
      const now = journey.get().film, way = now - film;
      if (Math.abs(way) < 0.02 && now !== 0) return; // coming to rest it may settle back by a hair
      film = now; run = 0; peeking = false;
      show(way < 0 || atTop());
    };
    const onScroll = () => {
      const y = window.scrollY, dy = y - last;
      last = y;
      if (flying()) return;
      if (y < 8) { run = 0; show(true); return; }
      if (wasSynced(y) || dy === 0) { if (root.dataset.nav === "top") show(true); return; } // taken somewhere else, not scrolled there
      run = Math.sign(dy) === Math.sign(run) ? run + dy : dy;
      if (run > HIDE_AFTER) { peeking = false; show(false); } else if (run < -SHOW_AFTER) { peeking = false; show(true); }
    };
    const onPointer = (e: PointerEvent) => {
      if (e.pointerType !== "mouse") return;
      if (e.clientY < 14 && root.dataset.nav === "hidden") { peeking = true; show(true); }
      else if (peeking && e.clientY > 150) { peeking = false; show(atTop()); }
    };
    const leave = journey.subscribe(onFilm);
    window.addEventListener("scroll", onScroll, { passive: true });
    window.addEventListener("pointermove", onPointer, { passive: true });
    return () => {
      leave();
      window.removeEventListener("scroll", onScroll);
      window.removeEventListener("pointermove", onPointer);
      delete root.dataset.nav;
    };
  }, [enabled]);
}
