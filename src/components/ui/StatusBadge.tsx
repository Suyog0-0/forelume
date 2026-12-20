import { useId } from "react";
import type { HTMLAttributes, ReactNode } from "react";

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

  return (
    <span
      id={id}
      data-tone={tone}
      className={`status-badge ${className}`.trim()}
      {...rest}
    >
      {children}
    </span>
  );
}