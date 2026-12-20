/**
 * Where the visitor is in the Simple Weather journey, shared by the page and the scene.
 * The page's controls write here and both sides read it, so text and 3D cannot disagree.
 * It changes on every frame of a movement, so components subscribe to a derived primitive, not to all of it.
 */
import { useSyncExternalStore } from "react";
import { alongAt, alongOf, arriving, CH, chapterStart, END, follow, glide, leaving, NUDGE_PX, panelAt, playTime, progressAt, ramp, restFrom, restIndex, RESTS, sail, stepsFor, textAt, WAY, wayTo, type MeasureId } from "../../journey";

export type Shown = "both" | "obs" | "fc" | "diff";
export type AheadMetric = "temperature_2m" | "precipitation_probability" | "precipitation" | "wind_speed_10m";

export interface JourneyState {
  g: number;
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

let state: JourneyState = { g: 0, shown: "both", measure: "temperature", metric: "temperature_2m", probeMs: null, still: false, bands: [], arrived: 0, noScene: false, aboard: false, night: false };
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
// The stage is pinned, so inside it the scroll position shows nothing by itself, and the browser's scroll is never held, slowed
// or fought. What it means depends on the hand.
// A wheel or trackpad has no place, only pushes: a gesture picks the next rest, time plays the way there, and once the hand is off
// the scroll position is put where that rest lives. Scrolling on meanwhile plays it faster.
// A finger, or a hand on the scrollbar, is on the page itself: the journey goes as far as the page goes, both ways, and stops when it stops.

/** Wheel scrolling that earns a further rest, in stage heights. */
const SPAN = 1.35;
const QUIET_MS = 150;
/** A browser eases the page along for a moment after a wheel notch or a key. Scrolling later than this is no longer theirs. */
const PUSH_MS = 600;
/** A phone on its side is so low that a screen of scroll is no distance, so none counts as less than this, in px. The track has the same floor. */
export const LEAST_SCREEN = 640;

let view = 1;
let goal = 0;
let speed = 0;
/** What is being played. Near trips run along the way; far ones go straight through, as slowing at every rest would only pump. */
let move: { way?: (t: number) => number; far?: ReturnType<typeof glide>; t: number; secs: number; from: number } | null = null;
/** Scrolling on while a movement plays, as extra speed that wears off. */
let hurry = 0;
/** Where the journey is along its way and how fast it goes; and, when the page itself is held (`touch`), where it has been taken. */
let touch = false, along = 0, drift = 0, aim = 0;
/** 1 once a finger's movement has come to rest. Text caught halfway in or out then finishes, so none is left half there. */
let calm = 0;
let raf = 0;
let last = 0;
let synced: number | null = null;
let onMove: () => void = () => {};

const span = () => view * SPAN;
const screen = () => Math.max(view, LEAST_SCREEN);
const end = () => screen() * WAY[WAY.length - 1];
const homeOf = (g: number) => Math.round(WAY[restIndex(g)] * screen());

/** True when this scroll position was set by the journey, not by the visitor. */
export const wasSynced = (y: number) => synced !== null && Math.abs(y - synced) < 2;
const sync = () => {
  const y = touch && !move ? Math.round(wayTo(along) * screen()) : homeOf(goal);
  if (window.scrollY > end() + 1 || Math.abs(window.scrollY - y) < 1) return;
  synced = y;
  window.scrollTo({ top: y, behavior: "instant" });
};

const following = () => touch && !move && !state.still && (along !== aim || drift !== 0 || calm < 1);
/** One step of the journey, once a frame whoever asks first. The scene asks before it draws, so text and camera always show the same moment. */
export function advance(now: number) {
  if (now === last || (!move && !following())) return;
  // Counted in frames shown, so a stall pauses the movement rather than skipping part of it.
  const dt = last && now - last < 250 ? Math.min(0.05, (now - last) / 1000) : 1 / 60;
  last = now;
  if (move) {
    calm = 0;
    hurry *= Math.exp(-2.4 * dt);
    move.t += dt * (1 + Math.min(1, hurry));
    const was = along;
    if (move.t >= move.secs) { move = null; speed = drift = hurry = 0; calm = 1; along = aim = alongOf(goal); journey.set({ g: goal }); }
    else if (move.way) { along = move.way(move.t); drift = (along - was) / dt; const g = progressAt(along); speed = (g - state.g) / dt; journey.set({ g }); }
    else if (move.far) { const next = move.far(move.t); speed = next.speed; along = alongOf(next.g); drift = Math.max(-2, Math.min(2, (along - was) / dt)); journey.set({ g: next.g }); }
  } else {
    ({ at: along, speed: drift } = follow(along, drift, aim, dt));
    if (Math.abs(aim - along) < 2e-4 && Math.abs(drift) < 2e-3) { along = aim; drift = 0; }
    const slow = Math.abs(drift) < 0.02 && Math.abs(aim - along) < 0.01;
    calm = slow ? Math.min(1, calm + dt / 0.35) : Math.max(0, calm - dt / 0.15);
    goal = RESTS[Math.round(along)];
    journey.set({ g: progressAt(along) });
  }
  onMove();
}
const run = () => { if (!raf && (move || following())) raf = requestAnimationFrame((now) => { raf = 0; advance(now); run(); }); };

function head(to: number) {
  if (to === goal && (move || state.g === to)) return;
  goal = to;
  journey.set({ probeMs: null });
  if (state.still) { move = null; speed = 0; along = aim = alongOf(to); journey.set({ g: to }); onMove(); return; }
  const secs = playTime(state.g, to), there = alongOf(to);
  move = { t: 0, secs, from: state.g, ...(Math.abs(there - along) > 2.01 ? { far: glide(state.g, speed, to, secs) } : { way: sail(along, drift, there, secs) }) };
  run();
}

/** Go to a point of the journey, e.g. from the chapter bar or an hour button. */
export function travel(g: number) {
  head(g);
  sync();
}

/** Plays the journey from native scroll over the pinned stage inside `root`. Returns its cleanup. */
export function trackJourney(root: HTMLElement): () => void {
  const reduce = window.matchMedia("(prefers-reduced-motion: reduce)");
  const bodies = [...root.querySelectorAll<HTMLElement>(".ch-body")];
  const fills = [...root.querySelectorAll<HTMLElement>("[data-fill]")];
  const bar = root.querySelector(".ch-bar");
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
      const key = `${into.toFixed(3)}|${out.toFixed(3)}|${i === 0 ? Math.min(1, state.g).toFixed(3) : ""}`;
      if (shown[i] === key) return;
      shown[i] = key;
      body.dataset.held = "";
      // A line React adds while its chapter is away must be away too.
      body.style.opacity = into > 0 && out < 1 ? "" : "0";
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
    // The bar lies low in the view, which is the dark of the cabin for as long as the visitor is seated in it.
    // Looking out of the side window it lies on the sunlit sill first. At the airport, and beside the waiting aircraft, it lies over the runway.
    bar?.toggleAttribute("data-on-dark", wide && ((state.g > 9.4 && state.g < 15.26) || (state.g > 0.6 && state.g < 1.4) || (state.g > 2.75 && state.g < 3.9)));
    // Beside the waiting aircraft the last line of the report reaches down to the runway.
    runwayNote?.toggleAttribute("data-on-dark", runwayLow && state.g > 2.75 && state.g < 3.9);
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

  let lastY = window.scrollY;
  let lastAt = 0;
  let from = lastY;      // where this gesture began
  let dir = 0;
  let taken = 0;         // rests this gesture has already been given
  let touching = false;
  let pushed = -Infinity; // the last wheel notch or scrolling key
  let wheelLow = 0;
  let quiet = 0;

  const begin = (y: number) => { from = y; taken = 0; };
  const onScroll = () => {
    const y = window.scrollY;
    if (wasSynced(y)) { lastY = y; from = y; return; }
    synced = null;
    const dy = y - lastY, now = performance.now();
    if (dy === 0) return;
    const outside = lastY > end() + 1;
    if (now - lastAt > QUIET_MS || Math.sign(dy) !== dir) begin(lastY);
    dir = Math.sign(dy); lastAt = now; lastY = y;
    window.clearTimeout(quiet);
    quiet = window.setTimeout(settle, QUIET_MS);

    if (touching || now - pushed > PUSH_MS) {
      if (state.probeMs !== null && Math.abs(y - from) > NUDGE_PX) journey.set({ probeMs: null });
      // From wherever it is, however fast it is going.
      touch = true; move = null; speed = 0; hurry = 0;
      aim = alongAt(y / screen());
      if (!state.still) { run(); return; }
      along = aim; goal = RESTS[Math.round(aim)];
      if (goal !== state.g) { journey.set({ g: goal }); onMove(); }
      return;
    }
    touch = false;
    if (y >= end() - 1) { head(END); begin(y); return; }
    if (y <= 0) { head(0); begin(y); return; }
    // Coming back up out of the page below: land on the last view first.
    if (outside) { begin(end() - span() * 0.5); return; }

    const onward = move && Math.sign(goal - move.from) === dir, steps = Math.abs(stepsFor(y - from, span()));
    if (onward) hurry = Math.min(1.4, hurry + Math.abs(dy) / view);
    if (steps <= taken) return;
    // Still the same intention: what is under way is played faster. Only once most of it has been seen does more scrolling mean the next.
    if (onward && move && move.t > 0 && move.t < move.secs * 0.55) return;
    taken = steps;
    // Turning round halfway goes back to the rest just left, not the one before it.
    head(restFrom(onward ? goal : state.g, dir));
  };
  const settle = () => { if (!touching && !touch) { begin(window.scrollY); sync(); } };

  // A fresh flick while the last one is still coasting is a new gesture; scroll events alone cannot tell.
  const onWheel = (e: WheelEvent) => {
    pushed = performance.now();
    const force = Math.abs(e.deltaY);
    if (force > wheelLow * 2.5 + 18 && performance.now() - lastAt < QUIET_MS && wheelLow > 0) { begin(window.scrollY); wheelLow = force; }
    wheelLow = performance.now() - lastAt > QUIET_MS ? force : Math.min(wheelLow || force, force);
  };
  const onKey = (e: KeyboardEvent) => { if (/^(Arrow(Up|Down)|Page(Up|Down)|Home|End| )$/.test(e.key)) pushed = performance.now(); };
  const onTouch = (e: TouchEvent) => {
    touching = e.touches.length > 0;
    pushed = -Infinity;
    if (!touching) { window.clearTimeout(quiet); quiet = window.setTimeout(settle, QUIET_MS * 2); }
  };

  const measure = () => {
    const stage = root.querySelector<HTMLElement>(".ch-stage");
    const was = view;
    view = Math.max(1, stage?.offsetHeight ?? 1);
    const nav = parseFloat(getComputedStyle(document.documentElement).getPropertyValue("--nav-room")) || 0;
    // Where the text stands in the stage, with room to breathe between it and the view.
    const from = stage?.getBoundingClientRect().top ?? 0, topOf = (el: Element | null | undefined) => (el?.getBoundingClientRect().top ?? from) - from, AIR = 22;
    const bands = bodies.map((el, i) => (i === 0 ? { top: Math.min(topOf(el) + el.offsetHeight + AIR, view - nav - 56), bottom: view - nav } : { top: 24, bottom: Math.max(170, topOf(el) - AIR - 8) }));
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
    if (was !== view) sync();
  };
  const onReduce = () => { journey.set({ still: reduce.matches }); if (reduce.matches) { move = null; speed = 0; drift = 0; along = aim; journey.set({ g: goal }); } shown.length = 0; paint(); };
  // Tabbing can reach a chapter before the scroll does: go straight there, so focus is never on unseen text.
  const onFocus = (e: FocusEvent) => {
    const body = (e.target as Element).closest<HTMLElement>(".ch-body");
    if (!body || state.noScene) return;
    const i = bodies.indexOf(body);
    if (textAt(state.g, i) > 0.95 && window.scrollY <= end() + 1) return;
    move = null; speed = 0; goal = chapterStart(i); along = aim = alongOf(goal); drift = 0; calm = 1;
    journey.set({ g: goal, probeMs: null });
    paint();
    synced = homeOf(goal);
    window.scrollTo({ top: synced, behavior: "instant" });
  };

  const ro = new ResizeObserver(measure);
  ro.observe(root);
  bodies.forEach((el) => ro.observe(el));
  measure();
  // Arriving with a scroll position already (reload, back): be there, without playing the way.
  touch = window.matchMedia("(pointer: coarse)").matches; along = aim = alongAt(window.scrollY / screen()); drift = 0; calm = 1;
  goal = RESTS[Math.round(along)];
  journey.set({ g: touch && !reduce.matches ? progressAt(along) : goal, still: reduce.matches });
  paint();
  root.addEventListener("focusin", onFocus);
  window.addEventListener("scroll", onScroll, { passive: true });
  window.addEventListener("wheel", onWheel, { passive: true });
  window.addEventListener("keydown", onKey);
  window.addEventListener("touchstart", onTouch, { passive: true });
  window.addEventListener("touchend", onTouch, { passive: true });
  window.addEventListener("touchcancel", onTouch, { passive: true });
  reduce.addEventListener("change", onReduce);
  const offScene = journey.subscribe(() => { if (state.noScene) bodies.forEach((b) => { b.style.opacity = ""; for (const el of b.children) (el as HTMLElement).style.cssText = ""; }); });
  return () => {
    ro.disconnect();
    offScene();
    cancelAnimationFrame(raf);
    window.clearTimeout(quiet);
    raf = 0; move = null; speed = 0; hurry = 0; touch = false; along = aim = drift = 0; goal = 0; last = 0; synced = null; onMove = () => {};
    root.removeEventListener("focusin", onFocus);
    window.removeEventListener("scroll", onScroll);
    window.removeEventListener("wheel", onWheel);
    window.removeEventListener("keydown", onKey);
    window.removeEventListener("touchstart", onTouch);
    window.removeEventListener("touchend", onTouch);
    window.removeEventListener("touchcancel", onTouch);
    reduce.removeEventListener("change", onReduce);
    journey.set({ g: 0, probeMs: null });
  };
}
