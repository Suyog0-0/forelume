import type { Observation } from "../../contracts";
import { gustKmh, parseSky } from "../../metarSky";
import { parseNptIso } from "../../simpleComparison";
import { solarPosition } from "../../solar";
import type { SkyData } from "./worldData";

/** An airport report as the 3D scenes need it. Values the report leaves out stay null. */
export function skyDataFrom(o: Observation, station: { lat: number; lon: number; elev_m: number }): SkyData {
  const ms = parseNptIso(o.report_time);
  return {
    sky: parseSky(o.raw_metar),
    windFromDeg: o.wind_dir_deg,
    windKmh: o.wind_speed_kt === null ? null : o.wind_speed_kt * 1.852,
    windVariable: o.wind_variable,
    gustKmh: gustKmh(o.raw_metar),
    visibilityM: o.visibility_m,
    visibilityCapped: o.visibility_capped,
    airportElevM: station.elev_m,
    sun: solarPosition(Number.isFinite(ms) ? new Date(ms) : new Date(), station.lat, station.lon),
  };
}
