import { formatRelativeMinutes } from "../../simpleComparison";
import { formatNpt, formatNptDetailed } from "../../time";
import Icon from "./Icon";

export interface SourceTelemetryProps {
  /** Observation age in minutes (calculated from actual station report timestamp). */
  obsAgeMinutes: number | null;
  /** Observation ISO timestamp. */
  obsTimeIso: string | null;
  /** Freshness tier & label for the station observation. */
  obsTone: "ok" | "accent" | "warn" | "danger" | "neutral";
  obsStatusLabel?: string;
  /** Optional AWC receipt timestamp (when feed received it from station). */
  receiptTimeIso?: string | null;
  /** Last successful check/retrieval ISO timestamp. */
  checkedAtIso: string | null;
  /** Relative age in minutes since Forelume retrieved the report. */
  checkedAgeMinutes?: number | null;
  /** Most recent user/app check attempt timestamp (if newer than last successful check). */
  lastAttemptAtIso?: string | null;
  /** Error string if latest check failed while showing prior valid observation. */
  checkError?: string;
  /** Optional compact Open-Meteo forecast segment when shown alongside observation. */
  forecastMeta?: {
    validTimeIso: string | null;
    retrievedAtIso: string | null;
    retrievalAgeMinutes: number | null;
  };
  nowMs?: number;
}

export default function SourceTelemetry({
  obsAgeMinutes,
  obsTimeIso,
  obsTone,
  obsStatusLabel,
  receiptTimeIso,
  checkedAtIso,
  checkedAgeMinutes,
  lastAttemptAtIso,
  checkError,
  forecastMeta,
  nowMs,
}: SourceTelemetryProps) {
  const effectiveNow = nowMs ?? Date.now();
  const computedCheckedAge =
    checkedAgeMinutes !== undefined
      ? checkedAgeMinutes
      : checkedAtIso
        ? Math.max(0, Math.round((effectiveNow - Date.parse(checkedAtIso)) / 60_000))
        : null;

  const hasNewerFailedAttempt =
    Boolean(checkError) ||
    Boolean(lastAttemptAtIso && checkedAtIso && Date.parse(lastAttemptAtIso) > Date.parse(checkedAtIso) + 30_000);

  return (
    <div className="telemetry-strip" role="group" aria-label="Observation and retrieval timing">
      {/* Segment 1: Actual station observation (Orange identity + freshness state) */}
      <div
        className={`telemetry-segment is-obs is-${obsTone}`}
        title={obsTimeIso ? `Airport observation recorded ${formatNptDetailed(obsTimeIso)} NPT${receiptTimeIso ? ` · AWC receipt ${formatNptDetailed(receiptTimeIso)} NPT` : ""}` : "Station report unavailable"}
      >
        <div className="telemetry-head">
          <span className="telemetry-dot is-obs" aria-hidden="true" />
          <span className="telemetry-kicker">Airport report</span>
          {obsStatusLabel && <span className={`telemetry-pill is-${obsTone}`}>{obsStatusLabel}</span>}
        </div>
        <div className="telemetry-body">
          <strong className="telemetry-primary">
            {obsAgeMinutes !== null ? formatRelativeMinutes(obsAgeMinutes, "Just reported") : "Unavailable"}
          </strong>
          {obsTimeIso && (
            <time className="telemetry-time" dateTime={obsTimeIso}>
              Observed {formatNpt(obsTimeIso)} NPT
            </time>
          )}
        </div>
      </div>

      {/* Optional Segment 2: Open-Meteo forecast timing (Blue identity) */}
      {forecastMeta && (
        <div
          className="telemetry-segment is-fc"
          title={`Forecast valid time ${forecastMeta.validTimeIso ? formatNptDetailed(forecastMeta.validTimeIso) : "—"} NPT · Pulled ${forecastMeta.retrievedAtIso ? formatNptDetailed(forecastMeta.retrievedAtIso) : "—"} NPT (blended feed omits model run clock)`}
        >
          <div className="telemetry-head">
            <span className="telemetry-dot is-fc" aria-hidden="true" />
            <span className="telemetry-kicker">Open-Meteo forecast</span>
          </div>
          <div className="telemetry-body">
            <strong className="telemetry-primary">
              {forecastMeta.validTimeIso ? `For ${formatNpt(forecastMeta.validTimeIso)} NPT` : "Hourly blend"}
            </strong>
            {forecastMeta.retrievalAgeMinutes !== null && (
              <span className="telemetry-time">
                Pulled {formatRelativeMinutes(forecastMeta.retrievalAgeMinutes, "just now")}
              </span>
            )}
          </div>
        </div>
      )}

      {/* Segment 3: Retrieval / Check timestamp (Neutral secondary slate) */}
      <div
        className={`telemetry-segment is-check${checkError ? " is-error" : ""}`}
        title={checkedAtIso ? `Last successful source check ${formatNptDetailed(checkedAtIso)} NPT` : "No check recorded"}
      >
        <div className="telemetry-head">
          <Icon name={checkError ? "alert" : "clock"} size={12} className="telemetry-icon" />
          <span className="telemetry-kicker">Last checked</span>
        </div>
        <div className="telemetry-body">
          <strong className="telemetry-secondary">
            {checkError
              ? "Check failed"
              : computedCheckedAge !== null
                ? formatRelativeMinutes(computedCheckedAge, "Just now")
                : "Pending"}
          </strong>
          {checkedAtIso && (
            <time className="telemetry-time" dateTime={checkedAtIso}>
              {hasNewerFailedAttempt && lastAttemptAtIso
                ? `Saved ${formatNpt(checkedAtIso)} · Try ${formatNpt(lastAttemptAtIso)}`
                : `${formatNpt(checkedAtIso)} NPT`}
            </time>
          )}
        </div>
      </div>
    </div>
  );
}
