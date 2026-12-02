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
      <header className="hero">
        <p className="wordmark">FORELUME</p>
        <h1>Forecasts, <em>illuminated</em> by reality.</h1>
        <p className="subtitle">A live Kathmandu airport study that compares weather-model forecasts with official METAR observations.</p>
      </header>
      {error && <div className="banner" role="alert">{error}</div>}
      <LiveCard data={latest} />
      <div className="panel"><CompareChart /></div>
      <div className="panel"><Scoreboard /></div>
      <div className="panel"><OpsPanel ops={ops} /></div>
      <footer>
        Observations: <a href="https://aviationweather.gov/" target="_blank" rel="noreferrer">NOAA Aviation Weather Center</a>. Forecasts: weather data by <a href="https://open-meteo.com/" target="_blank" rel="noreferrer">Open-Meteo.com</a> (CC BY 4.0), from the underlying models. One airport and a short collection period cannot support seasonal claims; whole-degree temperature reports create an error floor of about 0.5°C.
      </footer>
    </main>
  );
}
