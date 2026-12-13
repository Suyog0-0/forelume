import { Suspense, lazy, useCallback, useEffect, useRef, useState } from "react";
import { getLatest, getNepalWeather, getStationReport, getStations } from "./api";
import { useTheme } from "./theme";
import ThemeToggle from "./components/ThemeToggle";
import BrandLogo from "./components/icons/BrandLogo";
import { NavigationIcon } from "./components/icons/AppIcon";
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

const DETAILED_HASHES = new Set([
  "#detailed",
  "#overview",
  "#live-source-analytics",
  "#source-comparison",
  "#weather-workspace",
  "#forecast-analysis",
  "#source-performance",
  "#operations",
]);

function experienceFromHash(hash: string): "simple" | "detailed" {
  return DETAILED_HASHES.has(hash) ? "detailed" : "simple";
}

// Kick off the active route's chunk and primary API request immediately in parallel.
if (typeof window !== "undefined") {
  if (experienceFromHash(window.location.hash) === "detailed") {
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
  const [experience, setExperience] = useState<"simple" | "detailed">(() =>
    typeof window !== "undefined" ? experienceFromHash(window.location.hash) : "simple",
  );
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
    const syncExperience = () => {
      const hash = window.location.hash;
      const next = experienceFromHash(hash);
      setExperience(next);
      if (hash === "#simple" || hash === "#detailed" || hash === "" || hash === "#" || hash === "#top") {
        scrollToPageTop();
      } else if (DETAILED_HASHES.has(hash)) {
        const target = document.getElementById(hash.slice(1));
        if (target) target.scrollIntoView({ behavior: "smooth", block: "start" });
      }
    };
    window.addEventListener("hashchange", syncExperience);
    return () => window.removeEventListener("hashchange", syncExperience);
  }, [scrollToPageTop]);

  const selectExperience = (target: "simple" | "detailed") => {
    setExperience(target);
    scrollToPageTop();
  };

  return (
    <>
      <a className="skip-link" href="#main">Skip to content</a>
      <header className="topbar" ref={topbarRef}>
        <div className="topbar-inner">
          <a
            className="brand"
            href="#simple"
            onClick={() => selectExperience("simple")}
            aria-label="Forelume home — Simple Weather"
          >
            <BrandLogo variant="horizontal" size={28} />
          </a>

          <nav className="topnav" aria-label="Weather experiences">
            <a
              href="#simple"
              onClick={() => selectExperience("simple")}
              aria-current={experience === "simple" ? "page" : undefined}
            >
              <NavigationIcon name="sun" size={14} />
              <span>Simple Weather</span>
            </a>
            <a
              href="#detailed"
              onClick={() => selectExperience("detailed")}
              aria-current={experience === "detailed" ? "page" : undefined}
            >
              <NavigationIcon name="bar-chart" size={14} />
              <span>Detailed Weather</span>
            </a>
          </nav>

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
          {experience === "simple" ? (
            <SimpleWeather active onStatusChange={setSimpleApiStatus} />
          ) : (
            <DetailedWeather onStatusChange={handleDetailedStatus} />
          )}
        </Suspense>
      </main>
    </>
  );
}
