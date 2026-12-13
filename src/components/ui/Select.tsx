import type { SelectHTMLAttributes } from "react";
import { MetricIcon } from "../icons/AppIcon";

interface SelectProps extends Omit<SelectHTMLAttributes<HTMLSelectElement>, "className"> {
  label: string;
  className?: string;
}

/**
 * Shared accessible select control with a closely anchored custom dropdown chevron
 * so arrows sit cleanly beside selected values at all desktop and mobile widths.
 */
export default function Select({ label, className = "", children, ...props }: SelectProps) {
  return (
    <label className={`filter-field ${className}`.trim()}>
      <span>{label}</span>
      <span className="select-wrap">
        <select className="ui-select" {...props}>
          {children}
        </select>
        <MetricIcon name="chevron-down" size={14} className="select-arrow" />
      </span>
    </label>
  );
}
