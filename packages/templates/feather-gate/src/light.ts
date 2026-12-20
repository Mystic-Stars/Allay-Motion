import type { SetupContext } from '@allay/template-sdk';
import { num, rgbOf } from '../../_lib/src/gui-kit';
import type { Pose } from './layout';

// 每束光的长轴都由当前字角或羽轴指向画幅外。亮心跟着物体，光束朝远端渐宽。
const vertexShader = `
  attribute vec3 beam;
  varying vec3 samplePoint;
  varying float screenY;
  void main() {
    samplePoint = beam;
    screenY = 180.-position.y;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.);
  }`;

const fragmentShader = `
  uniform vec3 gold;
  uniform float strength;
  varying vec3 samplePoint;
  varying float screenY;
  void main() {
    float x = samplePoint.x;
    float y = samplePoint.y / (1. + .4 * x);
    float fog = exp(-4.7 * (x*x + y*y));
    float ray = exp(-2.8 * x*x - 12. * y*y) * (.86 + .14*cos(35.*y));
    float edge = 1. - smoothstep(.78,1.,max(abs(x),abs(samplePoint.y)));
    float opacity = strength * abs(samplePoint.z) * edge * (fog + step(0., samplePoint.z) * .95 * ray);
    opacity *= smoothstep(-12.,26.,screenY)*(1. - smoothstep(292.,360.,screenY));
    vec3 warm = mix(vec3(.98,.32,.005),gold,.16);
    gl_FragColor = vec4(warm,clamp(opacity,0.,1.));
  }`;

export function buildLight(ctx: SetupContext, count: number) {
  const { THREE, params } = ctx;
  // 每个字和每侧羽翼各有一宽一窄两团漫射和两束斜光，全部共用一次绘制。
  const capacity = (count + 2) * 4;
  const geometry = new THREE.BufferGeometry();
  const positions = new THREE.BufferAttribute(new Float32Array(12 * capacity), 3);
  const beams = new THREE.BufferAttribute(new Float32Array(12 * capacity), 3);
  const indices: number[] = [];
  for (let i = 0; i < capacity; i++) {
    const v = 4 * i;
    indices.push(v, v + 1, v + 2, v, v + 2, v + 3);
  }
  geometry.setAttribute('position', positions);
  geometry.setAttribute('beam', beams);
  geometry.setIndex(indices);
  const strength = Math.max(0, Math.min(1.5, num(params.glow, 1)));
  const material = new THREE.ShaderMaterial({
    vertexShader, fragmentShader, transparent: true, depthWrite: false,
    uniforms: { gold: { value: new THREE.Color(rgbOf(params.faceColor, '#E4CF68')) }, strength: { value: strength } },
  });
  const mesh = new THREE.Mesh(geometry, material);
  mesh.renderOrder = -20;
  mesh.frustumCulled = false;
  mesh.visible = strength > 0;

  function beam(index: number, x: number, y: number, dx: number, dy: number, length: number, width: number, opacity: number) {
    const norm = Math.max(0.001, Math.hypot(dx, dy));
    const ux = dx / norm;
    const uy = dy / norm;
    for (let i = 0; i < 4; i++) {
      const along = i < 2 ? -1 : 1;
      const across = i === 0 || i === 3 ? -1 : 1;
      const u = along * length;
      const v = across * width;
      const vertex = index * 4 + i;
      positions.setXYZ(vertex, x + ux * u - uy * v - 320, 180 - y - uy * u - ux * v, -32);
      beams.setXYZ(vertex, along, across, opacity);
    }
  }

  function shafts(index: number, pose: Pose, wing: boolean, focus: number) {
    const { x, y, ax, ay, bx, by, opacity } = pose;
    const size = wing ? 1 : Math.min(1, Math.abs(ax) / 14, Math.abs(by) / 30);
    const brightness = opacity * size * (wing ? 1.13 : .79);
    const slide = Math.max(0, Math.min(1, (Math.abs(x - 320) - 200) / 76));
    const spread = .29 + .71 * focus;
    beam(index, x, y, ax, ay, wing ? 110 : 57, wing ? 52 : 85, -(.055 + .06 * focus) * brightness);
    // 字左肩和翼根下方的柔光较集中，随字身倾斜，保留笔画之间的深色空隙。
    const offset = wing ? .46 : -.43;
    beam(index + 3, x + offset * ax, y + offset * ay + (wing ? 6 : 0),
      ax, ay, wing ? 74 : 38, wing ? 36 : 104, -(.038 + .092 * focus) * brightness);
    for (const side of [-1, 1]) {
      const tipX = x + (wing ? -.72 * ax : side * bx - .21 * ax);
      const tipY = y + (wing ? -.72 * ay + side * 5 : side * by - .21 * ay);
      const dx = tipX - 320;
      const dy = tipY - 159;
      const length = wing ? 89 : 52 + Math.abs(dx) * .22;
      const intensity = wing ? .075 * (1 - .85 * slide) : .098;
      beam(index + (side === 1 ? 1 : 2), tipX + .082 * dx, tipY + .082 * dy, dx, dy,
        length, wing ? 15 : 29, brightness * intensity * spread);
    }
  }

  return {
    mesh,
    update(frame: number, poses: Pose[], left: Pose, right: Pose) {
      if (!mesh.visible) return;
      const focus = Math.max(0, Math.min(1, (frame - 28) / 91, (269 - frame) / 63));
      poses.forEach((pose, i) => shafts(i * 4, pose, false, focus));
      shafts(count * 4, left, true, focus);
      shafts(count * 4 + 4, right, true, focus);
      positions.needsUpdate = true;
      beams.needsUpdate = true;
    },
    dispose() {
      geometry.dispose();
      material.dispose();
    },
  };
}
