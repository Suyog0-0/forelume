/** One wording for report values, shared by the 3D labels and the HTML facts. */
import { coverLabel, type CloudCover, type SkyReport } from "../../metarSky";
import type { SkyData } from "./worldData";

const CARDINAL = ["N", "NNE", "NE", "ENE", "E", "ESE", "SE", "SSE", "S", "SSW", "SW", "WSW", "W", "WNW", "NW", "NNW"];
export const cardinal = (deg: number) => CARDINAL[Math.round((((deg % 360) + 360) % 360) / 22.5) % 16];

/** "14:45" in Nepal time, whatever the device's zone. */
export const clock = (ms: number) => new Date(ms).toLocaleTimeString("en-GB", { timeZone: "Asia/Kathmandu", hour: "2-digit", minute: "2-digit" });

/** "Few clouds", "Broken cloud": METAR cover as it reads in a sentence. */
export const cloudName = (cover: CloudCover) => (cover === "FEW" ? "Few clouds" : `${coverLabel(cover)} cloud`);

export function skyLines(sky: SkyReport): string[] {
  if (sky.kind === "layers") {
    return sky.layers.map((l) => `${cloudName(l.cover)} at ${l.baseFt.toLocaleString("en-GB")} ft${l.convective === "CB" ? " (cumulonimbus)" : l.convective === "TCU" ? " (towering cumulus)" : ""}`);
  }
  if (sky.kind === "vertical-visibility") return [sky.ft === null ? "Sky obscured" : `Sky obscured, vertical visibility ${sky.ft.toLocaleString("en-GB")} ft`];
  if (sky.kind === "clear") return [sky.code === "CAVOK" ? "No significant cloud (CAVOK)" : "No significant cloud"];
  return ["Cloud not in this report"];
}

export function windLine(d: Pick<SkyData, "windKmh" | "windVariable" | "windFromDeg" | "gustKmh">): string {
  if (d.windKmh === null) return "Not reported";
  const kmh = Math.round(d.windKmh);
  if (kmh === 0) return "Calm";
  const gust = d.gustKmh === null ? "" : `, gusts ${Math.round(d.gustKmh)}`;
  if (d.windVariable || d.windFromDeg === null) return `Variable, ${kmh} km/h${gust}`;
  return `From the ${cardinal(d.windFromDeg)}, ${kmh} km/h${gust}`;
}

export function visibilityLine(d: Pick<SkyData, "visibilityM" | "visibilityCapped">): string {
  if (d.visibilityM === null) return "Not reported";
  const km = d.visibilityM / 1000;
  return d.visibilityCapped ? `${km.toFixed(0)} km or more` : `${km < 5 ? km.toFixed(1) : km.toFixed(0)} km`;
}
