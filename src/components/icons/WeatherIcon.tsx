import type { SVGProps } from "react";

export type WeatherConditionId =
  | "clear"
  | "mainly-clear"
  | "partly-cloudy"
  | "cloudy"
  | "overcast"
  | "light-drizzle"
  | "drizzle"
  | "heavy-drizzle"
  | "light-rain"
  | "moderate-rain"
  | "heavy-rain"
  | "light-rain-showers"
  | "rain-showers"
  | "heavy-rain-showers"
  | "thunderstorm"
  | "thunderstorm-rain"
  | "snow"
  | "fog"
  | "mist"
  | "haze"
  | "windy"
  | "unavailable";

interface WeatherIconProps extends SVGProps<SVGSVGElement> {
  condition: WeatherConditionId;
  size?: number;
  label?: string;
  animate?: boolean;
  /** Between sunset and sunrise: draw a moon instead of a sun. */
  night?: boolean;
}

/**
 * Custom Forelume weather condition artwork system.
 * Uniform 24x24 optical frame, 1.7 stroke weight, distinct visual silhouettes per condition intensity.
 * One colour (currentColor) throughout, so the data colours keep their meaning.
 * `night` swaps every sun for a moon.
 */
export default function WeatherIcon({
  condition,
  size = 20,
  label,
  animate = false,
  night = false,
  className = "",
  ...props
}: WeatherIconProps) {
  const s = {
    stroke: "currentColor",
    strokeWidth: 1.7,
    strokeLinecap: "round" as const,
    strokeLinejoin: "round" as const,
  };

  // Sculpted Forelume primary & high-deck cloud primitives
  const cloudBase = (
    <path
      d="M6.8 16.8h10.2a3.9 3.9 0 0 0 .35-7.78 5.6 5.6 0 0 0-10.7 1.38 3.25 3.25 0 0 0 .15 6.4Z"
      fill="currentColor"
      fillOpacity="0.09"
      {...s}
    />
  );

  // Crescent moons: a full-size one for clear nights, a small one beside clouds.
  const moonLarge = <path d="M18.6 14.6A7.2 7.2 0 0 1 9.4 5.4a7.4 7.4 0 1 0 9.2 9.2Z" fill="currentColor" fillOpacity="0.14" {...s} />;
  const moonSmall = <path d="M20.2 8.6a3.3 3.3 0 0 1-4.3-4.3 3.5 3.5 0 1 0 4.3 4.3Z" fill="currentColor" fillOpacity="0.16" {...s} strokeWidth={1.5} />;

  let artwork;
  switch (condition) {
    case "clear":
      artwork = night ? moonLarge : (
        <g className={animate ? "wx-anim-solar" : undefined}>
          <circle cx="12" cy="12" r="4.1" fill="currentColor" fillOpacity="0.16" {...s} />
          <path d="M12 3v2M12 19v2M3 12h2M19 12h2M5.6 5.6l1.4 1.4M17 17l1.4 1.4M18.4 5.6 17 7M7 17l-1.4 1.4" {...s} />
        </g>
      );
      break;

    case "mainly-clear":
      artwork = night ? (
        <g>
          {moonLarge}
          <path d="M11.5 18.8h7.5a2.1 2.1 0 0 0 .2-4.2 3.1 3.1 0 0 0-5.8.7 1.85 1.85 0 0 0-1.9 3.5Z" fill="var(--surface, #fff)" {...s} />
        </g>
      ) : (
        <g>
          <circle cx="10.2" cy="10.2" r="3.6" fill="currentColor" fillOpacity="0.14" {...s} />
          <path d="M10.2 3.2v1.6M10.2 15.6v1.6M3.2 10.2h1.6M15.6 10.2h1.6M5.2 5.2l1.1 1.1M14.1 14.1l1.1 1.1M15.2 5.2l-1.1 1.1M6.3 14.1l-1.1 1.1" {...s} />
          <path d="M11.5 18.8h7.5a2.1 2.1 0 0 0 .2-4.2 3.1 3.1 0 0 0-5.8.7 1.85 1.85 0 0 0-1.9 3.5Z" fill="var(--surface, #fff)" {...s} />
        </g>
      );
      break;

    case "partly-cloudy":
      artwork = (
        <g>
          {night ? moonSmall : (
            <>
              <circle cx="15.8" cy="7.6" r="2.8" stroke="currentColor" fill="currentColor" fillOpacity="0.2" strokeWidth="1.6" />
              <path d="M15.8 2.6v1.1M20.8 7.6h-1.1M19.3 4.1l-.8.8M19.3 11.1l-.8-.8M12.3 4.1l.8.8" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
            </>
          )}
          <path d="M6.2 18.4h10.2a3.7 3.7 0 0 0 .3-7.4 5.3 5.3 0 0 0-10.2 1.3 3.1 3.1 0 0 0-.3 6.1Z" fill="currentColor" fillOpacity="0.11" {...s} />
        </g>
      );
      break;

    case "cloudy":
      artwork = cloudBase;
      break;

    case "overcast":
      artwork = (
        <g>
          <path d="M10.2 9.8a4.2 4.2 0 0 1 7.9 1.1 2.8 2.8 0 0 1-.2 5.6H8.6" {...s} strokeOpacity="0.55" />
          <path d="M6.2 18.8h10a3.6 3.6 0 0 0 .3-7.2 5.1 5.1 0 0 0-9.8 1.2 3 3 0 0 0-.5 6Z" fill="currentColor" fillOpacity="0.14" {...s} />
        </g>
      );
      break;

    case "light-drizzle":
      artwork = (
        <g>
          {cloudBase}
          <circle cx="9.6" cy="20" r="0.9" fill="currentColor" />
          <circle cx="14.4" cy="20.6" r="0.9" fill="currentColor" />
        </g>
      );
      break;

    case "drizzle":
      artwork = (
        <g>
          {cloudBase}
          <circle cx="8.4" cy="19.6" r="0.95" fill="currentColor" />
          <circle cx="12" cy="21" r="0.95" fill="currentColor" />
          <circle cx="15.6" cy="19.6" r="0.95" fill="currentColor" />
          <circle cx="10.2" cy="22.1" r="0.8" fill="currentColor" fillOpacity="0.7" />
        </g>
      );
      break;

    case "heavy-drizzle":
      artwork = (
        <g>
          {cloudBase}
          <path d="M8 19.3v1.2M11 20v1.3M14 19.3v1.2M17 20v1.2" {...s} strokeWidth="1.9" />
          <circle cx="9.5" cy="22.2" r="0.85" fill="currentColor" />
          <circle cx="15.5" cy="22.2" r="0.85" fill="currentColor" />
        </g>
      );
      break;

    case "light-rain":
      artwork = (
        <g className={animate ? "wx-anim-rain" : undefined}>
          {cloudBase}
          <path d="m9.6 19-.9 2.4M14.6 19l-.9 2.4" {...s} />
        </g>
      );
      break;

    case "moderate-rain":
      artwork = (
        <g className={animate ? "wx-anim-rain" : undefined}>
          {cloudBase}
          <path d="m8.4 18.8-1 2.8M12.2 19l-1 2.8M16 18.8l-1 2.8" {...s} />
        </g>
      );
      break;

    case "heavy-rain":
      artwork = (
        <g className={animate ? "wx-anim-rain" : undefined}>
          <path
            d="M6.4 15.8h10.8a3.8 3.8 0 0 0 .35-7.6 5.6 5.6 0 0 0-10.8 1.35 3.15 3.15 0 0 0-.35 6.25Z"
            fill="currentColor"
            fillOpacity="0.16"
            {...s}
          />
          <path d="m7.4 18.2-1.1 3.4M10.7 18.6l-1.1 3.4M14 18.2l-1.1 3.4M17.3 18.6l-1.1 3.4" {...s} strokeWidth="1.85" />
        </g>
      );
      break;

    case "light-rain-showers":
      artwork = (
        <g>
          {night ? moonSmall : <path d="M16.2 4.2a3.3 3.3 0 0 1 3.2 4M17.8 2.6v.8M20.8 5.6h-.8" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />}
          <path d="M6.4 16.4h10a3.6 3.6 0 0 0 .3-7.2 5.2 5.2 0 0 0-10 1.25 3 3 0 0 0-.3 5.95Z" fill="currentColor" fillOpacity="0.1" {...s} />
          <path d="m9.4 18.8-1.1 2.4M14.4 18.8l-1.1 2.4" {...s} />
        </g>
      );
      break;

    case "rain-showers":
      artwork = (
        <g>
          {night ? moonSmall : <path d="M16.2 4a3.4 3.4 0 0 1 3.3 4.1M17.8 2.3v.9M21.1 5.6h-.9" stroke="currentColor" strokeWidth="1.55" strokeLinecap="round" />}
          <path d="M6.2 16.4h10.2a3.6 3.6 0 0 0 .3-7.2 5.2 5.2 0 0 0-10 1.25 3 3 0 0 0-.5 5.95Z" fill="currentColor" fillOpacity="0.13" {...s} />
          <path d="m8.2 18.6-1 2.8M11.9 18.9l-1 2.8M15.6 18.6l-1 2.8" {...s} />
        </g>
      );
      break;

    case "heavy-rain-showers":
      artwork = (
        <g>
          {night ? moonSmall : <path d="M16.2 4a3.2 3.2 0 0 1 3.1 3.8" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />}
          <path d="M6 15.8h10.6a3.7 3.7 0 0 0 .3-7.4 5.4 5.4 0 0 0-10.4 1.3 3.1 3.1 0 0 0-.5 6.1Z" fill="currentColor" fillOpacity="0.18" {...s} />
          <path d="m7.2 18.2-1.1 3.3M10.4 18.5l-1.1 3.3M13.6 18.2l-1.1 3.3M16.8 18.5l-1.1 3.3" {...s} strokeWidth="1.85" />
        </g>
      );
      break;

    case "thunderstorm":
      artwork = (
        <g>
          <path d="M6.4 15.2h10.8a3.8 3.8 0 0 0 .3-7.6 5.5 5.5 0 0 0-10.6 1.3 3.1 3.1 0 0 0-.5 6.3Z" fill="currentColor" fillOpacity="0.15" {...s} />
          <path d="m12.8 14.4-2.4 3.8h3.1l-1.9 4 4.1-4.8h-2.9l1.8-3" fill="currentColor" fillOpacity="0.22" {...s} />
        </g>
      );
      break;

    case "thunderstorm-rain":
      artwork = (
        <g>
          <path d="M6.2 14.8h11a3.7 3.7 0 0 0 .3-7.4 5.4 5.4 0 0 0-10.6 1.2 3 3 0 0 0-.7 6.2Z" fill="currentColor" fillOpacity="0.16" {...s} />
          <path d="m12.4 14-2 3.6h2.6l-1.4 3.6 3.5-4.3h-2.5l1.4-2.9" {...s} />
          <path d="m7.8 17.6-.8 2.4M16.8 17.6l-.8 2.4" {...s} />
        </g>
      );
      break;

    case "snow":
      artwork = (
        <g>
          {cloudBase}
          <path d="M9.5 18.8v3.4M8 19.6l3 1.8M11 19.6l-3 1.8M15 18.8v3.4M13.5 19.6l3 1.8M16.5 19.6l-3 1.8" {...s} strokeWidth="1.5" />
        </g>
      );
      break;

    case "fog":
      artwork = (
        <g>
          <path d="M4.5 9.2h15M3.2 12.8h17.6M5 16.4h14M7.2 20h9.6" {...s} strokeWidth="1.9" />
          <path d="M6.5 9.2a4.6 4.6 0 0 1 9.1-.8 2.9 2.9 0 0 1 2.2 2" {...s} strokeOpacity="0.55" />
        </g>
      );
      break;

    case "mist":
      artwork = (
        <g>
          <path d="M4 9.5c2.2-1 4.4-1 6.5 0s4.3 1 6.5 0M3.5 13.5c2.5 1 4.9 1 7.4 0s4.8-1 7.6 0M5.5 17.5c2.1-.8 4.2-.8 6.4 0s4.3.8 6.6 0" {...s} />
        </g>
      );
      break;

    case "haze":
      artwork = (
        <g>
          <path d="M7.6 12.2a4.4 4.4 0 0 1 8.8 0" fill="currentColor" fillOpacity="0.14" {...s} />
          <path d="M12 4.5v1.6M6.4 6.8l1.1 1.1M17.6 6.8l-1.1 1.1M4 15.2h16M5.8 18.6h12.4" {...s} />
        </g>
      );
      break;

    case "windy":
      artwork = (
        <g>
          <path d="M3 8.5h12.4a2.6 2.6 0 1 0-2.6-2.6M2.5 12.5h16.5a2.4 2.4 0 1 1-2.4 2.4M4 16.5h7.8a2.1 2.1 0 1 1-2.1 2.1" {...s} />
        </g>
      );
      break;

    case "unavailable":
    default:
      artwork = (
        <g>
          <path
            d="M6.8 17.5h10.2a3.8 3.8 0 0 0 .3-7.6 5.5 5.5 0 0 0-10.5 1.3 3.2 3.2 0 0 0 0 6.3Z"
            strokeDasharray="3 3"
            {...s}
          />
          <path d="M12 11.2v2.2m0 2.1h.01" {...s} />
        </g>
      );
      break;
  }

  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      className={`forelume-wx-icon is-${condition}${night ? " is-night" : ""} ${className}`.trim()}
      role={label ? "img" : undefined}
      aria-label={label}
      aria-hidden={label ? undefined : true}
      {...props}
    >
      <g fill="none">{artwork}</g>
    </svg>
  );
}