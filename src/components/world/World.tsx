import { useEffect, useRef, useState } from "react";
import type { PageId } from "../../pages";
import { arrived, onOpen, viewDrawn } from "../../boot";
import type { Inspect, Stage } from "./stage";
import { panelAt, ramp } from "../../journey";
import { bandNow, journey, useJourney } from "./journeyStore";
import { sceneIndex } from "./indexStore";
import { onWorldData, readWorldData } from "./worldData";

type Status = "loading" | "ready" | "unsupported" | "error";
const MOTION_KEY = "forelume:scene-motion";

/** What in each view is measured and what is not. Shown with the scene, always. */
const NOTES: Record<PageId, string> = {
  simple: "", // each chapter carries its own note
  detailed: "Heights are drawn about 3.8 times steeper than the land's width. The moving ring is a guide and cloud shapes are illustrative.",
  live: "Each blade spans from the measurement to the model at that moment: the longer it is, the bigger the error.",
  history: "One ridge per day, midnight to midnight, newest in front. Breaks are reports that were never stored.",
  scoreboard: "Bar length is average error: shorter is better. The steel stop is the error of repeating the last report. The gauge's movement is not data.",
  operations: "Parts move only while their layer reports working. Packets show the route, not live traffic.",
};

const supportsWebGL2 = () => {
  try { return Boolean(document.createElement("canvas").getContext("webgl2")); } catch { return false; }
};
const storedPause = () => { try { return localStorage.getItem(MOTION_KEY) === "paused"; } catch { return false; } };

function Glyph({ d }: { d: string }) {
  return <svg viewBox="0 0 16 16" width="16" height="16" aria-hidden="true"><path d={d} fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" /></svg>;
}

export default function World({ page }: { page: PageId }) {
  const hostRef = useRef<HTMLDivElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const labelsRef = useRef<HTMLDivElement | null>(null);
  const roomRef = useRef<HTMLDivElement | null>(null);
  const roomFarRef = useRef<HTMLDivElement | null>(null);
  const stageRef = useRef<Stage | null>(null);
  const syncRef = useRef<(() => void) | null>(null);
  const pageRef = useRef(page);
  pageRef.current = page;
  const [status, setStatus] = useState<Status>("loading");
  const [item, setItem] = useState<Inspect | null>(null);
  const [backdrop, setBackdrop] = useState("");
  const [paused, setPaused] = useState(storedPause);
  const [reduced, setReduced] = useState(() => window.matchMedia("(prefers-reduced-motion: reduce)").matches);
  const [scrub, setScrub] = useState<number | null>(null);
  const [hasHistory, setHasHistory] = useState(false);
  // Simple Weather shows no scene controls, so a pause set elsewhere must not strand it; it has its own, for the keyboard.
  const [calm, setCalm] = useState(false);
  const night = useJourney((s) => s.night);
  const motion = !reduced && !(page === "simple" ? calm : paused);
  const motionRef = useRef(motion);
  motionRef.current = motion;

  useEffect(() => {
    const query = window.matchMedia("(prefers-reduced-motion: reduce)");
    const onChange = () => setReduced(query.matches);
    query.addEventListener("change", onChange);
    return () => query.removeEventListener("change", onChange);
  }, []);

  useEffect(() => {
    if (!supportsWebGL2()) { setStatus("unsupported"); return; }
    let cancelled = false;
    let off = () => {};
    let offJourney = () => {};
    let offOpen = () => {};
    let patience = 0;
    import("./scenes")
      .then(({ createStage, environmentFor, prepareGround }) => {
        if (cancelled || !canvasRef.current || !hostRef.current || !labelsRef.current) return;
        const stage = createStage({
          canvas: canvasRef.current, host: hostRef.current, labels: labelsRef.current, motion: motionRef.current,
          onSelect: (next) => { setItem(next); sceneIndex.set({ selected: next?.id ?? null }); }, onBackdrop: setBackdrop, onLost: () => setStatus("error"),
          onDrawn: () => { setStatus("ready"); viewDrawn(); },
          onIndex: (items) => sceneIndex.set({ items }),
          // The journey's text stands straight on the scene. These two boxes draw nothing: they are the room it takes, which labels keep clear of.
          onFrame: (wide) => {
            const write = (el: HTMLElement | null, v: string) => { if (el && el.style.transform !== v) el.style.transform = v; };
            if (pageRef.current !== "simple") { write(roomRef.current, ""); write(roomFarRef.current, ""); return; }
            const { g } = journey.get(), { left, right } = panelAt(g);
            if (wide) { write(roomRef.current, `translateX(${((left - 1) * 104).toFixed(2)}%)`); write(roomFarRef.current, `translateX(${((1 - right) * 104).toFixed(2)}%)`); return; }
            const band = bandNow(g), height = hostRef.current?.clientHeight ?? 0;
            if (!band) return;
            const top = (band.top - 4) * (1 - ramp(1.2, 1.6, g)), bottom = (height - band.bottom - 8) * ramp(1.35, 1.85, g);
            write(roomRef.current, `translateY(calc(${top.toFixed(1)}px - 101%))`);
            write(roomFarRef.current, `translateY(${(height - bottom).toFixed(1)}px)`);
          },
        });
        stageRef.current = stage;
        arrived("scene");
        offOpen = onOpen(() => stage.open());
        sceneIndex.set({ pick: (id) => stage.select(id) });
        const sync = () => {
          const id = pageRef.current;
          window.clearTimeout(patience);
          if (readWorldData(id) === undefined) {
            stage.veil();
            // Nothing after a fair wait: show the scene unlit rather than mist without end. Late data still fills it in.
            patience = window.setTimeout(() => { if (pageRef.current === id) stage.show(id, environmentFor(id)); }, 7000);
          } else stage.show(id, environmentFor(id));
        };
        syncRef.current = sync;
        off = onWorldData((id) => {
          if (id === "history") setHasHistory(Boolean(readWorldData("history")?.points.length));
          if (id !== pageRef.current) return;
          stage.refresh(id, environmentFor(id));
          sync();
        });
        offJourney = journey.subscribe(() => { if (pageRef.current === "simple") stage.nudge(); });
        setHasHistory(Boolean(readWorldData("history")?.points.length));
        sync();
        if (pageRef.current === "simple" && readWorldData("simple") === undefined) prepareGround();
      })
      .catch(() => { if (!cancelled) setStatus("error"); });
    return () => {
      cancelled = true;
      window.clearTimeout(patience);
      off();
      offJourney();
      offOpen();
      sceneIndex.set({ items: [], selected: null });
      stageRef.current?.dispose();
      stageRef.current = null;
      syncRef.current = null;
    };
  }, []);

  useEffect(() => {
    const none = status === "unsupported" || status === "error";
    journey.set({ noScene: none });
    if (!none) return;
    arrived("scene");
    // Nothing to draw, so the opening waits only for the page's own words.
    if (readWorldData(pageRef.current) !== undefined) { viewDrawn(); return; }
    const off = onWorldData((id) => { if (id === pageRef.current) viewDrawn(); });
    return off;
  }, [status]);
  useEffect(() => { setScrub(null); syncRef.current?.(); }, [page]);
  useEffect(() => { stageRef.current?.setMotion(motion); }, [motion]);
  useEffect(() => { stageRef.current?.scrub(scrub); }, [scrub]);

  const togglePause = () => {
    setPaused((was) => {
      try { localStorage.setItem(MOTION_KEY, was ? "playing" : "paused"); } catch { /* preference is session-only */ }
      return !was;
    });
  };

  return (
    <section className={page === "simple" && night ? "world night" : "world"} ref={hostRef} data-page={page} data-status={status} data-backdrop={backdrop} aria-label="3D view">
      <canvas ref={canvasRef} className="world-canvas" aria-hidden="true" />
      <div className="world-room" ref={roomRef} aria-hidden="true" data-world-avoid={page === "simple" ? "" : undefined} />
      <div className="world-room is-far" ref={roomFarRef} aria-hidden="true" data-world-avoid={page === "simple" ? "" : undefined} />
      <div className="world-labels" ref={labelsRef} role="group" aria-label="Things to inspect in the 3D view" />
      <div className="world-foot">
        <p className="world-note" data-world-avoid="">
          {status === "unsupported" ? "This browser can't draw the 3D view. Every value it shows is on the page below."
            : status === "error" ? "The 3D view stopped. Every value it shows is on the page below."
              : NOTES[page]}
        </p>
        {status === "ready" && page !== "simple" && (
          <div className="world-controls" role="group" aria-label="3D view controls" data-world-avoid="">
            {page === "history" && hasHistory && (
              <label className="world-scrub">
                <span>Walk the archive</span>
                <input type="range" min={0} max={1000} step={1} value={Math.round((scrub ?? 0) * 1000)} aria-valuetext={scrub === null ? "Playing on its own" : `${Math.round(scrub * 100)}% through the range`} onChange={(e) => setScrub(Number(e.target.value) / 1000)} />
                {scrub !== null && motion && <button type="button" className="world-btn" onClick={() => setScrub(null)}>Play</button>}
              </label>
            )}
            <button type="button" className="world-btn" onClick={() => stageRef.current?.turn(-40)} aria-label="Turn view left"><Glyph d="M6 3 2.5 6.5 6 10M3 6.5h6.5a4 4 0 0 1 0 8H8" /></button>
            <button type="button" className="world-btn" onClick={() => stageRef.current?.reset()}>Reset</button>
            <button type="button" className="world-btn" onClick={() => stageRef.current?.turn(40)} aria-label="Turn view right"><Glyph d="M10 3l3.5 3.5L10 10M13 6.5H6.5a4 4 0 0 0 0 8H8" /></button>
            {!reduced && <button type="button" className="world-btn" onClick={togglePause} aria-label={paused ? "Play scene motion" : "Pause scene motion"}><Glyph d={paused ? "M5 3v10l8-5z" : "M5.5 3.5v9M10.5 3.5v9"} /></button>}
          </div>
        )}
      </div>
      {status === "ready" && page === "simple" && !reduced && <button type="button" className="world-btn world-calm" aria-pressed={calm} onClick={() => setCalm((v) => !v)}>Still background</button>}
      <div aria-live="polite">
        {item && (
          <div className="world-card" data-world-avoid="">
            <div><strong>{item.title}</strong><button type="button" className="world-btn" onClick={() => stageRef.current?.select(null)} aria-label="Close details"><Glyph d="M4 4l8 8M12 4l-8 8" /></button></div>
            <p>{item.body}</p>
          </div>
        )}
      </div>
    </section>
  );
}
