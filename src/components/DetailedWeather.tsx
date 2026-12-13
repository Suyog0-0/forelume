import { Suspense, lazy, useCallback, useEffect, useState } from "react";
import { getCachedResponse, getLatest, getOps, getStations, isAbortError } from "../api";
import type { AnalysisStation, LatestResponse, OpsResponse } from "../contracts";
import LiveCard from "./LiveCard";
import LiveComparisonAnalytics from "./LiveComparisonAnalytics";
import WeatherWorkspace from "./WeatherWorkspace";
import { NavigationIcon, type AppIconName } from "./icons/AppIcon";
import Panel from "./ui/Panel";
import Skeleton from "./ui/Skeleton";

const CompareChart = lazy(() => import("./CompareChart"));
const Scoreboard = lazy(() => import("./Scoreboard"));
const ReportComparison = lazy(() => import("./ReportComparison"));
const SourcePerformance = lazy(() => import("./SourcePerformance"));
const OpsPanel = lazy(() => import("./OpsPanel"));

export interface DetailedStatus {
  error: string;
}

const CHAPTERS: Array<{ id: string; num: string; label: string; icon: AppIconName }> = [
  { id: "overview", num: "01", label: "Current", icon: "activity" },
  { id: "live-source-analytics", num: "02", label: "Live analysis", icon: "layers" },
  { id: "weather-workspace", num: "03", label: "Historical", icon: "calendar" },
  { id: "forecast-analysis", num: "04", label: "Accuracy", icon: "bar-chart" },
  { id: "sources-health", num: "05", label: "Sources & health", icon: "database" },
];

const CHAPTER_IDS = CHAPTERS.map((item) => item.id);

function chapterForHash(hash: string): string {
  const clean = hash.replace(/^#/, "");
  if (clean === "source-comparison" || clean === "source-performance" || clean === "operations") return "sources-health";
  return CHAPTER_IDS.includes(clean) ? clean : "overview";
}

function SectionChapter({
  id,
  num,
  title,
  summary,
  children,
}: {
  id: string;
  num: string;
  title: string;
  summary: string;
  children: React.ReactNode;
}) {
  return (
    <section id={id} className="dw-chapter" aria-labelledby={`chapter-heading-${id}`}>
      <header className="dw-chapter-head">
        <span className="dw-chapter-num" aria-hidden="true">{num}</span>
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
  const [latest, setLatest] = useState<LatestResponse | null>(() => getCachedResponse<LatestResponse>("latest:VNKT")?.data ?? null);
  const [stations, setStations] = useState<AnalysisStation[]>(() => getCachedResponse<{ stations: AnalysisStation[] }>("/api/stations")?.data.stations ?? []);
  const [ops, setOps] = useState<OpsResponse | null>(() => getCachedResponse<OpsResponse>("/api/ops")?.data ?? null);
  const [error, setError] = useState("");
  const [latestRefreshing, setLatestRefreshing] = useState(false);
  const [latestAttemptAt, setLatestAttemptAt] = useState<string | null>(null);
  const [activeId, setActiveId] = useState<string>(() => chapterForHash(window.location.hash));

  const loadLatest = useCallback(async (force = false, signal?: AbortSignal) => {
    setLatestRefreshing(true);
    setLatestAttemptAt(new Date().toISOString());
    try {
      const result = await getLatest("VNKT", force, signal);
      setLatest(result);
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
    getStations(controller.signal)
      .then((result) => setStations(result.stations))
      .catch((reason) => { if (!isAbortError(reason)) setStations([]); });
    getOps(controller.signal)
      .then((result) => setOps(result))
      .catch(() => undefined);
    return () => controller.abort();
  }, [loadLatest]);

  // Scroll-spy across the 5 main narrative chapters.
  useEffect(() => {
    if (typeof IntersectionObserver === "undefined") return;
    const observer = new IntersectionObserver(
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
    for (const id of CHAPTER_IDS) {
      const el = document.getElementById(id);
      if (el) observer.observe(el);
    }
    return () => observer.disconnect();
  }, []);

  const navigateToSection = (event: React.MouseEvent<HTMLAnchorElement>, id: string) => {
    event.preventDefault();
    setActiveId(id);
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

  return (
    <div id="detailed">
      {error && <div className="banner" role="alert">{error}</div>}
      <div className="page-head" id="top">
        <div>
          <span className="page-kicker">AVIATION WEATHER INTELLIGENCE</span>
          <h1>Detailed weather</h1>
          <p>Kathmandu airport observations followed through live comparisons, historical context, forecast accuracy, and pipeline health.</p>
        </div>
      </div>

      <nav className="detail-nav" aria-label="Detailed weather sections">
        {CHAPTERS.map((item) => (
          <a
            key={item.id}
            href={`#${item.id}`}
            className={activeId === item.id ? "is-active" : undefined}
            aria-current={activeId === item.id ? "location" : undefined}
            onClick={(e) => navigateToSection(e, item.id)}
          >
            <span className="detail-nav-num" aria-hidden="true">{item.num}</span>
            <NavigationIcon name={item.icon} size={14} />
            <span>{item.label}</span>
          </a>
        ))}
      </nav>

      <div className="dw-chapters">
        <SectionChapter
          id="overview"
          num="01"
          title="Current conditions"
          summary="Latest Kathmandu Tribhuvan Airport (VNKT) weather reading and short-range model outlook."
        >
          <LiveCard
            data={latest}
            refreshing={latestRefreshing}
            lastAttemptAt={latestAttemptAt}
            error={error}
            onRefresh={() => void loadLatest(true)}
          />
        </SectionChapter>

        <SectionChapter
          id="live-source-analytics"
          num="02"
          title="Live weather analysis"
          summary="Temperature gap, direction, and 24-hour fluctuation between airport observations and Open-Meteo forecasts."
        >
          <LiveComparisonAnalytics latestArchive={latest} />
        </SectionChapter>

        <SectionChapter
          id="weather-workspace"
          num="03"
          title="Historical weather"
          summary="Inspect retained station history, year-over-year comparisons, and regional forecast windows."
        >
          <WeatherWorkspace stations={stations} active />
        </SectionChapter>

        <SectionChapter
          id="forecast-analysis"
          num="04"
          title="Forecast accuracy"
          summary="Evaluate how closely archived forecast models matched airport readings and persistence baselines."
        >
          <div className="analysis-grid">
            <Suspense fallback={<Panel title="Forecast verification"><Skeleton height={320} label="Loading comparison data" /></Panel>}>
              <CompareChart active />
            </Suspense>
            <Suspense fallback={<Panel title="Forecast performance"><Skeleton height={240} label="Loading performance data" /></Panel>}>
              <Scoreboard active />
            </Suspense>
          </div>
        </SectionChapter>

        <SectionChapter
          id="sources-health"
          num="05"
          title="Data sources & system health"
          summary="Reporting feed agreement, source issue timing, and automated database ingestion health."
        >
          <Suspense fallback={<Panel id="source-comparison" title="Station report comparison"><Skeleton height={220} label="Loading report comparison" /></Panel>}>
            <ReportComparison active />
          </Suspense>

          <details className="dw-tech-disclosure">
            <summary>
              <span className="dw-tech-summary-title">
                <NavigationIcon name="clock" size={15} />
                <span>Source timing &amp; model issue verification</span>
              </span>
              <span className="meta-sample-pill">Run clocks · Cadence · RMSE</span>
            </summary>
            <div className="dw-tech-disclosure-body">
              <Suspense fallback={<Panel id="source-performance" title="Source timing & verification"><Skeleton height={260} label="Loading source analysis" /></Panel>}>
                <SourcePerformance active />
              </Suspense>
            </div>
          </details>

          <Suspense fallback={<Panel id="operations" title="Pipeline health"><Skeleton height={220} label="Loading pipeline health" /></Panel>}>
            <OpsPanel ops={ops} />
          </Suspense>
        </SectionChapter>
      </div>

      <footer className="footer">
        <p>Observations from <a href="https://aviationweather.gov/" target="_blank" rel="noreferrer">NOAA Aviation Weather Center</a> and <a href="https://dhm.gov.np/mfd/" target="_blank" rel="noreferrer">DHM Nepal</a>. Forecasts from <a href="https://open-meteo.com/" target="_blank" rel="noreferrer">Open-Meteo</a> (CC BY 4.0).</p>
      </footer>
    </div>
  );
}
