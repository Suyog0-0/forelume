interface AgreementMetricProps {
  within2cPct: number | null;
  typicalDiffC: number | null;
  matchedCount: number;
  periodHours?: number;
  compact?: boolean;
}

export default function AgreementMetric({
  within2cPct,
  typicalDiffC,
  matchedCount,
  periodHours = 24,
  compact = false,
}: AgreementMetricProps) {
  if (matchedCount < 3 || typicalDiffC === null) {
    return (
      <div className={`agreement-card is-empty${compact ? " is-compact" : ""}`}>
        <div className="agreement-head">
          <span className="agreement-kicker">{periodHours}h agreement</span>
          <span className="meta-sample-pill">Pending aligned hours</span>
        </div>
        <p className="agreement-empty-note">Needs at least 3 matched observations within ±20 min.</p>
      </div>
    );
  }

  const pct = within2cPct ?? 0;
  const toneClass = pct >= 85 ? "is-ok" : pct >= 60 ? "is-accent" : "is-warn";

  return (
    <div
      className={`agreement-card ${toneClass}${compact ? " is-compact" : ""}`}
      title="Historical agreement across aligned past observation hours; not a guarantee of future accuracy."
    >
      <div className="agreement-head">
        <span className="agreement-kicker">{periodHours}h source agreement</span>
        <span className="meta-sample-pill">{matchedCount} matched hrs</span>
      </div>
      <div className="agreement-main">
        {within2cPct !== null ? (
          <strong className="agreement-pct">{pct}%<span>within ±2°C</span></strong>
        ) : (
          <strong className="agreement-pct">±{typicalDiffC.toFixed(1)}°C<span>typical gap</span></strong>
        )}
        <span className="agreement-typical">±{typicalDiffC.toFixed(1)}°C avg</span>
      </div>
      {within2cPct !== null && (
        <span className="agreement-track" role="meter" aria-label="Historical forecast agreement within 2 degrees" aria-valuemin={0} aria-valuemax={100} aria-valuenow={pct}>
          <i style={{ width: `${Math.max(4, Math.min(100, pct))}%` }} />
        </span>
      )}
    </div>
  );
}
