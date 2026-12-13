import { useEffect, useRef, useState } from "react";
import { formatNpt } from "../../time";
import Icon from "./Icon";

interface RefreshControlProps {
  refreshing: boolean;
  onRefresh: () => void;
  label?: string;
  lastUpdatedAt?: string | null;
  error?: string;
  compact?: boolean;
}

export default function RefreshControl({
  refreshing,
  onRefresh,
  label = "Refresh",
  lastUpdatedAt,
  error,
  compact = false,
}: RefreshControlProps) {
  const [justUpdated, setJustUpdated] = useState(false);
  const wasRefreshingRef = useRef(false);
  const userTriggeredRef = useRef(false);

  useEffect(() => {
    if (refreshing) {
      wasRefreshingRef.current = true;
      return;
    }
    if (wasRefreshingRef.current) {
      wasRefreshingRef.current = false;
      if (userTriggeredRef.current && !error) {
        userTriggeredRef.current = false;
        setJustUpdated(true);
        const timer = window.setTimeout(() => setJustUpdated(false), 2400);
        return () => window.clearTimeout(timer);
      }
      userTriggeredRef.current = false;
    }
  }, [refreshing, error]);

  const handleClick = () => {
    if (refreshing) return;
    userTriggeredRef.current = true;
    setJustUpdated(false);
    onRefresh();
  };

  const statusText = refreshing
    ? "Checking…"
    : error
      ? "Check failed"
      : justUpdated
        ? "Updated"
        : label;

  return (
    <div className={`refresh-cluster${compact ? " is-compact" : ""}`}>
      {lastUpdatedAt && !compact && (
        <span className="refresh-timestamp" title="Last successful check (Nepal time)">
          Checked {formatNpt(lastUpdatedAt)} NPT
        </span>
      )}
      <button
        type="button"
        className={`refresh-button${refreshing ? " is-refreshing" : ""}${justUpdated ? " is-updated" : ""}${error ? " is-error" : ""}`}
        onClick={handleClick}
        disabled={refreshing}
        aria-label={label === "Refresh" ? "Refresh weather data" : label}
        aria-live="polite"
      >
        <Icon name={justUpdated ? "check" : error ? "alert" : "refresh"} size={14} className={refreshing ? "spin-icon" : undefined} />
        <span>{statusText}</span>
      </button>
    </div>
  );
}
