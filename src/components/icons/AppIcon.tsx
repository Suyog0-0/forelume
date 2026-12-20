import type { SVGProps } from "react";

export type AppIconName =
  | "sun"
  | "cloud"
  | "cloud-rain"
  | "thermometer"
  | "wind"
  | "wind-vane"
  | "droplet"
  | "eye"
  | "gauge"
  | "clock"
  | "refresh"
  | "alert"
  | "error"
  | "check"
  | "info"
  | "search"
  | "map-pin"
  | "database"
  | "calendar"
  | "compass"
  | "activity"
  | "bar-chart"
  | "sliders"
  | "layers"
  | "chevron-right"
  | "chevron-down"
  | "trending-up"
  | "trending-down"
  | "theme-light"
  | "theme-dark"
  | "external"
  | "more";

interface AppIconProps extends SVGProps<SVGSVGElement> {
  name: AppIconName;
  size?: number;
  label?: string;
}

/**
 * Custom Forelume interface & telemetry icons sharing uniform stroke weight (1.7)
 * and rounded geometry across navigation, metrics, and status controls.
 */
export function AppIcon({ name, size = 16, label, className = "", ...props }: AppIconProps) {
  const s = {
    stroke: "currentColor",
    strokeWidth: 1.7,
    strokeLinecap: "round" as const,
    strokeLinejoin: "round" as const,
  };

  let paths;
  switch (name) {
    case "cloud":
      paths = <path d="M7.1 17.5h9.7a3.8 3.8 0 0 0 .25-7.6 5.4 5.4 0 0 0-10.3 1.3 3.1 3.1 0 0 0 .35 6.3Z" fill="currentColor" fillOpacity="0.1" {...s} />;
      break;
    case "cloud-rain":
      paths = (
        <>
          <path d="M7.1 16h9.7a3.6 3.6 0 0 0 .25-7.2 5.2 5.2 0 0 0-10 1.2 3 3 0 0 0 .05 6Z" fill="currentColor" fillOpacity="0.1" {...s} />
          <path d="m9.4 18.6-.8 2.2M13 18.6l-.8 2.2M16.6 18.6l-.8 2.2" {...s} />
        </>
      );
      break;
    case "sun":
    case "theme-light":
      paths = (
        <>
          <circle cx="12" cy="12" r="4" fill="currentColor" fillOpacity="0.14" {...s} />
          <path d="M12 3v2.1M12 18.9V21M3 12h2.1M18.9 12H21M5.6 5.6l1.5 1.5M16.9 16.9l1.5 1.5M18.4 5.6l-1.5 1.5M7.1 16.9l-1.5 1.5" {...s} />
        </>
      );
      break;
    case "theme-dark":
      paths = (
        <path
          d="M19.5 14.5A7.6 7.6 0 0 1 9.5 4.5a7.8 7.8 0 1 0 10 10Z"
          fill="currentColor"
          fillOpacity="0.14"
          {...s}
        />
      );
      break;
    case "thermometer":
      paths = (
        <>
          <path d="M14.2 14.5V5.2a2.2 2.2 0 0 0-4.4 0v9.3a4 4 0 1 0 4.4 0Z" {...s} />
          <circle cx="12" cy="17.5" r="1.4" fill="currentColor" />
          <path d="M12 11.5v5" {...s} />
        </>
      );
      break;
    case "wind":
      paths = <path d="M3 8.5h12.2a2.5 2.5 0 1 0-2.5-2.5M2.5 12.5h16.2a2.3 2.3 0 1 1-2.3 2.3M4 16.5h7" {...s} />;
      break;
    case "wind-vane":
      paths = <path d="m12 4 4.5 14.5-4.5-3-4.5 3L12 4Z" fill="currentColor" fillOpacity="0.2" {...s} />;
      break;
    case "droplet":
      paths = (
        <>
          <path d="M12 3.4S6.5 10 6.5 14.2a5.5 5.5 0 0 0 11 0C17.5 10 12 3.4 12 3.4Z" fill="currentColor" fillOpacity="0.12" {...s} />
          <path d="M9.6 15a2.4 2.4 0 0 0 2.4 2.4" {...s} />
        </>
      );
      break;
    case "eye":
      paths = (
        <>
          <path d="M2.6 12s3.5-5.8 9.4-5.8 9.4 5.8 9.4 5.8-3.5 5.8-9.4 5.8-9.4-5.8-9.4-5.8Z" {...s} />
          <circle cx="12" cy="12" r="2.6" fill="currentColor" fillOpacity="0.16" {...s} />
        </>
      );
      break;
    case "gauge":
      paths = (
        <>
          <path d="M4.8 18a8.8 8.8 0 1 1 14.4 0M12 13.5l4-3.8" {...s} />
          <circle cx="12" cy="13.5" r="1.3" fill="currentColor" />
        </>
      );
      break;
    case "clock":
      paths = (
        <>
          <circle cx="12" cy="12" r="8.8" {...s} />
          <path d="M12 7.2V12l3.3 2" {...s} />
        </>
      );
      break;
    case "refresh":
      paths = (
        <>
          <path d="M19.5 7v4.5H15M4.5 17v-4.5H9" {...s} />
          <path d="M6.1 9A6.8 6.8 0 0 1 17.8 6.8L19.5 9M4.5 15l1.7 2.2A6.8 6.8 0 0 0 17.9 15" {...s} />
        </>
      );
      break;
    case "alert":
      paths = (
        <>
          <path d="M10.4 4.3 3 17.3a1.7 1.7 0 0 0 1.5 2.5h15a1.7 1.7 0 0 0 1.5-2.5L13.6 4.3a1.8 1.8 0 0 0-3.2 0Z" fill="currentColor" fillOpacity="0.12" {...s} />
          <path d="M12 9.2v4.2m0 3h.01" {...s} />
        </>
      );
      break;
    case "error":
      paths = (
        <>
          <circle cx="12" cy="12" r="9" fill="currentColor" fillOpacity="0.12" {...s} />
          <path d="m9.2 9.2 5.6 5.6M14.8 9.2l-5.6 5.6" {...s} />
        </>
      );
      break;
    case "check":
      paths = <path d="m5 12.6 4.3 4.3L19 7.2" {...s} strokeWidth="2" />;
      break;
    case "info":
      paths = (
        <>
          <circle cx="12" cy="12" r="9" {...s} />
          <path d="M12 11.2v4.6M12 8.2h.01" {...s} />
        </>
      );
      break;
    case "search":
      paths = (
        <>
          <circle cx="10.8" cy="10.8" r="6.4" {...s} />
          <path d="m15.6 15.6 4.4 4.4" {...s} />
        </>
      );
      break;
    case "map-pin":
      paths = (
        <>
          <path d="M18.6 10.2c0 4.8-6.6 10.4-6.6 10.4S5.4 15 5.4 10.2a6.6 6.6 0 1 1 13.2 0Z" fill="currentColor" fillOpacity="0.12" {...s} />
          <circle cx="12" cy="10.2" r="2.2" fill="currentColor" />
        </>
      );
      break;
    case "database":
      paths = (
        <>
          <ellipse cx="12" cy="5.5" rx="7.6" ry="2.8" fill="currentColor" fillOpacity="0.1" {...s} />
          <path d="M4.4 5.5v13c0 1.6 3.4 2.8 7.6 2.8s7.6-1.2 7.6-2.8v-13M4.4 12c0 1.6 3.4 2.8 7.6 2.8s7.6-1.2 7.6-2.8" {...s} />
        </>
      );
      break;
    case "calendar":
      paths = (
        <>
          <rect x="3.5" y="4.5" width="17" height="16" rx="2.5" {...s} />
          <path d="M8 2.8v3.4M16 2.8v3.4M3.5 9.8h17" {...s} />
        </>
      );
      break;
    case "compass":
      paths = (
        <>
          <circle cx="12" cy="12" r="9" {...s} />
          <polygon points="15.5 8.5 13.5 13.5 8.5 15.5 10.5 10.5 15.5 8.5" fill="currentColor" fillOpacity="0.2" {...s} />
        </>
      );
      break;
    case "activity":
      paths = <path d="M2.8 12h4.2l2.4-6.2 4 12.4 2.6-6.2h5.2" {...s} />;
      break;
    case "bar-chart":
      paths = (
        <>
          <path d="M6.5 19.5v-5M12 19.5v-10M17.5 19.5V5.5" {...s} strokeWidth="2.1" />
          <path d="M3.5 20.5h17" {...s} strokeOpacity="0.45" />
        </>
      );
      break;
    case "more":
      paths = <path d="M5 12h.01M12 12h.01M19 12h.01" {...s} strokeWidth={2.8} />;
      break;
    case "sliders":
      paths = <path d="M4.5 20.5v-6.5M4.5 9.5V3.5M12 20.5v-8.5M12 7.5V3.5M19.5 20.5v-4.5M19.5 11.5V3.5M2 14h5M9.5 7.5h5M17 16h5" {...s} />;
      break;
    case "layers":
      paths = (
        <>
          <polygon points="12 3 3 7.5 12 12 21 7.5 12 3" fill="currentColor" fillOpacity="0.14" {...s} />
          <polyline points="3 12 12 16.5 21 12" {...s} />
          <polyline points="3 16.5 12 21 21 16.5" {...s} />
        </>
      );
      break;
    case "chevron-right":
      paths = <path d="m9.5 17.5 5.5-5.5-5.5-5.5" {...s} />;
      break;
    case "chevron-down":
      paths = <path d="m6.5 9.5 5.5 5.5 5.5-5.5" {...s} />;
      break;
    case "trending-up":
      paths = (
        <>
          <polyline points="20.5 7.5 13 15 8.5 10.5 3.5 15.5" {...s} />
          <polyline points="15.5 7.5 20.5 7.5 20.5 12.5" {...s} />
        </>
      );
      break;
    case "trending-down":
      paths = (
        <>
          <polyline points="20.5 16.5 13 9 8.5 13.5 3.5 8.5" {...s} />
          <polyline points="15.5 16.5 20.5 16.5 20.5 11.5" {...s} />
        </>
      );
      break;
    case "external":
      paths = (
        <>
          <path d="M14 4.5h5.5V10M10.5 13.5l9-9" {...s} />
          <path d="M17.5 13.5v4a2 2 0 0 1-2 2h-9a2 2 0 0 1-2-2v-9a2 2 0 0 1 2-2h4" {...s} />
        </>
      );
      break;
  }

  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      className={`forelume-ui-icon ${className}`.trim()}
      role={label ? "img" : undefined}
      aria-label={label}
      aria-hidden={label ? undefined : true}
      {...props}
    >
      <g fill="none">{paths}</g>
    </svg>
  );
}

export const NavigationIcon = AppIcon;
export const MetricIcon = AppIcon;
export const StatusIcon = AppIcon;
export default AppIcon;
