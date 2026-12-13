import { useCallback, useEffect, useState } from "react";
import { getLatest, getOps, getStations } from "./api";
import type { AnalysisStation, LatestResponse, OpsResponse } from "./contracts";
import { useTheme } from "./theme";
import LiveCard from "./components/LiveCard";
import CompareChart from "./components/CompareChart";
import Scoreboard from "./components/Scoreboard";
import ReportComparison from "./components/ReportComparison";
import OpsPanel from "./components/OpsPanel";
import ThemeToggle from "./components/ThemeToggle";
import WeatherWorkspace from "./components/WeatherWorkspace";
import SimpleWeather, { type WeatherApiStatus } from "./components/SimpleWeather";
import SourcePerformance from "./components/SourcePerformance";
import "./styles/tokens.css";
import "./styles/base.css";
import "./styles/ui.css";
import "./App.css";

export default function App() {
  const [experience, setExperience] = useState(() => window.location.hash === "#simple" ? "simple" : "detailed");
  const [latest, setLatest] = useState<LatestResponse | null>(null);
  const [stations, setStations] = useState<AnalysisStation[]>([]);
  const [ops, setOps] = useState<OpsResponse | null>(null);
  const [error, setError] = useState("");
  const [latestRefreshing, setLatestRefreshing] = useState(false);
  const [latestAttemptAt, setLatestAttemptAt] = useState<string | null>(null);
  const [simpleApiStatus, setSimpleApiStatus] = useState<WeatherApiStatus>("checking");
  const [theme, toggleTheme] = useTheme();
  const apiStatus = experience === "simple" ? simpleApiStatus : error ? "unavailable" : "connected";
  const apiStatusLabel = experience === "simple"
    ? apiStatus === "checking" ? "Checking weather" : apiStatus === "connected" ? "Weather data available" : apiStatus === "degraded" ? "Using last weather data" : "Weather unavailable"
    : apiStatus === "connected" ? "Station API available" : "Station API unavailable";

  const loadLatest = useCallback(async () => {
    setLatestRefreshing(true);
    setLatestAttemptAt(new Date().toISOString());
    try { setLatest(await getLatest()); setError(""); }
    catch { setError("The station archive could not be checked. The last available report is retained."); }
    finally { setLatestRefreshing(false); }
  }, []);

  const scrollToPageTop = () => window.requestAnimationFrame(() => window.requestAnimationFrame(() => window.scrollTo({ top: 0, behavior: "smooth" })));

  useEffect(() => {
    if (experience !== "detailed") return;
    let active = true;
    void loadLatest();
    getStations().then((result) => { if (active) setStations(result.stations); }).catch(() => { if (active) setStations([]); });
    getOps().then((result) => { if (active) setOps(result); }).catch(() => undefined);
    return () => { active = false; };
  }, [experience, loadLatest]);

  useEffect(() => {
    const syncExperience = () => {
      const hash = window.location.hash;
      if (hash !== "#simple" && hash !== "#detailed") return;
      setExperience(hash === "#simple" ? "simple" : "detailed");
      scrollToPageTop();
    };
    window.addEventListener("hashchange", syncExperience);
    return () => window.removeEventListener("hashchange", syncExperience);
  }, []);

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
        {error && experience === "detailed" && <div className="banner" role="alert">{error}</div>}
        <div hidden={experience !== "simple"}><SimpleWeather active={experience === "simple"} onStatusChange={setSimpleApiStatus} /></div>
        <div hidden={experience !== "detailed"} id="detailed">
          <div className="page-head" id="top"><div><span className="page-kicker">AVIATION WEATHER INTELLIGENCE</span><h1>Detailed weather</h1><p>Station observations, forecast comparisons, and source timing in a technical workspace.</p></div><span className="experience-badge">Professional · Advanced</span></div>
          <nav className="detail-nav" aria-label="Detailed weather sections">
            <a href="#overview">Current weather</a>
            <a href="#weather-workspace">Comparison</a>
            <a href="#forecast-analysis">Forecast accuracy</a>
            <a href="#source-comparison">Station reports</a>
            <a href="#source-performance">Source freshness</a>
            <a href="#operations">Data operations</a>
          </nav>
          <div className="stack"><LiveCard id="overview" data={latest} refreshing={latestRefreshing} lastAttemptAt={latestAttemptAt} onRefresh={loadLatest} /><WeatherWorkspace stations={stations} active={experience === "detailed"} /><div className="analysis-grid" id="forecast-analysis"><CompareChart active={experience === "detailed"} /><Scoreboard active={experience === "detailed"} /></div><ReportComparison active={experience === "detailed"} /><SourcePerformance active={experience === "detailed"} /><OpsPanel ops={ops} /></div>
          <footer className="footer">
          <p>Observations from <a href="https://aviationweather.gov/" target="_blank" rel="noreferrer">NOAA Aviation Weather Center</a>. Forecast data by <a href="https://open-meteo.com/" target="_blank" rel="noreferrer">Open-Meteo</a> (CC BY 4.0), from the underlying weather models.</p>
          <p>One airport and a short collection period cannot support seasonal claims. Whole-degree temperature reports create an error floor of about 0.5°C.</p>
          </footer>
        </div>
      </main>
    </>
  );
}
