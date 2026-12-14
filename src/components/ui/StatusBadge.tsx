import { useId } from "react";

/**
 * Consistent status badge using design tokens.
 * Appears as inline badge with semantic background from token layer.
 */
export default function StatusBadge({
  tone = "ok",
  className = "",
  children,
}: { tone?: "ok" | "warn" | "danger" | "accent" | "neutral"; className?: string; children?: string }) {
  const id = useId();

  const toneStyles = {
    ok: { background: "var(--ok-soft)", color: "var(--ok-text)" },
    warn: { background: "var(--warn-soft)", color: "var(--warn-text)" },
    danger: { background: "var(--danger-soft)", color: "var(--danger-text)" },
    accent: { background: "var(--accent-soft)", color: "var(--accent-text)" },
    neutral: { background: "var(--surface-3)", color: "var(--text-2)" },
  };

  const style = toneStyles[tone] || toneStyles.ok;

  return (
    <span
      id={id}
      style={style}
      className={`status-badge ${className}`.trim()}
      role="status"
      aria-live="polite"
      aria-label={`${tone} status`}
    >
      {children}
    </span>
  );
}