import { Suspense, lazy, useCallback, useEffect, useRef, useState } from "react";
import { getLatest, getNepalWeather, getStationReport, getStations } from "./api";
import { useTheme } from "./theme";
import ThemeToggle from "./components/ThemeToggle";
import BrandLogo from "./components/icons/BrandLogo";
import { NavigationIcon, type AppIconName } from "./components/icons/AppIcon";
import Skeleton from "./components/ui/Skeleton";
import type { WeatherApiStatus } from "./components/SimpleWeather";
import type { DetailedStatus } from "./components/DetailedWeather";
import "./styles/tokens.css";
import "./styles/base.css";
import "./styles/ui.css";
import "./App.css";

const loadSimpleWeather = () => import("./components/SimpleWeather");
const loadDetailedWeather = () => import("./components/DetailedWeather");
const SimpleWeather = lazy(loadSimpleWeather);
const DetailedWeather = lazy(loadDetailedWeather);

export type PageId = "simple" | "detailed" | "live" | "history" | "scoreboard" | "operations";

const PAGES: Array<{ id: PageId; label: string; short: string; icon: AppIconName }> = [
  { id: "simple", label: "Simple Weather", short: "Simple", icon: "sun" },
  { id: "detailed", label: "Detailed Weather", short: "Detail", icon: "wind" },
  { id: "live", label: "Live Comparison", short: "Compare", icon: "layers" },
  { id: "history", label: "Historical Analytics", short: "History", icon: "calendar" },
  { id: "scoreboard", label: "Scoreboard", short: "Scores", icon: "bar-chart" },
  { id: "operations", label: "Operations", short: "Ops", icon: "database" },
];

// Old single-page section anchors keep working as deep links.
const LEGACY_HASHES: Record<string, PageId> = {
  overview: "detailed",
  "live-source-analytics": "live",
  "weather-workspace": "history",
  "forecast-analysis": "history",
  "source-performance": "scoreboard",
  "sources-health": "operations",
  "source-comparison": "operations",
};

function pageFromHash(hash: string): PageId {
  const clean = hash.replace(/^#/, "");
  return PAGES.find((p) => p.id === clean)?.id ?? LEGACY_HASHES[clean] ?? "simple";
}

if (typeof window !== "undefined") {
  if (pageFromHash(window.location.hash) !== "simple") {
    void loadDetailedWeather();
    void getLatest("VNKT").catch(() => undefined);
    void getStations().catch(() => undefined);
  } else {
    void loadSimpleWeather();
    void getNepalWeather({ includeReport: false }).catch(() => undefined);
    void getStationReport(false).catch(() => undefined);
  }
}

export default function App() {
  const [page, setPage] = useState<PageId>(() =>
    typeof window !== "undefined" ? pageFromHash(window.location.hash) : "simple",
  );
  const experience = page === "simple" ? "simple" : "detailed";
  const [detailedError, setDetailedError] = useState("");
  const [simpleApiStatus, setSimpleApiStatus] = useState<WeatherApiStatus>("checking");
  const [theme, toggleTheme] = useTheme();
  const topbarRef = useRef<HTMLElement | null>(null);

  useEffect(() => {
    const el = topbarRef.current;
    if (!el || typeof document === "undefined") return;
    const syncTopbarHeight = () => {
      const h = Math.ceil(el.getBoundingClientRect().height);
      if (h > 0) document.documentElement.style.setProperty("--topbar-actual-h", `${h}px`);
    };
    syncTopbarHeight();
    if (typeof ResizeObserver === "undefined") return;
    const ro = new ResizeObserver(syncTopbarHeight);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  const apiStatus = experience === "simple" ? simpleApiStatus : detailedError ? "unavailable" : "connected";
  const apiStatusLabel =
    experience === "simple"
      ? apiStatus === "checking"
        ? "Checking weather"
        : apiStatus === "connected"
          ? "Weather data available"
          : apiStatus === "degraded"
            ? "Using last weather data"
            : "Weather unavailable"
      : apiStatus === "connected"
        ? "Station API live"
        : "Station API issue";

  const scrollToPageTop = useCallback(() => {
    window.requestAnimationFrame(() =>
      window.requestAnimationFrame(() => window.scrollTo({ top: 0, behavior: "smooth" })),
    );
  }, []);

  const handleDetailedStatus = useCallback((status: DetailedStatus) => {
    setDetailedError(status.error);
  }, []);

  useEffect(() => {
    const sync = () => {
      setPage(pageFromHash(window.location.hash));
      scrollToPageTop();
    };
    window.addEventListener("hashchange", sync);
    return () => window.removeEventListener("hashchange", sync);
  }, [scrollToPageTop]);

  const navLinks = (className: string, withIcon: boolean) =>
    PAGES.map((item) => (
      <a key={item.id} className={className} href={`#${item.id}`} aria-current={page === item.id ? "page" : undefined}>
        {withIcon && <NavigationIcon name={item.icon} size={20} />}
        <span>{withIcon ? item.short : item.label}</span>
      </a>
    ));

  return (
    <>
      <a className="skip-link" href="#main">Skip to content</a>
      <header className="topbar" ref={topbarRef}>
        <div className="topbar-inner">
          <div className="topbar-lead">
            <a className="brand" href="#simple" aria-label="Forelume home — Simple Weather">
              <BrandLogo variant="horizontal" size={24} />
            </a>
            <span className="topbar-divider" aria-hidden="true" />
            <span className="station-chip">
              <i aria-hidden="true" />
              <span>Kathmandu · VNKT</span>
            </span>
          </div>

          <nav className="topnav" aria-label="Primary navigation">{navLinks("topnav-link", false)}</nav>

          <div className="topbar-actions">
            <span
              className={`connection${apiStatus === "unavailable" || apiStatus === "degraded" ? " is-down" : ""}`}
              role="status"
              title={apiStatusLabel}
            >
              <i aria-hidden="true" />
              <span className="connection-text">{apiStatusLabel}</span>
            </span>
            <ThemeToggle theme={theme} onToggle={toggleTheme} />
          </div>
        </div>
        <nav className="tabnav" aria-label="Tablet navigation">{navLinks("tabnav-link", false)}</nav>
      </header>

      <main className="page" id="main">
        <Suspense
          fallback={
            <div className="page-loading-shell" aria-busy="true">
              <Skeleton height={44} width="45%" label="Loading weather workspace" />
              <Skeleton height={240} label="Loading primary weather view" />
            </div>
          }
        >
          {page === "simple" ? (
            <SimpleWeather active onStatusChange={setSimpleApiStatus} />
          ) : (
            <DetailedWeather view={page} onStatusChange={handleDetailedStatus} />
          )}
        </Suspense>
      </main>
      <nav className="bottomnav" aria-label="Mobile navigation">{navLinks("bottomnav-link", true)}</nav>
    </>
  );
}
