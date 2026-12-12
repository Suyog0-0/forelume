import type { SVGProps } from "react";

export type IconName = "sun" | "cloud-sun" | "cloud" | "cloud-rain" | "cloud-lightning" | "cloud-snow" | "fog" | "wind" | "thermometer" | "droplet" | "eye" | "gauge" | "clock" | "refresh" | "alert" | "map-pin" | "database";

type IconProps = SVGProps<SVGSVGElement> & { name: IconName; size?: number; label?: string };

export default function Icon({ name, size = 18, label, ...props }: IconProps) {
  const shared = { fill: "none", stroke: "currentColor", strokeWidth: 1.7, strokeLinecap: "round" as const, strokeLinejoin: "round" as const };
  const cloud = <path d="M7.1 18.2h9.7a4.4 4.4 0 0 0 .2-8.8 6.5 6.5 0 0 0-12.2 1.8 3.6 3.6 0 0 0 2.3 7Z" />;
  let shape;
  switch (name) {
    case "sun": shape = <><circle cx="12" cy="12" r="4" /><path d="M12 2v2m0 16v2M4.93 4.93l1.42 1.42m11.3 11.3 1.42 1.42M2 12h2m16 0h2M4.93 19.07l1.42-1.42m11.3-11.3 1.42-1.42" /></>; break;
    case "cloud-sun": shape = <><path d="M14 4.5a4.5 4.5 0 0 0-8.1 2.7M4.5 4.5l1 1m3-4v1.4M2.5 8h1.4" /><path d="M7.1 19h9.7a4.4 4.4 0 0 0 .2-8.8 6.5 6.5 0 0 0-12.2 1.8A3.6 3.6 0 0 0 7.1 19Z" /></>; break;
    case "cloud": shape = cloud; break;
    case "cloud-rain": shape = <>{cloud}<path d="m8 20-1 2m6-2-1 2m6-2-1 2" /></>; break;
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
  }
  return <svg {...shared} {...props} width={size} height={size} viewBox="0 0 24 24" role={label ? "img" : undefined} aria-label={label} aria-hidden={label ? undefined : true}>{shape}</svg>;
}
