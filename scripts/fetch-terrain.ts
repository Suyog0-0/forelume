/**
 * Bakes three real elevation grids around VNKT for the 3D valley: a fine one for the valley itself, one for
 * the Himalaya to the north, and a coarse one for everything around. Run rarely; output is committed.
 * Source: NASA SRTM 1 arc-second, via the public OpenTopoData API (100 points a request, one request
 * a second, 1000 a day). All three take about 16 minutes; name one to refresh only that.
 * Usage: node --experimental-strip-types scripts/fetch-terrain.ts [near|north|far]
 */
import fs from "node:fs/promises";

const CENTER = { lat: 27.6966, lon: 85.3591 }; // VNKT aerodrome reference point
/** Degrees from the centre: south and north edge, west and east edge. */
const GRIDS = {
  near: { lat: [-0.235, 0.235], lon: [-0.264, 0.264], rows: 176, cols: 176 },
  north: { lat: [0.2, 1], lon: [-1.1, 1.1], rows: 130, cols: 320 },
  far: { lat: [-1, 1], lon: [-1.1, 1.1], rows: 112, cols: 112 },
};
type Grid = (typeof GRIDS)["near"];
const FILE = new URL("../src/assets/vnkt-terrain.json", import.meta.url);
const BATCH = 100;

async function sample({ lat, lon, rows, cols }: Grid) {
  const points = Array.from({ length: rows * cols }, (_, i) => {
    const row = Math.floor(i / cols), col = i % cols;
    return `${(CENTER.lat + lat[1] - ((lat[1] - lat[0]) * row) / (rows - 1)).toFixed(5)},${(CENTER.lon + lon[0] + ((lon[1] - lon[0]) * col) / (cols - 1)).toFixed(5)}`;
  });
  const heights: number[] = [];
  for (let i = 0; i < points.length; i += BATCH) {
    const chunk = points.slice(i, i + BATCH);
    let res: Response | null = null;
    for (let attempt = 0; attempt < 5 && !res?.ok; attempt += 1) {
      if (attempt) await new Promise((r) => setTimeout(r, 5_000 * attempt));
      res = await fetch("https://api.opentopodata.org/v1/srtm30m", {
        method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ locations: chunk.join("|") }),
      }).catch(() => null);
    }
    if (!res?.ok) throw new Error(`Elevation request failed: HTTP ${res?.status ?? "network error"}`);
    const body = (await res.json()) as { results?: Array<{ elevation: number | null }> };
    if (body.results?.length !== chunk.length) throw new Error("Unexpected elevation response");
    // A void in the survey takes the sample before it; SRTM has very few here.
    for (const { elevation } of body.results) heights.push(elevation === null ? heights.at(-1) ?? 0 : Math.round(elevation));
    await new Promise((r) => setTimeout(r, 1_050));
  }
  console.log(`${rows}x${cols}: min ${Math.min(...heights)} m, max ${Math.max(...heights)} m`);
  // Row-major, north row first, west column first; metres above sea level, each as the step from the one before (it packs smaller).
  return { lat, lon, rows, cols, steps: heights.map((h, i) => h - (heights[i - 1] ?? 0)) };
}

const only = process.argv[2];
const old = only ? JSON.parse(await fs.readFile(FILE, "utf8")) : {};
const out = { source: "NASA SRTM 1 arc-second, via OpenTopoData", center: CENTER, near: old.near, north: old.north, far: old.far };
for (const name of Object.keys(GRIDS) as Array<keyof typeof GRIDS>) if (!only || only === name) out[name] = await sample(GRIDS[name]);
await fs.writeFile(FILE, JSON.stringify(out));
