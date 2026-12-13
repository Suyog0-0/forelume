import type { SVGProps } from "react";

interface BrandMarkProps extends SVGProps<SVGSVGElement> {
  size?: number;
  label?: string;
}

/**
 * Original Forelume geometric emblem:
 * A solar/horizon meridian intersected by an ascending aviation airstream wing
 * and dual barometric datum lines.
 */
export function BrandMark({ size = 28, label = "Forelume", className = "", ...props }: BrandMarkProps) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 32 32"
      fill="none"
      className={`forelume-mark ${className}`.trim()}
      role={label ? "img" : undefined}
      aria-label={label || undefined}
      aria-hidden={label ? undefined : true}
      {...props}
    >
      {/* Subtle rounded prism backdrop */}
      <rect
        x="1.5"
        y="1.5"
        width="29"
        height="29"
        rx="8.5"
        fill="var(--brand-badge-bg, var(--surface-2))"
        stroke="var(--brand-badge-border, var(--border))"
        strokeWidth="1.25"
      />
      {/* Upper zenith illumination arc */}
      <path
        d="M8.5 14.5a7.5 7.5 0 0 1 14.6-2.4"
        stroke="var(--obs-color, #D97736)"
        strokeWidth="2"
        strokeLinecap="round"
      />
      {/* Illuminated zenith core */}
      <circle cx="16" cy="12" r="2.2" fill="var(--obs-color, #D97736)" />
      {/* Precision glide-path airstream blade */}
      <path
        d="M6.5 19.5c4.2-3.4 9.3-3.6 18.8-3.6-4.4 2.1-7.8 4.4-11.2 7.2-.8-1.8-2.9-3-7.6-3.6Z"
        fill="var(--fc-color, #3788D8)"
        fillOpacity="0.22"
        stroke="var(--fc-color, #3788D8)"
        strokeWidth="1.75"
        strokeLinejoin="round"
      />
      {/* Horizontal barometric reference horizon */}
      <path
        d="M7 24.5h18"
        stroke="currentColor"
        strokeOpacity="0.65"
        strokeWidth="1.6"
        strokeLinecap="round"
      />
    </svg>
  );
}

interface BrandLogoProps {
  variant?: "horizontal" | "compact";
  size?: number;
}

export function BrandLogo({ variant = "horizontal", size = 28 }: BrandLogoProps) {
  return (
    <span className={`forelume-logo is-${variant}`}>
      <BrandMark size={size} label={variant === "compact" ? "Forelume" : ""} />
      {variant === "horizontal" && <span className="brand-wordmark">Forelume</span>}
    </span>
  );
}

export default BrandLogo;
