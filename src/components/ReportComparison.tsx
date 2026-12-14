import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import { getCachedResponse, getReportComparison, isAbortError } from "../api";
import type { ReportComparisonResponse, ReportSourceStatus } from "../contracts";
import Notice from "./ui/Notice";
import Panel from "./ui/Panel";
import RefreshControl from "./ui/RefreshControl";
import Skeleton from "./ui/Skeleton";
import StatusBadge from "./ui/StatusBadge";
import TableWrap from "./ui/TableWrap";

const STATUS_LABEL: Record<ReportComparisonResponse["status"], string> = {
  comparable: "Reports paired",
  "time-mismatch": "Times not aligned",
  "stale-source": "Stale report",
  "missing-source": "Waiting for reports",
  "source-error": "Source unavailable",
};

const SOURCE_STATUS_LABEL: Record<ReportSourceStatus, string> = {
  current: "Current",
  stale: "Stale",
  missing: "No airport report",
  unavailable: "Feed unavailable",
};

function formatTime(timestamp: string | null): string {
  if (!timestamp) return "Not reported";
  return new Intl.DateTimeFormat("en-GB", {
    timeZone: "Asia/Kathmandu",
    dateStyle: "medium",
    timeStyle: "short",
  }).format(new Date(timestamp));
}

function formatFreshness(ageMinutes: number | null): string {
  if (ageMinutes === null) return "Freshness unknown";
  if (ageMinutes < 1) return "Just reported";
  if (ageMinutes < 60) return `${ageMinutes} min ago`;
  const hours = Math.floor(ageMinutes / 60);
  const minutes = ageMinutes % 60;
  return minutes === 0 ? `${hours} hr ago` : `${hours} hr ${minutes} min ago`;
}

function formatTemperature(value: number | null): string {
  return value === null ? "No report" : `${value.toFixed(1)} °C`;
}

function formatSigned(value: number): string {
  return `${value > 0 ? "+" : ""}${value.toFixed(1)} °C`;
}

function sourceTone(status: ReportSourceStatus): "ok" | "warn" | "neutral" {
  if (status === "current") return "ok";
  if (status === "stale" || status === "unavailable") return "warn";
  return "neutral";
}

function comparisonTone(status: ReportComparisonResponse["status"]): "ok" | "warn" | "neutral" {
  if (status === "comparable") return "ok";
  if (status === "stale-source" || status === "time-mismatch" || status === "source-error") return "warn";
  return "neutral";
}

function unavailableDifference(status: ReportComparisonResponse["status"]): string {
  if (status === "missing-source") return "Awaiting report";
  if (status === "stale-source") return "Waiting for fresh reports";
  if (status === "source-error") return "Source unavailable";
  return "Not time-aligned";
}

export default function ReportComparison({ active = true }: { active?: boolean }) {
  const [data, setData] = useState<ReportComparisonResponse | null>(() => getCachedResponse<ReportComparisonResponse>("report-comparison")?.data ?? null);
  const [error, setError] = useState("");
  const [refreshing, setRefreshing] = useState(false);
  const [lastAttemptAt, setLastAttemptAt] = useState<string | null>(null);
  const activeRef = useRef(active);
  const requestIdRef = useRef(0);
  const abortRef = useRef<AbortController | null>(null);
  activeRef.current = active;

  const refresh = useCallback(async (force = false) => {
    if (!activeRef.current) return;
    abortRef.current?.abort();
    const controller = new AbortController();
    abortRef.current = controller;
    const requestId = ++requestIdRef.current;
    setRefreshing(true);
    setLastAttemptAt(new Date().toISOString());
    try {
      const result = await getReportComparison(force, controller.signal);
      if (!activeRef.current || requestId !== requestIdRef.current) return;
      setData(result);
      setError("");
    } catch (reason) {
      if (!isAbortError(reason) && activeRef.current && requestId === requestIdRef.current) setError("The report comparison could not be refreshed. The last available values are retained.");
    } finally {
      if (activeRef.current && requestId === requestIdRef.current) setRefreshing(false);
    }
  }, []);

  useEffect(() => {
    if (!active) return;
    activeRef.current = true;
    const cached = getCachedResponse<ReportComparisonResponse>("report-comparison");
    if (cached?.isFresh) {
      setData(cached.data);
      return;
    }
    void refresh();
    return () => { activeRef.current = false; requestIdRef.current += 1; abortRef.current?.abort(); };
  }, [active, refresh]);

  return (
    <Panel
      id="source-comparison"
      className="source-comparison"
      title="Feed cross-check · DHM Nepal vs NOAA AWC"
      description="Verifies whether Nepal DHM and NOAA Aviation Weather Center report consistent VNKT airport temperatures."
      actions={
        <div className="report-actions">
          {data && <StatusBadge tone={comparisonTone(data.status)}>{STATUS_LABEL[data.status]}</StatusBadge>}
          <RefreshControl
            refreshing={refreshing}
            onRefresh={() => void refresh(true)}
            lastUpdatedAt={data?.checked_at ?? null}
            error={error}
            compact
          />
        </div>
      }
    >
      {error && <div className="notice-gap"><Notice tone="warn" title={error} /></div>}
      {!data && !error && <Skeleton height={112} label="Loading report comparison" />}
      {data && (
        <>
          <div className="section-guide">
            <span><strong>What this shows</strong> Two independent weather feeds for Kathmandu Airport checked side by side.</span>
            <span><strong>Focus on</strong> Whether both feeds issued fresh readings within {data.pair_window_minutes} minutes and agree on temperature.</span>
          </div>
          <div className="meta-row">
            <span className="meta-chip is-neutral">
              Last checked <strong>{formatTime(data.checked_at)} NPT</strong>
            </span>
            {lastAttemptAt && new Date(lastAttemptAt).getTime() > new Date(data.checked_at).getTime() && (
              <span className="meta-chip is-neutral">
                Latest attempt <strong>{formatTime(lastAttemptAt)} NPT</strong>
              </span>
            )}
          </div>
          {data.status !== "comparable" && (
            <div className="notice-gap">
              <Notice tone={data.status === "missing-source" ? "info" : "warn"} title={STATUS_LABEL[data.status]}>
                {data.message || "Comparison cannot currently be completed because one reporting source is unavailable, outdated, or too far apart in issue time."}
              </Notice>
            </div>
          )}
          <TableWrap label="Nepal DHM and NOAA airport temperature reports">
            <table className="data-table report-table">
              <thead>
                <tr>
                  <th scope="col">Report source</th>
                  <th scope="col">Station / product</th>
                  <th scope="col" className="num">Air temperature</th>
                  <th scope="col">Reported (NPT)</th>
                  <th scope="col">Freshness</th>
                </tr>
              </thead>
              <tbody>
                <ReportRow
                  source={<a href="https://dhm.gov.np/mfd/" target="_blank" rel="noopener noreferrer">Nepal · DHM</a>}
                  station={data.dhm.station}
                  value={data.dhm.value_c}
                  time={data.dhm.report_time}
                  ageMinutes={data.dhm.age_minutes}
                  status={data.dhm.status}
                />
                <ReportRow
                  source={<a href="https://aviationweather.gov/" target="_blank" rel="noopener noreferrer">NOAA Aviation Weather Center</a>}
                  station={data.awc.station}
                  value={data.awc.value_c}
                  time={data.awc.report_time}
                  ageMinutes={data.awc.age_minutes}
                  status={data.awc.status}
                />
              </tbody>
            </table>
          </TableWrap>

          <section className="comparison-result" aria-label="Difference between reports" aria-live="polite">
            <div className="comparison-result-copy">
              <span className="comparison-eyebrow">Report difference</span>
              <h3>DHM − NOAA AWC</h3>
              <p>{data.difference_c === null
                ? "Comparison withheld until both reporting feeds have current reports issued within 1 hour of each other."
                : Math.abs(data.difference_c) < 0.05
                  ? `Both sources match (${data.time_delta_minutes ?? 0} min apart).`
                  : `Report times are ${data.time_delta_minutes ?? 0} minutes apart. ${data.difference_c > 0 ? "DHM is warmer." : "NOAA AWC is warmer."}`}</p>
            </div>
            <div className="comparison-metrics">
              <div className="comparison-metric">
                <span>Signed difference</span>
                <strong>{data.difference_c === null ? unavailableDifference(data.status) : formatSigned(data.difference_c)}</strong>
              </div>
              <div className="comparison-metric">
                <span>Absolute gap</span>
                <strong>{data.absolute_difference_c === null ? unavailableDifference(data.status) : `${data.absolute_difference_c.toFixed(1)} °C`}</strong>
              </div>
            </div>
          </section>

          <details className="sw-more-details">
            <summary>Pairing &amp; comparison method</summary>
            <p className="comparison-method">
              Both values are parsed from airport METAR reports. The gap measures report disagreement; it does not establish which source is wrong. Values are withheld if either report is missing, older than two hours, or more than {data.pair_window_minutes} minutes apart.
            </p>
          </details>
        </>
      )}
    </Panel>
  );
}

interface ReportRowProps {
  source: ReactNode;
  station: string;
  value: number | null;
  time: string | null;
  ageMinutes: number | null;
  status: ReportSourceStatus;
}

function ReportRow({ source, station, value, time, ageMinutes, status }: ReportRowProps) {
  return (
    <tr>
      <th scope="row" data-label="Report source"><span className="report-source">{source}</span></th>
      <td data-label="Station / product"><span className="report-station">{station}</span><small className="report-product">Airport METAR</small></td>
      <td className="num report-temperature" data-label="Air temperature">{formatTemperature(value)}</td>
      <td data-label="Reported (NPT)"><span className="report-time">{formatTime(time)}</span><small className="report-age">{formatFreshness(ageMinutes)} · NPT</small></td>
      <td data-label="Freshness"><StatusBadge tone={sourceTone(status)}>{SOURCE_STATUS_LABEL[status]}</StatusBadge></td>
    </tr>
  );
}
