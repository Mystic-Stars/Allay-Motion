// 双轨线带一次绘制。中心顶点在图面坐标系，法线和宽度在屏幕坐标系，镜头推近时轨距仍可读。
import type { SetupContext } from '@allay/template-sdk';
import { linearColor, shaderQuad } from '../../_lib/src/shader-kit';
import { project, type MapLayout, type MapView, type TravelFrame } from './layout';
import type { Point } from './route';

const VERTEX = /* glsl */ `
attribute vec2 wing;
uniform vec2 uCenter;
uniform float uZoom, uWidth;
varying vec2 vRoad;
void main() {
  vec2 at = (position.xy - uCenter) * vec2(uZoom, -uZoom) + wing * uWidth;
  vRoad = uv;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(at, 0.0, 1.0);
}
`;

const INK = /* glsl */ `
uniform vec3 uColor;
uniform float uProgress, uAlpha, uLength;
varying vec2 vRoad;
void main() {
  float d = abs(vRoad.y);
  float aa = max(0.012, fwidth(d) * 0.67);
  float bed = 1.0 - smoothstep(0.72, 1.0, d);
  float rail = 1.0 - smoothstep(0.067, 0.067 + aa, abs(d - 0.41));
  float plank = 1.0 - smoothstep(1.7, 2.4 + fwidth(vRoad.x), abs(mod(vRoad.x + 6.0, 12.0) - 6.0));
  float tie = plank * (1.0 - smoothstep(0.69, 0.77 + aa, d));
  float lead = uProgress * uLength - vRoad.x;
  float lit = smoothstep(-1.0, 1.0, lead);
  vec3 ink = mix(vec3(0.042, 0.021, 0.012), vec3(0.18, 0.072, 0.027), tie);
  ink = mix(ink, mix(vec3(0.73, 0.61, 0.42), uColor, lit), rail);
  float center = 1.0 - smoothstep(0.09, 0.18 + aa, d);
  ink = mix(ink, uColor, lit * (0.22 * bed + 0.78 * center));
  ink = mix(ink, vec3(1.0, 0.9, 0.63), 0.75 * exp(-abs(lead) * 0.096) * bed);
  gl_FragColor = vec4(ink, max(max(tie, rail), bed * 0.78) * uAlpha);
}
`;

const LEADER = /* glsl */ `
varying vec2 vUv;
uniform vec3 uColor;
uniform float uAlpha;
void main() {
  vec2 p = abs(vUv - 0.5) * 2.0;
  float r = length(p);
  float glow = exp(-r * r * 5.7);
  float star = 1.0 - smoothstep(0.11, 0.15, p.x + p.y);
  float rays = max(0.0, 1.0 - min(p.x, p.y) * 25.0 - r * 1.54);
  gl_FragColor = vec4(mix(uColor, vec3(1.0), min(1.0, star + rays)), min(1.0, star + rays + glow) * uAlpha);
}
`;

function normal(a: Point, b: Point) {
  const length = Math.max(1e-6, Math.hypot(b.x - a.x, b.y - a.y));
  return { x: (b.y - a.y) / length, y: (b.x - a.x) / length };
}

/** 转角使用两段法线的交线，并截短锐角的尖端；直接折返时保留出站方向。 */
export function joinAt(nodes: readonly Point[], i: number) {
  const point = nodes[i]!;
  const prev = nodes[i - 1];
  const next = nodes[i + 1];
  if (!prev) return normal(point, next ?? point);
  if (!next) return normal(prev, point);
  const a = normal(prev, point);
  const b = normal(point, next);
  const denom = 1 + a.x * b.x + a.y * b.y;
  return denom < 0.42 ? b : { x: (a.x + b.x) / denom, y: (a.y + b.y) / denom };
}

export function railway(ctx: SetupContext, layout: MapLayout) {
  const { THREE } = ctx;
  const { nodes, distances, length } = layout.trip;
  const coords: number[] = [];
  const wings: number[] = [];
  const uv: number[] = [];
  const indices: number[] = [];
  nodes.forEach((p, i) => {
    const n = joinAt(nodes, i);
    for (const sign of [-1, 1]) {
      coords.push(p.x, p.y, 0);
      wings.push(sign * n.x, sign * n.y);
      uv.push(distances[i]!, sign);
    }
    if (i > 0) {
      const j = i * 2;
      indices.push(j - 2, j, j + 1, j - 2, j + 1, j - 1);
    }
  });
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.BufferAttribute(new Float32Array(coords), 3));
  geometry.setAttribute('wing', new THREE.BufferAttribute(new Float32Array(wings), 2));
  geometry.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(uv), 2));
  geometry.setIndex(indices);
  const color = linearColor(ctx, ctx.params.routeColor, '#FFCA52');
  const uniforms = {
    uColor: { value: color }, uProgress: { value: 0 }, uLength: { value: length }, uAlpha: { value: 0 },
    uCenter: { value: new THREE.Vector2() }, uZoom: { value: 1 }, uWidth: { value: 10 * layout.scale },
  };
  const material = new THREE.ShaderMaterial({
    uniforms, vertexShader: VERTEX, fragmentShader: INK, transparent: true, depthWrite: false, side: THREE.DoubleSide,
  });
  const mesh = new THREE.Mesh(geometry, material);
  mesh.frustumCulled = false;
  mesh.position.z = -500;
  mesh.renderOrder = -70;
  const root = new THREE.Object3D();
  const alpha = { value: 0 };
  const leader = shaderQuad(ctx, {
    fragment: LEADER, width: 105 * layout.scale, height: 105 * layout.scale, renderOrder: 18,
    uniforms: { uColor: uniforms.uColor, uAlpha: alpha },
  });
  root.add(mesh, leader.mesh);
  return {
    root,
    update(view: MapView, frame: TravelFrame) {
      root.visible = length > 0 && frame.show > 0;
      uniforms.uCenter.value.set(view.x, view.y);
      uniforms.uZoom.value = view.zoom;
      uniforms.uProgress.value = frame.distance;
      uniforms.uAlpha.value = frame.show;
      const at = project(view, view.point);
      leader.mesh.position.set(at.x, at.y, 145);
      alpha.value = frame.show * (1 - frame.land);
    },
    dispose() {
      geometry.dispose();
      material.dispose();
      leader.dispose();
    },
  };
}
