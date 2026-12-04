import { useCallback, useEffect, useState } from "react";
import { getLatest, getOps } from "./api";
import type { LatestResponse, OpsResponse } from "./contracts";
import { useTheme } from "./theme";
import LiveCard from "./components/LiveCard";
import CompareChart from "./components/CompareChart";
import Scoreboard from "./components/Scoreboard";
import OpsPanel from "./components/OpsPanel";
import ThemeToggle from "./components/ThemeToggle";
import "./styles/tokens.css";
import "./styles/base.css";
import "./styles/ui.css";
import "./App.css";

export default function App() {
  const [latest, setLatest] = useState<LatestResponse | null>(null);
  const [ops, setOps] = useState<OpsResponse | null>(null);
  const [error, setError] = useState("");
  const [theme, toggleTheme] = useTheme();

  const load = useCallback(() => {
    getLatest().then(setLatest).then(() => setError("")).catch(() => setError("Could not reach the API. The dashboard will retry automatically."));
    getOps().then(setOps).catch(() => undefined);
  }, []);

  useEffect(() => {
    load();
    const timer = window.setInterval(load, 60_000);
    return () => window.clearInterval(timer);
  }, [load]);

  return (
    <>
      <a className="skip-link" href="#main">Skip to content</a>
      <header className="topbar">
        <div className="topbar-inner">
          <a className="brand" href="#top" aria-label="Forelume home"><span className="brand-mark" aria-hidden="true">F</span>Forelume</a>
          <nav className="topnav" aria-label="Dashboard sections"><a href="#analysis">Analysis</a><a href="#skill">Forecast skill</a><a href="#operations">Operations</a></nav>
          <div className="topbar-actions">
            <span className={`connection${error ? " is-down" : ""}`} role="status"><i aria-hidden="true" /><span className="connection-text">{error ? "Data connection issue" : "Live data"}</span></span>
            <ThemeToggle theme={theme} onToggle={toggleTheme} />
          </div>
        </div>
      </header>
      <main className="page" id="main">
        {error && <div className="banner" role="alert">{error}</div>}
        <div className="page-head" id="top"><h1>Kathmandu forecast verification</h1><p>A live airport study (VNKT) that compares weather-model forecasts with official METAR observations.</p></div>
        <div className="stack"><LiveCard data={latest} /><div className="analysis-grid"><CompareChart /><Scoreboard /></div><OpsPanel ops={ops} /></div>
        <footer className="footer">
          <p>Observations from <a href="https://aviationweather.gov/" target="_blank" rel="noreferrer">NOAA Aviation Weather Center</a>. Forecast data by <a href="https://open-meteo.com/" target="_blank" rel="noreferrer">Open-Meteo</a> (CC BY 4.0), from the underlying weather models.</p>
          <p>One airport and a short collection period cannot support seasonal claims. Whole-degree temperature reports create an error floor of about 0.5°C.</p>
        </footer>
      </main>
    </>
  );
}
