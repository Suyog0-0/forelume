/**
 * Where the visitor is in the Simple Weather journey, shared by the page and the scene.
 * The page's controls write here and both sides read it, so text and 3D cannot disagree.
 * It changes on every scroll event, so components subscribe to a derived primitive, not to all of it.
 */
import { useSyncExternalStore } from "react";
import { progressAt, scrollFor, settled, textAt, type MeasureId, type Span } from "../../journey";

export type Shown = "both" | "obs" | "fc" | "diff";
export type AheadMetric = "temperature_2m" | "precipitation_probability" | "precipitation" | "wind_speed_10m";

export interface JourneyState {
  g: number;
  shown: Shown;
  measure: MeasureId;
  metric: AheadMetric;
  /** An hour picked by hand. Scrolling on gives the choice back to the scroll position. */
  probeMs: number | null;
  /** Reduced motion: stops instead of travel. */
  still: boolean;
  /** The free band of the stage per chapter on narrow screens, in px. */
  bands: Array<{ top: number; bottom: number }>;
  /** The browser cannot draw the scene, so the page must stand alone. */
  noScene: boolean;
}

let state: JourneyState = { g: 0, shown: "both", measure: "temperature", metric: "temperature_2m", probeMs: null, still: false, bands: [], noScene: false };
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

let spans: Span[] = [];
let view = 1;

/** Scroll to a point of the journey, e.g. from the chapter bar or an hour button. */
export function travel(g: number) {
  window.scrollTo({ top: Math.ceil(scrollFor(g, spans, view)), behavior: state.still ? "auto" : "smooth" });
}

/** Follows native scroll over the chapters inside `root`. Returns its cleanup. */
export function trackJourney(root: HTMLElement, counts: () => { hours: number; days: number }): () => void {
  const reduce = window.matchMedia("(prefers-reduced-motion: reduce)");
  let probeFrom = 0;
  let lastProbe: number | null = null;
  const fills = () => root.querySelectorAll<HTMLElement>("[data-fill]");

  const follow = () => {
    const raw = progressAt(window.scrollY, spans, view);
    const { hours, days } = counts();
    const g = reduce.matches ? settled(raw, hours, days) : raw;
    if (state.probeMs !== lastProbe) { lastProbe = state.probeMs; probeFrom = raw; }
    const keep = state.probeMs !== null && Math.abs(raw - probeFrom) < 0.06;
    journey.set({ g, still: reduce.matches, probeMs: keep ? state.probeMs : null });
    const last = spans.at(-1);
    // Past the last chapter there is no next one to count toward; its text leaves with the page.
    const leaving = last ? Math.max(0, (window.scrollY - last.top - last.height + view) / view) : 0;
    root.querySelectorAll<HTMLElement>(".ch-body").forEach((el, i) => { el.style.opacity = state.noScene ? "" : textAt(i === spans.length - 1 ? raw + leaving : raw, i).toFixed(3); });
    fills().forEach((el, i) => { el.style.transform = `scaleX(${Math.min(1, Math.max(0, (raw - 2 * i + 0.5) / 2)).toFixed(3)})`; });
  };
  const measure = () => {
    const pins = [...root.querySelectorAll<HTMLElement>("[data-chapter]")];
    const stage = parseFloat(getComputedStyle(document.documentElement).getPropertyValue("--topbar-actual-h")) || 57;
    const first = pins[0]?.firstElementChild as HTMLElement | null;
    view = first ? parseFloat(getComputedStyle(first).minHeight) || first.offsetHeight : 1;
    spans = pins.map((el) => ({ top: el.getBoundingClientRect().top + window.scrollY - stage, height: el.offsetHeight }));
    const bands = pins.map((el, i) => {
      const h = el.querySelector<HTMLElement>(".ch-body")?.offsetHeight ?? 0;
      return i === 0 ? { top: Math.min(h + 20, view - 150), bottom: view - 8 } : { top: 56, bottom: Math.max(190, view - h - 20) };
    });
    journey.set({ bands });
    follow();
  };
  // Tabbing can reach a chapter before the scroll does: go straight there, so focus is never on unseen text.
  const onFocus = (e: FocusEvent) => {
    const body = (e.target as Element).closest<HTMLElement>(".ch-body");
    if (!body || state.noScene) return;
    const i = [...root.querySelectorAll(".ch-body")].indexOf(body);
    if (textAt(state.still ? progressAt(window.scrollY, spans, view) : state.g, i) < 0.95) window.scrollTo({ top: Math.ceil(scrollFor(2 * i + 0.02, spans, view)), behavior: "instant" });
  };
  root.addEventListener("focusin", onFocus);
  const ro = new ResizeObserver(measure);
  ro.observe(root);
  root.querySelectorAll(".ch-body").forEach((el) => ro.observe(el));
  window.addEventListener("resize", measure);
  window.addEventListener("scroll", follow, { passive: true });
  reduce.addEventListener("change", follow);
  measure();
  return () => {
    ro.disconnect();
    root.removeEventListener("focusin", onFocus);
    window.removeEventListener("resize", measure);
    window.removeEventListener("scroll", follow);
    reduce.removeEventListener("change", follow);
    journey.set({ g: 0, probeMs: null });
  };
}
