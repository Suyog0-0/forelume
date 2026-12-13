import { Suspense, lazy, useCallback, useEffect, useState } from "react";
import { getCachedResponse, getLatest, getOps, getStations, isAbortError } from "../api";
import type { AnalysisStation, LatestResponse, OpsResponse } from "../contracts";
import LiveCard from "./LiveCard";
import LiveComparisonAnalytics from "./LiveComparisonAnalytics";
import WeatherWorkspace from "./WeatherWorkspace";
import Icon, { type IconName } from "./ui/Icon";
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

const NAV_ITEMS: Array<{ id: string; label: string; icon: IconName }> = [
  { id: "overview", label: "Current", icon: "activity" },
  { id: "live-source-analytics", label: "Live comparison", icon: "layers" },
  { id: "source-comparison", label: "Station reports", icon: "compass" },
  { id: "weather-workspace", label: "Historical", icon: "calendar" },
  { id: "forecast-analysis", label: "Verification", icon: "bar-chart" },
  { id: "source-performance", label: "Source timing", icon: "clock" },
  { id: "operations", label: "Pipeline health", icon: "database" },
];

const SECTION_IDS = NAV_ITEMS.map((item) => item.id);

export default function DetailedWeather({ onStatusChange }: { onStatusChange?: (status: DetailedStatus) => void }) {
  const [latest, setLatest] = useState<LatestResponse | null>(() => getCachedResponse<LatestResponse>("latest:VNKT")?.data ?? null);
  const [stations, setStations] = useState<AnalysisStation[]>(() => getCachedResponse<{ stations: AnalysisStation[] }>("/api/stations")?.data.stations ?? []);
  const [ops, setOps] = useState<OpsResponse | null>(() => getCachedResponse<OpsResponse>("/api/ops")?.data ?? null);
  const [error, setError] = useState("");
  const [latestRefreshing, setLatestRefreshing] = useState(false);
  const [latestAttemptAt, setLatestAttemptAt] = useState<string | null>(null);
  const [activeId, setActiveId] = useState<string>(() => {
    const hash = window.location.hash.replace(/^#/, "");
    return SECTION_IDS.includes(hash) ? hash : "overview";
  });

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

  // Scroll-spy: highlight the section currently near the top of the viewport.
  // Re-observe when lazy Suspense boundaries swap fallback panels for mounted sections.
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
      { rootMargin: "-140px 0px -65% 0px", threshold: 0 },
    );
    const observed = new Set<Element>();
    const syncTargets = () => {
      for (const id of SECTION_IDS) {
        const el = document.getElementById(id);
        if (el && !observed.has(el)) {
          observed.add(el);
          observer.observe(el);
        }
      }
    };
    syncTargets();
    const container = document.getElementById("detailed");
    const mutationObserver = container && typeof MutationObserver !== "undefined"
      ? new MutationObserver(syncTargets)
      : null;
    if (mutationObserver && container) {
      mutationObserver.observe(container, { childList: true, subtree: true });
    }
    return () => {
      mutationObserver?.disconnect();
      observer.disconnect();
    };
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
          <span className="page-kicker">AVIATION WEATHER ANALYTICS</span>
          <h1>Detailed weather</h1>
          <p>Kathmandu airport observations, model verification, and data pipeline health.</p>
        </div>
      </div>

      <nav className="detail-nav" aria-label="Detailed weather sections">
        {NAV_ITEMS.map((item) => (
          <a
            key={item.id}
            href={`#${item.id}`}
            className={activeId === item.id ? "is-active" : undefined}
            aria-current={activeId === item.id ? "location" : undefined}
            onClick={(e) => navigateToSection(e, item.id)}
          >
            <Icon name={item.icon} size={14} />
            <span>{item.label}</span>
          </a>
        ))}
      </nav>

      <div className="stack">
        {/* Primary Weather Information */}
        <LiveCard
          id="overview"
          data={latest}
          refreshing={latestRefreshing}
          lastAttemptAt={latestAttemptAt}
          error={error}
          onRefresh={() => void loadLatest(true)}
        />
        <LiveComparisonAnalytics latestArchive={latest} />
        <Suspense fallback={<Panel id="source-comparison" title="Station report comparison"><Skeleton height={220} label="Loading report comparison" /></Panel>}>
          <ReportComparison active />
        </Suspense>

        {/* Historical and Predictive Information */}
        <WeatherWorkspace stations={stations} active />
        <div className="analysis-grid" id="forecast-analysis">
          <Suspense fallback={<Panel title="Forecast verification"><Skeleton height={320} label="Loading comparison data" /></Panel>}>
            <CompareChart active />
          </Suspense>
          <Suspense fallback={<Panel title="Forecast performance"><Skeleton height={240} label="Loading performance data" /></Panel>}>
            <Scoreboard active />
          </Suspense>
        </div>

        {/* Data Infrastructure & Diagnostics */}
        <Suspense fallback={<Panel id="source-performance" title="Source timing & verification"><Skeleton height={260} label="Loading source analysis" /></Panel>}>
          <SourcePerformance active />
        </Suspense>
        <Suspense fallback={<Panel id="operations" title="Pipeline health"><Skeleton height={220} label="Loading pipeline health" /></Panel>}>
          <OpsPanel ops={ops} />
        </Suspense>
      </div>

      <footer className="footer">
        <p>Observations from <a href="https://aviationweather.gov/" target="_blank" rel="noreferrer">NOAA Aviation Weather Center</a> and <a href="https://dhm.gov.np/mfd/" target="_blank" rel="noreferrer">DHM Nepal</a>. Forecasts from <a href="https://open-meteo.com/" target="_blank" rel="noreferrer">Open-Meteo</a> (CC BY 4.0).</p>
      </footer>
    </div>
  );
}
