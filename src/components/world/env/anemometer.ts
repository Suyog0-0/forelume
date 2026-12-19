/**
 * Scoreboard: an anemometer. The mast is what the airport measured; each arm is one model at one
 * lead time, and its length is that model's average error, so short arms are good forecasts.
 * Literal: arm length, the persistence collar, one bead per matched sample. The turning is not data:
 * every tier turns at the same rate whatever its score.
 */
import { CylinderGeometry, Group, Mesh, SphereGeometry, TorusGeometry, Vector3 } from "three";
import type { ScoreData } from "../worldData";
import { circle, polyline, solid } from "../kit";
import { plate } from "./plate";
import type { EnvFactory } from "../stage";
import { niceTicks } from "../../../chartScale";

const REACH = 7.6;
const MAX_BEADS = 24;

export const anemometer = (data: ScoreData | null): EnvFactory => (ctx) => {
  const p = ctx.palette;
  const group = new Group();
  group.add(plate(p, 11, 50));
  const arms = data?.arms ?? [];
  const tiers = [...new Set(arms.map((a) => a.bucket))];
  const best = new Map(tiers.flatMap((bucket) => {
    const close = arms.filter((a) => a.bucket === bucket && a.ranked).sort((a, b) => a.mae - b.mae)[0];
    return close ? [[bucket, close] as const] : [];
  }));
  const codes = [...new Set(arms.map((a) => a.code))];
  const worst = Math.max(0.5, ...arms.map((a) => Math.max(a.mae, a.persistence ?? 0)));
  const scale = REACH / worst;
  const top = 1.5 + Math.max(1, tiers.length) * 2.05;

  const mast = new Mesh(new CylinderGeometry(0.1, 0.15, top, 32), solid(p.obs, { rough: 0.4 }));
  mast.position.y = top / 2;
  const foot = new Mesh(new CylinderGeometry(0.55, 0.75, 0.26, 48), solid(p.metal, { metal: 0.5, rough: 0.4 }));
  foot.position.y = 0.13;
  const cap = new Mesh(new SphereGeometry(0.2, 32, 20), solid(p.obs, { rough: 0.35 }));
  cap.position.y = top + 0.06;
  for (const m of [mast, foot, cap]) { m.castShadow = true; m.receiveShadow = true; group.add(m); }
  ctx.label({
    text: "What the airport measured", kind: "obs", at: new Vector3(0, top + 0.25, 0),
    inspect: { id: "truth", title: "The mast is the measurement", body: arms.length ? "Distance from it is average error. A model that was never wrong would have no arm at all." : "Arms appear once a forecast has been matched with a later airport report.", zoom: 0.8, elev: 12 },
  });

  // Error scale on the ground, shared by every tier.
  if (arms.length) for (const v of niceTicks(0, worst, 5)) {
    if (v <= 0 || v > worst * 1.02) continue;
    group.add(polyline(circle(v * scale, 0.03, 128), p.ink, { width: 1.2, opacity: 0.4 }));
    ctx.label({ text: `${v} ${data!.unit}`, kind: "mute", minor: true, at: () => { const a = ((ctx.bearing() + 205) * Math.PI) / 180; return new Vector3(-Math.sin(a) * v * scale, 0.02, Math.cos(a) * v * scale); } });
  }

  const rotors = tiers.map((bucket, ti) => {
    const rotor = new Group();
    const y = top - 1.15 - ti * 2.05;
    rotor.position.y = y;
    rotor.rotation.y = ti * 0.62;
    const hub = new Mesh(new CylinderGeometry(0.3, 0.3, 0.34, 40), solid(p.metal, { metal: 0.6, rough: 0.35 }));
    hub.castShadow = true;
    rotor.add(hub);
    ctx.label({ text: arms.find((a) => a.bucket === bucket)!.bucketLabel, sub: "ahead", kind: "mute", at: () => { const a = ((ctx.bearing() + 90) * Math.PI) / 180; return new Vector3(Math.sin(a) * 6.4, y, -Math.cos(a) * 6.4); } });
    const inTier = arms.filter((a) => a.bucket === bucket);
    for (const arm of inTier) {
      const holder = new Group();
      holder.rotation.y = (codes.indexOf(arm.code) / codes.length) * Math.PI * 2;
      const len = arm.mae * scale;
      const strong = arm.ranked;
      const rod = new Mesh(new CylinderGeometry(strong ? 0.07 : 0.035, strong ? 0.07 : 0.035, len, 16), solid(p.fc, { opacity: strong ? 1 : 0.75 }));
      rod.rotation.z = -Math.PI / 2;
      rod.position.x = len / 2;
      // The cup opens to the side it turns toward; its centre marks the score.
      const cup = new Mesh(new SphereGeometry(0.28, 40, 20, 0, Math.PI * 2, 0, Math.PI / 2), solid(p.fc, { rough: 0.4 }));
      cup.material.side = 2;
      cup.rotation.x = Math.PI / 2;
      cup.position.x = len;
      for (const m of [rod, cup]) { m.castShadow = true; holder.add(m); }
      const shown = Math.min(MAX_BEADS, arm.n);
      for (let i = 0; i < shown; i += 1) {
        const bead = new Mesh(new SphereGeometry(0.06, 16, 12), solid(p.ink));
        bead.position.set(Math.max(0.45, len * 0.2) + (i * Math.max(0.1, len - 0.9)) / Math.max(shown, 5), strong ? 0.13 : 0.1, 0);
        holder.add(bead);
      }
      if (arm.persistence !== null) {
        const px = arm.persistence * scale;
        const collar = new Mesh(new TorusGeometry(0.2, 0.035, 12, 36), solid(p.metal, { metal: 0.4 }));
        collar.rotation.y = Math.PI / 2;
        collar.position.x = px;
        collar.castShadow = true;
        holder.add(collar);
        if (px > len) holder.add(polyline([new Vector3(len + 0.34, 0, 0), new Vector3(px, 0, 0)], p.metal, { width: 1.2, dash: [0.14, 0.12] }));
      }
      rotor.add(holder);
      const end = new Vector3();
      const unit = data!.unit;
      ctx.label({
        // Only the closest of each tier wears a plate; the rest are plain text, or five tiers of plates hide the instrument.
        text: `${arm.label} ${arm.mae.toFixed(1)} ${unit}`, kind: best.get(bucket) === arm ? "fc" : "mute", at: () => cup.getWorldPosition(end).setY(y + 0.38),
        inspect: {
          id: `${arm.bucket}-${arm.code}`, title: `${arm.label}, ${arm.bucketLabel}`, zoom: 0.72, elev: 30,
          body: `Average error ${arm.mae.toFixed(1)} ${unit} over ${arm.n} matched ${arm.n === 1 ? "reading" : "readings"}. ${arm.persistence === null ? "No persistence baseline for this row." : arm.mae < arm.persistence ? `Better than repeating the last report (${arm.persistence.toFixed(1)} ${unit}), marked by the grey collar.` : arm.mae > arm.persistence ? `Repeating the last report did better (${arm.persistence.toFixed(1)} ${unit}), marked by the grey collar.` : "Level with repeating the last report."}${strong ? "" : " Too few samples to rank."}`,
        },
      });
    }
    group.add(rotor);
    return rotor;
  });
  if (!arms.length) ctx.label({ text: data ? "No verified forecasts yet" : "Scores could not be loaded", kind: "mute", at: new Vector3(0, 1.2, 0) });

  // With nothing scored, a slow ring climbs the bare mast: the instrument is waiting, not broken.
  const ring = polyline(circle(0.5, 0, 48), p.obs, { width: 2 });
  ring.visible = !arms.length;
  group.add(ring);
  let angle = 0;
  const start = rotors.map((r) => r.rotation.y);
  return {
    group, radius: 6.7, backdrop: "anemometer",
    // One line a tier: the model that came closest there, among those with enough readings to rank.
    index: [...best].map(([bucket, a]) => ({ id: `${bucket}-${a.code}`, text: `${a.label}, off by ${a.mae.toFixed(1)} ${data!.unit}`, sub: `Closest ${a.bucketLabel.replace(/ ahead$/, "")} ahead`, kind: "fc" })),
    // Scrolling lifts the view to a plan, where arm lengths compare without perspective.
    pose: (s) => ({ bearing: 180 + s * 14, elev: 24 + s * 50, dist: 1.1 - s * 0.16, target: new Vector3(0, top * 0.46 - s * 1.2, 0) }),
    frame(t, dt, hold) {
      angle += dt * 0.16 * (1 - hold);
      rotors.forEach((r, i) => { r.rotation.y = start[i] + angle; });
      ring.position.y = 0.4 + ((t * 0.12) % 1) * (top - 0.5);
      ring.material.opacity = Math.sin(((t * 0.12) % 1) * Math.PI);
    },
  };
};
