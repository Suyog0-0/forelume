import { Suspense, lazy, useCallback, useEffect, useState } from "react";
import { getCachedResponse, getLatest, getOps, getStations, isAbortError } from "../api";
import type { AnalysisStation, LatestResponse, OpsResponse } from "../contracts";
import LiveCard from "./LiveCard";
import LiveComparisonAnalytics from "./LiveComparisonAnalytics";
import WeatherWorkspace from "./WeatherWorkspace";
import DeferredSection from "./ui/DeferredSection";
import Icon from "./ui/Icon";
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

const SECTION_ANCHORS = new Set([
  "#overview",
  "#live-source-analytics",
  "#weather-workspace",
  "#forecast-analysis",
  "#source-comparison",
  "#source-performance",
  "#operations",
]);

export default function DetailedWeather({ onStatusChange }: { onStatusChange?: (status: DetailedStatus) => void }) {
  const [latest, setLatest] = useState<LatestResponse | null>(() => getCachedResponse<LatestResponse>("latest:VNKT")?.data ?? null);
  const [stations, setStations] = useState<AnalysisStation[]>(() => getCachedResponse<{ stations: AnalysisStation[] }>("/api/stations")?.data.stations ?? []);
  const [ops, setOps] = useState<OpsResponse | null>(() => getCachedResponse<OpsResponse>("/api/ops")?.data ?? null);
  const [error, setError] = useState("");
  const [latestRefreshing, setLatestRefreshing] = useState(false);
  const [latestAttemptAt, setLatestAttemptAt] = useState<string | null>(null);
  const [activeAnchor, setActiveAnchor] = useState<string>(() => (SECTION_ANCHORS.has(window.location.hash) ? window.location.hash : ""));
  const [opsVisible, setOpsVisible] = useState(() => window.location.hash === "#operations");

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
    return () => controller.abort();
  }, [loadLatest]);

  useEffect(() => {
    if (!opsVisible || ops) return;
    const controller = new AbortController();
    getOps(controller.signal).then((result) => setOps(result)).catch(() => undefined);
    return () => controller.abort();
  }, [opsVisible, ops]);

  useEffect(() => {
    const onHashChange = () => {
      if (SECTION_ANCHORS.has(window.location.hash)) {
        setActiveAnchor(window.location.hash);
        if (window.location.hash === "#operations") setOpsVisible(true);
      }
    };
    window.addEventListener("hashchange", onHashChange);
    return () => window.removeEventListener("hashchange", onHashChange);
  }, []);

  const activateSection = (hash: string) => {
    setActiveAnchor(hash);
    if (hash === "#operations") setOpsVisible(true);
  };

  return (
    <div id="detailed">
      {error && <div className="banner" role="alert">{error}</div>}
      <div className="page-head" id="top">
        <div>
          <span className="page-kicker">AVIATION WEATHER INTELLIGENCE</span>
          <h1>Detailed weather</h1>
          <p>Station observations, forecast comparisons, and source timing in a technical workspace.</p>
        </div>
        <span className="experience-badge">Professional · Advanced</span>
      </div>
      <nav className="detail-nav" aria-label="Detailed weather sections">
        <a href="#overview" className={activeAnchor === "#overview" || !activeAnchor ? "is-active" : undefined} onClick={() => activateSection("#overview")}><Icon name="activity" size={14} />Current weather</a>
        <a href="#live-source-analytics" className={activeAnchor === "#live-source-analytics" ? "is-active" : undefined} onClick={() => activateSection("#live-source-analytics")}><Icon name="layers" size={14} />Live analytics</a>
        <a href="#weather-workspace" className={activeAnchor === "#weather-workspace" ? "is-active" : undefined} onClick={() => activateSection("#weather-workspace")}><Icon name="sliders" size={14} />Historical &amp; models</a>
        <a href="#forecast-analysis" className={activeAnchor === "#forecast-analysis" ? "is-active" : undefined} onClick={() => activateSection("#forecast-analysis")}><Icon name="bar-chart" size={14} />Forecast accuracy</a>
        <a href="#source-comparison" className={activeAnchor === "#source-comparison" ? "is-active" : undefined} onClick={() => activateSection("#source-comparison")}><Icon name="compass" size={14} />Station reports</a>
        <a href="#source-performance" className={activeAnchor === "#source-performance" ? "is-active" : undefined} onClick={() => activateSection("#source-performance")}><Icon name="clock" size={14} />Source freshness</a>
        <a href="#operations" className={activeAnchor === "#operations" ? "is-active" : undefined} onClick={() => activateSection("#operations")}><Icon name="database" size={14} />Data operations</a>
      </nav>
      <div className="stack">
        <LiveCard
          id="overview"
          data={latest}
          refreshing={latestRefreshing}
          lastAttemptAt={latestAttemptAt}
          onRefresh={() => void loadLatest(true)}
        />
        <LiveComparisonAnalytics latestArchive={latest} />
        <WeatherWorkspace stations={stations} active />
        <DeferredSection
          id="forecast-analysis"
          title="Forecast verification & performance"
          description="Model predictions compared against airport observations and verification error scores."
          minHeight={380}
          forceActive={activeAnchor === "#forecast-analysis"}
        >
          <div className="analysis-grid" id="forecast-analysis">
            <Suspense fallback={<Panel title="Forecast verification"><Skeleton height={320} label="Loading comparison data" /></Panel>}>
              <CompareChart active />
            </Suspense>
            <Suspense fallback={<Panel title="Forecast performance"><Skeleton height={220} label="Loading performance data" /></Panel>}>
              <Scoreboard active />
            </Suspense>
          </div>
        </DeferredSection>
        <DeferredSection
          id="source-comparison"
          title="Station report comparison"
          description="Compare the latest Kathmandu airport temperature reports from Nepal’s DHM and NOAA Aviation Weather Center."
          minHeight={340}
          forceActive={activeAnchor === "#source-comparison"}
        >
          <Suspense fallback={<Panel title="Station report comparison"><Skeleton height={180} label="Loading report comparison" /></Panel>}>
            <ReportComparison active />
          </Suspense>
        </DeferredSection>
        <DeferredSection
          id="source-performance"
          title="Source freshness & forecast verification"
          description="Compare when station reports and model runs became available, then verify archived forecasts against nearby METAR observations."
          minHeight={240}
          forceActive={activeAnchor === "#source-performance"}
        >
          <Suspense fallback={<Panel title="Source freshness & forecast verification"><Skeleton height={280} label="Loading source performance" /></Panel>}>
            <SourcePerformance active />
          </Suspense>
        </DeferredSection>
        <DeferredSection
          id="operations"
          title="Pipeline health"
          description="Collection, freshness and verification coverage"
          minHeight={440}
          forceActive={activeAnchor === "#operations"}
        >
          <OpsTrigger onActivate={() => setOpsVisible(true)}>
            <Suspense fallback={<Panel title="Pipeline health"><Skeleton height={180} label="Loading pipeline health" /></Panel>}>
              <OpsPanel ops={ops} />
            </Suspense>
          </OpsTrigger>
        </DeferredSection>
      </div>
      <footer className="footer">
        <p>Observations from <a href="https://aviationweather.gov/" target="_blank" rel="noreferrer">NOAA Aviation Weather Center</a>. Forecast data by <a href="https://open-meteo.com/" target="_blank" rel="noreferrer">Open-Meteo</a> (CC BY 4.0), from the underlying weather models.</p>
        <p>One airport and a short collection period cannot support seasonal claims. Whole-degree temperature reports create an error floor of about 0.5°C.</p>
      </footer>
    </div>
  );
}

function OpsTrigger({ onActivate, children }: { onActivate: () => void; children: React.ReactNode }) {
  useEffect(() => {
    onActivate();
  }, [onActivate]);
  return <>{children}</>;
}
