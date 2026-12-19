/**
 * Bakes a real elevation grid around VNKT for the 3D sky view.
 * Source: Open-Meteo Elevation API (Copernicus DEM GLO-90). Run rarely; output is committed.
 * Pacing: Open-Meteo counts each coordinate as a call (about 600 a minute on the free tier),
 * so batches are spaced about 11 s apart and a 429 waits a minute before retrying.
 * Usage: node --experimental-strip-types scripts/fetch-terrain.ts
 */
import fs from "node:fs/promises";

const CENTER = { lat: 27.6966, lon: 85.3591 }; // VNKT aerodrome reference point
const HALF_LAT = 0.22;
const HALF_LON = 0.25;
const SIZE = 48;
const BATCH = 100; // API limit per request

const points: Array<{ lat: number; lon: number }> = [];
for (let row = 0; row < SIZE; row += 1) {
  for (let col = 0; col < SIZE; col += 1) {
    points.push({
      lat: +(CENTER.lat + HALF_LAT - (2 * HALF_LAT * row) / (SIZE - 1)).toFixed(5),
      lon: +(CENTER.lon - HALF_LON + (2 * HALF_LON * col) / (SIZE - 1)).toFixed(5),
    });
  }
}

const heights: number[] = [];
for (let i = 0; i < points.length; i += BATCH) {
  const chunk = points.slice(i, i + BATCH);
  const url = `https://api.open-meteo.com/v1/elevation?latitude=${chunk.map((p) => p.lat).join(",")}&longitude=${chunk.map((p) => p.lon).join(",")}`;
  let res = await fetch(url);
  for (let attempt = 0; res.status === 429 && attempt < 4; attempt += 1) {
    await new Promise((r) => setTimeout(r, 65_000));
    res = await fetch(url);
  }
  if (!res.ok) throw new Error(`Elevation request failed: HTTP ${res.status}`);
  const body = (await res.json()) as { elevation?: number[] };
  if (!Array.isArray(body.elevation) || body.elevation.length !== chunk.length) throw new Error("Unexpected elevation response");
  heights.push(...body.elevation.map((h) => Math.round(h)));
  await new Promise((r) => setTimeout(r, 11_000));
}

const out = {
  source: "Open-Meteo Elevation API (Copernicus DEM GLO-90)",
  center: CENTER,
  halfLat: HALF_LAT,
  halfLon: HALF_LON,
  size: SIZE,
  // Row-major, north row first, west column first; metres above sea level.
  heights,
};
await fs.writeFile(new URL("../src/assets/vnkt-terrain.json", import.meta.url), JSON.stringify(out));
console.log(`Wrote ${heights.length} samples; min ${Math.min(...heights)} m, max ${Math.max(...heights)} m`);
