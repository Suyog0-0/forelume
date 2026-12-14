import { Suspense, lazy, useCallback, useEffect, useMemo, useState } from "react";
import { getCachedResponse, getLatest, getNepalWeather, getOps, getScoreboard, getStations, getStationReport, isAbortError } from "../api";
import type { AnalysisStation, LatestResponse, NepalWeatherResponse, OpsResponse, ScoreboardResponse, StationReportResponse } from "../contracts";
import { modelName } from "../displayNames";
import { useTheme } from "../theme";
import { buildSimpleComparison, formatRelativeMinutes } from "../simpleComparison";
import { formatTempWhole, pickNewestObservation } from "../weatherTruth";
import LiveCard from "./LiveCard";
import LiveComparisonAnalytics from "./LiveComparisonAnalytics";
import WeatherWorkspace from "./WeatherWorkspace";
import ThemeToggle from "./ThemeToggle";
import { NavigationIcon, type AppIconName } from "./icons/AppIcon";
import Panel from "./ui/Panel";
import Skeleton from "./ui/Skeleton";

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

const SECTIONS: Array<{ id: string; label: string; icon: AppIconName }> = [
  { id: "overview", label: "Current", icon: "activity" },
  { id: "live-source-analytics", label: "Live analysis", icon: "layers" },
  { id: "weather-workspace", label: "Archive", icon: "calendar" },
  { id: "forecast-analysis", label: "Accuracy", icon: "bar-chart" },
  { id: "sources-health", label: "Reliability", icon: "database" },
];

const SECTION_IDS = SECTIONS.map((item) => item.id);

function sectionForHash(hash: string): string {
  const clean = hash.replace(/^#/, "");
  if (clean === "source-comparison" || clean === "source-performance" || clean === "operations") return "sources-health";
  return SECTION_IDS.includes(clean) ? clean : "overview";
}

function SectionChapter({
  id,
  icon,
  title,
  summary,
  children,
}: {
  id: string;
  icon: AppIconName;
  title: string;
  summary: string;
  children: React.ReactNode;
}) {
  return (
    <section id={id} className="dw-chapter" aria-labelledby={`chapter-heading-${id}`}>
      <header className="dw-chapter-head">
        <span className="dw-chapter-icon" aria-hidden="true">
          <NavigationIcon name={icon} size={16} />
        </span>
        <div>
          <h2 id={`chapter-heading-${id}`}>{title}</h2>
          <p>{summary}</p>
        </div>
      </header>
      <div className="dw-chapter-body">{children}</div>
    </section>
  );
}

export default function DetailedWeather({ onStatusChange }: { onStatusChange?: (status: DetailedStatus) => void }) {
  const [theme, toggleTheme] = useTheme();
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
  const [activeId, setActiveId] = useState<string>(() => sectionForHash(window.location.hash));
  const [unlocked, setUnlocked] = useState<Set<string>>(() => {
    const initial = sectionForHash(window.location.hash);
    return new Set(["overview", "live-source-analytics", initial]);
  });
  const [techOpen, setTechOpen] = useState(() => window.location.hash === "#source-performance");

  const unlockSection = useCallback((id: string) => {
    setUnlocked((prev) => {
      if (prev.has(id)) return prev;
      const next = new Set(prev);
      next.add(id);
      return next;
    });
  }, []);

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

    // Ensure below-the-fold sections warm up even if the user hasn't scrolled yet after primary render settles.
    const idleTimer = window.setTimeout(() => {
      setUnlocked((prev) => new Set([...prev, "weather-workspace", "forecast-analysis", "sources-health"]));
    }, 1100);

    return () => {
      window.clearTimeout(secondaryTimer);
      window.clearTimeout(idleTimer);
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

  useEffect(() => {
    if (typeof IntersectionObserver === "undefined") return;
    const navObserver = new IntersectionObserver(
      (entries) => {
        const visible = entries
          .filter((entry) => entry.isIntersecting)
          .sort((a, b) => a.boundingClientRect.top - b.boundingClientRect.top);
        if (visible[0]?.target.id) {
          setActiveId(visible[0].target.id);
        }
      },
      { rootMargin: "-145px 0px -62% 0px", threshold: 0 },
    );
    const loadObserver = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          if (entry.isIntersecting && entry.target.id) {
            unlockSection(entry.target.id);
          }
        }
      },
      { rootMargin: "420px 0px", threshold: 0 },
    );
    for (const id of SECTION_IDS) {
      const el = document.getElementById(id);
      if (el) {
        navObserver.observe(el);
        loadObserver.observe(el);
      }
    }
    return () => {
      navObserver.disconnect();
      loadObserver.disconnect();
    };
  }, [unlockSection]);

  const navigateToSection = (event: React.MouseEvent<HTMLAnchorElement>, id: string) => {
    event.preventDefault();
    setActiveId(id);
    unlockSection(id);
    const el = document.getElementById(id);
    if (el) {
      el.scrollIntoView({ behavior: "smooth", block: "start" });
    }
    try {
      window.history.replaceState(null, "", `#${id}`);
    } catch {
      // Ignore history restrictions.
    }
  };

  const apiStatus = error ? "unavailable" : "connected";
  const apiStatusLabel = error ? "Station API issue" : "Station API live";

  return (
    <div id="detailed">
      {error && <div className="banner" role="alert">{error}</div>}
      <div className="page-head" id="top">
        <div>
          <span className="page-kicker">AVIATION WEATHER ANALYTICS</span>
          <h1>Detailed weather</h1>
          <p>Kathmandu airport observations, live comparisons, historical trends, model accuracy, and data reliability.</p>
        </div>
        <div className="page-actions">
          <ThemeToggle theme={theme} onToggle={toggleTheme} />
          <span
            className={`connection${apiStatus === "unavailable" ? " is-down" : ""}`}
            role="status"
            title={apiStatusLabel}
          >
            <i aria-hidden="true" />
            <span className="connection-text">{apiStatusLabel}</span>
          </span>
        </div>
      </div>

      <nav className="detail-nav" aria-label="Detailed weather sections">
        {SECTIONS.map((item) => (
          <a
            key={item.id}
            href={`#${item.id}`}
            className={activeId === item.id ? "is-active" : undefined}
            aria-current={activeId === item.id ? "location" : undefined}
            onClick={(e) => navigateToSection(e, item.id)}
          >
            <NavigationIcon name={item.icon} size={14} />
            <span>{item.label}</span>
          </a>
        ))}
      </nav>

      <div className="dw-chapters">
        <SectionChapter
          id="overview"
          icon="activity"
          title="Current conditions"
          summary="Latest Kathmandu Tribhuvan Airport (VNKT) report and near-term model outlook."
        >
          <LiveCard
            data={latest}
            refreshing={latestRefreshing}
            lastAttemptAt={latestAttemptAt}
            error={error}
            onRefresh={() => void loadLatest(true)}
          />
        </SectionChapter>

        <section className="what-matters" aria-label="What matters summary">
          <div className="what-matters-head">
            <h2>What matters right now</h2>
            <p>Quick orientation before exploring the analytical sections below.</p>
          </div>
          <div className="what-matters-grid">
            <div className="what-matters-item">
              <span className="what-matters-label">Airport observation</span>
              <strong className="what-matters-value is-airport">{whatMatters.obsTemp}</strong>
              <span className="what-matters-note">{whatMatters.obsNote}</span>
            </div>
            <div className="what-matters-item">
              <span className="what-matters-label">Forecast vs actual</span>
              <strong className={`${whatMatters.diffTone} what-matters-value`}>{whatMatters.diffValue}</strong>
              <span className="what-matters-note">{whatMatters.diffNote}</span>
            </div>
            <div className="what-matters-item">
              <span className="what-matters-label">Top temperature model</span>
              <strong className="what-matters-value">{whatMatters.modelValue}</strong>
              <span className="what-matters-note">{whatMatters.modelNote}</span>
            </div>
            <div className="what-matters-item">
              <span className="what-matters-label">Archive coverage</span>
              <strong className={`${whatMatters.opsTone} what-matters-value`}>{whatMatters.opsValue}</strong>
              <span className="what-matters-note">{whatMatters.opsNote}</span>
            </div>
          </div>
          <p className="muted-text">
            {" "}
            <strong>Observations:</strong> {whatMatters.obsNote} · <strong>Difference:</strong> {whatMatters.diffNote}
          </p>
        </section>

        <SectionChapter
          id="live-source-analytics"
          icon="layers"
          title="Live weather analysis"
          summary="Direct temperature gap, 24-hour fluctuation, and trend alignment between VNKT and Open-Meteo."
        >
          <LiveComparisonAnalytics latestArchive={latest} />
        </SectionChapter>

        <SectionChapter
          id="weather-workspace"
          icon="calendar"
          title="Historical & seasonal archive"
          summary="Retained Kathmandu airport records, seasonal year-over-year patterns, and archived forecasts."
        >
          <WeatherWorkspace stations={stations} active={unlocked.has("weather-workspace")} />
        </SectionChapter>

        <SectionChapter
          id="forecast-analysis"
          icon="bar-chart"
          title="Forecast accuracy"
          summary="How closely past model forecasts matched actual airport observations and which model performed best."
        >
          <div className="analysis-grid">
            <Suspense fallback={<Panel title="Forecast verification"><Skeleton height={320} label="Loading comparison data" /></Panel>}>
              <CompareChart active={unlocked.has("forecast-analysis")} />
            </Suspense>
            <Suspense fallback={<Panel title="Forecast performance"><Skeleton height={240} label="Loading performance data" /></Panel>}>
              <Scoreboard active={unlocked.has("forecast-analysis")} />
            </Suspense>
          </div>
        </SectionChapter>

        <SectionChapter
          id="sources-health"
          icon="database"
          title="Data reliability"
          summary="Overall status of airport reports, forecast availability, archive completeness, and collection runs."
        >
          <Suspense fallback={<Panel id="operations" title="Data reliability"><Skeleton height={180} label="Loading data reliability" /></Panel>}>
            <OpsPanel ops={ops} latest={latest} stationReport={stationReport} weather={weather} />
          </Suspense>

          <Suspense fallback={<Panel id="source-comparison" title="Feed cross-check"><Skeleton height={200} label="Loading report comparison" /></Panel>}>
            <ReportComparison active={unlocked.has("sources-health")} />
          </Suspense>

          <details
            className="dw-tech-disclosure"
            open={techOpen}
            onToggle={(e) => setTechOpen(e.currentTarget.open)}
          >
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
        </SectionChapter>
      </div>

      <footer className="footer">
        <p>Observations from <a href="https://aviationweather.gov/" target="_blank" rel="noopener noreferrer">NOAA Aviation Weather Center</a> and <a href="https://dhm.gov.np/mfd/" target="_blank" rel="noopener noreferrer">DHM Nepal</a>. Forecasts from <a href="https://open-meteo.com/" target="_blank" rel="noopener noreferrer">Open-Meteo</a> (CC BY 4.0).</p>
      </footer>
    </div>
  );
}
