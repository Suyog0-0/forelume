import { useEffect, useState } from "react";
import { CartesianGrid, Legend, Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { getCompare } from "../api";
import { formatNpt } from "../time";

const COLORS = ["#6ea8fe", "#ff8276", "#4ed6b6", "#c2a3ff", "#f6b84d"];
const UNITS = { temp: "°C", dew: "°C", wind: " kt" };

export default function CompareChart() {
  const [variable, setVariable] = useState("temp");
  const [lead, setLead] = useState(6);
  const [hours, setHours] = useState(48);
  const [data, setData] = useState(null);
  const [error, setError] = useState("");

  useEffect(() => {
    let active = true;
    setError("");
    getCompare(variable, lead, hours)
      .then((result) => active && setData(result))
      .catch(() => active && setError("Could not load the chart data."));
    return () => { active = false; };
  }, [variable, lead, hours]);

  const byTime = {};
  if (data) {
    for (const point of data.observed) (byTime[point.t] = byTime[point.t] || { t: point.t }).observed = point.value;
    for (const model of data.models) {
      for (const point of model.points) (byTime[point.t] = byTime[point.t] || { t: point.t })[model.code] = point.value;
    }
  }
  const rows = Object.values(byTime).sort((a, b) => (a.t < b.t ? -1 : 1));

  return (
    <section>
      <div className="panel-heading">
        <div><p className="eyebrow">Comparison</p><h2>Forecast vs actual</h2></div>
        <p className="small">Forecasts within ±2 hours of the selected lead time.</p>
      </div>
      <div className="controls">
        <label>Variable<select value={variable} onChange={(event) => setVariable(event.target.value)}>
          <option value="temp">Temperature</option><option value="dew">Dew point</option><option value="wind">Wind speed</option>
        </select></label>
        <label>Lead time<select value={lead} onChange={(event) => setLead(Number(event.target.value))}>
          <option value={3}>3 hours ahead</option><option value={6}>6 hours ahead</option><option value={12}>12 hours ahead</option><option value={24}>24 hours ahead</option>
        </select></label>
        <label>Window<select value={hours} onChange={(event) => setHours(Number(event.target.value))}>
          <option value={24}>Last 24 hours</option><option value={48}>Last 48 hours</option><option value={72}>Last 72 hours</option>
        </select></label>
      </div>
      {error && <p className="warn">{error}</p>}
      {data && data.models.length === 0 && <p className="small empty-note">Forecast lines appear after snapshots and observations overlap.</p>}
      {rows.length > 0 && (
        <div className="chart-wrap">
          <ResponsiveContainer width="100%" height={340}>
            <LineChart data={rows} margin={{ left: 4, right: 16, top: 8, bottom: 4 }}>
              <CartesianGrid stroke="#24364d" strokeDasharray="3 3" />
              <XAxis dataKey="t" tickFormatter={formatNpt} minTickGap={50} tick={{ fill: "#9eb2ca", fontSize: 12 }} />
              <YAxis unit={UNITS[variable]} width={62} tick={{ fill: "#9eb2ca", fontSize: 12 }} />
              <Tooltip labelFormatter={formatNpt} />
              <Legend />
              <Line dataKey="observed" name="Observed (airport)" stroke="#f5f7fb" strokeWidth={2.5} dot={{ r: 2 }} connectNulls />
              {(data?.models || []).map((model, index) => (
                <Line key={model.code} dataKey={model.code} name={`${model.label} (forecast)`} stroke={COLORS[index % COLORS.length]} strokeDasharray="6 4" dot={false} connectNulls />
              ))}
            </LineChart>
          </ResponsiveContainer>
        </div>
      )}
    </section>
  );
}
