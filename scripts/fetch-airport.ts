/**
 * Bakes the real layout of Tribhuvan International and the city around it for the 3D valley: runway, taxiways,
 * aprons, terminal footprints, tower, roads, car parks, woodland, and the outline of every mapped building near the fence.
 * Run rarely; output is committed. Source: OpenStreetMap, via the public Overpass API.
 * Data © OpenStreetMap contributors, available under the Open Database Licence (ODbL).
 * Usage: node --experimental-strip-types scripts/fetch-airport.ts
 */
import fs from "node:fs/promises";

const CENTER = { lat: 27.6966, lon: 85.3591 }; // the same point the terrain is centred on
const BOX = "27.672,85.333,27.719,85.386";
const FILE = new URL("../src/assets/vnkt-airport.json", import.meta.url);
/** Every mapped building this close to the runway is kept; from there to the second distance ever fewer, so the city thins into the painted ground. */
const CITY_M = 760, THIN_M = 1150;

type Point = [number, number]; // metres east and south of the centre
interface Element { type: string; id: number; tags: Record<string, string>; geometry?: Array<{ lat: number; lon: number }>; members?: Array<{ role: string; geometry?: Array<{ lat: number; lon: number }> }> }

const query = `[out:json][timeout:120];(
 way["aeroway"](${BOX}); way["building"](${BOX}); relation["building"](${BOX});
 way["highway"~"^(trunk|primary|secondary|tertiary|residential|unclassified|service|trunk_link|primary_link)$"](${BOX});
 way["natural"="wood"](${BOX}); way["landuse"="forest"](${BOX}); relation["natural"="wood"](${BOX}); relation["landuse"="forest"](${BOX}); way["leisure"="golf_course"](${BOX});
 way["waterway"="river"](${BOX}); way["amenity"="parking"](${BOX});
);out geom;`;
const res = await fetch("https://overpass-api.de/api/interpreter", { method: "POST", headers: { "User-Agent": "airport-layout-fetch/1.0" }, body: new URLSearchParams({ data: query }) });
if (!res.ok) throw new Error(`Overpass request failed: HTTP ${res.status}`);
const { elements } = (await res.json()) as { elements: Element[] };

const perLon = 111_320 * Math.cos((CENTER.lat * Math.PI) / 180);
const toMetres = (g: Array<{ lat: number; lon: number }> = []): Point[] => g.map((p) => [Math.round((p.lon - CENTER.lon) * perLon * 10) / 10, Math.round((CENTER.lat - p.lat) * 111_320 * 10) / 10]);
const shape = (e: Element) => (e.geometry ? toMetres(e.geometry) : toMetres(e.members?.find((m) => m.role === "outer")?.geometry));
const area = (pts: Point[]) => Math.abs(pts.reduce((s, [x, z], i) => { const [u, w] = pts[(i + 1) % pts.length]; return s + x * w - u * z; }, 0)) / 2;
const of = (kind: string) => elements.filter((e) => e.tags.aeroway === kind);

// The runway is mapped in pieces; its two ends are the two points furthest apart.
const ends = of("runway").flatMap(shape);
let runway: [Point, Point] = [ends[0], ends[0]], longest = 0;
for (const a of ends) for (const b of ends) { const d = Math.hypot(a[0] - b[0], a[1] - b[1]); if (d > longest && a[1] > b[1]) { longest = d; runway = [a, b]; } }
const toRunway = ([x, z]: Point) => {
  const [[ax, az], [bx, bz]] = runway, t = Math.min(1, Math.max(0, ((x - ax) * (bx - ax) + (z - az) * (bz - az)) / longest ** 2));
  return Math.hypot(x - ax - t * (bx - ax), z - az - t * (bz - az));
};

/** The smallest rectangle around an outline, shrunk to the outline's own area. */
function boxOf(pts: Point[]) {
  let best = { a: Infinity, x: 0, z: 0, w: 0, d: 0, turn: 0 };
  for (let i = 0; i < pts.length - 1; i += 1) {
    const turn = Math.atan2(pts[i + 1][1] - pts[i][1], pts[i + 1][0] - pts[i][0]), c = Math.cos(turn), s = Math.sin(turn);
    const us = pts.map(([x, z]) => x * c + z * s), vs = pts.map(([x, z]) => z * c - x * s);
    const u0 = Math.min(...us), u1 = Math.max(...us), v0 = Math.min(...vs), v1 = Math.max(...vs), a = (u1 - u0) * (v1 - v0);
    if (a < best.a) { const u = (u0 + u1) / 2, v = (v0 + v1) / 2; best = { a, x: u * c - v * s, z: u * s + v * c, w: u1 - u0, d: v1 - v0, turn }; }
  }
  const k = Math.sqrt(area(pts) / Math.max(1, best.a));
  return { ...best, w: best.w * k, d: best.d * k };
}

const named = (e: Element) => e.tags.aeroway === "terminal" || e.tags.aeroway === "tower";
const boxes = elements.filter((e) => e.tags.building && !named(e)).map((e) => ({ e, pts: shape(e) })).filter(({ pts }) => pts.length > 3 && area(pts) > 18)
  .map(({ e, pts }) => ({ ...boxOf(pts), levels: Number(e.tags["building:levels"]) || 0, hangar: e.tags.building === "hangar" }))
  .filter((b) => { const d = toRunway([b.x, b.z]), pick = Math.abs(Math.sin(b.x * 12.9898 + b.z * 78.233) * 43758.5453) % 1; return d < CITY_M + (THIN_M - CITY_M) * pick ** 1.6; })
  // Largest first, so a small screen can draw the first part of the list and still have the city.
  .sort((a, b) => b.w * b.d - a.w * a.d);
// Eight bytes each: x and z in half metres, width and depth in metres, turn in 180/256 degrees, storeys (0 when not mapped).
const packed = Buffer.alloc(boxes.length * 8);
boxes.forEach((b, i) => {
  const half = ((b.turn / Math.PI) % 1 + 1) % 1;
  packed.writeInt16LE(Math.round(b.x * 2), i * 8); packed.writeInt16LE(Math.round(b.z * 2), i * 8 + 2);
  packed.writeUInt8(Math.min(255, Math.max(1, Math.round(b.w))), i * 8 + 4); packed.writeUInt8(Math.min(255, Math.max(1, Math.round(b.d))), i * 8 + 5);
  packed.writeUInt8(Math.floor(half * 256) % 256, i * 8 + 6); packed.writeUInt8(b.hangar ? 255 : Math.min(40, b.levels), i * 8 + 7);
});

const round = (pts: Point[]) => pts.map(([x, z]) => [Math.round(x), Math.round(z)]);
const near = (pts: Point[], m: number) => pts.some((p) => toRunway(p) < m);
const LOOSE = /^(dirt|ground|gravel|unpaved|compacted|earth)/;
/** Metres across: as mapped, else from the mapped lanes, else what is usual for that kind of road. */
function widthOf(t: Record<string, string>): number {
  const usual = { trunk: 22, primary: 16, secondary: 12, tertiary: 9, trunk_link: 8, primary_link: 8 }[t.highway] ?? 5, told = parseFloat(t.width ?? "");
  return told >= 3 && told <= 30 ? told : Math.max(usual, Math.min(22, 3.4 * (Number(t.lanes) || 0)));
}
const tower = shape(of("tower")[0]);
const out = {
  source: "© OpenStreetMap contributors (ODbL), via Overpass API", center: CENTER,
  runway: { ends: runway, width: 45 },
  fence: round(shape(of("aerodrome")[0])),
  taxiways: of("taxiway").map((e) => ({ ref: e.tags.ref ?? "", pts: round(shape(e)) })),
  aprons: of("apron").map((e) => round(shape(e))),
  stands: of("parking_position").map((e) => round(shape(e))),
  terminals: of("terminal").map((e) => ({ name: e.tags.name ?? "", pts: shape(e) })),
  tower: [tower.reduce((s, p) => s + p[0], 0) / tower.length, tower.reduce((s, p) => s + p[1], 0) / tower.length].map(Math.round),
  roads: elements.filter((e) => e.tags.highway).map((e) => ({ w: widthOf(e.tags), ...(LOOSE.test(e.tags.surface ?? "") ? { loose: true } : {}), pts: round(shape(e)) })).filter((r) => r.pts.length > 1 && near(r.pts as Point[], 1000)),
  parking: elements.filter((e) => e.tags.amenity === "parking").map((e) => round(shape(e))).filter((p) => p.length > 3 && near(p as Point[], 900)),
  woods: elements.filter((e) => e.tags.natural === "wood" || e.tags.landuse === "forest").map((e) => round(shape(e))).filter((p) => p.length > 3 && near(p as Point[], 1300)),
  golf: elements.filter((e) => e.tags.leisure === "golf_course").map((e) => round(shape(e))),
  rivers: elements.filter((e) => e.tags.waterway).map((e) => round(shape(e))),
  buildings: packed.toString("base64"),
};
await fs.writeFile(FILE, JSON.stringify(out));
console.log(`runway ${Math.round(longest)} m, ${out.taxiways.length} taxiways, ${out.aprons.length} aprons, ${out.terminals.length} terminals, ${out.roads.length} roads, ${out.parking.length} car parks, ${out.woods.length} woods, ${out.golf.length} golf, ${out.rivers.length} rivers, ${boxes.length} buildings (${boxes.filter((b) => b.levels).length} with mapped storeys)`);
