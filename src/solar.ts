// Low-precision solar position (Astronomical Almanac approximation, about 0.1° accurate),
// enough to pick a day or night weather icon without another API field.
const RAD = Math.PI / 180;

export function solarPosition(date: Date, lat: number, lon: number): { elevationDeg: number; azimuthDeg: number } {
  const n = date.getTime() / 86_400_000 + 2440587.5 - 2451545.0;
  const meanLon = (280.46 + 0.9856474 * n) % 360;
  const anomaly = ((357.528 + 0.9856003 * n) % 360) * RAD;
  const eclipticLon = (meanLon + 1.915 * Math.sin(anomaly) + 0.02 * Math.sin(2 * anomaly)) * RAD;
  const obliquity = (23.439 - 0.0000004 * n) * RAD;
  const declination = Math.asin(Math.sin(obliquity) * Math.sin(eclipticLon));
  const rightAscension = Math.atan2(Math.cos(obliquity) * Math.sin(eclipticLon), Math.cos(eclipticLon));
  const siderealHours = (18.697374558 + 24.06570982441908 * n) % 24;
  const hourAngle = (siderealHours * 15 + lon) * RAD - rightAscension;
  const sinElevation =
    Math.sin(lat * RAD) * Math.sin(declination) + Math.cos(lat * RAD) * Math.cos(declination) * Math.cos(hourAngle);
  // Azimuth clockwise from true north.
  const azimuth = Math.atan2(-Math.sin(hourAngle), Math.tan(declination) * Math.cos(lat * RAD) - Math.sin(lat * RAD) * Math.cos(hourAngle));
  return { elevationDeg: Math.asin(sinElevation) / RAD, azimuthDeg: ((azimuth / RAD) % 360 + 360) % 360 };
}

export function solarElevationDeg(date: Date, lat: number, lon: number): number {
  return solarPosition(date, lat, lon).elevationDeg;
}

/** True between sunset and sunrise (sun centre below the standard -0.833° refraction horizon). */
export function isNight(time: string | Date, lat: number, lon: number): boolean {
  const date = typeof time === "string" ? new Date(time) : time;
  if (!Number.isFinite(date.getTime()) || !Number.isFinite(lat) || !Number.isFinite(lon)) return false;
  return solarElevationDeg(date, lat, lon) < -0.833;
}
