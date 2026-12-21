/**
 * Where the visitor is in the Simple Weather journey, shared by the page and the scene.
 * The page's controls write here and both sides read it, so text and 3D cannot disagree.
 * It changes on every frame of a movement, so components subscribe to a derived primitive, not to all of it.
 */
import { useSyncExternalStore } from "react";
import { arriving, CH, inkFor, chapterStart, END, FILM, filmOf, follow, leaving, paceAt, panelAt, progressAt, ramp, stopFrom, stopNear, textAt, touchReader, wheelReader, type MeasureId } from "../../journey";

export type Shown = "both" | "obs" | "fc" | "diff";
export type AheadMetric = "temperature_2m" | "precipitation_probability" | "precipitation" | "wind_speed_10m";

export interface JourneyState {
  g: number;
  /** The same place as a moment of the film, in seconds. What flies goes by this, so it flies on while the view holds. */
  film: number;
  /** How far mist covers the view, 0 to 1, while the journey is taken to somewhere far off. */
  veil: number;
  shown: Shown;
  measure: MeasureId;
  metric: AheadMetric;
  /** An hour picked by hand. Moving on gives the choice back to the journey. */
  probeMs: number | null;
  /** Reduced motion: the same rests, without the way between them. */
  still: boolean;
  /** The free band of the stage per chapter on narrow screens, in px. */
  bands: Array<{ top: number; bottom: number }>;
  /** The same band's top once the opening text has shrunk to its arrival at the airport. */
  arrived: number;
  /** The browser cannot draw the scene, so the page must stand alone. */
  noScene: boolean;
  /** The aircraft has arrived and can be flown. */
  aboard: boolean;
  /** It is night in the scene, so whatever lies over it takes the dark colours. */
  night: boolean;
}

let state: JourneyState = { g: 0, film: 0, veil: 0, shown: "both", measure: "temperature", metric: "temperature_2m", probeMs: null, still: false, bands: [], arrived: 0, noScene: false, aboard: false, night: false };
const listeners = new Set<() => void>();

export const journey = {
  get: () => state,
  set(patch: Partial<JourneyState>) {
    if ((Object.keys(patch) as Array<keyof JourneyState>).every((k) => Object.is(state[k], patch[k]))) return;
    state = { ...state, ...patch };
    for (const l of listeners) l();
  },
  subscribe(listener: () => void) { listeners.add(listener); return () => { listeners.delete(listener); }; },
};

/** `pick` must return a primitive, so a component re-renders only when its own value changes. */
export function useJourney<T extends string | number | boolean | null>(pick: (s: JourneyState) => T): T {
  return useSyncExternalStore(journey.subscribe, () => pick(state));
}

/** The free band of a narrow screen at `g`. */
export function bandNow(g: number): { top: number; bottom: number } | undefined {
  const { bands, arrived } = state, i = Math.min(bands.length - 1, Math.floor(g / 2));
  if (i < 0) return undefined;
  const over = ramp(2 * i + 1, 2 * i + 2, g), from = bands[i], to = bands[i + 1] ?? from;
  const top = i === 0 ? from.top + (arrived - from.top) * ramp(0.3, 0.8, g) : from.top;
  // While the departure plays it has the whole screen, as there is nothing to read.
  const panel = panelAt(g), full = (g > 3.2 && g < 6.5) || g > 15.1 ? 1 - Math.max(panel.left, panel.right) : 0, bottom = from.bottom + (to.bottom - from.bottom) * over;
  return { top: top + (to.top - top) * over, bottom: bottom + (view + 40 - bottom) * full };
}

/** How small the temperature becomes as it settles over the airport. */
const SETTLED = 0.58;
/** How far down the view the instrument hood begins, for a seated visitor looking ahead. */
const HOOD = 0.585;
/** And the far edge of the runway, beside the waiting aircraft. */
const RUNWAY = 0.53;

// ---- From scroll to movement -----------------------------------------------------------------
// The stage is pinned, so inside it the scroll position shows nothing by itself, and the browser's own scrolling is never blocked.
// A gesture is a request: onward or back, to the next stop. The film then plays there by the clock, with no hand needed. While it plays,
// turning round takes it back, and one more gesture onward is kept for afterwards; further ones are dropped, so nothing piles up.
// Wheel, finger and keys are read where they happen, not from how far the page moved, so they work at either end of it and on every
// device alike. When the page is quiet its scroll position is put where the journey is going.
// Far jumps (the bar, Home and End, the scrollbar) are not played fast: the view goes under mist and comes back there.

const QUIET_MS = 150;
/** Scroll that stands for a second of the film: the track is as long as the film. */
const PX = 120;
/** Asked again the same way within this long (ms), it is still the same wish. */
const SAME_MS = 900;
/** Further back than this, in seconds, it cuts: nobody wants to watch a whole landing backwards. */
const REWIND = 20;
/** The way home begins only from here, at rest, never because someone hurried through what comes before it. */
const GATE = 14.07;
/** How much of the last view is added to the track, so that the page below cannot come up before the film is over. */
const TAIL = 0.5;
export const trackOf = `calc(${Math.round(FILM * PX)}px + var(--stage-h) * ${1 + TAIL})`;
/** Asked to go further than this, in seconds, by a button, it cuts. */
const CUT = 9;

const TOUCHES = ["touchstart", "touchmove", "touchend", "touchcancel"] as const;

let view = 1;
/** Where the film is, how fast it runs, and where it has been asked to be. */
let at = 0, speed = 0, aim = 0;
/** The moment being cut to, and whether it may be shown yet. */
let cut: number | null = null, held = false;
/** When it was last asked to go somewhere, the stop on the way it will not wait at because one more was asked for, and since when it stands still. */
let askedAt = -Infinity, passing: number | null = null, stoodAt = 0;
/** 1 once the movement has come to rest. Text caught halfway in or out then finishes, so none is left half there. */
let calm = 0;
let raf = 0, last = 0;
let synced: number | null = null, lastY = 0;
let onMove: () => void = () => {};

const end = () => Math.round(FILM * PX + view * TAIL);
const homeOf = (t: number) => (t >= FILM - 0.02 ? end() : Math.round(t * PX));

/** True when this scroll position was set by the journey, not by the visitor. */
export const wasSynced = (y: number) => synced !== null && Math.abs(y - synced) < 2;
const sync = (t = at) => {
  const y = homeOf(t);
  if ((window.scrollY > end() + 1 && at >= FILM - 0.02) || Math.abs(window.scrollY - y) < 1) return;
  synced = lastY = y;
  window.scrollTo({ top: y, behavior: "instant" });
};

const show = (t: number) => { at = t; journey.set({ film: t, g: progressAt(t) }); };
const busy = () => cut !== null || state.veil > 0 || (!state.still && (at !== aim || speed !== 0 || calm < 1));
/**
 * One step of the journey, once a frame whoever asks first. The scene asks before it draws, so text and camera always show the same moment.
 * True while it is under way.
 */
export function advance(now: number): boolean {
  if (now === last || !busy()) return busy();
  // Counted in frames shown, so a stall pauses the film rather than skipping part of it.
  const dt = last && now - last < 250 ? Math.min(0.05, (now - last) / 1000) : 1 / 60;
  last = now;
  if (cut !== null) {
    const veil = Math.min(1, state.veil + dt / 0.3);
    journey.set({ veil });
    if (veil === 1 && !held) { aim = cut; speed = 0; calm = 1; cut = null; show(aim); sync(); }
  } else {
    if (state.veil > 0) journey.set({ veil: Math.max(0, state.veil - dt / 0.7) });
    const next = follow(at, speed, aim, dt, paceAt(at, aim < at));
    speed = next.speed;
    if (Math.abs(aim - next.at) < 2e-3 && Math.abs(speed) < 4e-3) { next.at = aim; speed = 0; }
    if (next.at !== aim) stoodAt = now;
    if (passing !== null && (passing - next.at) * (aim - next.at) <= 0) passing = null;
    const slow = Math.abs(speed) < 0.03 && Math.abs(aim - next.at) < 0.02;
    calm = slow ? Math.min(1, calm + dt / 0.35) : Math.max(0, calm - dt / 0.15);
    show(next.at);
  }
  onMove();
  return true;
}
const run = () => { if (!raf && busy()) raf = requestAnimationFrame((now) => { raf = 0; advance(now); run(); }); };

/** Straight there, with nothing on the way. */
const place = (t: number) => { cut = null; speed = 0; calm = 1; aim = t; show(t); onMove(); };
/** To a moment of the film: played at its own pace when it is near, under mist when it is far. */
function goTo(t: number) {
  if (state.probeMs !== null) journey.set({ probeMs: null });
  if (state.still) { place(t); sync(); return; }
  if (Math.abs(t - at) > CUT) cut = t; else { cut = null; aim = t; }
  run();
}
/** Onward (1) or back (-1) to the next stop. */
function ask(dir: number) {
  const now = performance.now(), going = Math.sign((cut ?? aim) - at);
  if (state.probeMs !== null) journey.set({ probeMs: null });
  let to: number;
  if (going === dir) {
    const next = progressAt(cut ?? aim);
    if (passing !== null || cut !== null || now - askedAt < SAME_MS || (dir > 0 && Math.abs(next - GATE) < 1e-6)) return;
    to = stopFrom(next, dir); passing = aim;
  } else { to = stopFrom(state.g, dir, state.still); passing = null; }
  askedAt = now;
  const t = filmOf(to);
  held = false;
  if (state.still) { place(t); sync(); return; }
  if (t < at - REWIND) cut = t; else { cut = null; aim = t; }
  run();
}
/** Go to a point of the journey, e.g. from the chapter bar or an hour button. */
export function travel(g: number) { held = false; passing = null; askedAt = performance.now(); goTo(filmOf(g)); }

/** Plays the journey from native scroll over the pinned stage inside `root`. Returns its cleanup. */
export function trackJourney(root: HTMLElement): () => void {
  const reduce = window.matchMedia("(prefers-reduced-motion: reduce)");
  const bodies = [...root.querySelectorAll<HTMLElement>(".ch-body")];
  const fills = [...root.querySelectorAll<HTMLElement>("[data-fill]")];
  const shown: string[] = [];
  const runwayNote = root.querySelector<HTMLElement>(".ch-report .ch-note");
  let runwayLow = false;
  let wide = false; // text beside the view, not above or below it
  let lift = 0; // how far the temperature rises into the room its neighbours leave

  /** Text leaves upward and arrives from below, one line after another, on the same clock as the camera. */
  const paint = () => {
    if (state.noScene) return;
    const whole = (v: number) => v + (Math.round(v) - v) * calm;
    bodies.forEach((body, i) => {
      const into = whole(arriving(state.g, i)), out = whole(leaving(state.g, i));
      const clear = 1 - state.veil, key = `${into.toFixed(3)}|${out.toFixed(3)}|${clear.toFixed(3)}|${i === 0 ? Math.min(1, state.g).toFixed(3) : ""}`;
      if (shown[i] === key) return;
      shown[i] = key;
      body.dataset.held = "";
      // A line React adds while its chapter is away must be away too.
      body.style.opacity = into > 0 && out < 1 ? (clear === 1 ? "" : clear.toFixed(3)) : "0";
      const lines = [...body.children] as HTMLElement[];
      lines.forEach((el, k) => {
        const lag = Math.min(0.5, k * 0.085);
        const a = ramp(lag, lag + 0.5, into), b = ramp(lag * 0.5, lag * 0.5 + 0.7, out);
        el.style.opacity = (a * (1 - b)).toFixed(3);
        const y = state.still ? 0 : (1 - a) * (34 + k * 6) - b * (26 + k * 3);
        el.style.transform = Math.abs(y) < 0.05 ? "" : `translate3d(0, ${y.toFixed(2)}px, 0)`;
      });
      if (i === 0) settle0(body, out);
    });
    // Beside the waiting aircraft the last line of the report reaches down to the runway.
    runwayNote?.toggleAttribute("data-away", runwayLow && state.g > 2.75 && state.g < 3.9);
    fills.forEach((el, i) => { el.style.transform = `scaleX(${Math.min(1, Math.max(0, (state.g - 2 * i + 0.5) / 2)).toFixed(3)})`; });
  };
  onMove = paint;

  /**
   * The opening, between the wide view and the airport. The temperature is one element throughout: it holds its size
   * while the view moves off, then shrinks to the head of the text and the place it was measured at is set beneath it.
   */
  const settle0 = (body: HTMLElement, out: number) => {
    const g = Math.min(1, state.g);
    body.querySelectorAll<HTMLElement>("[data-early]").forEach((el, k) => {
      const gone = ramp(0.05 + k * 0.035, 0.27 + k * 0.035, g);
      el.style.opacity = ((1 - gone) * (1 - out)).toFixed(3);
      el.style.transform = gone === 0 || state.still ? "" : `translate3d(0, ${(-18 * gone).toFixed(2)}px, 0)`;
      el.style.visibility = gone === 1 ? "hidden" : "";
    });
    const temp = body.querySelector<HTMLElement>(".sw-temp"), k = ramp(0.32, 0.76, g);
    if (temp) temp.style.transform = k === 0 ? "" : `translateY(${(-lift * k).toFixed(1)}px) scale(${(1 + (SETTLED - 1) * k).toFixed(4)})`;
    body.querySelectorAll<HTMLElement>(".ch-place > *").forEach((el, i) => {
      const a = ramp(0.62 + i * 0.045, 0.84 + i * 0.045, g);
      el.style.opacity = a.toFixed(3);
      el.style.transform = a === 1 || state.still ? "" : `translate3d(0, ${((1 - a) * 18).toFixed(2)}px, 0)`;
    });
  };

  lastY = window.scrollY;
  let handAt = -Infinity; // when the page was last moved by a wheel or a key
  let fingers = 0, touched = false, pinched = false; // `touched` lasts through the momentum after a swipe
  let quiet = 0;
  const readWheel = wheelReader(), finger = touchReader();
  const below = () => window.scrollY > end() + 1;
  const ours = () => !state.noScene && !below();
  const stood = (now: number) => (cut === null && at === aim ? now - stoodAt : -1);
  /** Something under the hand that scrolls that way itself, or that takes the keys or the drag for its own use. */
  const taken = (target: EventTarget | null, dir: number) => {
    for (let el = target instanceof Element ? target : null; el && el !== document.body; el = el.parentElement) {
      if (el.matches("input, select, textarea, dialog, [contenteditable]")) return true;
      const room = el.scrollHeight - el.clientHeight;
      if (room > 1 && (dir > 0 ? el.scrollTop < room - 1 : el.scrollTop > 1) && /auto|scroll/.test(getComputedStyle(el).overflowY)) return true;
    }
    return false;
  };

  const onScroll = () => {
    const y = window.scrollY, dy = y - lastY;
    lastY = y;
    if (wasSynced(y) || state.noScene) return;
    synced = null;
    if (dy === 0) return;
    window.clearTimeout(quiet);
    quiet = window.setTimeout(settle, QUIET_MS);
    if (below() && at === FILM && cut === null) { stoodAt = performance.now(); return; } // the page below, with the last view above it
    if (touched || performance.now() - handAt < 900) {
      // What a hand wants is read below. The page may only not run to its end before the film does; under a finger it is left alone.
      if (fingers === 0 && (y > end() - 1 ? at < FILM : !touched && Math.abs(y - homeOf(aim)) > view * TAIL)) sync(cut ?? aim);
      return;
    }
    // The scrollbar, or the browser itself: this one does say where. The nearest stop to it, under mist until it is let go.
    const near = filmOf(stopNear(y / PX, state.still));
    if (state.still) { if (near !== at) place(near); return; }
    if (near === at) { cut = null; aim = at; } else { cut = near; held = true; }
    run();
  };
  const settle = () => {
    if (fingers > 0) return;
    touched = held = false;
    if (!below()) sync(cut ?? aim);
    run();
  };

  const onWheel = (e: WheelEvent) => {
    if (e.ctrlKey || state.noScene) return; // pinching
    const now = performance.now(), dir = readWheel(e.deltaY * (e.deltaMode === 1 ? 30 : e.deltaMode === 2 ? view : 1), now, below() ? -1 : stood(now));
    handAt = now; touched = false;
    if (dir !== 0 && !below() && !taken(e.target, dir)) ask(dir);
  };
  const onKey = (e: KeyboardEvent) => {
    if (e.defaultPrevented || e.altKey || e.ctrlKey || e.metaKey || state.noScene) return;
    const dir = e.key === "ArrowDown" || e.key === "PageDown" || (e.key === " " && !e.shiftKey) ? 1 : e.key === "ArrowUp" || e.key === "PageUp" || e.key === " " ? -1 : 0;
    const jump = e.key === "Home" ? 0 : e.key === "End" ? FILM : null;
    if ((dir === 0 && jump === null) || taken(e.target, dir) || (e.key === " " && e.target instanceof Element && e.target.closest("button, a, summary"))) return;
    if (jump === FILM && (at === FILM || below())) return;
    if (jump === null && below()) return;
    handAt = performance.now();
    if (jump !== null) { held = false; passing = null; goTo(jump); } else if (!e.repeat || stood(handAt) > 500) ask(dir);
  };
  const onTouch = (e: TouchEvent) => {
    const t = e.touches[0] ?? e.changedTouches[0], was = fingers;
    fingers = e.touches.length;
    if (fingers > 1) pinched = true; // two fingers look closer, they do not travel
    if (e.type === "touchstart" && was === 0) { touched = true; pinched = !ours(); finger.down(t.clientX, t.clientY, e.timeStamp); }
    const dir = pinched ? 0 : e.type === "touchmove" ? finger.move(t.clientX, t.clientY) : e.type === "touchend" ? finger.up(e.timeStamp) : 0;
    if (dir !== 0 && ours() && !taken(e.target, dir)) ask(dir);
    if (fingers === 0) { window.clearTimeout(quiet); quiet = window.setTimeout(settle, QUIET_MS * 2); }
  };

  const measure = () => {
    const stage = root.querySelector<HTMLElement>(".ch-stage");
    const was = view;
    view = Math.max(1, stage?.offsetHeight ?? 1);
    const nav = parseFloat(getComputedStyle(document.documentElement).getPropertyValue("--nav-room")) || 0;
    // Where the text stands in the stage, with room to breathe between it and the view.
    const from = stage?.getBoundingClientRect().top ?? 0, topOf = (el: Element | null | undefined) => (el?.getBoundingClientRect().top ?? from) - from, AIR = 22;
    const bands = bodies.map((el, i) => (i === 0 || i === CH.return ? { top: Math.min(topOf(el) + el.offsetHeight + AIR, view - nav - 56), bottom: view - nav } : { top: 112, bottom: Math.max(170, topOf(el) - AIR - 8) }));
    const temp = root.querySelector<HTMLElement>(".sw-temp"), place = root.querySelector<HTMLElement>(".ch-place");
    wide = bodies.length > 0 && getComputedStyle(bodies[CH.report].parentElement!).alignItems !== "end";
    lift = wide && temp ? temp.offsetTop + topOf(temp.offsetParent) - topOf(bodies[0].firstElementChild) : 0;
    if (temp && place) place.style.top = `${temp.offsetTop - lift + temp.offsetHeight * SETTLED + 14}px`;
    // At the airport the caption of the picture stands low, on the grass before the runway, clear of the buildings.
    if (temp && place) place.style.setProperty("--caption-top", `${(view * 0.75 - topOf(bodies[0]) - (topOf(place.offsetParent) - topOf(bodies[0].firstElementChild)) - parseFloat(place.style.top)).toFixed(0)}px`);
    runwayLow = wide && !!runwayNote && runwayNote.offsetTop + runwayNote.offsetHeight / 2 > view * RUNWAY;
    // Ahead, the hood of the instrument panel crosses the view: lines that reach below it lie on dark.
    for (const i of [CH.ahead, CH.week]) for (const line of (bodies[i]?.children ?? []) as Iterable<HTMLElement>) for (const el of [line, ...line.querySelectorAll<HTMLElement>("li")]) {
      el.toggleAttribute("data-on-dark", wide && line.offsetTop + topOf(el) - topOf(line) + el.offsetHeight / 2 > view * HOOD);
    }
    journey.set({ bands, arrived: Math.min(view - 190, (temp && place ? topOf(place.offsetParent) + temp.offsetTop + temp.offsetHeight * SETTLED + 14 + place.offsetHeight : 0) + AIR) });
    if (was !== view && fingers === 0) sync(cut ?? aim);
  };
  const onReduce = () => { journey.set({ still: reduce.matches }); if (reduce.matches) { journey.set({ veil: 0 }); place(filmOf(stopNear(at, true))); sync(); } shown.length = 0; paint(); };
  // Tabbing can reach a chapter before the scroll does: go straight there, so focus is never on unseen text.
  const onFocus = (e: FocusEvent) => {
    const body = (e.target as Element).closest<HTMLElement>(".ch-body");
    if (!body || state.noScene) return;
    const i = bodies.indexOf(body);
    if (textAt(state.g, i) > 0.95 && window.scrollY <= end() + 1) return;
    journey.set({ probeMs: null });
    place(filmOf(chapterStart(i)));
    synced = lastY = homeOf(at);
    window.scrollTo({ top: synced, behavior: "instant" });
  };

  const ro = new ResizeObserver(measure);
  ro.observe(root);
  bodies.forEach((el) => ro.observe(el));
  measure();
  // Arriving with a scroll position already (reload, back): be there, without playing the way.
  journey.set({ still: reduce.matches });
  lastY = window.scrollY;
  place(filmOf(stopNear(lastY / PX, reduce.matches)));
  paint();
  root.addEventListener("focusin", onFocus);
  window.addEventListener("scroll", onScroll, { passive: true });
  window.addEventListener("wheel", onWheel, { passive: true });
  window.addEventListener("keydown", onKey);
  for (const kind of TOUCHES) window.addEventListener(kind, onTouch, { passive: true });
  reduce.addEventListener("change", onReduce);
  const offScene = journey.subscribe(() => { if (state.noScene) bodies.forEach((b) => { b.style.opacity = ""; for (const el of b.children) (el as HTMLElement).style.cssText = ""; }); });
  return () => {
    ro.disconnect();
    offScene();
    cancelAnimationFrame(raf);
    window.clearTimeout(quiet);
    raf = 0; at = speed = aim = last = 0; askedAt = -Infinity; passing = null; cut = null; held = false; synced = null; onMove = () => {};
    root.removeEventListener("focusin", onFocus);
    window.removeEventListener("scroll", onScroll);
    window.removeEventListener("wheel", onWheel);
    window.removeEventListener("keydown", onKey);
    for (const kind of TOUCHES) window.removeEventListener(kind, onTouch);
    reduce.removeEventListener("change", onReduce);
    journey.set({ g: 0, film: 0, veil: 0, probeMs: null });
  };
}

// ---- Ink from the picture behind it -----------------------------------------------------------
// In the light theme each piece of text takes dark or pale ink from what is actually drawn behind it, read from the frame a few
// times a second (`stage.ts`). Rules by theme, sun or layout could not know where a ridge, the city or the cabin lies behind a line.
// Each ink is judged (by APCA, see `inkFor`) against the part of the backdrop that is worst for it, its darkest or brightest fifth.
// Each element that holds text of its own is judged alone, so a heading over the sky is not darkened by the cabin far below it.
// A chapter, the reference table and the bar are judged whole as well. Text where the two inks are a close call follows its chapter or
// table, so neighbours on like ground agree; text plainly over a pillar, the hood or the sky takes its own.
const WHOLE = ".ch-body, .ch-ref, .ch-bar, .ch-stage svg, .ch-stage .ch-bar-track, .ch-stage .segmented-thumb";
const SW = 240, SH = 150;
const holdsText = (el: Element | null) => !!el && [...el.childNodes].some((n) => n.nodeType === Node.TEXT_NODE && n.textContent?.trim());
// A span within a run of text (a unit, a time) goes with the run, so it keeps a colour the run has, as a source's. A wrapper such as
// a <strong> whose only children are spans of text is a run too.
const PHRASE = /^(STRONG|B|EM|I|SPAN|SMALL|TIME|MARK)$/;
const isRun = (el: Element | null) => !!el && (holdsText(el) || (PHRASE.test(el.tagName) && el.children.length > 0 && [...el.children].every(holdsText)));
const inked = (el: Element) => el.matches(WHOLE) || (isRun(el) && !isRun(el.parentElement));
const LINEAR = Array.from({ length: 256 }, (_, i) => (i / 255) ** 2.4); // APCA's own transfer
let worker: Worker | null | undefined, waiting: HTMLCanvasElement | null = null;
const dark = () => document.documentElement.dataset.theme === "dark";

/**
 * Takes the frame just drawn on `canvas` (in the same task, before the browser shows it) and, once a worker has read it, sets `data-ink`
 * on the text over it. Reading the canvas back on the main thread would stall the frame on the GPU.
 */
export function inkFrom(canvas: HTMLCanvasElement) {
  if (waiting || dark() || !canvas.width) return;
  worker ??= typeof OffscreenCanvas === "undefined" ? null : new Worker(new URL("./inkWorker.ts", import.meta.url), { type: "module" });
  if (!worker) return; // shortcut: browsers without OffscreenCanvas (Safari before 16.4) keep the stage-wide ink
  const to = worker;
  to.onmessage = (e: MessageEvent<Uint8ClampedArray>) => { const c = waiting; waiting = null; if (c && !dark()) inkOver(e.data, c); };
  waiting = canvas;
  createImageBitmap(canvas, { resizeWidth: SW, resizeHeight: SH, resizeQuality: "low" })
    .then((frame) => to.postMessage(frame, [frame]))
    .catch(() => { waiting = null; }); // a lost context or a hidden page: the ink stays as it was
}

function inkOver(px: Uint8ClampedArray, canvas: HTMLCanvasElement) {
  const c = canvas.getBoundingClientRect(), paper = 0.87; // where the canvas is clear the light page shows
  const ys: number[] = [];
  for (const el of document.querySelectorAll<HTMLElement | SVGElement>(".ch-stage *")) {
    if (!inked(el)) continue;
    const r = el.getBoundingClientRect();
    const x0 = Math.max(0, Math.floor(((r.left - c.left) / c.width) * SW)), x1 = Math.min(SW, Math.ceil(((r.right - c.left) / c.width) * SW));
    const y0 = Math.max(0, Math.floor(((r.top - c.top) / c.height) * SH)), y1 = Math.min(SH, Math.ceil(((r.bottom - c.top) / c.height) * SH));
    if (x1 <= x0 || y1 <= y0) continue;
    ys.length = 0;
    for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) {
      const i = (y * SW + x) * 4, a = px[i + 3] / 255;
      ys.push(a * (0.2126729 * LINEAR[px[i]] + 0.7151522 * LINEAR[px[i + 1]] + 0.072175 * LINEAR[px[i + 2]]) + (1 - a) * paper);
    }
    ys.sort((p, q) => p - q);
    const lo = ys[Math.floor(ys.length * 0.2)], hi = ys[Math.floor(ys.length * 0.8)], ink = inkFor(lo, hi, el.dataset.ink);
    if (!el.matches(WHOLE) && inkFor(lo, hi, "pale") !== inkFor(lo, hi, "dark")) delete el.dataset.ink; // a close call
    else if (el.dataset.ink !== ink) el.dataset.ink = ink;
  }
}
