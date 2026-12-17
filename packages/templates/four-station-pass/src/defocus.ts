import type { SetupContext } from '@allay/template-sdk';
import { armorFaces, type ArmorSlot } from '../../_lib/src/controls/armor';

// 退场时已几乎全黑。把穿戴模型的可见像素投影成剪影，分两遍卷积，保留盔甲镂空。
const SIDE = 160;
export function soften(src: Float32Array, side: number, sigma: number) {
  const radius = Math.ceil(sigma * 3);
  const kernel = Array.from({ length: radius * 2 + 1 }, (_, i) => Math.exp(-.5 * ((i - radius) / sigma) ** 2));
  const sum = kernel.reduce((a, b) => a + b, 0);
  // 每遍转置一次，下一遍仍按连续的行读。
  function pass(input: Float32Array) {
    const out = new Float32Array(side * side);
    for (let y = 0; y < side; y++) for (let x = 0; x < side; x++) {
      let a = 0;
      for (let k = Math.max(-x, -radius); k <= Math.min(radius, side - x - 1); k++) {
        a += kernel[k + radius]! * input[y * side + x + k]!;
      }
      out[x * side + y] = a / sum;
    }
    return out;
  }
  return pass(pass(src));
}

export function silhouette(ctx: SetupContext, slot: ArmorSlot, image: unknown, unit: number, yaw: number, roll: number, pitch: number, sigma: number) {
  if (!image || typeof image !== 'object' || !('data' in image && 'width' in image && 'height' in image)) return null;
  const { data, width, height } = image;
  if (!(data instanceof Uint8Array) || typeof width !== 'number' || typeof height !== 'number') return null;
  const { THREE } = ctx;
  const projection = new THREE.Group();
  projection.rotation.set(pitch, yaw, roll, 'ZXY');
  projection.scale.setScalar(unit);
  projection.updateMatrixWorld(true);
  const alpha = new Float32Array(SIDE * SIDE);
  const lift = slot === 'feet' ? 4 : slot === 'legs' ? 2 : 0;
  for (const { corners, uv } of armorFaces(slot)) {
    const pts = corners.map(([x, y, z]) => projection.localToWorld(new THREE.Vector3(x, y + lift, z)));
    const origin = pts[0]!, right = pts[1]!, bottom = pts[3]!;
    const ax = right.x - origin.x, ay = right.y - origin.y;
    const bx = bottom.x - origin.x, by = bottom.y - origin.y;
    const det = ax * by - bx * ay;
    if (Math.abs(det) < 1e-6) continue;
    const xs = pts.map(p => p.x + SIDE / 2), ys = pts.map(p => p.y + SIDE / 2);
    const x1 = Math.min(SIDE, Math.ceil(Math.max(...xs))), y1 = Math.min(SIDE, Math.ceil(Math.max(...ys)));
    for (let y = Math.max(0, Math.floor(Math.min(...ys))); y < y1; y++) {
      for (let x = Math.max(0, Math.floor(Math.min(...xs))); x < x1; x++) {
        const dx = x + .5 - SIDE / 2 - origin.x, dy = y + .5 - SIDE / 2 - origin.y;
        const u = (dx * by - dy * bx) / det, v = (ax * dy - ay * dx) / det;
        if (u < 0 || u >= 1 || v < 0 || v >= 1) continue;
        const col = Math.floor((uv[0][0] + (uv[1][0] - uv[0][0]) * u) * width / 64);
        const row = height - 1 - Math.floor((uv[0][1] + (uv[3][1] - uv[0][1]) * v) * height / 32);
        if ((data[4 * (row * width + col) + 3] ?? 0) >= 26) alpha[y * SIDE + x] = 1;
      }
    }
  }
  const pixels = new Uint8Array(SIDE * SIDE * 4);
  soften(alpha, SIDE, sigma).forEach((value, i) => pixels.set([255, 255, 255, Math.round(255 * value)], i * 4));
  const map = new THREE.DataTexture(pixels, SIDE, SIDE, THREE.RGBAFormat);
  map.magFilter = map.minFilter = THREE.LinearFilter;
  map.needsUpdate = true;
  const geometry = new THREE.PlaneGeometry(SIDE, SIDE);
  const material = new THREE.MeshBasicMaterial({ map, color: '#30242A', transparent: true, depthWrite: false, depthTest: false });
  const mesh = new THREE.Mesh(geometry, material);
  mesh.renderOrder = 5;
  ctx.scene.add(mesh);
  return { mesh, material, dispose() { geometry.dispose(); material.dispose(); map.dispose(); } };
}
