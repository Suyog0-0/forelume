/**
 * The opening, once per page load: the skyline in index.html stays up until the first view is really drawn, then hands over.
 * Its needle stands at the number of things that have arrived, and its words name the one it waits for; neither runs by the clock.
 * There is one way forward (hold → form → open), so nothing can replay it: not StrictMode, not a page switch, not late data.
 */
const PATIENCE_MS = 7500;
const EXIT_MS = 720;
/** How long the mark takes to form before it goes to its place. */
const FORM_MS = 640;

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
  const boot = document.getElementById("boot"), sun = boot?.querySelector<HTMLElement>(".boot-sun"), logo = document.querySelector<HTMLElement>(".brand .forelume-logo");
  tell();
  const still = window.matchMedia("(prefers-reduced-motion: reduce)").matches, formed = boot && sun && logo && !still ? form(boot, sun, logo) : 0;
  if (sun && !formed) sun.style.opacity = "0";
  if (formed) root().dataset.boot = "form";
  // The ground gives way to the view, which begins to move, as the mark sets off for its place.
  window.setTimeout(() => {
    root().dataset.boot = "open";
    for (const then of waiting) then();
    waiting.clear();
  }, formed);
  window.setTimeout(() => { boot?.remove(); delete root().dataset.boot; }, formed + EXIT_MS + 40);
}

/**
 * The sun becomes the core of the mark: the rest of it is drawn around it, the name is set beside it, and the whole goes to its place in the
 * bar, where the real one takes over. It is a copy of that very one, so nothing can differ when they change places. Returns when it sets off, in ms.
 */
function form(boot: HTMLElement, sun: HTMLElement, logo: HTMLElement): number {
  const home = logo.getBoundingClientRect(), core = logo.querySelector("circle")?.getBoundingClientRect();
  if (!home.width || !core?.width) return 0;
  const copy = logo.cloneNode(true) as HTMLElement, big = Math.min(3, (window.innerWidth - 64) / home.width), rose = sun.getBoundingClientRect();
  const x = (window.innerWidth - home.width * big) / 2, y = rose.top + rose.height / 2 - (core.top + core.height / 2 - home.top) * big;
  const there = `translate(${x - home.left}px, ${y - home.top}px) scale(${big})`;
  copy.className += " boot-logo";
  copy.style.cssText = `left:${home.left}px;top:${home.top}px;width:${home.width}px;transform:${there}`;
  boot.append(copy);
  const ease = "cubic-bezier(0.23, 1, 0.32, 1)", both = { easing: ease, fill: "both" } as const;
  const from = getComputedStyle(sun).transform, up = new DOMMatrix(from === "none" ? undefined : from).m42;
  const dx = x + (core.left + core.width / 2 - home.left) * big - rose.left - rose.width / 2;
  sun.animate([{ transform: from, opacity: 1 }, { opacity: 1, offset: 0.9 }, { transform: `translate(${dx}px, ${up}px) scale(${(core.width * big) / rose.width})`, opacity: 0 }], { ...both, duration: 420 });
  copy.querySelectorAll("path").forEach((line, i) => {
    line.setAttribute("pathLength", "1"); line.style.strokeDasharray = "1 1";
    line.animate([{ strokeDashoffset: 1, fillOpacity: 0 }, { strokeDashoffset: 0 }], { ...both, duration: 420, delay: 140 + i * 70 });
  });
  copy.querySelector("circle")?.animate([{ opacity: 0 }, { opacity: 1 }], { ...both, duration: 60, delay: 350 });
  copy.querySelector("rect")?.animate([{ opacity: 0 }, { opacity: 1 }], { ...both, duration: 300, delay: FORM_MS + 300 });
  copy.querySelector(".brand-wordmark")?.animate([{ opacity: 0, transform: "translateX(-6px)" }, { opacity: 1, transform: "none" }], { ...both, duration: 380, delay: 260 });
  // Over a night sky the bar is in the night's colours, the ground here never.
  copy.animate([{ transform: there }, { transform: "none", color: getComputedStyle(logo).color }], { duration: EXIT_MS - 40, delay: FORM_MS, easing: "cubic-bezier(0.65, 0, 0.2, 1)", fill: "both" });
  return FORM_MS;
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
