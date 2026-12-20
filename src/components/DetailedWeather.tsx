import { Suspense, lazy, useCallback, useEffect, useMemo, useState } from "react";
import { getCachedResponse, getCompare, getLatest, getNepalWeather, getOps, getReportComparison, getScoreboard, getStations, getStationReport, getWeatherAnalysis, isAbortError } from "../api";
import type { AnalysisStation, LatestResponse, NepalWeatherResponse, OpsResponse, ScoreboardResponse, StationReportResponse } from "../contracts";
import { modelName } from "../displayNames";
import { buildSimpleComparison, formatRelativeMinutes } from "../simpleComparison";
import { formatTempWhole, pickNewestObservation } from "../weatherTruth";
import LiveCard from "./LiveCard";
import LiveComparisonAnalytics from "./LiveComparisonAnalytics";
import WeatherWorkspace, { openingAnalysis } from "./WeatherWorkspace";
import type { PageId } from "../pages";
import { NavigationIcon } from "./icons/AppIcon";
import Panel from "./ui/Panel";
import Skeleton from "./ui/Skeleton";
import { skyDataFrom } from "./world/fromReport";
import SceneIndex from "./world/SceneIndex";
import { useWorldData, type ColumnData } from "./world/worldData";
import { parseNptIso } from "../simpleComparison";

const CompareChart = lazy(() => import("./CompareChart"));
const Scoreboard = lazy(() => import("./Scoreboard"));
const ReportComparison = lazy(() => import("./ReportComparison"));
const SourcePerformance = lazy(() => import("./SourcePerformance"));
const OpsPanel = lazy(() => import("./OpsPanel"));

const LAST_LATEST_STORAGE_KEY = "forelume:vnkt:latest:v1";

function loadPersistedLatest(): LatestResponse | null {
  try {
    if (typeof window === "undefined") return null;
    const raw = window.localStorage.getItem(LAST_LATEST_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as LatestResponse;
    if (!parsed?.observation || typeof parsed.observation.report_time !== "string" || Number.isNaN(Date.parse(parsed.observation.report_time))) return null;
    if (parsed.observation.temp_c !== null && (typeof parsed.observation.temp_c !== "number" || !Number.isFinite(parsed.observation.temp_c))) return null;
    return parsed;
  } catch {
    return null;
  }
}

function savePersistedLatest(latest: LatestResponse): void {
  try {
    if (typeof window === "undefined" || !latest.observation) return;
    window.localStorage.setItem(LAST_LATEST_STORAGE_KEY, JSON.stringify(latest));
  } catch {
    // Ignore storage errors.
  }
}

export interface DetailedStatus {
  error: string;
}

export type DetailedView = "detailed" | "live" | "history" | "scoreboard" | "operations";

const MASTHEADS: Record<DetailedView, { title: string; lede: string }> = {
  detailed: {
    title: "Tribhuvan International (VNKT)",
    lede: "Latest airport report, raw METAR, and near-term model outlook.",
  },
  live: {
    title: "Measured against modelled.",
    lede: "Kathmandu airport's reports beside the Open-Meteo model for the same hours, and how far apart the two have been.",
  },
  history: {
    title: "Historical analytics.",
    lede: "Retained airport records and how past forecasts matched what was observed, within the archive collected so far.",
  },
  scoreboard: {
    title: "Forecast verification scoreboard.",
    lede: "How far each weather model has been from what Kathmandu airport measured, and how many matched readings stand behind each number.",
  },
  operations: {
    title: "System health.",
    lede: "The app, its database, the outside weather sources, the collection jobs, and data age, each checked on its own so one problem is never mistaken for another.",
  },
};

/** Asks for what a page opens with before it is opened. Everything goes through the cache, so nothing is asked twice. */
export function warmPage(page: PageId): void {
  const shared = [() => getStationReport(false), () => getNepalWeather({ includeReport: false })];
  const wanted: Record<PageId, Array<() => Promise<unknown>>> = {
    simple: shared, detailed: [() => getLatest("VNKT"), ...shared], live: shared, scoreboard: [() => getScoreboard("temp")], operations: [() => getOps(), () => getReportComparison(), ...shared],
    history: [() => getCompare("temp", 6, 48), () => getStations().then(({ stations }) => (stations.length ? getWeatherAnalysis(openingAnalysis(stations)) : undefined))],
  };
  for (const ask of wanted[page]) void ask().catch(() => undefined); // the page itself reports what fails
}

export default function DetailedWeather({
  view,
  onStatusChange,
}: {
  view: DetailedView;
  onStatusChange?: (status: DetailedStatus) => void;
}) {
  const [latest, setLatest] = useState<LatestResponse | null>(
    () => getCachedResponse<LatestResponse>("latest:VNKT")?.data ?? loadPersistedLatest(),
  );
  const [stations, setStations] = useState<AnalysisStation[]>(
    () => getCachedResponse<{ stations: AnalysisStation[] }>("/api/stations")?.data.stations ?? [],
  );
  const [ops, setOps] = useState<OpsResponse | null>(() => getCachedResponse<OpsResponse>("/api/ops")?.data ?? null);
  const [weather, setWeather] = useState<NepalWeatherResponse | null>(
    () => getCachedResponse<NepalWeatherResponse>("nepal-weather:forecast")?.data ?? null,
  );
  const [stationReport, setStationReport] = useState<StationReportResponse | null>(
    () => getCachedResponse<StationReportResponse>("station-report")?.data ?? null,
  );
  const [scoreboard, setScoreboard] = useState<ScoreboardResponse | null>(
    () => getCachedResponse<ScoreboardResponse>("/api/scoreboard?variable=temp")?.data ?? null,
  );
  const [error, setError] = useState("");
  const [latestRefreshing, setLatestRefreshing] = useState(false);
  const [latestAttemptAt, setLatestAttemptAt] = useState<string | null>(null);
  const [techOpen, setTechOpen] = useState(false);

  const loadLatest = useCallback(async (force = false, signal?: AbortSignal) => {
    setLatestRefreshing(true);
    setLatestAttemptAt(new Date().toISOString());
    try {
      const result = await getLatest("VNKT", force, signal);
      setLatest((prev) => {
        if (!result.observation && prev?.observation) {
          return {
            ...result,
            observation: prev.observation,
            age_minutes: prev.age_minutes,
            checked_at: prev.checked_at,
          };
        }
        if (result.observation) savePersistedLatest(result);
        return result;
      });
      setError("");
    } catch (reason) {
      if (!isAbortError(reason)) {
        setError("The station archive could not be checked. The last available report is retained.");
      }
    } finally {
      setLatestRefreshing(false);
    }
  }, []);

  useEffect(() => {
    onStatusChange?.({ error });
  }, [error, onStatusChange]);

  useEffect(() => {
    const controller = new AbortController();
    void loadLatest(false, controller.signal);
    getStationReport(false, controller.signal)
      .then((result) => setStationReport(result))
      .catch(() => undefined);
    getNepalWeather({ includeReport: false, signal: controller.signal })
      .then((result) => setWeather(result))
      .catch(() => undefined);
    getStations(controller.signal)
      .then((result) => setStations(result.stations))
      .catch((reason) => { if (!isAbortError(reason)) setStations([]); });

    // Defer secondary summary metrics briefly so top-of-page live observations & charts render first.
    const secondaryTimer = window.setTimeout(() => {
      getOps(controller.signal)
        .then((result) => setOps(result))
        .catch(() => undefined);
      getScoreboard("temp", controller.signal)
        .then((result) => setScoreboard(result))
        .catch(() => undefined);
    }, 180);

    return () => {
      window.clearTimeout(secondaryTimer);
      controller.abort();
    };
  }, [loadLatest]);

  const whatMatters = useMemo(() => {
    const canonicalObs = pickNewestObservation(stationReport?.observation, latest?.observation);
    const obsTemp = formatTempWhole(canonicalObs?.temp_c);
    const obsMs = canonicalObs?.report_time ? Date.parse(canonicalObs.report_time) : Number.NaN;
    const ageMin = Number.isFinite(obsMs) ? Math.max(0, Math.round((Date.now() - obsMs) / 60_000)) : (latest?.age_minutes ?? null);
    const obsNote = canonicalObs ? `VNKT · ${formatRelativeMinutes(ageMin, "Just reported")}` : "Station report unavailable";

    let diffValue = "Pending match";
    let diffNote = "Awaiting aligned forecast hour";
    let diffTone: "is-forecast" | "is-ok" | "" = "";
    if (weather && canonicalObs) {
      const merged: NepalWeatherResponse = {
        ...weather,
        station_report: {
          station: stationReport?.station ?? { icao: "VNKT", name: "Kathmandu/Tribhuvan Intl", lat: 27.6981, lon: 85.3592, elev_m: 1338 },
          observation: canonicalObs,
          history: stationReport?.history,
          source: stationReport?.source,
          age_minutes: ageMin,
          checked_at: stationReport?.checked_at ?? latest?.checked_at ?? null,
          attempted_at: stationReport?.attempted_at ?? new Date().toISOString(),
          status: "available",
        },
      };
      const summary = buildSimpleComparison(merged);
      if (summary.currentDiff) {
        const { diff_c, abs_diff_c } = summary.currentDiff;
        if (abs_diff_c < 0.05) {
          diffValue = "In agreement";
          diffTone = "is-ok";
        } else {
          diffValue = `${abs_diff_c.toFixed(1)}°C ${diff_c > 0 ? "warmer" : "cooler"}`;
          diffTone = "is-forecast";
        }
        diffNote = `Open-Meteo vs airport (${Math.round(summary.currentDiff.time_gap_minutes)} min gap)`;
      }
    }

    const bestTemp = (scoreboard?.rows ?? [])
      .filter((row): row is typeof row & { mae: number } => row.mae !== null)
      .sort((a, b) => a.mae - b.mae)[0];
    const modelValue = bestTemp ? modelName(bestTemp.model_code, bestTemp.model_label) : "No verified scores";
    const modelNote = bestTemp ? `${bestTemp.mae.toFixed(1)}°C MAE · ${bestTemp.n} matched hrs` : "Waiting for matched archive pairs";

    const opsValue = ops ? `${ops.observations_24h}/${ops.expected_24h} reports` : "Checking…";
    const opsNote = ops ? `Last 24h retained · ${ops.counts.scored_pairs} scored pairs` : "Loading pipeline status";
    const opsTone: "is-ok" | "is-warn" | "" = ops
      ? (ops.obs_age_minutes !== null && ops.obs_age_minutes > 90 ? "is-warn" : "is-ok")
      : "";

    return { obsTemp, obsNote, diffValue, diffNote, diffTone, modelValue, modelNote, opsValue, opsNote, opsTone };
  }, [stationReport, latest, weather, scoreboard, ops]);

  const airColumn = useMemo<ColumnData | null | undefined>(() => {
    const obs = pickNewestObservation(stationReport?.observation, latest?.observation);
    if (!obs) return latest || error ? null : undefined;
    const code = latest?.next_hours.find((q) => q.temp_c !== null)?.code;
    const hours = (latest?.next_hours ?? []).filter((q): q is typeof q & { temp_c: number } => q.code === code && q.temp_c !== null);
    return {
      ...skyDataFrom(obs, stationReport?.station ?? latest?.station ?? { lat: 27.6981, lon: 85.3592, elev_m: 1338 }),
      tempC: obs.temp_c,
      dewC: obs.dewpoint_c,
      pressureHpa: obs.pressure_hpa,
      reportMs: parseNptIso(obs.report_time),
      forecast: hours.length ? { label: modelName(hours[0].code, hours[0].label), points: hours.map((q) => ({ ms: Date.parse(q.valid_utc), tempC: q.temp_c })) } : null,
    };
  }, [stationReport, latest, error]);
  useWorldData("detailed", airColumn);

  const head = MASTHEADS[view];

  return (
    <div id="detailed" className="dw-page" data-view={view}>
      <div className="stage-copy">
        <header className="masthead" id="top" data-world-avoid="">
          <h1>{head.title}</h1>
          <p>{head.lede}</p>
          {error && <div className="banner" role="alert">{error}</div>}
        </header>
        <SceneIndex />
      </div>

      <div className="sheet">

      {view === "detailed" && (
        <>
          <section id="overview" aria-label="Current conditions">
            <LiveCard
              data={latest}
              refreshing={latestRefreshing}
              lastAttemptAt={latestAttemptAt}
              error={error}
              onRefresh={() => void loadLatest(true)}
            />
          </section>
          <section className="instrument-strip" aria-label="What matters right now">
            <div className="instrument">
              <span className="instrument-label">Airport observation</span>
              <strong className="instrument-value is-airport">{whatMatters.obsTemp}</strong>
              <span className="instrument-note">{whatMatters.obsNote}</span>
            </div>
            <div className="instrument">
              <span className="instrument-label">Forecast vs actual</span>
              <strong className={`instrument-value ${whatMatters.diffTone}`}>{whatMatters.diffValue}</strong>
              <span className="instrument-note">{whatMatters.diffNote}</span>
            </div>
            <div className="instrument">
              <span className="instrument-label">Top temperature model</span>
              <strong className="instrument-value">{whatMatters.modelValue}</strong>
              <span className="instrument-note">{whatMatters.modelNote}</span>
            </div>
            <div className="instrument">
              <span className="instrument-label">Archive coverage</span>
              <strong className={`instrument-value ${whatMatters.opsTone}`}>{whatMatters.opsValue}</strong>
              <span className="instrument-note">{whatMatters.opsNote}</span>
            </div>
          </section>
        </>
      )}

      {view === "live" && (
        <section id="live-source-analytics" aria-label="Live weather analysis">
          <LiveComparisonAnalytics latestArchive={latest} />
        </section>
      )}

      {view === "history" && (
        <>
          <section id="weather-workspace" aria-label="Historical archive">
            <WeatherWorkspace stations={stations} active />
          </section>
          <section id="forecast-analysis" aria-label="Forecast verification">
            <Suspense fallback={<Panel title="Forecast verification"><Skeleton height={320} label="Loading comparison data" /></Panel>}>
              <CompareChart active />
            </Suspense>
          </section>
        </>
      )}

      {view === "scoreboard" && (
        <>
          <Suspense fallback={<Panel title="Forecast performance"><Skeleton height={240} label="Loading performance data" /></Panel>}>
            <Scoreboard active />
          </Suspense>
          <details className="dw-tech-disclosure" open={techOpen} onToggle={(e) => setTechOpen(e.currentTarget.open)}>
            <summary>
              <span className="dw-tech-summary-title">
                <NavigationIcon name="clock" size={15} />
                <span>Technical source timing &amp; model run cadence</span>
              </span>
              <span className="meta-sample-pill">METAR delay · Model clocks · RMSE</span>
            </summary>
            <div className="dw-tech-disclosure-body">
              <Suspense fallback={<Panel id="source-performance" title="Source timing & verification"><Skeleton height={260} label="Loading source analysis" /></Panel>}>
                <SourcePerformance active={techOpen} />
              </Suspense>
            </div>
          </details>
        </>
      )}

      {view === "operations" && (
        <>
          <Suspense fallback={<Panel id="operations" title="Data reliability"><Skeleton height={180} label="Loading data reliability" /></Panel>}>
            <OpsPanel ops={ops} latest={latest} stationReport={stationReport} weather={weather} />
          </Suspense>
          <Suspense fallback={<Panel id="source-comparison" title="Feed cross-check"><Skeleton height={200} label="Loading report comparison" /></Panel>}>
            <ReportComparison active />
          </Suspense>
        </>
      )}

      <footer className="footer">
        <p>Observations from <a href="https://aviationweather.gov/" target="_blank" rel="noopener noreferrer">NOAA Aviation Weather Center</a> and <a href="https://dhm.gov.np/mfd/" target="_blank" rel="noopener noreferrer">DHM Nepal</a>. Forecasts from <a href="https://open-meteo.com/" target="_blank" rel="noopener noreferrer">Open-Meteo</a> (CC BY 4.0).</p>
      </footer>
      </div>
    </div>
  );
}
