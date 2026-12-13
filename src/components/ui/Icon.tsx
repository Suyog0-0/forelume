import type { SVGProps } from "react";

export type IconName =
  | "sun"
  | "cloud-sun"
  | "cloud"
  | "cloud-rain"
  | "cloud-drizzle"
  | "cloud-showers"
  | "cloud-rain-heavy"
  | "cloud-lightning"
  | "cloud-snow"
  | "fog"
  | "wind"
  | "thermometer"
  | "droplet"
  | "eye"
  | "gauge"
  | "clock"
  | "refresh"
  | "alert"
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
  | "check"
  | "trending-up"
  | "trending-down";

type IconProps = SVGProps<SVGSVGElement> & { name: IconName; size?: number; label?: string };

export default function Icon({ name, size = 18, label, ...props }: IconProps) {
  const shared = { fill: "none", stroke: "currentColor", strokeWidth: 1.75, strokeLinecap: "round" as const, strokeLinejoin: "round" as const };
  const cloud = <path d="M7.1 18.2h9.7a4.4 4.4 0 0 0 .2-8.8 6.5 6.5 0 0 0-12.2 1.8 3.6 3.6 0 0 0 2.3 7Z" />;
  let shape;
  switch (name) {
    case "sun": shape = <><circle cx="12" cy="12" r="4" /><path d="M12 2v2m0 16v2M4.93 4.93l1.42 1.42m11.3 11.3 1.42 1.42M2 12h2m16 0h2M4.93 19.07l1.42-1.42m11.3-11.3 1.42-1.42" /></>; break;
    case "cloud-sun": shape = <><path d="M14 4.5a4.5 4.5 0 0 0-8.1 2.7M4.5 4.5l1 1m3-4v1.4M2.5 8h1.4" /><path d="M7.1 19h9.7a4.4 4.4 0 0 0 .2-8.8 6.5 6.5 0 0 0-12.2 1.8A3.6 3.6 0 0 0 7.1 19Z" /></>; break;
    case "cloud": shape = cloud; break;
    case "cloud-rain": shape = <>{cloud}<path d="M9 20.2v1.6M13 20v2M17 20.2v1.6" /></>; break;
    case "cloud-drizzle": shape = <>{cloud}<path d="M8.5 20.5h.01M12 20.8h.01M15.5 20.5h.01" strokeWidth={2.4} /></>; break;
    case "cloud-showers": shape = <><path d="M16.5 4.2a4 4 0 0 0-7.2 2.2M4.5 4.5l.9.9M7.2 2.2v1.2" /><path d="M7.1 17.5h9.7a4.4 4.4 0 0 0 .2-8.8 6.5 6.5 0 0 0-12.2 1.8A3.6 3.6 0 0 0 7.1 17.5Z" /><path d="m8.5 19.5-.8 2m4-2-.8 2m4-2-.8 2" /></>; break;
    case "cloud-rain-heavy": shape = <>{cloud}<path d="m7.5 19.8-1 2.7m4.2-2.7-1 2.7m4.2-2.7-1 2.7m4.1-2.7-1 2.7" /></>; break;
    case "cloud-lightning": shape = <><path d="M7.1 15.5h9.7a4.4 4.4 0 0 0 .2-8.8 6.5 6.5 0 0 0-12.2 1.8 3.6 3.6 0 0 0 2.3 7Z" /><path d="m13 14-3 4h3l-2 4 5-6h-3l2-2" /></>; break;
    case "cloud-snow": shape = <>{cloud}<path d="M8 20v3m-1.3-2.25 2.6 1.5m0-1.5-2.6 1.5m7.3-2.25v3m-1.3-2.25 2.6 1.5m0-1.5-2.6 1.5" /></>; break;
    case "fog": shape = <><path d="M7.1 15h9.7a4.4 4.4 0 0 0 .2-8.8 6.5 6.5 0 0 0-12.2 1.8A3.6 3.6 0 0 0 7.1 15Z" /><path d="M3 18h14m-10 3h14" /></>; break;
    case "wind": shape = <><path d="M3 8h12a3 3 0 1 0-3-3M2 12h17a2.5 2.5 0 1 1-2.5 2.5M4 16h7" /></>; break;
    case "thermometer": shape = <><path d="M14 14.8V5a3 3 0 0 0-6 0v9.8a5 5 0 1 0 6 0Z" /><path d="M11 11v7" /></>; break;
    case "droplet": shape = <><path d="M12 3.2S6.5 10 6.5 14.2a5.5 5.5 0 0 0 11 0C17.5 10 12 3.2 12 3.2Z" /><path d="M9.5 15.2a2.5 2.5 0 0 0 2.5 2.5" /></>; break;
    case "eye": shape = <><path d="M2.5 12s3.4-6 9.5-6 9.5 6 9.5 6-3.4 6-9.5 6-9.5-6-9.5-6Z" /><circle cx="12" cy="12" r="2.7" /></>; break;
    case "gauge": shape = <><path d="M4.9 18.3a9 9 0 1 1 14.2 0M12 13l4-4m-9.5 9h11" /><circle cx="12" cy="13" r="1" /></>; break;
    case "clock": shape = <><circle cx="12" cy="12" r="9" /><path d="M12 7v5l3.2 2" /></>; break;
    case "refresh": shape = <><path d="M20 7v5h-5M4 17v-5h5" /><path d="M5.8 9A7 7 0 0 1 18 6.7L20 9M4 15l2 2.3A7 7 0 0 0 18.2 15" /></>; break;
    case "alert": shape = <><path d="M10.3 4.4 2.8 17.3A1.8 1.8 0 0 0 4.4 20h15.2a1.8 1.8 0 0 0 1.6-2.7L13.7 4.4a2 2 0 0 0-3.4 0Z" /><path d="M12 9v4m0 3h.01" /></>; break;
    case "map-pin": shape = <><path d="M19 10c0 5-7 11-7 11S5 15 5 10a7 7 0 1 1 14 0Z" /><circle cx="12" cy="10" r="2.2" /></>; break;
    case "database": shape = <><ellipse cx="12" cy="5" rx="8" ry="3" /><path d="M4 5v14c0 1.7 3.6 3 8 3s8-1.3 8-3V5M4 12c0 1.7 3.6 3 8 3s8-1.3 8-3" /></>; break;
    case "calendar": shape = <><rect x="3" y="4" width="18" height="17" rx="2" /><path d="M16 2v4M8 2v4M3 10h18" /></>; break;
    case "compass": shape = <><circle cx="12" cy="12" r="9" /><polygon points="15.5 8.5 13.5 13.5 8.5 15.5 10.5 10.5 15.5 8.5" /></>; break;
    case "activity": shape = <path d="M3 12h4l2.5-6 4 12 2.5-6H21" />; break;
    case "bar-chart": shape = <path d="M12 20V10M18 20V4M6 20v-4" />; break;
    case "sliders": shape = <path d="M4 21v-7M4 10V3M12 21v-9M12 8V3M20 21v-5M20 12V3M1 14h6M9 8h6M17 16h6" />; break;
    case "layers": shape = <><polygon points="12 2 2 7 12 12 22 7 12 2" /><polyline points="2 12 12 17 22 12" /><polyline points="2 17 12 22 22 17" /></>; break;
    case "chevron-right": shape = <path d="m9 18 6-6-6-6" />; break;
    case "chevron-down": shape = <path d="m6 9 6 6 6-6" />; break;
    case "check": shape = <path d="m5 12.5 4.2 4.2L19 7" />; break;
    case "trending-up": shape = <><polyline points="22 7 13.5 15.5 8.5 10.5 2 17" /><polyline points="16 7 22 7 22 13" /></>; break;
    case "trending-down": shape = <><polyline points="22 17 13.5 8.5 8.5 13.5 2 7" /><polyline points="16 17 22 17 22 11" /></>; break;
  }
  return <svg {...shared} {...props} width={size} height={size} viewBox="0 0 24 24" role={label ? "img" : undefined} aria-label={label} aria-hidden={label ? undefined : true}>{shape}</svg>;
}
