/**
 * Operations: the plant room the data passes through, laid out the way it really travels. Two sources, the ingestion drum that takes both in,
 * the store with a place for each airport report of the last day, the gate that answers requests, and the screen you are reading.
 * Between them run clear tubes, as in a pneumatic post. A part runs only if its layer is reported working: degraded parts slow down,
 * failed ones stop and their tube is broken, unknown ones stay dim. Capsules show the route, not live traffic.
 */
import { BoxGeometry, CatmullRomCurve3, Color, Group, InstancedMesh, Mesh, Object3D, TorusGeometry, TubeGeometry, Vector3, type MeshStandardMaterial } from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import type { OpsData, OpsNode, Tone } from "../worldData";
import { circle, polyline } from "../kit";
import { block, closeIn, contact, ground, lightUp, matter, opening, Parts, rod, stock, turned, wall, WINDOW, windowAt } from "./matter";
import type { EnvFactory } from "../stage";

const PACE: Record<Tone, number> = { ok: 1, warn: 0.35, neutral: 0, danger: 0 };
const worse = (...tones: Tone[]): Tone => (tones.includes("danger") ? "danger" : tones.includes("neutral") ? "neutral" : tones.includes("warn") ? "warn" : "ok");
const UNKNOWN: OpsNode = { tone: "neutral", badge: "Checking", value: "Not yet confirmed", detail: "" };
const FROM: [number, number, number] = [-10, 14, 10];
const LINE = 1.5; // height of the tubes
const AT = { source: -6.5, ingestion: -3, store: 0.75, gate: 4, screen: 6.9 };

export const pipeline = (data: OpsData | null): EnvFactory => (ctx) => {
  const p = ctx.palette, dark = p.dark;
  const group = new Group();
  lightUp(ctx, FROM, dark ? 2.5 : 2.5, dark ? 0.6 : 0.6);
  const node = (k: "app" | "database" | "ingestion" | "freshness" | "awc" | "openMeteo") => data?.[k] ?? UNKNOWN;
  const toneColor = (t: Tone): Color => (t === "ok" ? p.ok : t === "warn" ? p.warn : t === "danger" ? p.danger : p.metal);

  // ---- The room ------------------------------------------------------------------------------
  const from = new Vector3(...FROM).normalize(), uFrom = { value: from };
  group.add(
    ground(ctx, {
      color: dark ? "#1d2532" : "#eae5da", from: 15, to: 34, rough: 0.42, head: WINDOW, uniforms: { uFrom }, after: windowAt(from, [2, 0, 2], dark ? 0.66 : 0.96, dark ? 1.4 : 1.09),
      // A raised floor of square tiles, as such rooms have.
      paint: `vec2 t = at.xz / 1.5, s = abs(fract(t - 0.5) - 0.5) / fwidth(t); float tone = fract(sin(dot(floor(t), vec2(12.9, 78.2))) * 43758.5); diffuseColor.rgb *= (0.985 + 0.03 * tone) * (1.0 - 0.16 * (1.0 - smoothstep(0.3, 1.3, min(s.x, s.y))));`,
    }),
    wall(ctx, { color: dark ? "#19202c" : "#fffdf8", width: 84, height: 24, z: -6.2, head: WINDOW, after: dark ? "outgoingLight *= 0.85;" : windowAt(from, [5, 5.5, -6.2], 0.97, 1.06), uniforms: { uFrom } }),
    contact([[0, -6.4, 40, 0.2, 1.2, 0.6]], p, 0.004),
  );
  const metals = stock(ctx), parts = new Parts(), spots: Array<[number, number, number, number, number, number?]> = [];
  const hollow = matter(ctx, { color: dark ? "#0c1018" : "#3a3d42", rough: 0.9, env: 0.3 });

  const lamps: Array<{ mat: MeshStandardMaterial; tone: Tone; phase: number }> = [];
  const above = new Vector3(), spare = new Vector3();
  /** A machine's footing, its signal lamp and its placard. A phone has no room for six placards in a row, so there some stand elsewhere (`phone`). */
  const station = (id: string, name: string, n: OpsNode, x: number, z: number, w: number, d: number, lamp: [number, number, number], labelY: number, dx = 0, phone?: [number, number, number]) => {
    parts.add(metals.iron, block(w, 0.14, d, 0.04), x, 0.07, z);
    spots.push([x, z, w / 2, d / 2, 0.5]);
    const mat = matter(ctx, { color: toneColor(n.tone), rough: 0.3, shine: 0.6 });
    parts.add(metals.steel, rod(0.035, 0.34, 12), ...lamp).add(metals.iron, rod(0.12, 0.05, 24), lamp[0], lamp[1] + 0.32, lamp[2]).add(mat, rod(0.105, 0.26, 24, 0.03), lamp[0], lamp[1] + 0.37, lamp[2]).add(metals.iron, rod(0.12, 0.05, 24), lamp[0], lamp[1] + 0.63, lamp[2]);
    lamps.push({ mat, tone: n.tone, phase: x });
    ctx.label({ text: name, sub: n.badge, kind: n.tone === "neutral" ? "plain" : n.tone, at: () => (phone && ctx.resolution.value.x < 700 ? spare.set(x + phone[0], phone[1], z + phone[2]) : above.set(x + dx, labelY, z)), inspect: { id, title: `${name}: ${n.badge}`, body: [n.value, n.detail].filter(Boolean).join(". ") + ".", zoom: 0.68, elev: 17 } });
  };

  // ---- NOAA: a dish listening for airport reports ---------------------------------------------
  const awc = node("awc"), om = node("openMeteo"), sx = AT.source;
  station("awc", "NOAA airport reports", awc, sx, 2.3, 1.7, 1.7, [sx - 0.62, 0.14, 2.92], 3.25, 0, [1.3, 3, 0]);
  parts.add(metals.iron, turned([[0, 0], [0.5, 0], [0.5, 0.08], [0.24, 0.22], [0.2, 1.05], [0.28, 1.1], [0.28, 1.2], [0, 1.2]]), sx, 0.14, 2.3);
  const dish = new Group(), bowl = new Parts(), deep = (r: number) => 0.3 * r * r, rim: Array<[number, number]> = [];
  for (let k = 0; k <= 14; k += 1) rim.push([(k / 14) * 1.12, deep((k / 14) * 1.12)]);
  for (let k = 14; k >= 0; k -= 1) rim.push([(k / 14) * 1.12 + (k === 14 ? 0.012 : 0), deep((k / 14) * 1.12) - 0.055]);
  bowl.add(metals.shell, turned(rim, 64)).add(metals.steel, new TorusGeometry(1.12, 0.026, 10, 64).rotateX(Math.PI / 2), 0, deep(1.12) - 0.02, 0).add(metals.iron, rod(0.3, 0.2), 0, -0.22, 0);
  for (let k = 0; k < 8; k += 1) { const a = (k / 8) * Math.PI * 2; bowl.add(metals.iron, block(0.72, 0.09, 0.03, 0.01), Math.cos(a) * 0.5, deep(0.5) - 0.1, -Math.sin(a) * 0.5, [0, a, 0.3]); }
  for (let k = 0; k < 3; k += 1) {
    const strut = rod(0.018, 1.06, 8).rotateZ(1.06).translate(0.92, deep(0.92), 0);
    bowl.add(metals.steel, strut, 0, 0, 0, [0, (k / 3) * Math.PI * 2 + 0.5, 0]);
  }
  bowl.add(metals.obs, turned([[0, 0.62], [0.13, 0.62], [0.09, 0.78], [0.09, 0.94], [0, 0.94]], 28)).into(dish);
  dish.rotation.z = -0.5; dish.rotation.x = 0.55;
  const dishTurn = new Group();
  dishTurn.position.set(sx, 1.62, 2.3);
  dishTurn.add(dish);
  for (const side of [-1, 1]) new Parts().add(metals.iron, block(0.08, 0.5, 0.2, 0.03), side * 0.22, -0.12, 0).into(dishTurn);
  group.add(dishTurn);

  // ---- Open-Meteo: a model grid, which is what a numerical forecast is ---------------------------
  const gz = -2.3, PITCH = 0.62;
  station("openMeteo", "Open-Meteo models", om, sx, gz, 2.4, 2.4, [sx - 0.95, 2.4, gz - 0.95], 3.3, -0.2, [0.4, 5, 0]);
  for (const x of [-1, 1]) for (const z of [-1, 1]) parts.add(metals.steel, block(0.07, 2.26, 0.07, 0.015), sx + x * 0.95, 1.27, gz + z * 0.95);
  for (const y of [0.32, 1.02, 1.72, 2.4]) for (const s of [-1, 1]) parts.add(metals.steel, block(1.9, 0.05, 0.05, 0.012), sx, y, gz + s * 0.95).add(metals.steel, block(0.05, 0.05, 1.9, 0.012), sx + s * 0.95, y, gz);
  for (const y of [0.32, 1.02, 1.72]) parts.add(metals.iron, block(1.86, 0.03, 1.86, 0.01), sx, y, gz);
  // Cells that are worked out in the same step share a material, so the working can be seen to pass through them.
  const waves = Array.from({ length: 7 }, () => matter(ctx, { color: om.tone === "neutral" ? p.metal : p.fc, rough: 0.38, shine: 0.05 }));
  for (let i = 0; i < 3; i += 1) for (let j = 0; j < 3; j += 1) for (let k = 0; k < 3; k += 1) parts.add(waves[i + j + k], block(0.5, 0.46, 0.5, 0.035), sx + (i - 1) * PITCH, 0.58 + k * 0.7, gz + (j - 1) * PITCH);

  // ---- Ingestion: a drum that turns while jobs are succeeding -------------------------------------
  const ing = node("ingestion"), ix = AT.ingestion;
  station("ingestion", "Ingestion jobs", ing, ix, 0, 2.5, 2.1, [ix + 0.92, 2.36, 0], 3.35, 0.45, [0.8, 0, 3.6]);
  for (const s of [-1, 1]) parts.add(metals.shell, block(0.28, 2.1, 1.5, 0.07), ix + s * 0.95, 1.25, 0).add(metals.steel, rod(0.36, 0.07, 40), ix + s * 1.09 + (s < 0 ? 0 : 0.07), LINE, 0, [0, 0, Math.PI / 2]);
  parts.add(metals.shell, block(1.7, 0.36, 1.3, 0.05), ix, 0.32, 0).add(metals.iron, block(1.62, 0.07, 0.07, 0.02), ix, 2.1, 0.68).add(metals.iron, block(1.62, 0.07, 0.07, 0.02), ix, 2.1, -0.68);
  for (const z of [-0.55, 0.55]) parts.add(metals.steel, block(0.3, 0.05, 0.02, 0.008), ix, 0.4, 0.66 * Math.sign(z));
  const drum = new Group(), barrel = new Parts();
  barrel.add(metals.steel, rod(0.62, 1.5, 56, 0.03), 0, -0.75, 0);
  for (const y of [-0.7, 0.64]) barrel.add(metals.iron, rod(0.76, 0.07, 56, 0.02), 0, y, 0);
  for (let i = 0; i < 12; i += 1) { const a = (i / 12) * Math.PI * 2; barrel.add(i % 2 ? metals.fc : metals.obs, block(0.13, 1.26, 0.2, 0.03), Math.cos(a) * 0.66, 0, -Math.sin(a) * 0.66, [0, a, 0]); }
  barrel.into(drum);
  drum.rotation.z = Math.PI / 2;
  const spin = new Group();
  spin.position.set(ix, LINE - 0.05, 0);
  spin.add(drum);
  group.add(spin);

  // ---- Database: 24 places, filled as far as the last day's expected reports were stored ------------------
  const db = node("database"), bx = AT.store;
  const share = data && data.stored24h !== null && data.expected24h ? Math.min(1, data.stored24h / data.expected24h) : null;
  station("database", "Database", db.tone === "neutral" || share === null ? db : { ...db, detail: `${db.detail}. The shelves show ${data!.stored24h} of ${data!.expected24h} airport reports stored in the last 24 hours` }, bx, 0, 3, 1.9, [bx + 1.2, 3.2, 0], 4.1);
  const COLS = 4, ROWS = 6, cw = 0.63, ch = 0.43, dx0 = bx - ((COLS - 1) * cw) / 2, dy0 = 0.56;
  parts.add(metals.shell, block(2.84, 0.16, 1.6, 0.05), bx, 3.12, 0).add(metals.shell, block(2.84, 0.18, 1.6, 0.05), bx, 0.23, 0).add(hollow, new BoxGeometry(2.6, 2.7, 0.1), bx, 1.7, -0.7).add(metals.shell, block(2.84, 2.9, 0.08, 0.03), bx, 1.68, -0.79);
  for (const s of [-1, 1]) parts.add(metals.shell, block(0.14, 2.9, 1.6, 0.04), bx + s * 1.35, 1.68, 0).add(metals.steel, rod(0.26, 0.06, 36), bx + s * 1.42 + (s > 0 ? 0.06 : 0), LINE, 0, [0, 0, Math.PI / 2]);
  if (share === null) parts.add(metals.shell, block(2.5, 2.66, 0.08, 0.03), bx, 1.68, 0.72).add(metals.steel, block(0.05, 0.5, 0.08, 0.02), bx + 1, 1.68, 0.79); // closed: what it holds is not known
  else {
    for (let c = 1; c < COLS; c += 1) parts.add(metals.iron, block(0.035, 2.66, 1.4, 0.01), dx0 + (c - 0.5) * cw, 1.66, 0);
    for (let r = 0; r <= ROWS; r += 1) parts.add(metals.iron, block(2.6, 0.03, 1.4, 0.01), bx, dy0 - ch / 2 + r * ch, 0);
  }
  const filled = share === null ? 0 : Math.round(share * COLS * ROWS), seat = new Object3D(), places: Vector3[] = [];
  for (let i = 0; i < filled; i += 1) places.push(new Vector3(dx0 + (i % COLS) * cw, dy0 + Math.floor(i / COLS) * ch, 0.03));
  const merged = (...list: ReturnType<typeof block>[]) => { const one = mergeGeometries(list.map((g) => { g.deleteAttribute("uv"); return g; })); list.forEach((g) => g.dispose()); return one; };
  const books = [new InstancedMesh(merged(block(cw - 0.12, ch - 0.13, 1.3, 0.03)), metals.obs, Math.max(1, filled)), new InstancedMesh(merged(block(0.2, 0.045, 0.06, 0.015).translate(0, 0.02, 0.68), block(cw - 0.12, 0.02, 0.02, 0.005).translate(0, -0.1, 0.65)), metals.steel, Math.max(1, filled)), ];
  const sit = (i: number, out: number) => { seat.position.copy(places[i]).setZ(places[i].z + out); seat.updateMatrix(); for (const m of books) m.setMatrixAt(i, seat.matrix); };
  for (let i = 0; i < filled; i += 1) sit(i, 0);
  for (const m of books) { m.count = filled; m.castShadow = m.receiveShadow = true; m.frustumCulled = false; group.add(m); }

  // ---- App and API: the gate every request passes --------------------------------------------------
  const app = node("app"), fresh = node("freshness"), ax = AT.gate;
  station("app", "App and API", app, ax, 0, 1.3, 2, [ax, 2.72, 0], 3.75, 0, [0.2, 0, 3.4]);
  const ring = turned([[0.86, -0.22], [1.14, -0.22], [1.2, -0.16], [1.2, 0.16], [1.14, 0.22], [0.86, 0.22], [0.8, 0.16], [0.8, -0.16], [0.86, -0.22]], 72);
  parts.add(metals.shell, ring, ax, LINE, 0, [0, 0, Math.PI / 2]).add(metals.iron, block(0.5, 0.36, 1.3, 0.06), ax, 0.3, 0);
  for (const s of [-1, 1]) parts.add(metals.steel, new TorusGeometry(1, 0.028, 10, 72).rotateY(Math.PI / 2), ax + s * 0.222, LINE, 0);
  const toneMat = matter(ctx, { color: toneColor(app.tone), rough: 0.3, shine: 0.5 }), sweep = new Group();
  for (const s of [-1, 1]) sweep.add(new Mesh(new TorusGeometry(1, 0.05, 12, 28, 0.8).rotateY(Math.PI / 2), toneMat));
  sweep.children.forEach((c, i) => { c.position.x = i ? 0.222 : -0.222; });
  sweep.position.set(ax, LINE, 0);
  group.add(sweep);

  // ---- What you see ----------------------------------------------------------------------------------
  const wx = AT.screen, desk = new Parts(), seatAt = new Group(), monitor = new Group(), face = new Parts();
  station("freshness", "What you see", fresh, wx, 0.1, 2.7, 1.7, [wx + 1.12, 1.14, -0.45], 3.25);
  desk.add(metals.shell, block(2.6, 0.1, 1.5, 0.04), 0, 1.09, 0);
  for (const s of [-1, 1]) desk.add(metals.iron, block(0.08, 0.95, 1.1, 0.03), s * 1.12, 0.6, 0);
  desk.into(seatAt);
  seatAt.position.set(wx, 0, 0.1);
  group.add(seatAt);
  face.add(metals.iron, rod(0.34, 0.05, 40), 0, 1.14, 0).add(metals.iron, block(0.12, 0.6, 0.08, 0.02), 0, 1.4, -0.05).add(metals.rubber, block(2.1, 1.3, 0.09, 0.04), 0, 2.2, 0)
    .add(matter(ctx, { color: dark ? "#0d131e" : "#fbf9f4", rough: 0.25, env: 0.5, shine: dark ? 0 : 0.18 }), new BoxGeometry(1.98, 1.18, 0.01), 0, 2.2, 0.046).into(monitor);
  const rows = [0, 1, 2, 3].map((i) => matter(ctx, { color: fresh.tone === "neutral" ? p.metal : i % 2 ? p.fc : p.obs, rough: 0.4, shine: 0.2 })), page = new Parts();
  page.add(metals.rubber, block(0.8, 0.09, 0.012, 0.004), -0.45, 2.62, 0.056);
  rows.forEach((mat, i) => page.add(mat, block(1.7 - i * 0.28, 0.07, 0.012, 0.004), -0.85 + (1.7 - i * 0.28) / 2, 2.36 - i * 0.19, 0.056));
  page.into(monitor, false);
  monitor.position.set(wx + 0.1, 0, -0.1);
  monitor.rotation.y = 0.32;
  group.add(monitor);

  // ---- Tubes and capsules ----------------------------------------------------------------------------
  const flows: Array<{ path: Vector3[]; pace: number; capsules: Mesh[] }> = [];
  const capsule = () => turned([[0, -0.2], [0.07, -0.19], [0.1, -0.15], [0.1, 0.15], [0.07, 0.19], [0, 0.2]], 20).rotateX(Math.PI / 2);
  const run = (points: Array<[number, number, number]>, tone: Tone, kinds: Array<"obs" | "fc">, thin = false) => {
    const curve = new CatmullRomCurve3(points.map(([a, b, c]) => new Vector3(a, b, c)), false, "catmullrom", 0.35), path = curve.getSpacedPoints(64), dead = tone === "danger";
    const look = thin ? metals.steel : matter(ctx, { color: dark ? "#9fb2cc" : "#dfe7ec", rough: 0.08, opacity: 1, env: dark ? 1 : 0.7 }, {
      after: `vec3 eye = normalize(cameraPosition - at); float side = pow(1.0 - abs(dot(normalize(up), eye)), 1.6); diffuseColor.a = (0.1 + 0.6 * side + 0.35 * smoothstep(0.7, 0.95, outgoingLight.g)) * ${tone === "neutral" ? "0.45" : "1.0"};`,
    });
    // Out of order: the middle of it is gone, and nothing crosses.
    for (const [a, b] of dead ? [[0, 25], [39, 64]] : [[0, 64]]) {
      const tube = new Mesh(new TubeGeometry(new CatmullRomCurve3(path.slice(a, b + 1)), b - a, thin ? 0.032 : 0.17, thin ? 8 : 20), look);
      tube.castShadow = true;
      tube.renderOrder = thin ? 0 : 3;
      group.add(tube);
    }
    if (dead) for (const i of [25, 39]) parts.add(matter(ctx, { color: p.danger, rough: 0.4, shine: 0.3 }), thin ? rod(0.07, 0.07, 16) : rod(0.22, 0.07, 28), path[i].x, path[i].y, path[i].z, [0, 0, Math.PI / 2]);
    if (!thin) for (const i of [0, 64]) parts.add(metals.steel, rod(0.23, 0.08, 32), path[i].x + (i ? 0.04 : 0.06), path[i].y, path[i].z, [0, 0, Math.PI / 2]);
    if (PACE[tone] === 0) return;
    flows.push({ path, pace: PACE[tone] * (thin ? 0.09 : 0.16), capsules: Array.from({ length: thin ? 2 : 3 }, (_, i) => {
      const m = new Mesh(capsule().scale(thin ? 0.8 : 1, thin ? 0.8 : 1, thin ? 0.8 : 1), metals[kinds[i % kinds.length]]);
      m.castShadow = true;
      group.add(m);
      return m;
    }) });
  };
  parts.add(metals.iron, rod(0.04, 0.75, 12), sx + 1.75, 0, 1.5).add(metals.iron, rod(0.04, 1.35, 12), sx + 1.75, 0, -1.35).add(metals.iron, rod(0.04, 1.32, 12), 2.8, 0, 0).add(metals.iron, rod(0.04, 1.32, 12), -1.28, 0, 0);
  run([[sx + 0.6, 0.45, 2.3], [sx + 1.3, 0.6, 1.9], [ix - 1.75, 1.35, 0.45], [ix - 1.12, LINE, 0.3]], worse(awc.tone, ing.tone), ["obs"]);
  run([[sx + 1.05, LINE, gz], [sx + 1.6, LINE, -1.6], [ix - 1.75, LINE, -0.5], [ix - 1.12, LINE, -0.3]], worse(om.tone, ing.tone), ["fc"]);
  run([[ix + 1.12, LINE, 0], [(ix + bx) / 2, LINE, 0], [bx - 1.46, LINE, 0]], worse(ing.tone, db.tone), ["obs", "fc"]);
  run([[bx + 1.46, LINE, 0], [(bx + ax) / 2 + 0.6, LINE, 0], [ax, LINE, 0]], worse(db.tone, app.tone), ["obs", "fc"]);
  run([[ax, LINE, 0], [ax + 0.9, LINE, 0], [wx - 1.32, 1.35, 0]], app.tone, ["obs", "fc"]);
  // The API also asks both sources directly for the newest values: thin lines overhead, along the back of the room.
  run([[sx, 1.6, 2.1], [sx + 0.5, 3.2, 0.4], [ix - 1, 4.25, -2.1], [1, 4.3, -2.2], [ax - 0.6, 3.9, -1.5], [ax, 2.65, -0.4]], worse(awc.tone, app.tone), ["obs"], true);
  run([[sx, 2.45, gz], [sx + 0.9, 3.6, gz], [ix - 0.6, 4.25, -2.45], [1, 4.3, -2.55], [ax - 0.4, 3.9, -1.8], [ax, 2.65, -0.5]], worse(om.tone, app.tone), ["fc"], true);
  for (const x of [ix - 0.7, bx + 1.9]) parts.add(metals.iron, rod(0.05, 4.2, 12), x, 0, -2.75).add(metals.iron, block(0.06, 0.06, 0.8, 0.015), x, 4.17, -2.45), spots.push([x, -2.75, 0.06, 0.06, 0.25]);
  ctx.label({ text: "Live requests", kind: "mute", minor: true, at: new Vector3(-1.1, 4.45, -2.4) });
  parts.into(group);
  group.add(contact(spots, p, 0.008));

  const ping = polyline(circle(0.35, 0, 48), p.obs, { width: 1.8 });
  ping.position.set(0, 0.8, 0);
  dish.add(ping);
  const clock = flows.map(() => 0), unveil = opening("pipeline", 3.5);
  let turn = 0;
  return {
    group, radius: 8.5, backdrop: "pipeline",
    // Scrolling travels from the sources to the screen.
    pose: (s, narrow) => (narrow
      ? { bearing: 138 - s * 14, elev: 25, dist: 0.92 - s * 0.2, target: new Vector3(0.3 + s * 4, 1.5, 0) }
      : { bearing: 160 - s * 14, elev: 16 - s * 3, dist: closeIn(ctx, 8.5, 5.2) - s * 0.36, target: new Vector3(0.6 + s * 4.7, 1.95, 0) }),
    frame(t, dt) {
      // Capsules are let in one after another as the view opens, then keep their distance.
      const k = unveil(dt);
      flows.forEach((f, i) => {
        clock[i] += dt * f.pace;
        f.capsules.forEach((m, n) => {
          const u = (clock[i] + n / f.capsules.length + (i * 0.37) % 1) % 1, at = u * 64, a = Math.min(63, Math.floor(at)), edge = Math.min(u, 1 - u) * 11;
          m.position.lerpVectors(f.path[a], f.path[a + 1], at - a);
          m.lookAt(f.path[a + 1]);
          m.scale.setScalar(Math.max(0.001, Math.min(1, edge, k * 1.6 - i * 0.08)));
        });
      });
      turn += dt * PACE[ing.tone];
      spin.rotation.x = turn * 0.9;
      dishTurn.rotation.y = PACE[awc.tone] ? Math.sin(t * 0.25 * PACE[awc.tone]) * 0.5 : 0;
      const beat = (t * 0.4 * PACE[awc.tone]) % 1;
      ping.visible = PACE[awc.tone] > 0 && t > 0;
      ping.position.y = 1 + beat * 1.1;
      ping.scale.set(0.6 + beat * 1.5, 1, 0.6 + beat * 1.5);
      ping.material.opacity = (1 - beat) * 0.55;
      if (PACE[om.tone]) waves.forEach((m, i) => { m.emissiveIntensity = 0.05 + 0.3 * Math.max(0, Math.sin(t * 1.5 * PACE[om.tone] - i * 0.8)); });
      if (PACE[db.tone] && filled) {
        // The store being read through, one after another.
        const at = (t * 5 * PACE[db.tone]) % 34;
        for (let i = 0; i < filled; i += 1) sit(i, 0.14 * Math.exp(-((i - at) * (i - at)) * 0.3));
        for (const m of books) m.instanceMatrix.needsUpdate = true;
      }
      if (PACE[app.tone]) sweep.rotation.x = -t * 0.9 * PACE[app.tone];
      if (PACE[fresh.tone]) rows.forEach((m, i) => { m.emissiveIntensity = 0.1 + 0.3 * Math.max(0, Math.sin(t * 1.1 * PACE[fresh.tone] - i * 0.7)); });
      // Only a working layer's lamp breathes. A failure is steady and lit.
      for (const l of lamps) l.mat.emissiveIntensity = l.tone === "ok" ? 0.45 + 0.35 * Math.sin(t * 1.6 + l.phase) : l.tone === "neutral" ? 0.1 : 0.9;
    },
  };
};
