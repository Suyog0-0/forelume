/**
 * The opening, once per page load: the mark in index.html stays up until the first view is really drawn, then hands over.
 * There is one way forward (hold → open), so nothing can replay it: not StrictMode, not a page switch, not late data.
 */
const PATIENCE_MS = 7500;
const EXIT_MS = 640;

const root = () => document.documentElement;
const waiting = new Set<() => void>();
let opened = typeof document === "undefined" || root().dataset.boot !== "hold";

/** Runs `then` as the mark lifts, or at once if it already has. Returns a way to take it back. */
export function onOpen(then: () => void): () => void {
  if (opened) { then(); return () => {}; }
  waiting.add(then);
  return () => { waiting.delete(then); };
}

function lift() {
  if (opened) return;
  opened = true;
  const boot = document.getElementById("boot"), mark = boot?.querySelector<HTMLElement>(".boot-mark");
  const home = document.querySelector(".brand .forelume-mark")?.getBoundingClientRect();
  root().dataset.boot = "open";
  for (const then of waiting) then();
  waiting.clear();
  // The mark does not vanish: it goes to its place in the bar.
  if (boot && mark && !window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
    const from = getComputedStyle(mark).transform, at = { x: window.innerWidth / 2, y: window.innerHeight / 2 };
    const to = home && home.width ? `translate3d(${home.left + home.width / 2 - at.x}px, ${home.top + home.height / 2 - at.y}px, 0) scale(${home.width / 112})` : "scale(0.8)";
    mark.style.animation = "none";
    mark.animate([{ transform: from, opacity: 1 }, { opacity: 1, offset: 0.7 }, { transform: to, opacity: 0 }], { duration: EXIT_MS, easing: "cubic-bezier(0.5, 0, 0.1, 1)", fill: "forwards" });
  }
  window.setTimeout(() => { boot?.remove(); delete root().dataset.boot; }, EXIT_MS + 40);
}

/** The first view is drawn (or there is none to draw), so the mark may go as soon as the type it uncovers is in place. */
export function viewDrawn(): void {
  if (opened) return;
  const fonts = document.fonts?.status === "loading" ? Promise.race([document.fonts.ready, new Promise((r) => window.setTimeout(r, 900))]) : Promise.resolve();
  void fonts.then(lift);
}

if (!opened) {
  root().dataset.app = "";
  // Never a trap: the visitor can go on at any time, and a slow network ends the wait by itself.
  document.getElementById("boot-skip")?.addEventListener("click", lift);
  window.setTimeout(lift, Math.max(0, PATIENCE_MS - performance.now()));
}
