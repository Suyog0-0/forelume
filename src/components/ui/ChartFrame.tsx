import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from "react";

// Long enough for the CSS sweep (700 ms) to finish; after this, marks added later appear without a sweep.
const REVEAL_WINDOW_MS = 1000;
const SWAP_MS = 180;
const EASE_OUT = "cubic-bezier(0.23, 1, 0.32, 1)";

// Charts that have already swept in during this page visit; seeing one again (a view toggle) only fades it in.
const revealedThisVisit = new Set<string>();

const prefersReducedMotion = () =>
  typeof window !== "undefined" && typeof window.matchMedia === "function" && window.matchMedia("(prefers-reduced-motion: reduce)").matches;

interface ChartFrameProps {
  /** Accessible description for an SVG chart. Omit when the content is already readable text (e.g. the score plot). */
  label?: string;
  /** Identity of the data on screen (measurement, window, visible series). A change crossfades the frame. */
  motionKey: string;
  /** Stable name for this chart; its sweep plays once per page visit, later mounts just fade in. */
  revealId?: string;
  className?: string;
  children: ReactNode;
}

/**
 * Shared chart container and motion contract.
 * - First appearance: series sweep in left to right, in the direction time runs (CSS, `data-reveal`).
 * - New data in the same frame: a short opacity dip. Recharts' own point-to-point morphing stays off,
 *   so a line is never shown in between two datasets or read against an axis it does not belong to.
 * - Reduced motion: no sweep and no dip; the chart simply shows the result.
 */
export default function ChartFrame({ label, motionKey, revealId, className = "chart-wrap", children }: ChartFrameProps) {
  const ref = useRef<HTMLDivElement>(null);
  const previousKey = useRef(motionKey);
  const [seenBefore] = useState(() => Boolean(revealId && revealedThisVisit.has(revealId)));
  const [revealing, setRevealing] = useState(() => !prefersReducedMotion() && !seenBefore);

  useLayoutEffect(() => {
    if (revealId) revealedThisVisit.add(revealId);
    const el = ref.current;
    if (seenBefore && el && typeof el.animate === "function" && !prefersReducedMotion()) {
      el.animate([{ opacity: 0.25 }, { opacity: 1 }], { duration: SWAP_MS, easing: EASE_OUT });
    }
  }, [revealId, seenBefore]);

  useEffect(() => {
    if (!revealing) return;
    const timer = window.setTimeout(() => setRevealing(false), REVEAL_WINDOW_MS);
    return () => window.clearTimeout(timer);
  }, [revealing]);

  useLayoutEffect(() => {
    if (previousKey.current === motionKey) return;
    previousKey.current = motionKey;
    const el = ref.current;
    if (!el || typeof el.animate !== "function" || prefersReducedMotion()) return;
    el.animate([{ opacity: 0.25 }, { opacity: 1 }], { duration: SWAP_MS, easing: EASE_OUT });
  }, [motionKey]);

  return (
    <div ref={ref} className={`chart-frame ${className}`} role={label ? "img" : undefined} aria-label={label} data-reveal={revealing ? "" : undefined}>
      {children}
    </div>
  );
}
