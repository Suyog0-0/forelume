/** The text of the Simple Weather journey. Each chapter stands on the stage beside what it describes. */
import { useEffect, useRef, type ReactNode } from "react";
import type { NepalWeatherResponse, Observation } from "../../contracts";
import { CH, CHAPTERS, chapterOf, chapterStart, hourIndex, pairIndex, REPORT_STEPS, stepOf, widestPair, type Measure, type MeasureId } from "../../journey";
import { formatRelativeMinutes, parseNptIso, type ComparisonSummary } from "../../simpleComparison";
import { isNight } from "../../solar";
import { weatherCondition } from "../../weather";
import WeatherIcon from "../icons/WeatherIcon";
import RefreshControl from "../ui/RefreshControl";
import Segmented from "../ui/Segmented";
import StatusBadge from "../ui/StatusBadge";
import { journey, travel, useJourney, type AheadMetric, type Shown } from "../world/journeyStore";
import { coverOktas } from "../../metarSky";
import { cardinal, clock, skyLines, visibilityLine, windLine } from "../world/words";
import type { JourneyData, SkyData } from "../world/worldData";

const signed = (v: number, digits: number) => `${v > 0 ? "+" : v < 0 ? "−" : ""}${Math.abs(v).toFixed(digits)}`;

export function Chapter({ id, side = "left", label, sceneOnly = false, children }: { id: keyof typeof CH; side?: "left" | "right"; label?: string; /** It only describes the drawing, so without one it is not there. */ sceneOnly?: boolean; children: ReactNode }) {
  const index = CH[id];
  const active = useJourney((s) => s.noScene || chapterOf(s.g) === index);
  return (
    <section className={`ch ch-${id}${sceneOnly ? " ch-scene-only" : ""}`} data-chapter={id} data-side={side} data-active={active ? "" : undefined} aria-label={label}>
      <div className="ch-pin"><div className="ch-body" data-world-avoid="">{children}</div></div>
    </section>
  );
}

/** Where you are in the journey, and the way to anywhere else in it. */
export function ChapterBar() {
  const here = useJourney((s) => chapterOf(s.g));
  return (
    <nav className="ch-bar" aria-label="Sections of this page" data-world-avoid="">
      {CHAPTERS.map((c, i) => (
        <button key={c.id} type="button" title={c.label} aria-current={here === i ? "step" : undefined} aria-label={c.label} onClick={() => travel(chapterStart(i))}>
          <span className="ch-bar-track"><i data-fill="" /></span>
        </button>
      ))}
      <span className="ch-bar-label" aria-hidden="true">{CHAPTERS[here].label}</span>
    </nav>
  );
}

/** A reading older than this many minutes says so wherever it is shown. */
const OLD = 90;
/**
 * What the airport reported and what Open-Meteo modelled, side by side, for the whole flight. Both belong to the ground at the airport and say so.
 * A difference stands only where the two can honestly be subtracted (`measuresNow`); cloud is counted in eighths by one and in per cent by the other.
 */
export function Reference({ sky, measures, current, ageMinutes }: { sky: SkyData | null; measures: Measure[]; current: NepalWeatherResponse["forecast"]["current"]; ageMinutes: number | null }) {
  // Not over the opening view, nor beside the chapter that is this comparison.
  // On the left where the text is on the right, or low enough to leave room over it and the window frame crosses the right.
  const left = useJourney((s) => { const c = chapterOf(s.g); return c === CH.report ? "across" : c === CH.deck || c === CH.behind ? "above" : null; });
  const inset = useJourney((s) => chapterOf(s.g) === CH.behind); // clear of the window frame in the corner
  const on = useJourney((s) => s.g > 1.75 && s.g < 17.2 && !(s.g > 7.7 && s.g < 9.1) && s.veil === 0);
  const [temperature, wind, visibility] = (["temperature", "wind", "visibility"] as const).map((id) => measures.find((m) => m.id === id)!);
  const number = (v: unknown) => (typeof v === "number" && Number.isFinite(v) ? v : null);
  const obsMs = wind.obsMs ?? temperature.obsMs, fcMs = wind.fcMs ?? temperature.fcMs, from = number(current.wind_direction_10m), cover = number(current.cloud_cover);
  const deepest = sky?.sky.kind === "layers" ? sky.sky.layers.map((l) => coverOktas(l.cover)).sort((a, b) => b[1] - a[1])[0] : undefined;
  const value = (m: Measure, side: "obs" | "fc") => { const v = m[side]; return v === null ? "–" : `${v.toFixed(m.digits)} ${m.unit}`; };
  const columns: Array<{ name: string; obs: string; fc: string; apart: string }> = [
    { name: "Temperature", obs: value(temperature, "obs"), fc: value(temperature, "fc"), apart: temperature.diff === null ? "–" : `${signed(temperature.diff, 1)} °C` },
    { name: "Wind", obs: sky ? windLine(sky).replace("From the ", "").replace(",", "") : "–", fc: wind.fc === null ? "–" : `${from === null ? "" : `${cardinal(from)} `}${wind.fc} km/h`, apart: wind.diff === null ? "–" : `${signed(wind.diff, 0)} km/h` },
    { name: "Visibility", obs: sky ? visibilityLine(sky) : "–", fc: value(visibility, "fc"), apart: visibility.diff === null ? "–" : `${signed(visibility.diff, 1)} km` },
    { name: "Cloud", obs: deepest ? `${[...new Set(deepest)].join("–")} of 8` : sky?.sky.kind === "clear" ? "None" : "–", fc: cover === null ? "–" : `${Math.round(cover)}%`, apart: "–" },
  ];
  return (
    <table className="ch-ref" data-on={on ? "" : undefined} data-left={left ?? undefined} data-inset={inset ? "" : undefined} data-world-avoid={on ? "" : undefined}>
      <caption>On the ground at the airport, not at the aircraft.{temperature.fcMs !== null && temperature.fcMs !== fcMs && ` Open-Meteo temperature is for ${clock(temperature.fcMs)}.`}{ageMinutes !== null && ageMinutes > OLD && ` Old report: ${formatRelativeMinutes(ageMinutes).toLowerCase()}.`}</caption>
      <thead><tr><td />{columns.map((c) => <th key={c.name} scope="col">{c.name}</th>)}</tr></thead>
      <tbody>
        <tr className="is-obs"><th scope="row">VNKT<span> report</span> <time>{obsMs === null ? "no time" : clock(obsMs)}</time></th>{columns.map((c) => <td key={c.name}>{c.obs}</td>)}</tr>
        <tr className="is-fc"><th scope="row">Open-Meteo <time>{fcMs === null ? "no time" : clock(fcMs)}</time></th>{columns.map((c) => <td key={c.name}>{c.fc}</td>)}</tr>
        <tr className="is-apart"><th scope="row">Model <span>minus report</span><i aria-hidden="true">− report</i></th>{columns.map((c) => <td key={c.name}>{c.apart}</td>)}</tr>
      </tbody>
    </table>
  );
}

export function ReportChapter({ observation, sky, measures, ageMinutes }: { observation: Observation; sky: SkyData; measures: Measure[]; ageMinutes: number | null }) {
  const step = useJourney((s) => stepOf(s.g, CH.report, REPORT_STEPS.length));
  const model = measures.find((m) => m.id === "visibility")?.fc ?? null;
  const steady = sky.windKmh !== null && sky.windKmh > 0 && !sky.windVariable && sky.windFromDeg !== null;
  const rows = [
    { name: "Cloud", value: skyLines(sky.sky), note: sky.sky.kind === "layers" ? "The ring stands at that height above the airport. Its filled eighths are the share of sky covered." : "Nothing is drawn overhead because the report gives no cloud height." },
    { name: "Visibility", value: [visibilityLine(sky)], note: `The orange ring lies on the ground at that distance${sky.visibilityCapped ? "" : ", with haze beyond it"}.${model === null ? "" : ` Open-Meteo estimates ${model.toFixed(1)} km.`}` },
    { name: "Wind", value: [windLine(sky)], note: steady ? "The windsock by the runway points the way it blows. Aircraft prefer to take off into it." : "With no steady direction, it favours neither end of the runway." },
  ];
  return (
    <Chapter id="report" side="right">
      <h2>What the airport sees</h2>
      <p className="ch-lead">The {clock(parseNptIso(observation.report_time))} report from Tribhuvan International{ageMinutes === null ? "" : `, ${formatRelativeMinutes(ageMinutes).toLowerCase()}`}.</p>
      <ol className="ch-steps">
        {rows.map((row, i) => (
          <li key={row.name} data-on={step === i ? "" : undefined}>
            <button type="button" aria-current={step === i ? "step" : undefined} onClick={() => travel([2.15, 2.5, 3][i])}>
              <span>{row.name}</span>
              <strong>{row.value.map((line) => <span key={line}>{line}</span>)}</strong>
              <small>{row.note}</small>
            </button>
          </li>
        ))}
      </ol>
      <p className="ch-note">Surveyed terrain, heights stretched 2.5 times. Ground cover, cloud shape and mist are illustrative.</p>
    </Chapter>
  );
}

/** The way the runway points when leaving south, in degrees from true north. */
const RUNWAY_20 = 202;

/** What the reported wind does to an aircraft leaving along runway 20: arithmetic on the report, nothing more. */
function onRunway(sky: SkyData): Array<[string, string]> {
  if (sky.windKmh === null) return [["Wind", "Not reported"]];
  if (sky.windVariable || sky.windFromDeg === null || sky.windKmh === 0) return [["Wind", windLine(sky)]];
  const off = ((sky.windFromDeg - RUNWAY_20) * Math.PI) / 180, along = Math.round(sky.windKmh * Math.cos(off)), across = Math.round(sky.windKmh * Math.sin(off));
  return [[along >= 0 ? "Headwind" : "Tailwind", `${Math.abs(along)} km/h`], ["Crosswind", across === 0 ? "None" : `${Math.abs(across)} km/h from the ${across > 0 ? "right" : "left"}`]];
}

export function DepartureChapter({ sky }: { sky: SkyData | null }) {
  return (
    <Chapter id="departure" sceneOnly>
      <h2>Leaving Kathmandu</h2>
      <p className="ch-lead">South from runway 20, with the airport and the Himalaya behind.</p>
      {sky && <dl className="ch-facts">{onRunway(sky).map(([name, value]) => <div key={name}><dt>{name}</dt><dd>{value}</dd></div>)}</dl>}
      <p className="ch-note">An illustration in the weather the airport reported, not a live flight or a published route. The aircraft is modelled on the ATR 72-500 and painted in Buddha Air's colours; it is not a particular aircraft.</p>
    </Chapter>
  );
}

export function ReturnChapter({ sky }: { sky: SkyData | null }) {
  return (
    <Chapter id="return" sceneOnly>
      <h2>Back to Kathmandu</h2>
      <p className="ch-lead">Round to the right over the valley, then in from the north to the runway it left.</p>
      {sky && <dl className="ch-facts">{onRunway(sky).map(([name, value]) => <div key={name}><dt>{name}</dt><dd>{value}</dd></div>)}</dl>}
      <p className="ch-note">An illustration, not a live flight or a published approach.</p>
    </Chapter>
  );
}

export function DeckChapter({ data }: { data: JourneyData }) {
  const t = data.measures.find((m) => m.id === "temperature");
  return (
    <Chapter id="deck" sceneOnly>
      <h2>Looking back at the airport</h2>
      <p className="ch-lead">{t?.obs == null || t.obsMs === null ? "The runway you left lies behind the right wing. It has no recent temperature to report." : `The runway you left is behind the right wing. At ${clock(t.obsMs)} it measured ${t.obs.toFixed(0)} °C.`}</p>
      <p className="ch-lead">Scroll on, and the recorder under this window sets that against the forecast.</p>
      <p className="ch-note">Land and airport are where they really are, with heights stretched 2.5 times. The flight deck is illustrative.</p>
    </Chapter>
  );
}

const COMPARE_WORDS: Record<MeasureId, [string, string]> = { temperature: ["warmer", "cooler"], wind: ["stronger", "lighter"], visibility: ["further", "shorter"] };

function verdict(m: Measure): string {
  if (m.diff !== null) {
    if (Math.abs(m.diff) < 10 ** -m.digits) return "Both give the same value";
    return `Open-Meteo is ${Math.abs(m.diff).toFixed(m.digits)} ${m.unit} ${COMPARE_WORDS[m.id][m.diff > 0 ? 0 : 1]}`;
  }
  if (m.obs === null || m.fc === null) return m.obs === null ? "No airport reading to compare" : "No model value to compare";
  return m.atLeast ? "The report only gives a minimum, so there is no exact difference" : "The two times are too far apart to compare";
}

export function ReadingsChapter({ measures, comparison, unavailable, refreshing, refreshError, onRefresh }: {
  measures: Measure[]; comparison: ComparisonSummary; unavailable: boolean; refreshing: boolean; refreshError: string; onRefresh: () => void;
}) {
  const id = useJourney((s) => s.measure);
  const m = measures.find((x) => x.id === id) ?? measures[0];
  const { latestObs, forecastInfo } = comparison;
  const show = (v: number | null, digits: number) => (v === null ? "—" : v.toFixed(digits));
  return (
    <Chapter id="readings">
      <h2>Measured and modelled, now</h2>
      <p className="ch-verdict" aria-live="polite">{verdict(m)}</p>
      <dl className="ch-pair">
        <div className="is-obs">
          <dt>Airport, measured</dt>
          <dd>{m.atLeast && m.obs !== null ? "≥ " : ""}{show(m.obs, m.digits)}<span>{m.unit}</span></dd>
          <dd className="ch-when">{m.obsMs === null ? "No recent reading" : `${clock(m.obsMs)} report`}</dd>
        </div>
        <div className="is-fc">
          <dt>Open-Meteo, modelled</dt>
          <dd>{show(m.fc, m.digits)}<span>{m.unit}</span></dd>
          <dd className="ch-when">{m.fcMs === null ? "Time not given" : `for ${clock(m.fcMs)}`}</dd>
        </div>
      </dl>
      <Segmented label="Compare" value={id} options={measures.map((x) => ({ value: x.id, label: x.label, title: `Compare ${x.label.toLowerCase()}` }))} onChange={(v) => journey.set({ measure: v })} />
      <div className="ch-fresh">
        {latestObs && (
          <StatusBadge tone={unavailable ? "warn" : latestObs.freshness.tone}>
            {unavailable ? "Last reading retained" : `Airport: ${formatRelativeMinutes(latestObs.age_minutes, "Just reported")}`}
          </StatusBadge>
        )}
        <RefreshControl refreshing={refreshing} onRefresh={onRefresh} lastUpdatedAt={latestObs?.retrieved_at ?? forecastInfo.retrieved_at} error={refreshError} compact />
      </div>
      {latestObs && latestObs.age_minutes > 90 && <p className="ch-warn">The airport report is from {formatRelativeMinutes(latestObs.age_minutes)} and may not reflect conditions now.</p>}
      <p className="ch-note">Both plates of glass stand on one scale. Their lit edge is the value.</p>
    </Chapter>
  );
}

const SHOWN: Array<{ value: Shown; label: string; title: string }> = [
  { value: "both", label: "Both", title: "Both sources" }, { value: "obs", label: "Airport", title: "Airport only" }, { value: "fc", label: "Open-Meteo", title: "Open-Meteo only" }, { value: "diff", label: "Difference", title: "Difference between them" },
];

export function BehindChapter({ data, comparison }: { data: JourneyData; comparison: ComparisonSummary }) {
  const { pairs, nowMs } = data;
  const shown = useJourney((s) => s.shown);
  const index = useJourney((s) => pairIndex(s.g, pairs, nowMs, s.probeMs));
  const pair = pairs[index];
  const { within_2c_pct: pct, matched_count: count, mean_abs_diff_c: mean } = comparison.consistency;
  const diff = pair ? Number((pair.fc - pair.obs).toFixed(1)) : 0;
  return (
    <Chapter id="behind">
      <h2>The last 24 hours</h2>
      {pair ? (
        <>
          <p className="ch-lead">{index === widestPair(pairs) ? "The widest difference of the day. " : ""}At {clock(pair.ms)} Open-Meteo was {diff === 0 ? "the same as the airport" : `${Math.abs(diff).toFixed(1)} °C ${diff > 0 ? "warmer" : "cooler"}`}.</p>
          <dl className="ch-pair">
            <div className="is-obs"><dt>Airport</dt><dd>{pair.obs.toFixed(0)}<span>°C</span></dd></div>
            <div className="is-fc"><dt>Open-Meteo</dt><dd>{pair.fc.toFixed(1)}<span>°C</span></dd></div>
            <div><dt>Difference</dt><dd>{signed(diff, 1)}<span>°C</span></dd></div>
          </dl>
          <label className="ch-hour">
            <span>Hour</span>
            <input type="range" min={0} max={pairs.length - 1} step={1} value={index} aria-valuetext={`${clock(pair.ms)}: airport ${pair.obs} °C, Open-Meteo ${pair.fc.toFixed(1)} °C`} onChange={(e) => journey.set({ probeMs: pairs[Number(e.target.value)].ms })} />
            <output>{clock(pair.ms)}</output>
          </label>
          <div className="ch-scene-only"><Segmented label="Show" value={shown} options={SHOWN} onChange={(v) => journey.set({ shown: v })} /></div>
        </>
      ) : <p className="ch-lead">There are no matched airport and model hours for the last day yet.</p>}
      {pct !== null && mean !== null && <p className="ch-stat"><strong>{pct}%</strong> of {count} matched hours were within 2 °C. The typical difference was {mean.toFixed(1)} °C.</p>}
      <p className="ch-note">Each dot is one airport report. Where none arrived the orange glass stops, and the strip below is struck through. Point at the glass to read any hour.</p>
    </Chapter>
  );
}

const METRICS: Array<{ value: AheadMetric; label: string; title: string }> = [
  { value: "temperature_2m", label: "Temperature", title: "Temperature in °C" }, { value: "precipitation_probability", label: "Rain chance", title: "Rain chance in percent" }, { value: "precipitation", label: "Rainfall", title: "Rainfall in mm" }, { value: "wind_speed_10m", label: "Wind", title: "Wind speed in km/h" },
];

export function AheadChapter({ data, weather }: { data: JourneyData; weather: NepalWeatherResponse }) {
  const { hours } = data;
  const metric = useJourney((s) => s.metric);
  const index = useJourney((s) => hourIndex(s.g, hours, s.probeMs));
  const strip = useRef<HTMLDivElement | null>(null);
  const codes = weather.forecast.hourly.weather_code ?? [];
  const times = weather.forecast.hourly.time ?? [];
  const codeAt = (ms: number) => codes[times.findIndex((t) => parseNptIso(String(t)) === ms)];
  const look = (ms: number) => ({ condition: weatherCondition(codeAt(ms)), night: isNight(new Date(ms), weather.location.latitude, weather.location.longitude) });

  useEffect(() => {
    const el = strip.current;
    const on = el?.children[index] as HTMLElement | undefined;
    if (el && on) el.scrollTo({ left: on.offsetLeft - el.clientWidth / 2 + on.offsetWidth / 2, behavior: "auto" });
  }, [index]);

  const hour = hours[index];
  if (!hour) return <Chapter id="ahead"><h2>The next 24 hours</h2><p className="ch-lead">No hourly forecast was returned.</p></Chapter>;
  const { condition, night } = look(hour.ms);
  const value = (v: number | null, digits: number, unit: string) => (v === null ? "—" : `${v.toFixed(digits)} ${unit}`);
  return (
    <Chapter id="ahead">
      <h2>The next 24 hours</h2>
      <p className="ch-lead">Open-Meteo's forecast, fetched at {clock(Date.parse(weather.forecast_retrieved_at))}.</p>
      <div className="ch-read">
        <WeatherIcon condition={condition.icon} size={40} label={condition.label} night={night} />
        <div>
          <p>{clock(hour.ms)}, {condition.label.toLowerCase()}</p>
          <strong>{hour.temperature_2m === null ? "—" : hour.temperature_2m.toFixed(1)}<span>°C</span></strong>
        </div>
      </div>
      <dl className="ch-facts">
        <div><dt>Rain chance</dt><dd>{value(hour.precipitation_probability, 0, "%")}</dd></div>
        <div><dt>Rainfall</dt><dd>{value(hour.precipitation, 1, "mm")}</dd></div>
        <div><dt>Wind</dt><dd>{value(hour.wind_speed_10m, 0, "km/h")}</dd></div>
      </dl>
      <div className="ch-hours" ref={strip} role="group" aria-label="Next 24 hours, hour by hour">
        {hours.map((h, i) => {
          const l = look(h.ms);
          return (
            <button key={h.ms} type="button" aria-current={i === index ? "true" : undefined} aria-label={`${clock(h.ms)}, ${l.condition.label}, ${value(h.temperature_2m, 0, "°C")}, rain chance ${value(h.precipitation_probability, 0, "%")}`} onClick={() => travel(2 * CH.ahead + i / Math.max(1, hours.length - 1))}>
              <time>{clock(h.ms)}</time>
              <WeatherIcon condition={l.condition.icon} size={18} night={l.night} />
              <b>{h.temperature_2m === null ? "—" : `${Math.round(h.temperature_2m)}°`}</b>
            </button>
          );
        })}
      </div>
      <div className="ch-scene-only"><Segmented label="Chart shows" value={metric} options={METRICS} onChange={(v) => journey.set({ metric: v })} /></div>
      <p className="ch-note">None of this has been measured yet. The strip below the glass is dark for the hours of night, and the light outside follows the real sun over the mountains to the north.</p>
    </Chapter>
  );
}

export function WeekChapter({ count, children }: { count: number; children: (active: number) => ReactNode }) {
  const active = useJourney((s) => (count ? stepOf(s.g, CH.week, count) : -1));
  const drawn = useJourney((s) => !s.noScene);
  return (
    <Chapter id="week">
      <h2>Upcoming days</h2>
      <p className="ch-lead">{count ? `Open-Meteo's outlook for ${count} days.${drawn ? " Each plate is lit from the day's low to its high, and the line through it is the forecast hour by hour." : " Each bar runs from the day's low to its high."}` : "No daily outlook values were returned."}</p>
      {children(active)}
    </Chapter>
  );
}

export function CloseChapter({ data, comparison, today }: { data: JourneyData; comparison: ComparisonSummary; today: string | null }) {
  const t = data.measures.find((m) => m.id === "temperature");
  const { within_2c_pct: pct, matched_count: count } = comparison.consistency;
  return (
    <Chapter id="close">
      <h2>In short</h2>
      <dl className="ch-sum">
        <div className="is-obs"><dt>Measured at the airport</dt><dd>{t?.obs == null ? "No reading" : `${t.obs.toFixed(1)} °C`}</dd></div>
        <div className="is-fc"><dt>Modelled for the same hour</dt><dd>{t?.fc == null ? "No value" : `${t.fc.toFixed(1)} °C`}</dd></div>
        {pct !== null && <div><dt>Agreement over the last day</dt><dd>{pct}% within 2 °C, {count} hours</dd></div>}
        {today && <div><dt>Forecast for today</dt><dd>{today}</dd></div>}
      </dl>
      <p className="ch-note">Scroll on for exact values, charts, timestamps and the raw report.</p>
    </Chapter>
  );
}
