import { useEffect, useState } from "react";
import { getLatest, getOps } from "./api";
import LiveCard from "./components/LiveCard";
import CompareChart from "./components/CompareChart";
import Scoreboard from "./components/Scoreboard";
import OpsPanel from "./components/OpsPanel";
import "./App.css";

export default function App() {
  const [latest, setLatest] = useState(null);
  const [ops, setOps] = useState(null);
  const [error, setError] = useState("");

  function load() {
    getLatest().then((data) => { setLatest(data); setError(""); }).catch(() => setError("Could not reach the API. The dashboard will retry automatically."));
    getOps().then(setOps).catch(() => {});
  }

  useEffect(() => {
    load();
    const timer = setInterval(load, 60_000);
    return () => clearInterval(timer);
  }, []);

  return (
    <main className="page">
      <header className="topbar">
        <a className="brand" href="#top" aria-label="Forelume home"><span className="brand-mark">F</span><span>FORELUME</span></a>
        <nav className="topnav" aria-label="Dashboard sections">
          <a href="#analysis">Analysis</a><a href="#skill">Forecast skill</a><a href="#operations">Operations</a>
        </nav>
        <span className={`connection-state${error ? " is-down" : ""}`}><i />{error ? "Data connection issue" : "Live data"}</span>
      </header>
      {error && <div className="banner" role="alert">{error}</div>}
      <section className="intro" id="top">
        <div className="intro-copy">
          <p className="eyebrow">Kathmandu · VNKT · forecast verification</p>
          <h1>Forecasts, <em>illuminated</em><br />by reality.</h1>
          <p className="subtitle">A live Kathmandu airport study that compares weather-model forecasts with official METAR observations.</p>
        </div>
        <div className="intro-index" aria-hidden="true"><span>01</span><i /><span>OBSERVE</span><i /><span>VERIFY</span></div>
      </section>
      <LiveCard data={latest} />
      <div className="analysis-grid" id="analysis">
        <div className="chart-panel"><CompareChart /></div>
        <aside className="skill-panel" id="skill"><Scoreboard /></aside>
      </div>
      <section className="operations-panel" id="operations"><OpsPanel ops={ops} /></section>
      <footer>
        <span className="footer-sources">Observations from <a href="https://aviationweather.gov/" target="_blank" rel="noreferrer">NOAA Aviation Weather Center</a>. Forecast data by <a href="https://open-meteo.com/" target="_blank" rel="noreferrer">Open-Meteo</a> (CC BY 4.0), from the underlying weather models.</span>
        <span className="footer-disclaimer">One airport and a short collection period cannot support seasonal claims. Whole-degree temperature reports create an error floor of about 0.5°C.</span>
      </footer>
    </main>
  );
}
