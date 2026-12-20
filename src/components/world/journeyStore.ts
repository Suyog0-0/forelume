/**
 * Where the visitor is in the Simple Weather journey, shared by the page and the scene.
 * The page's controls write here and both sides read it, so text and 3D cannot disagree.
 * It changes on every frame of a movement, so components subscribe to a derived primitive, not to all of it.
 */
import { useSyncExternalStore } from "react";
import { arriving, asked, CH, chapterStart, END, FILM, filmOf, follow, HANDS, leaving, NUDGE_PX, panelAt, progressAt, ramp, restFrom, RESTS, textAt, type Hand, type MeasureId } from "../../journey";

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
/** Where the foot of a wide view is dark: the airport, the runway going out, the cabin, the runway coming home. The bar lies there. */
const DARK_FOOT = [[0.6, 1.4], [2.75, 4.44], [5.6, 15.2], [16.33, 17.72]] as const;
/** And the far edge of the runway, beside the waiting aircraft. */
const RUNWAY = 0.53;

// ---- From scroll to movement -----------------------------------------------------------------
// The stage is pinned, so inside it the scroll position shows nothing by itself, and the browser's own scrolling is never blocked.
// Scroll says which way and how far; the film says how fast. Every hand moves the moment asked for, never more than a second or so beyond
// the one on show, and the journey follows at the film's own pace. When the hand is off, the scroll position is put where the journey is.
// Far jumps (the bar, Home and End, the scrollbar) are not played fast: the view goes under mist and comes back there.

const QUIET_MS = 150;
/** A browser eases the page along for a moment after a key. */
const KEY_MS = 700;
/** Scroll that stands for a second of the film: the track is as long as the film. A finger gets more of it. */
export const COARSE = typeof window !== "undefined" && window.matchMedia("(pointer: coarse)").matches;
const PX = COARSE ? 190 : 120;
/** How much of the last view is added to the track, so that the page below cannot come up before the film is over. */
const TAIL = 0.5;
export const trackOf = `calc(${Math.round(FILM * PX)}px + var(--stage-h) * ${1 + TAIL})`;
/** The page can reach its top a little before the film does. From here, in seconds, it then goes on home by itself. */
const HOMEWARD = 4;
/** Asked to go further than this, in seconds, by a button or the scrollbar, it cuts. */
const CUT = 9;

let view = 1;
/** Where the film is, how fast it runs, and where it has been asked to be. */
let at = 0, speed = 0, aim = 0;
/** The moment being cut to, and whether it may be shown yet. */
let cut: number | null = null, held = false;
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
/** One step of the journey, once a frame whoever asks first. The scene asks before it draws, so text and camera always show the same moment. */
export function advance(now: number) {
  if (now === last || !busy()) return;
  // Counted in frames shown, so a stall pauses the film rather than skipping part of it.
  const dt = last && now - last < 250 ? Math.min(0.05, (now - last) / 1000) : 1 / 60;
  last = now;
  if (cut !== null) {
    const veil = Math.min(1, state.veil + dt / 0.3);
    journey.set({ veil });
    if (veil === 1 && !held) { aim = cut; speed = 0; calm = 1; cut = null; show(aim); sync(); }
  } else {
    if (state.veil > 0) journey.set({ veil: Math.max(0, state.veil - dt / 0.7) });
    const next = follow(at, speed, aim, dt);
    speed = next.speed;
    if (Math.abs(aim - next.at) < 2e-3 && Math.abs(speed) < 4e-3) { next.at = aim; speed = 0; }
    const slow = Math.abs(speed) < 0.03 && Math.abs(aim - next.at) < 0.02;
    calm = slow ? Math.min(1, calm + dt / 0.35) : Math.max(0, calm - dt / 0.15);
    show(next.at);
  }
  onMove();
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
/** Go to a point of the journey, e.g. from the chapter bar or an hour button. */
export function travel(g: number) { held = false; goTo(filmOf(g)); }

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
    bar?.toggleAttribute("data-on-dark", wide && DARK_FOOT.some(([from, to]) => state.g > from && state.g < to));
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
  let lastAt = 0, from = lastY;   // when the page last moved, and where this gesture began
  let dir = 0, spent = 0;         // which way it goes, and how much of it counted for nothing yet
  let wheel: Hand | null = null, wheelAt = -Infinity;
  let key = "", keyAt = -Infinity, handled = false;
  let fingers = 0, pinched = false, limit: [number, number] | null = null;
  let quiet = 0;
  const finger = () => (Math.min(window.innerWidth, window.innerHeight) < 600 ? HANDS.phone : HANDS.tablet);

  const onScroll = () => {
    const y = window.scrollY, now = performance.now(), dy = y - lastY;
    if (wasSynced(y)) { lastY = y; from = y; return; }
    synced = null;
    if (dy === 0) return;
    if (now - lastAt > QUIET_MS || Math.sign(dy) !== dir) { from = lastY; spent = 0; }
    dir = Math.sign(dy); lastAt = now; lastY = y;
    window.clearTimeout(quiet);
    quiet = window.setTimeout(settle, QUIET_MS);
    if (pinched) return; // two fingers look closer, they do not travel
    if (y > end() + 1 && at >= FILM - 0.02 && cut === null) return; // the page below, with the last view above it
    if (state.probeMs !== null && Math.abs(y - from) > NUDGE_PX) journey.set({ probeMs: null });

    if (state.still) {
      const t = Math.min(FILM, y / PX), near = RESTS.reduce<number>((best, r) => (Math.abs(filmOf(r) - t) < Math.abs(filmOf(best) - t) ? r : best), 0);
      if (near !== state.g) place(filmOf(near));
      return;
    }
    if (now - keyAt < KEY_MS && !/^Arrow/.test(key)) {
      if (handled) return;
      handled = true; held = false;
      if (key === "Home") goTo(0); else if (key === "End") goTo(FILM);
      else { cut = null; aim = filmOf(restFrom(state.g, dir)); if (state.probeMs !== null) journey.set({ probeMs: null }); run(); }
      return;
    }
    const hand = fingers > 0 || limit ? finger() : now - keyAt < KEY_MS ? HANDS.arrows : now - wheelAt < 400 ? wheel : null;
    if (!hand) {
      // The scrollbar, or the browser itself: this one does say where. Until it is let go the view waits under mist.
      const t = Math.min(FILM, Math.max(0, y / PX));
      if (cut !== null || Math.abs(t - at) > CUT || y > end()) { cut = y > end() ? FILM : t; held = y <= end(); } else aim = t;
      run();
      return;
    }
    cut = null;
    const whole = Math.abs(spent), used = Math.max(0, whole + Math.abs(dy) - hand.slop) - Math.max(0, whole - hand.slop);
    spent += dy;
    aim = asked(aim, at, dir * used, hand);
    if (limit) aim = Math.min(limit[1], Math.max(limit[0], aim));
    if (y <= 0 && at < HOMEWARD) aim = 0;
    run();
    // The page may not run far ahead of the film, or it would come to its end first. Not under a finger, which holds the page itself.
    if (y > end() - 1 ? at < FILM - 0.02 : fingers === 0 && Math.abs(y - homeOf(at)) > view * TAIL) sync();
  };
  const settle = () => {
    if (fingers > 0) return;
    limit = null; pinched = false; held = false;
    if (cut === null && lastY <= end() + 1) sync(aim);
    run();
  };

  const onWheel = (e: WheelEvent) => {
    if (e.ctrlKey) return;
    const now = performance.now();
    // A wheel comes in whole, large steps; a trackpad in many small ones. Judged once a gesture.
    if (now - wheelAt > 250) wheel = e.deltaMode === 0 && (Math.abs(e.deltaY) < 40 || !Number.isInteger(e.deltaY)) ? HANDS.trackpad : HANDS.wheel;
    wheelAt = now; keyAt = -Infinity; limit = null;
  };
  const onKey = (e: KeyboardEvent) => { if (/^(Arrow(Up|Down)|Page(Up|Down)|Home|End| )$/.test(e.key)) { key = e.key; keyAt = performance.now(); handled = false; limit = null; } };
  const onTouch = (e: TouchEvent) => {
    const was = fingers;
    fingers = e.touches.length; keyAt = wheelAt = -Infinity;
    if (fingers > 1) pinched = true;
    if (fingers === 1 && was === 0) { pinched = false; limit = null; spent = 0; from = lastY; if (lastY > 0 || at > HOMEWARD) aim = cut === null ? at + Math.max(-0.15, Math.min(0.15, aim - at)) : aim; } // a finger laid down stops what still runs
    if (fingers === 0) {
      const { after } = finger();
      limit = [lastY <= 0 && at < HOMEWARD ? 0 : at - after, at + after];
      window.clearTimeout(quiet); quiet = window.setTimeout(settle, QUIET_MS * 2);
    }
  };

  const measure = () => {
    const stage = root.querySelector<HTMLElement>(".ch-stage");
    const was = view;
    view = Math.max(1, stage?.offsetHeight ?? 1);
    const nav = parseFloat(getComputedStyle(document.documentElement).getPropertyValue("--nav-room")) || 0;
    // Where the text stands in the stage, with room to breathe between it and the view.
    const from = stage?.getBoundingClientRect().top ?? 0, topOf = (el: Element | null | undefined) => (el?.getBoundingClientRect().top ?? from) - from, AIR = 22;
    const bands = bodies.map((el, i) => (i === 0 || i === CH.return ? { top: Math.min(topOf(el) + el.offsetHeight + AIR, view - nav - 56), bottom: view - nav } : { top: 24, bottom: Math.max(170, topOf(el) - AIR - 8) }));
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
    if (was !== view && cut === null) sync();
  };
  const onReduce = () => { journey.set({ still: reduce.matches }); if (reduce.matches) { journey.set({ veil: 0 }); place(filmOf(RESTS.reduce<number>((best, r) => (Math.abs(filmOf(r) - at) < Math.abs(filmOf(best) - at) ? r : best), 0))); sync(); } shown.length = 0; paint(); };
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
  place(reduce.matches ? filmOf(RESTS.reduce<number>((best, r) => (Math.abs(filmOf(r) * PX - lastY) < Math.abs(filmOf(best) * PX - lastY) ? r : best), 0)) : Math.min(FILM, lastY / PX));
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
    raf = 0; at = speed = aim = last = 0; cut = null; held = false; synced = null; onMove = () => {};
    root.removeEventListener("focusin", onFocus);
    window.removeEventListener("scroll", onScroll);
    window.removeEventListener("wheel", onWheel);
    window.removeEventListener("keydown", onKey);
    window.removeEventListener("touchstart", onTouch);
    window.removeEventListener("touchend", onTouch);
    window.removeEventListener("touchcancel", onTouch);
    reduce.removeEventListener("change", onReduce);
    journey.set({ g: 0, film: 0, veil: 0, probeMs: null });
  };
}
