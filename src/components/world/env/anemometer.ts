/**
 * Scoreboard: a measuring room. On a granite plate, the flattest thing there is, each model's average error lies as a bar pushed
 * against one orange edge, which is what the airport measured. Its length is the error, so short is good, and every bar starts from the same line.
 * Lead times go away from the viewer, as the hours do. The steel stop across a group is the error of simply repeating the last report:
 * the bare stone between a bar and its stop is what that forecast is worth. Slim bars have too few readings to rank.
 * A gauge on a rail behind the edge calls at every bar in turn. Its movement is not data.
 */
import { Group, Mesh, Vector3 } from "three";
import type { ScoreData } from "../worldData";
import { block, closeIn, contact, ground, lightUp, matter, opening, Parts, rod, stock, turned, wall, WINDOW, windowAt } from "./matter";
import type { EnvFactory } from "../stage";
import { niceTicks } from "../../../chartScale";

const here = new Vector3(); // where a moving label stands, read at once by the stage
const LEFT = -5.2, REACH = 11.8; // the edge everything is measured from, and how far the worst value lies from it
const LANE = 0.56, BREAK = 0.5;
const TOP = 0.9;
const HALF = 8.3;
const FROM: [number, number, number] = [-10, 15, 9];

export const anemometer = (data: ScoreData | null): EnvFactory => (ctx) => {
  const p = ctx.palette, dark = p.dark;
  const group = new Group();
  lightUp(ctx, FROM, dark ? 2.6 : 2.5, dark ? 0.6 : 0.6);
  const arms = data?.arms ?? [], unit = data?.unit ?? "";
  const tiers = [...new Set(arms.map((a) => a.bucket))];
  const best = new Map(tiers.flatMap((bucket) => {
    const close = arms.filter((a) => a.bucket === bucket && a.ranked).sort((a, b) => a.mae - b.mae)[0];
    return close ? [[bucket, close] as const] : [];
  }));
  const codes = [...new Set(arms.map((a) => a.code))];
  const worst = Math.max(0.5, ...arms.map((a) => Math.max(a.mae, a.persistence ?? 0))), scale = REACH / worst;
  const block_ = Math.max(1, codes.length) * LANE + BREAK, half = (Math.max(tiers.length, 3) * block_ - BREAK) / 2 + 0.55;
  const tierZ = (i: number) => half - 0.55 - LANE / 2 - i * block_; // nearest lead time nearest the viewer
  const laneZ = (a: (typeof arms)[number]) => tierZ(tiers.indexOf(a.bucket)) - codes.indexOf(a.code) * LANE;
  const X = (v: number) => LEFT + v * scale;

  // ---- The room and the plate ----------------------------------------------------------------
  const from = new Vector3(...FROM).normalize(), uFrom = { value: from };
  const light = windowAt(from, [2, 0, 1], dark ? 0.66 : 0.97, dark ? 1.3 : 1.08);
  const metals = stock(ctx), parts = new Parts(), right = LEFT + REACH + 0.8, mid = (LEFT - 1.5 + right) / 2, wide = (right - LEFT + 1.5) / 2;
  const rail = LEFT - 1; // the gauge's
  /** World units in one pixel across the view, so that words stand clear of what they name at any size of window. */
  const perPx = () => { const { x: w, y: h } = ctx.resolution.value; return w >= 1000 ? (2 * HALF * closeIn(ctx, HALF, 5.1)) / Math.min(w * 0.62, h * 0.94) : (2 * HALF * 1.04) / (w * 0.98); };
  const ticks = arms.length ? niceTicks(0, worst, 6).filter((v) => v > 0 && v <= worst * 1.02) : [];
  const tick = ticks[0] ?? 1;
  const granite = new Mesh(block(wide * 2, TOP - 0.16, half * 2, 0.05), matter(ctx, { color: dark ? "#39424f" : "#d5d3ce", rough: 0.24, env: dark ? 1.1 : 0.9 }, {
    head: WINDOW, uniforms: { uFrom },
    paint: `vec3 q = at; vec2 k = abs(normalize(up).y) > 0.5 ? q.xz : vec2(q.x + q.z, q.y); vec2 a = grainAt(k * 0.9), b = grainAt(k * 2.3 + 0.4), c = grainAt(k * 0.12);
      float light_ = smoothstep(0.6, 0.72, a.g), dark_ = smoothstep(0.4, 0.3, b.g);
      diffuseColor.rgb *= 0.95 + 0.1 * c.r + 0.1 * light_ - 0.26 * dark_; roughnessFactor += 0.12 * dark_;
      // The scale is cut into the stone: one long line for each step, shared by every lead time.
      float s = (q.x - ${LEFT.toFixed(2)}) / ${(tick * scale).toFixed(4)}, on = step(0.5, s) * step(s, ${(ticks.length + 0.3).toFixed(1)}) * step(0.5, normalize(up).y) * ${ticks.length ? "1.0" : "0.0"};
      float small = (1.0 - smoothstep(0.0, fwidth(s) * 4.0, abs(fract(s * 4.0 - 0.5) - 0.5))) * step(${(half - 0.22).toFixed(2)}, q.z) * step(0.0, s) * step(s, ${(ticks.length + 0.3).toFixed(1)}) * ${ticks.length ? "1.0" : "0.0"};
      diffuseColor.rgb = mix(diffuseColor.rgb, vec3(${dark ? "0.62, 0.68, 0.76" : "0.16, 0.16, 0.17"}), max(on * (1.0 - smoothstep(0.35, 1.35, abs(fract(s - 0.5) - 0.5) / fwidth(s))) * 0.6, small * 0.6));`,
    after: light,
  }));
  granite.position.set(mid, TOP / 2 + 0.08, 0);
  granite.castShadow = granite.receiveShadow = true;
  group.add(
    ground(ctx, { color: dark ? "#1a212d" : "#f0ebe0", from: 16, to: 34, rough: 0.5, head: WINDOW, after: light, uniforms: { uFrom } }),
    wall(ctx, { color: dark ? "#19202c" : "#fffdf8", width: 84, height: 24, z: -half - 4.5, head: WINDOW, after: dark ? "outgoingLight *= 0.8;" : windowAt(from, [6, 5, -half - 4.5], 0.97, 1.06), uniforms: { uFrom } }),
    contact([[0, -half - 4.7, 40, 0.2, 1.2, 0.6]], p, 0.004), granite, contact([[mid, 0, wide - 0.25, half - 0.25, 0.75]], p, 0.008),
  );
  for (const [x, z] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) parts.add(metals.iron, rod(0.42, 0.17, 32), mid + x * (wide - 1), 0, z * (half - 0.8));

  // The edge: what the airport measured.
  parts.add(metals.obs, block(0.5, 0.52, half * 2 - 0.3, 0.05), LEFT - 0.25, TOP + 0.26, 0);
  for (let z = -half + 0.9; z < half - 0.5; z += (half * 2 - 1.8) / 4) parts.add(metals.steel, rod(0.09, 0.03, 20), LEFT - 0.25, TOP + 0.515, z);
  const spots: Array<[number, number, number, number, number, number?]> = [[LEFT - 0.25, 0, 0.25, half - 0.15, 0.22, 0.9]];
  ctx.label({
    text: "What the airport measured", kind: "obs", at: new Vector3(LEFT - 0.25, TOP + 0.54, -half + 0.3),
    inspect: { id: "truth", title: "The orange edge is the measurement", body: arms.length ? "Distance from it is average error. A model that was never wrong would have no bar at all." : "Bars appear once a forecast has been matched with a later airport report.", zoom: 0.95, elev: 30 },
  });
  for (const v of ticks) ctx.label({ text: `${v} ${unit}`, kind: "mute", minor: true, at: new Vector3(X(v), TOP - 0.5, half + 0.02) });

  // ---- Bars and stops ------------------------------------------------------------------------
  // The closest are placed first: where there is no room for all the names, theirs stay.
  for (const arm of [...best.values(), ...arms.filter((a) => best.get(a.bucket) !== a)]) {
    const z = laneZ(arm), len = Math.max(0.04, arm.mae * scale), w = arm.ranked ? 0.36 : 0.13, h = arm.ranked ? 0.34 : 0.16, end = LEFT + len;
    parts.add(metals.fc, block(len, h, w, 0.035), LEFT + len / 2, TOP + h / 2, z);
    if (arm.ranked && len > 0.4) parts.add(metals.steel, block(0.05, h + 0.012, w + 0.012, 0.01), end - 0.09, TOP + h / 2, z);
    spots.push([LEFT + len / 2, z, len / 2, w / 2, 0.14, 0.9]);
    if (arm.persistence !== null) {
      parts.add(metals.steel, block(0.09, 0.5, LANE * 0.98, 0.012), X(arm.persistence) + 0.045, TOP + 0.25, z);
      spots.push([X(arm.persistence) + 0.045, z, 0.045, LANE / 2, 0.16, 0.8]);
    }
    const close = best.get(arm.bucket) === arm, second = codes.indexOf(arm.code) % 2 === 1, tier = tiers.indexOf(arm.bucket), last = tier === tiers.length - 1, stop = arm.persistence === null ? 99 : X(arm.persistence), far = end + 2.1;
    // A name that would lie across the stop goes beyond it.
    const start = !second ? end + 0.12 : far < stop && far + 2.5 > stop ? stop + 0.25 : far;
    // Neighbours' names stand in two columns, as there is no room for one above the other; a line leads to the further one.
    if (second) parts.add(metals.iron, block(Math.min(start, stop > end ? stop : 99) - end - 0.12, 0.012, 0.022, 0.004), (end + Math.min(start, stop > end ? stop : 99)) / 2, TOP + 0.006, z);
    ctx.label({
      // Only the closest of each lead time wears a placard, or fifteen of them would hide the plate.
      text: `${arm.label} ${arm.mae.toFixed(1)} ${unit}`, kind: close ? "fc" : "mute", minor: !close, at: () => { const u = perPx(), phone = ctx.resolution.value.x < 700; return here.set(start + (!close ? 50 : !phone ? 60 : last ? 104 : tier % 2 ? 128 : 60) * u, TOP, z + (!close ? 22 : phone && last ? 6 : 25) * u); },
      inspect: {
        id: `${arm.bucket}-${arm.code}`, title: `${arm.label}, ${arm.bucketLabel}`, zoom: 0.8, elev: 36,
        body: `Average error ${arm.mae.toFixed(1)} ${unit} over ${arm.n} matched ${arm.n === 1 ? "reading" : "readings"}. ${arm.persistence === null ? "No persistence baseline for this row." : arm.mae < arm.persistence ? `Better than repeating the last report (${arm.persistence.toFixed(1)} ${unit}), marked by the steel stop.` : arm.mae > arm.persistence ? `Repeating the last report did better (${arm.persistence.toFixed(1)} ${unit}), marked by the steel stop.` : "Level with repeating the last report."}${arm.ranked ? "" : " Too few samples to rank."}`,
      },
    });
  }
  tiers.forEach((bucket, i) => {
    const row = arms.filter((a) => a.bucket === bucket), z = tierZ(i) - ((codes.length - 1) * LANE) / 2, rest = row.find((a) => a.persistence !== null)?.persistence;
    ctx.label({ text: row[0].bucketLabel.replace(/ ahead$/, ""), sub: "ahead", kind: "mute", at: () => here.set(LEFT - 1.6 - 34 * perPx(), TOP, z + 26 * perPx()) });
    if (rest !== undefined && rest !== null) {
      const words = i === 0, side = rest < worst * 0.75 ? 1 : -1;
      ctx.label({ text: words ? `Last report repeated: ${rest.toFixed(1)} ${unit}` : `${rest.toFixed(1)} ${unit}`, kind: "mute", minor: true, at: () => here.set(X(rest) + side * (words ? 92 : 30) * perPx(), TOP, (words ? tierZ(i) : z) + 20 * perPx()) });
    }
  });
  group.add(contact(spots, p, TOP + 0.004));
  if (!arms.length) ctx.label({ text: data ? "No verified forecasts yet" : "Scores could not be loaded", kind: "mute", at: new Vector3(0.6, TOP + 0.1, 0.4) });

  // ---- The gauge -------------------------------------------------------------------------------
  const longest = Math.max(1, ...arms.map((a) => a.mae)) * (arms.length ? scale : 2), LONG = longest + 1.9, gauge = new Group(), foot = new Parts(), slide = new Group(), beam = new Parts(), HIGH = 1.05;
  parts.add(metals.steel, block(0.34, 0.07, half * 2 - 0.4, 0.015), rail, TOP + 0.035, 0).add(metals.iron, block(0.1, 0.06, half * 2 - 0.4, 0.015), rail, TOP + 0.1, 0);
  foot.add(metals.iron, block(0.62, 0.2, 0.7, 0.05), 0, 0.17, 0).add(metals.shell, block(0.34, HIGH + 0.25, 0.34, 0.06), 0, (HIGH + 0.25) / 2 + 0.2, 0).add(metals.iron, block(0.46, 0.3, 0.46, 0.05), 0, HIGH, 0).add(metals.steel, rod(0.13, 0.06, 28), 0, HIGH, 0.23, [Math.PI / 2, 0, 0]).into(gauge);
  beam.add(metals.steel, block(LONG, 0.1, 0.1, 0.02), -LONG / 2 + 0.06, HIGH, 0).add(metals.iron, block(0.2, 0.2, 0.2, 0.03), 0, HIGH, 0).add(metals.iron, turned([[0, 0], [0.035, 0.04], [0.035, 0.34], [0, 0.34]], 16), 0, HIGH - 0.44, 0).into(slide);
  gauge.position.set(rail, TOP, -half + 0.6);
  gauge.add(slide);
  group.add(gauge);
  parts.into(group);
  const unveil = opening("scoreboard", 2.6);

  const PERIOD = 2.8, soft = (v: number) => { const c = Math.min(1, Math.max(0, v)); return c * c * (3 - 2 * c); };
  let clock = 0;
  return {
    group, radius: HALF, backdrop: "anemometer",
    // One line a tier: the model that came closest there, among those with enough readings to rank.
    index: [...best].map(([bucket, a]) => ({ id: `${bucket}-${a.code}`, text: `${a.label}, off by ${a.mae.toFixed(1)} ${unit}`, sub: `Closest ${a.bucketLabel.replace(/ ahead$/, "")} ahead`, kind: "fc" })),
    // Scrolling lifts the view to a plan, where lengths compare without perspective.
    pose: (s, narrow) => ({ bearing: (narrow ? 172 : 170) + s * 10, elev: (narrow ? 42 : 35) + s * 30, dist: (narrow ? 1.04 : closeIn(ctx, HALF, 5.1)) - s * 0.08, target: new Vector3(mid - 0.35, TOP + 0.1, 0.1) }),
    frame(_t, dt, hold) {
      const k = unveil(dt);
      if (k === 1) clock += dt * (1 - hold);
      // It comes in from the far end, then goes from bar to bar: up, along the rail, and down onto the end of the next.
      const step = clock / PERIOD, i = arms.length ? Math.floor(step) % arms.length : 0, part = step % 1;
      const a = arms[i], b = arms[(i + 1) % Math.max(1, arms.length)];
      const go = soft((part - 0.45) / 0.45), ax = a ? X(a.mae) : mid, bx = b ? X(b.mae) : mid, az = a ? laneZ(a) : -half + 0.6, bz = b ? laneZ(b) : az;
      const down = Math.max(1 - soft((part - 0.3) / 0.16), soft((part - 0.88) / 0.12)) * k;
      gauge.position.z = (az + (bz - az) * go) * k + (-half + 0.6) * (1 - k);
      slide.position.set(((ax + (bx - ax) * go) * k + (LEFT + 1) * (1 - k)) - rail - 0.06, (1 - (arms.length ? down : 0)) * 0.16 - 0.27, 0);
    },
  };
};
