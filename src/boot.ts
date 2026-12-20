/**
 * The opening, once per page load: the skyline in index.html stays up until the first view is really drawn, then hands over.
 * Its needle stands at the number of things that have arrived, and its words name the one it waits for; neither runs by the clock.
 * There is one way forward (hold → open), so nothing can replay it: not StrictMode, not a page switch, not late data.
 */
const PATIENCE_MS = 7500;
const EXIT_MS = 720;

const root = () => document.documentElement;
const waiting = new Set<() => void>();
let opened = typeof document === "undefined" || root().dataset.boot !== "hold";

/** What the first view needs besides the app itself, in the order it is named. */
const NEEDS = { data: "Reading the airport report", scene: "Loading the scene" } as const;
type Need = keyof typeof NEEDS;
const here = new Set<Need>();
let silent = false;
function tell() {
  const boot = document.getElementById("boot"), now = document.getElementById("boot-now");
  boot?.style.setProperty("--at", String(opened ? 4 : 1 + here.size));
  const next = (Object.keys(NEEDS) as Need[]).find((k) => !here.has(k)), say = `${silent ? "The weather service did not answer. " : ""}${next ? NEEDS[next] : "Drawing the first view"}`;
  if (now && now.textContent !== say) now.textContent = say;
}
/** One of the things the first view needs has arrived, or it is known that it will not. */
export function arrived(need: Need, ok = true): void {
  if (opened || here.has(need)) return;
  here.add(need); silent ||= !ok;
  tell();
}

/** Runs `then` as the opening lifts, or at once if it already has. Returns a way to take it back. */
export function onOpen(then: () => void): () => void {
  if (opened) { then(); return () => {}; }
  waiting.add(then);
  return () => { waiting.delete(then); };
}

function lift() {
  if (opened) return;
  opened = true;
  const boot = document.getElementById("boot"), sun = boot?.querySelector<HTMLElement>(".boot-sun");
  const home = document.querySelector(".brand .forelume-mark")?.getBoundingClientRect();
  tell();
  root().dataset.boot = "open";
  for (const then of waiting) then();
  waiting.clear();
  // The sun does not vanish: it goes to its place in the mark in the bar, which has the same sun.
  if (sun && home?.width && !window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
    const from = sun.getBoundingClientRect(), shift = getComputedStyle(sun).transform, y = new DOMMatrix(shift === "none" ? undefined : shift).m42;
    const dx = home.left + home.width / 2 - from.left - from.width / 2, dy = home.top + home.height * 0.375 - from.top - from.height / 2 + y;
    sun.animate([{ transform: shift, opacity: 1 }, { opacity: 1, offset: 0.75 }, { transform: `translate(${dx}px, ${dy}px) scale(${(home.width * 0.14) / from.width})`, opacity: 0 }], { duration: EXIT_MS, easing: "cubic-bezier(0.5, 0, 0.1, 1)", fill: "forwards" });
  } else if (sun) sun.style.opacity = "0";
  window.setTimeout(() => { boot?.remove(); delete root().dataset.boot; }, EXIT_MS + 40);
}

/** The first view is drawn (or there is none to draw), so the opening may lift as soon as the type it uncovers is in place. */
export function viewDrawn(): void {
  if (opened) return;
  const fonts = document.fonts?.status === "loading" ? Promise.race([document.fonts.ready, new Promise((r) => window.setTimeout(r, 900))]) : Promise.resolve();
  void fonts.then(lift);
}

if (!opened) {
  root().dataset.app = "";
  tell();
  // Never a trap: the visitor can go on at any time, and a slow network ends the wait by itself.
  document.getElementById("boot-skip")?.addEventListener("click", lift);
  window.setTimeout(lift, Math.max(0, PATIENCE_MS - performance.now()));
}
