import { Suspense, lazy, useCallback, useEffect, useState } from "react";
import { getLatest, getNepalWeather, getStationReport, getStations } from "./api";
import { useTheme } from "./theme";
import ThemeToggle from "./components/ThemeToggle";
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

// Kick off the active route's chunk and primary API request immediately in parallel.
if (typeof window !== "undefined") {
  if (window.location.hash === "#simple") {
    void loadSimpleWeather();
    void getNepalWeather({ includeReport: false }).catch(() => undefined);
    void getStationReport(false).catch(() => undefined);
  } else {
    void loadDetailedWeather();
    void getLatest("VNKT").catch(() => undefined);
    void getStations().catch(() => undefined);
  }
}

export default function App() {
  const [experience, setExperience] = useState<"simple" | "detailed">(() => window.location.hash === "#simple" ? "simple" : "detailed");
  const [detailedError, setDetailedError] = useState("");
  const [simpleApiStatus, setSimpleApiStatus] = useState<WeatherApiStatus>("checking");
  const [theme, toggleTheme] = useTheme();
  const apiStatus = experience === "simple" ? simpleApiStatus : detailedError ? "unavailable" : "connected";
  const apiStatusLabel = experience === "simple"
    ? apiStatus === "checking" ? "Checking weather" : apiStatus === "connected" ? "Weather data available" : apiStatus === "degraded" ? "Using last weather data" : "Weather unavailable"
    : apiStatus === "connected" ? "Station API available" : "Station API unavailable";

  const scrollToPageTop = useCallback(() => {
    window.requestAnimationFrame(() => window.requestAnimationFrame(() => window.scrollTo({ top: 0, behavior: "smooth" })));
  }, []);

  const handleDetailedStatus = useCallback((status: DetailedStatus) => {
    setDetailedError(status.error);
  }, []);

  useEffect(() => {
    const syncExperience = () => {
      const hash = window.location.hash;
      if (hash !== "#simple" && hash !== "#detailed") return;
      setExperience(hash === "#simple" ? "simple" : "detailed");
      scrollToPageTop();
    };
    window.addEventListener("hashchange", syncExperience);
    return () => window.removeEventListener("hashchange", syncExperience);
  }, [scrollToPageTop]);

  return (
    <>
      <a className="skip-link" href="#main">Skip to content</a>
      <header className="topbar">
        <div className="topbar-inner">
          <a className="brand" href={experience === "simple" ? "#simple" : "#top"} onClick={scrollToPageTop} aria-label="Forelume home"><span className="brand-mark" aria-hidden="true">F</span>Forelume</a>
          <nav className="topnav" aria-label="Weather experiences"><a href="#simple" onClick={scrollToPageTop} aria-current={experience === "simple" ? "page" : undefined}>Simple Weather</a><a href="#detailed" onClick={scrollToPageTop} aria-current={experience === "detailed" ? "page" : undefined}>Detailed Weather</a></nav>
          <div className="topbar-actions">
            <span className={`connection${apiStatus === "unavailable" || apiStatus === "degraded" ? " is-down" : ""}`} role="status"><i aria-hidden="true" /><span className="connection-text">{apiStatusLabel}</span></span>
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
