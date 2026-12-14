import { useId } from "react";
import type { CSSProperties, HTMLAttributes, ReactNode } from "react";

export type StatusTone = "ok" | "warn" | "danger" | "accent" | "neutral";

interface StatusBadgeProps extends Omit<HTMLAttributes<HTMLSpanElement>, "children"> {
  tone?: StatusTone;
  className?: string;
  children?: ReactNode;
}

/**
 * Consistent status badge using design tokens.
 * Appears as inline badge with semantic background from token layer.
 */
export default function StatusBadge({ tone = "neutral", className = "", children, ...rest }: StatusBadgeProps) {
  const id = useId();

  const toneStyles: Record<StatusTone, CSSProperties> = {
    ok: { background: "var(--ok-soft)", color: "var(--ok-text)" },
    warn: { background: "var(--warn-soft)", color: "var(--warn-text)" },
    danger: { background: "var(--danger-soft)", color: "var(--danger-text)" },
    accent: { background: "var(--accent-soft)", color: "var(--accent-text)" },
    neutral: { background: "var(--surface-3)", color: "var(--text-2)" },
  };

  return (
    <span
      id={id}
      style={toneStyles[tone]}
      className={`status-badge ${className}`.trim()}
      role="status"
      aria-live="polite"
      {...rest}
    >
      {children}
    </span>
  );
}