import { useEffect, useMemo, useRef, useState } from "react";
import type { Observation } from "../../contracts";
import { coverLabel, parseSky, type SkyReport } from "../../metarSky";
import { solarPosition } from "../../solar";
import { formatNpt } from "../../time";
import { parseNptIso } from "../../simpleComparison";
import Panel from "../ui/Panel";
import StatusBadge from "../ui/StatusBadge";
import type { SkyData, SkyScene } from "./skyScene";

type Status = "waiting" | "loading" | "ready" | "unsupported" | "error";

const CARDINAL = ["N", "NNE", "NE", "ENE", "E", "ESE", "SE", "SSE", "S", "SSW", "SW", "WSW", "W", "WNW", "NW", "NNW"];
const cardinal = (deg: number) => CARDINAL[Math.round((((deg % 360) + 360) % 360) / 22.5) % 16];
let introPlayed = false;

function hasWebGL2(): boolean {
  try {
    return Boolean(document.createElement("canvas").getContext("webgl2"));
  } catch {
    return false;
  }
}

function skyText(sky: SkyReport): string[] {
  if (sky.kind === "layers") {
    return sky.layers.map((l) => `${coverLabel(l.cover)} at ${l.baseFt.toLocaleString("en-GB")} ft${l.convective === "CB" ? " · cumulonimbus" : l.convective === "TCU" ? " · towering cumulus" : ""}`);
  }
  if (sky.kind === "vertical-visibility") return [sky.ft === null ? "Sky obscured" : `Sky obscured · vertical visibility ${sky.ft.toLocaleString("en-GB")} ft`];
  if (sky.kind === "clear") return [sky.code === "CAVOK" ? "CAVOK — no cloud of operational significance, visibility 10 km or more" : "No significant cloud"];
  return ["Not included in this report"];
}

function windText(o: Observation): string {
  if (o.wind_speed_kt === null) return "Not reported";
  const kmh = Math.round(o.wind_speed_kt * 1.852);
  if (kmh === 0) return "Calm";
  if (o.wind_variable || o.wind_dir_deg === null) return `Variable, ${kmh} km/h`;
  return `From the ${cardinal(o.wind_dir_deg)} (${o.wind_dir_deg}°), ${kmh} km/h`;
}

const windDrawn = (o: Observation) => o.wind_speed_kt !== null && o.wind_speed_kt > 0 && !o.wind_variable && o.wind_dir_deg !== null;

function visibilityText(o: Observation): string {
  if (o.visibility_m === null) return "Not reported";
  const km = o.visibility_m / 1000;
  return o.visibility_capped ? `${km.toFixed(0)} km or more` : `${km < 5 ? km.toFixed(1) : km.toFixed(0)} km`;
}

export default function SkyView({
  observation,
  station,
  ageMinutes,
}: {
  observation: Observation;
  station: { lat: number; lon: number; elev_m: number };
  ageMinutes: number | null;
}) {
  const hostRef = useRef<HTMLDivElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const labelsRef = useRef<HTMLDivElement | null>(null);
  const sceneRef = useRef<SkyScene | null>(null);
  const [near, setNear] = useState(false);
  const [status, setStatus] = useState<Status>("waiting");

  const reportMs = parseNptIso(observation.report_time);
  const data = useMemo<SkyData>(() => {
    const at = Number.isFinite(reportMs) ? new Date(reportMs) : new Date();
    return {
      sky: parseSky(observation.raw_metar),
      windFromDeg: observation.wind_dir_deg,
      windKmh: observation.wind_speed_kt === null ? null : observation.wind_speed_kt * 1.852,
      windVariable: observation.wind_variable,
      visibilityM: observation.visibility_m,
      visibilityCapped: observation.visibility_capped,
      airportElevM: station.elev_m,
      sun: solarPosition(at, station.lat, station.lon),
    };
  }, [observation, reportMs, station.elev_m, station.lat, station.lon]);
  const dataRef = useRef(data);
  dataRef.current = data;

  // Load three.js and the terrain only when the section is about to be seen.
  useEffect(() => {
    const host = hostRef.current;
    if (!host) return;
    const io = new IntersectionObserver(([entry]) => {
      if (entry.isIntersecting) {
        setNear(true);
        io.disconnect();
      }
    }, { rootMargin: "240px 0px" });
    io.observe(host);
    return () => io.disconnect();
  }, []);

  useEffect(() => {
    if (!near) return;
    if (!hasWebGL2()) {
      setStatus("unsupported");
      return;
    }
    let cancelled = false;
    setStatus("loading");
    Promise.all([import("./skyScene"), import("../../assets/vnkt-terrain.json")])
      .then(([mod, terrain]) => {
        if (cancelled || !canvasRef.current || !hostRef.current || !labelsRef.current) return;
        sceneRef.current = mod.createSkyScene({
          canvas: canvasRef.current,
          host: hostRef.current,
          labels: labelsRef.current,
          terrain: terrain.default,
          data: dataRef.current,
          reducedMotion: window.matchMedia("(prefers-reduced-motion: reduce)").matches,
          playIntro: !introPlayed,
          onContextLost: () => setStatus("error"),
        });
        introPlayed = true;
        setStatus("ready");
      })
      .catch(() => { if (!cancelled) setStatus("error"); });
    return () => {
      cancelled = true;
      sceneRef.current?.dispose();
      sceneRef.current = null;
    };
  }, [near]);

  useEffect(() => { sceneRef.current?.update(data); }, [data]);

  const stale = ageMinutes !== null && ageMinutes > 90;
  const reportLabel = Number.isFinite(reportMs) ? `${formatNpt(new Date(reportMs).toISOString())} NPT` : "time unknown";

  return (
    <Panel
      className="sky-panel"
      title="The sky over the airport"
      description="Kathmandu airport's latest report, drawn where it happened: cloud at its reported height, wind, and how far you could see, over the real valley."
      actions={<StatusBadge tone={stale ? "warn" : "ok"}>{stale ? "Outdated report" : `Report ${reportLabel}`}</StatusBadge>}
    >
      <div className="sky-layout">
        <div className="sky-stage" ref={hostRef} data-status={status}>
          <canvas ref={canvasRef} className="sky-canvas" aria-hidden="true" />
          <div className="sky-labels" ref={labelsRef} aria-hidden="true" />
          {status !== "ready" && (
            <p className="sky-stage-note">
              {status === "unsupported"
                ? "This browser can't draw the 3D view. Everything it shows is listed alongside."
                : status === "error"
                  ? "The 3D view stopped. Everything it shows is listed alongside."
                  : "Drawing the valley…"}
            </p>
          )}
          {status === "ready" && (
            <div className="sky-controls" role="group" aria-label="Turn the 3D view">
              <button type="button" className="sky-btn" onClick={() => sceneRef.current?.turn(-45)} aria-label="Turn view left">
                <svg viewBox="0 0 16 16" width="16" height="16" aria-hidden="true"><path d="M6 3 2.5 6.5 6 10M3 6.5h6.5a4 4 0 0 1 0 8H8" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" /></svg>
              </button>
              <button type="button" className="sky-btn" onClick={() => sceneRef.current?.reset()}>Reset</button>
              <button type="button" className="sky-btn" onClick={() => sceneRef.current?.turn(45)} aria-label="Turn view right">
                <svg viewBox="0 0 16 16" width="16" height="16" aria-hidden="true"><path d="M10 3l3.5 3.5L10 10M13 6.5H6.5a4 4 0 0 0 0 8H8" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" /></svg>
              </button>
            </div>
          )}
        </div>

        <dl className="sky-facts">
          <div>
            <dt>Cloud</dt>
            {skyText(data.sky).map((line) => <dd key={line}>{line}</dd>)}
          </div>
          <div>
            <dt>{windDrawn(observation) && <svg className="sky-glyph" viewBox="0 0 20 8" aria-hidden="true"><path d="M1 4h16M13 1l4 3-4 3" /></svg>}Wind</dt>
            <dd>{windText(observation)}</dd>
          </div>
          <div>
            <dt><svg className="sky-glyph" viewBox="0 0 20 8" aria-hidden="true"><path d="M1 4h18" strokeDasharray="3 2.5" /></svg>Visibility</dt>
            <dd>{visibilityText(observation)}</dd>
          </div>
          <div>
            <dt>Report</dt>
            <dd>{reportLabel}{ageMinutes !== null ? ` · ${ageMinutes} min ago` : ""}</dd>
          </div>
          <details className="sky-raw">
            <summary>Raw METAR</summary>
            <code>{observation.raw_metar}</code>
          </details>
        </dl>
      </div>
      <p className="sky-credit">
        Cloud heights are above the airport; heights in the view are stretched 2.5× so the valley's relief reads. Terrain: Copernicus DEM GLO-90 via Open-Meteo. Shading follows the sun's position at report time. Drag sideways to turn the view.
      </p>
    </Panel>
  );
}
