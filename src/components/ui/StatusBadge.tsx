import type { HTMLAttributes, ReactNode } from "react";
type BadgeTone = "ok" | "warn" | "danger" | "accent" | "neutral";
interface StatusBadgeProps extends HTMLAttributes<HTMLSpanElement> { tone?: BadgeTone; className?: string; children?: ReactNode }
export default function StatusBadge({ tone = "neutral", className = "", children, ...rest }: StatusBadgeProps) {
  return <span className={`badge badge-${tone} ${className}`.trim()} {...rest}><i aria-hidden="true" />{children}</span>;
}
