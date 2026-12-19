import { CircleGeometry, Group, Mesh, ShaderMaterial, ShadowMaterial } from "three";
import type { Palette } from "../kit";

/** The survey plate every indoor environment stands on: a ground that fades into the page, ruled every `step` units, that catches shadows. */
export function plate(p: Palette, radius: number, step: number, rings = true): Group {
  const g = new Group();
  const ground = new Mesh(new CircleGeometry(radius, 96), new ShaderMaterial({
    transparent: true,
    uniforms: { uFloor: { value: p.floor }, uLine: { value: p.contour }, uR: { value: radius }, uStep: { value: step }, uRings: { value: rings ? 1 : 0 } },
    vertexShader: "varying vec2 vP; void main() { vP = position.xy; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }",
    fragmentShader: `uniform vec3 uFloor, uLine; uniform float uR, uStep, uRings; varying vec2 vP;
      float rule(float v) { return 1.0 - smoothstep(0.0, fwidth(v) * 1.3, abs(fract(v - 0.5) - 0.5)); }
      void main() {
        float r = length(vP);
        float line = uRings > 0.5 ? rule(r / uStep) : max(rule(vP.x / uStep), rule(vP.y / uStep));
        gl_FragColor = vec4(mix(uFloor, uLine, line * 0.3), smoothstep(uR, uR * 0.45, r) * 0.95);
        #include <colorspace_fragment>
      }`,
  }));
  const shade = new Mesh(new CircleGeometry(radius, 64), new ShadowMaterial({ opacity: p.dark ? 0.5 : 0.2 }));
  shade.receiveShadow = true;
  shade.position.z = 0.012;
  shade.renderOrder = 1;
  g.add(ground, shade);
  g.rotation.x = -Math.PI / 2;
  return g;
}
