/**
 * Operations: the system as machinery on one plate, laid out the way data really travels.
 * A part runs only if its layer is reported working: degraded parts slow down, failed ones stop
 * and their pipe breaks, unknown ones stay dim. Packets show the route, not live traffic.
 */
import { BoxGeometry, CatmullRomCurve3, Color, ConeGeometry, CylinderGeometry, Group, Mesh, MeshStandardMaterial, SphereGeometry, TorusGeometry, TubeGeometry, Vector3, type BufferGeometry, type Object3D } from "three";
import type { OpsData, OpsNode, Tone } from "../worldData";
import { circle, polyline, solid } from "../kit";
import { plate } from "./plate";
import type { EnvFactory } from "../stage";

const PACE: Record<Tone, number> = { ok: 1, warn: 0.35, neutral: 0, danger: 0 };
const worse = (...tones: Tone[]): Tone => (tones.includes("danger") ? "danger" : tones.includes("neutral") ? "neutral" : tones.includes("warn") ? "warn" : "ok");
const UNKNOWN: OpsNode = { tone: "neutral", badge: "Checking", value: "Not yet confirmed", detail: "" };

export const pipeline = (data: OpsData | null): EnvFactory => (ctx) => {
  const p = ctx.palette;
  const group = new Group();
  group.add(plate(p, 14, 1.2, false));
  const node = (k: "app" | "database" | "ingestion" | "freshness" | "awc" | "openMeteo") => data?.[k] ?? UNKNOWN;
  const toneColor = (t: Tone): Color => (t === "ok" ? p.ok : t === "warn" ? p.warn : t === "danger" ? p.danger : p.metal);
  const part = (geo: BufferGeometry, mat: MeshStandardMaterial, x: number, y: number, z: number, parent: Object3D = group) => {
    const m = new Mesh(geo, mat);
    m.position.set(x, y, z);
    m.castShadow = true;
    m.receiveShadow = true;
    parent.add(m);
    return m;
  };
  const lamps: Array<{ mat: MeshStandardMaterial; tone: Tone; phase: number }> = [];
  const station = (id: string, name: string, n: OpsNode, x: number, z: number, w: number, d: number, labelY: number) => {
    part(new BoxGeometry(w, 0.3, d), solid(p.body), x, 0.15, z);
    const mat = solid(toneColor(n.tone), { glow: 0.6 });
    part(new CylinderGeometry(0.11, 0.11, 0.1, 24), mat, x + w / 2 - 0.22, 0.34, z + d / 2 - 0.22);
    lamps.push({ mat, tone: n.tone, phase: x });
    ctx.label({ text: name, sub: n.badge, kind: n.tone === "neutral" ? "plain" : n.tone, at: new Vector3(x, labelY, z), inspect: { id, title: `${name}: ${n.badge}`, body: [n.value, n.detail].filter(Boolean).join(". ") + ".", zoom: 0.5, elev: 22 } });
  };

  // NOAA AWC: a dish listening for airport reports.
  const awc = node("awc"), om = node("openMeteo");
  station("awc", "NOAA airport reports", awc, -7, 2.6, 2, 2, 2.6);
  part(new CylinderGeometry(0.07, 0.1, 1.1, 16), solid(p.metal, { metal: 0.5 }), -7, 0.85, 2.6);
  const dish = new Group();
  dish.position.set(-7, 1.55, 2.6);
  const bowl = new Mesh(new SphereGeometry(0.8, 48, 20, 0, Math.PI * 2, 0, 1.05), solid(p.body, { rough: 0.4 }));
  bowl.material.side = 2;
  bowl.rotation.x = Math.PI;
  bowl.position.y = 0.75;
  bowl.castShadow = true;
  const horn = new Mesh(new ConeGeometry(0.09, 0.6, 16), solid(p.obs));
  horn.position.y = 0.45;
  dish.add(bowl, horn);
  dish.rotation.z = -0.6;
  const dishTurn = new Group();
  dishTurn.position.copy(dish.position);
  dish.position.set(0, 0, 0);
  dishTurn.add(dish);
  group.add(dishTurn);

  // Open-Meteo: a model grid, which is what a numerical forecast is.
  station("openMeteo", "Open-Meteo models", om, -7, -2.6, 2.2, 2.2, 2.75);
  const cells: Array<{ m: Mesh; k: number }> = [];
  for (let i = 0; i < 3; i += 1) for (let j = 0; j < 3; j += 1) for (let k = 0; k < 3; k += 1) {
    cells.push({ m: part(new BoxGeometry(0.38, 0.38, 0.38), solid(p.fc, { rough: 0.45 }), -7 + (i - 1) * 0.54, 0.75 + k * 0.54, -2.6 + (j - 1) * 0.54), k: i + j + k });
  }

  // Ingestion: a drum that turns while jobs are succeeding.
  const ing = node("ingestion");
  station("ingestion", "Ingestion jobs", ing, -2.5, 0, 2.4, 2, 2.5);
  const drum = new Group();
  drum.position.set(-2.5, 1.2, 0);
  const barrel = new Mesh(new CylinderGeometry(0.72, 0.72, 1.5, 48), solid(p.metal, { metal: 0.55, rough: 0.38 }));
  barrel.castShadow = true;
  drum.add(barrel);
  for (let i = 0; i < 8; i += 1) {
    const rib = new Mesh(new BoxGeometry(0.1, 1.56, 0.13), solid(i % 2 ? p.fc : p.obs));
    rib.position.set(Math.cos((i / 8) * Math.PI * 2) * 0.74, 0, Math.sin((i / 8) * Math.PI * 2) * 0.74);
    rib.rotation.y = -(i / 8) * Math.PI * 2;
    drum.add(rib);
  }
  drum.rotation.z = Math.PI / 2;
  group.add(drum);

  // Database: 24 plates; the filled share is reports stored out of reports expected.
  const db = node("database");
  const share = data && data.stored24h !== null && data.expected24h ? Math.min(1, data.stored24h / data.expected24h) : null;
  station("database", "Database", db.tone === "neutral" || share === null ? db : { ...db, detail: `${db.detail}. The stack shows ${data!.stored24h} of ${data!.expected24h} airport reports stored in the last 24 hours` }, 2, 0, 2.5, 2.5, 3.55);
  const plates: Mesh[] = [];
  for (let i = 0; i < 24; i += 1) {
    const full = share !== null && i < Math.round(share * 24);
    plates.push(part(new CylinderGeometry(0.92, 0.92, 0.075, 56), solid(full ? p.obs : p.body, { opacity: full ? 1 : 0.35, rough: 0.5 }), 2, 0.38 + i * 0.12, 0));
  }

  // App and API: a gate the data passes through, then the screen you are reading.
  const app = node("app"), fresh = node("freshness");
  station("app", "App and API", app, 5.7, 0, 1.2, 2.4, 2.75);
  const gate = part(new TorusGeometry(0.85, 0.09, 20, 64), solid(p.metal, { metal: 0.6, rough: 0.3 }), 5.7, 1.45, 0);
  gate.rotation.y = Math.PI / 2;
  const sweep = part(new TorusGeometry(0.85, 0.13, 20, 24, 0.7), solid(toneColor(app.tone), { glow: 0.4 }), 5.7, 1.45, 0);
  sweep.rotation.y = Math.PI / 2;
  station("freshness", "What you see", fresh, 8.6, 0, 1.5, 2.8, 2.6);
  const screen = part(new BoxGeometry(0.12, 1.6, 2.5), solid(p.body, { rough: 0.35 }), 8.6, 1.25, 0);
  screen.rotation.z = 0.16;
  const lines = [0.5, 0.2, -0.1, -0.4].map((y, i) => {
    const m = new Mesh(new BoxGeometry(0.04, 0.1, 1.9 - i * 0.28), solid(i % 2 ? p.fc : p.obs, { glow: 0.2 }));
    m.position.set(-0.08, y, -0.1);
    screen.add(m);
    return m;
  });

  // Pipes and packets
  const flows: Array<{ curve: CatmullRomCurve3; pace: number; packets: Mesh[] }> = [];
  const pipe = (points: Array<[number, number, number]>, tone: Tone, colors: Color[], thin = false) => {
    const curve = new CatmullRomCurve3(points.map(([a, b, c]) => new Vector3(a, b, c)), false, "catmullrom", 0.4);
    if (tone === "danger") {
      // A break in the middle; nothing crosses it.
      const pts = curve.getPoints(60);
      group.add(polyline(pts.slice(0, 24), p.danger, { width: 2.5, dash: [0.2, 0.16] }), polyline(pts.slice(37), p.danger, { width: 2.5, dash: [0.2, 0.16] }));
      return;
    }
    if (thin) group.add(polyline(curve.getPoints(60), p.metal, { width: 1.4, dash: [0.16, 0.14], opacity: tone === "neutral" ? 0.3 : 0.75 }));
    else part(new TubeGeometry(curve, 48, 0.13, 14), solid(p.metal, { opacity: tone === "neutral" ? 0.15 : 0.32 }), 0, 0, 0).castShadow = false;
    if (PACE[tone] === 0) return;
    const count = thin ? 2 : 4;
    flows.push({ curve, pace: PACE[tone] * (thin ? 0.1 : 0.17), packets: Array.from({ length: count }, (_, i) => part(new SphereGeometry(thin ? 0.1 : 0.15, 20, 14), solid(colors[i % colors.length], { glow: 0.35 }), 0, 0, 0)) });
  };
  pipe([[-6, 0.7, 2.4], [-4.9, 0.9, 1.6], [-3.6, 1.2, 0.3]], worse(awc.tone, ing.tone), [p.obs]);
  pipe([[-5.9, 0.7, -2.4], [-4.9, 0.9, -1.6], [-3.6, 1.2, -0.3]], worse(om.tone, ing.tone), [p.fc]);
  pipe([[-1.6, 1.2, 0], [-0.3, 1.3, 0], [1, 1.2, 0]], worse(ing.tone, db.tone), [p.obs, p.fc]);
  pipe([[3, 1.4, 0], [4.3, 1.45, 0], [5.7, 1.45, 0]], worse(db.tone, app.tone), [p.obs, p.fc]);
  pipe([[5.7, 1.45, 0], [7.1, 1.4, 0], [8.4, 1.3, 0]], app.tone, [p.obs, p.fc]);
  // The API also asks both sources directly for the newest values.
  pipe([[-6.6, 2, 3.2], [-2, 4, 5], [3, 3.6, 4], [5.7, 1.6, 0.9]], worse(awc.tone, app.tone), [p.obs], true);
  pipe([[-6.6, 2, -3.2], [-2, 4, -5], [3, 3.6, -4], [5.7, 1.6, -0.9]], worse(om.tone, app.tone), [p.fc], true);
  ctx.label({ text: "Live requests", kind: "mute", minor: true, at: new Vector3(0.4, 4, 4.7) });

  const ping = polyline(circle(0.3, 0, 48), p.obs, { width: 2 });
  ping.position.set(-7, 2.5, 2.6);
  group.add(ping);
  const clock = flows.map(() => 0);
  let turn = 0;
  return {
    group, radius: 8.2, backdrop: "pipeline",
    // Scrolling travels from the sources to the screen.
    pose: (s, narrow) => (narrow
      ? { bearing: 122 - s * 14, elev: 34, dist: 0.86 - s * 0.2, target: new Vector3(0.4 + s * 4, 0.6, 0) }
      : { bearing: 168 - s * 20, elev: 25 - s * 6, dist: 1.08 - s * 0.46, target: new Vector3(0.9 + s * 4.9, 0.6, 0) }),
    frame(t, dt) {
      flows.forEach((f, i) => {
        clock[i] += dt * f.pace;
        f.packets.forEach((m, k) => {
          const u = (clock[i] + k / f.packets.length) % 1;
          m.position.copy(f.curve.getPointAt(u));
          m.scale.setScalar(Math.min(1, Math.min(u, 1 - u) * 9 + 0.05));
        });
      });
      turn += dt * PACE[ing.tone];
      drum.rotation.x = turn * 0.9;
      dishTurn.rotation.y = PACE[awc.tone] ? Math.sin(t * 0.25 * PACE[awc.tone]) * 0.9 : 0;
      const beat = (t * 0.4 * PACE[awc.tone]) % 1;
      ping.visible = PACE[awc.tone] > 0 && t > 0;
      ping.scale.set(1 + beat * 4, 1, 1 + beat * 4);
      ping.material.opacity = (1 - beat) * 0.7;
      if (PACE[om.tone]) for (const c of cells) (c.m.material as MeshStandardMaterial).emissiveIntensity = 0.5 * Math.max(0, Math.sin(t * 1.5 * PACE[om.tone] - c.k * 0.8));
      if (PACE[db.tone]) plates.forEach((m, i) => { m.position.x = 2 + 0.05 * Math.exp(-Math.pow(i - ((t * 7 * PACE[db.tone]) % 34), 2) * 0.3); });
      if (PACE[app.tone]) sweep.rotation.z = -t * 0.9 * PACE[app.tone];
      if (PACE[fresh.tone]) lines.forEach((m, i) => { (m.material as MeshStandardMaterial).emissiveIntensity = 0.2 + 0.4 * Math.max(0, Math.sin(t * 1.1 * PACE[fresh.tone] - i * 0.7)); });
      // Only a working layer's lamp breathes. A failure is steady and lit.
      for (const l of lamps) l.mat.emissiveIntensity = l.tone === "ok" ? 0.45 + 0.35 * Math.sin(t * 1.6 + l.phase) : l.tone === "neutral" ? 0.1 : 0.9;
    },
  };
};
