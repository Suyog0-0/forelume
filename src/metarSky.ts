/** Sky condition groups from the observed part of a METAR (trend groups after TEMPO/BECMG/NOSIG/RMK are ignored). */

export type CloudCover = "FEW" | "SCT" | "BKN" | "OVC";

export interface CloudLayer {
  cover: CloudCover;
  baseFt: number; // above aerodrome level
  convective: "CB" | "TCU" | null;
}

export type SkyReport =
  | { kind: "layers"; layers: CloudLayer[] }
  | { kind: "vertical-visibility"; ft: number | null }
  | { kind: "clear"; code: "CAVOK" | "NSC" | "SKC" | "CLR" | "NCD" }
  | { kind: "not-reported" };

const COVER_LABEL: Record<CloudCover, string> = { FEW: "Few", SCT: "Scattered", BKN: "Broken", OVC: "Overcast" };
/** Oktas (eighths of sky) each cover code stands for, per WMO code table. */
const COVER_OKTAS: Record<CloudCover, [number, number]> = { FEW: [1, 2], SCT: [3, 4], BKN: [5, 7], OVC: [8, 8] };
const TREND_MARKERS = new Set(["TEMPO", "BECMG", "NOSIG", "RMK"]);
const CLEAR_CODES = new Set(["CAVOK", "NSC", "SKC", "CLR", "NCD"]);

export function parseSky(raw: string | null | undefined): SkyReport {
  if (!raw) return { kind: "not-reported" };
  const layers: CloudLayer[] = [];
  for (const token of raw.trim().split(/\s+/)) {
    if (TREND_MARKERS.has(token)) break;
    if (CLEAR_CODES.has(token)) return { kind: "clear", code: token as "CAVOK" | "NSC" | "SKC" | "CLR" | "NCD" };
    const vv = /^VV(\d{3}|\/\/\/)$/.exec(token);
    if (vv) return { kind: "vertical-visibility", ft: vv[1] === "///" ? null : Number(vv[1]) * 100 };
    const m = /^(FEW|SCT|BKN|OVC)(\d{3})(CB|TCU|\/\/\/)?$/.exec(token);
    if (m) layers.push({ cover: m[1] as CloudCover, baseFt: Number(m[2]) * 100, convective: m[3] === "CB" || m[3] === "TCU" ? m[3] : null });
  }
  return layers.length ? { kind: "layers", layers } : { kind: "not-reported" };
}

export const coverLabel = (cover: CloudCover) => COVER_LABEL[cover];
export const coverOktas = (cover: CloudCover) => COVER_OKTAS[cover];
/** Midpoint share of sky covered, used only to set how much of a drawn layer is filled. */
export const coverFraction = (cover: CloudCover) => (COVER_OKTAS[cover][0] + COVER_OKTAS[cover][1]) / 16;

/** "23012G25KT": the gust, which is kept only in the report's own text. */
export const gustKmh = (raw: string) => { const kt = /\b(?:\d{3}|VRB)\d{2,3}G(\d{2,3})KT\b/.exec(raw)?.[1]; return kt ? Number(kt) * 1.852 : null; };
