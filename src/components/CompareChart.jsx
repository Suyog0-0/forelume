import { useEffect, useState } from "react";
import { CartesianGrid, Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { getCompare } from "../api";
import { formatNpt } from "../time";

const COLORS = ["#79c8e2", "#9db5db", "#d4ae72", "#9fc6a9", "#c4a5cc"];
const UNITS = { temp: "°C", dew: "°C", wind: "kt" };
const VARIABLES = { temp: "Temperature", dew: "Dew point", wind: "Wind speed" };

function shortTime(timestamp) {
  return new Date(timestamp).toLocaleString("en-GB", {
    timeZone: "Asia/Kathmandu", day: "2-digit", month: "short", hour: "2-digit", minute: "2-digit",
  });
}

function ChartTooltip({ active, payload, label, unit, variable }) {
  if (!active || !payload?.length) return null;
  return (
    <div className="chart-tooltip">
      <p>{formatNpt(label)} Nepal time <span>· {variable}</span></p>
      {payload.filter((item) => item.value !== null && item.value !== undefined).map((item) => (
        <div className="chart-tooltip-row" key={item.dataKey}>
          <span style={{ color: item.color }}>{item.name}</span>
          <strong>{Number(item.value).toFixed(1)} {unit}</strong>
        </div>
      ))}
    </div>
  );
}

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
        <p className="small">Compare model predictions with observed airport conditions. Forecasts shown within ±2 hours of the selected lead.</p>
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
      {!data && !error && <p className="loading-state">Loading comparison data…</p>}
      {data && data.models.length === 0 && rows.length > 0 && <div className="chart-note"><strong>Forecast comparisons are being prepared</strong><span>Observed measurements are available. Forecast lines appear when model snapshots and later observations overlap.</span></div>}
      {rows.length > 0 && (
        <div className="chart-wrap">
          <ResponsiveContainer width="100%" height="88%">
            <LineChart data={rows} margin={{ left: 2, right: 12, top: 12, bottom: 2 }}>
              <CartesianGrid stroke="#263744" strokeDasharray="2 5" vertical={false} />
              <XAxis dataKey="t" tickFormatter={shortTime} minTickGap={48} tickLine={false} axisLine={{ stroke: "#344754" }} tick={{ fill: "#9baab5", fontSize: 11 }} />
              <YAxis unit={` ${UNITS[variable]}`} width={64} tickLine={false} axisLine={false} tick={{ fill: "#9baab5", fontSize: 11 }} domain={["auto", "auto"]} />
              <Tooltip content={<ChartTooltip unit={UNITS[variable]} variable={VARIABLES[variable]} />} cursor={{ stroke: "#6d818c", strokeDasharray: "3 4" }} />
              <Line dataKey="observed" name="Observed · airport" stroke="#e8f1ef" strokeWidth={2.6} activeDot={{ r: 4, fill: "#7dd5ba", stroke: "#09131d", strokeWidth: 2 }} dot={false} connectNulls />
              {(data?.models || []).map((model, index) => (
                <Line key={model.code} dataKey={model.code} name={`${model.label} · forecast`} stroke={COLORS[index % COLORS.length]} strokeWidth={1.8} strokeDasharray="5 4" activeDot={{ r: 3 }} dot={false} connectNulls />
              ))}
            </LineChart>
          </ResponsiveContainer>
          <div className="chart-legend" aria-label="Chart series">
            <span className="chart-legend-item"><i className="legend-line" style={{ "--legend-color": "#e8f1ef" }} />Observed · airport</span>
            {(data?.models || []).map((model, index) => <span className="chart-legend-item" key={model.code}><i className="legend-line dashed" style={{ "--legend-color": COLORS[index % COLORS.length] }} />{model.label} · forecast</span>)}
          </div>
        </div>
      )}
      {data && rows.length === 0 && !error && <div className="chart-note"><strong>No readings in this window</strong><span>There are no observations or forecast points for this period. Try a wider time window.</span></div>}
    </section>
  );
}
