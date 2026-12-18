// 将当前衬线字三角面投影到两倍密度的透明度图，光晕随文字、字号和宽度变化。
import type { SetupContext } from '@allay/template-sdk';
import { blurAlpha } from '../../_lib/src/soft-silhouette';

type Mesh = InstanceType<SetupContext['THREE']['Mesh']>;

export function titleGlow(ctx: SetupContext, line: Mesh, width: number, ink: string) {
  const { THREE } = ctx;
  const points = line.geometry.getAttribute('position');
  if (!points) return null;
  const w = 2 * (width + 10), h = 56, pad = 14;
  const alpha = new Uint8Array(w * h);
  for (let i = 0; i + 2 < points.count; i += 3) {
    const [x, u, s] = [0, 1, 2].map(j => points.getX(i + j) * 2 + w / 2) as [number, number, number];
    const [y, v, t] = [0, 1, 2].map(j => points.getY(i + j) * 2 + h / 2) as [number, number, number];
    const det = (u - x) * (t - y) - (s - x) * (v - y);
    if (!det) continue;
    const right = Math.min(w, Math.max(x, u, s)), top = Math.min(h, Math.max(y, v, t));
    for (let b = Math.max(0, Math.floor(Math.min(y, v, t))); b < top; b++) {
      for (let a = Math.max(0, Math.floor(Math.min(x, u, s))); a < right; a++) {
        const dx = a + .5 - x, dy = b + .5 - y;
        const j = (dx * (t - y) - dy * (s - x)) / det;
        const k = (dy * (u - x) - dx * (v - y)) / det;
        if (j >= 0 && k >= 0 && j + k <= 1) alpha[b * w + a] = 255;
      }
    }
  }
  const soft = blurAlpha(alpha, w, h, pad, 9);
  const core = blurAlpha(alpha, w, h, pad, 2.4);
  const pixels = new Uint8Array(soft.length * 4).fill(255);
  for (let i = 0; i < soft.length; i++) pixels[4 * i + 3] = Math.round(22 * soft[i]! + 32 * core[i]!);
  const W = w + 2 * pad, H = h + 2 * pad;
  const map = new THREE.DataTexture(pixels, W, H, THREE.RGBAFormat);
  map.magFilter = map.minFilter = THREE.LinearFilter;
  map.needsUpdate = true;
  const geometry = new THREE.PlaneGeometry(W / 2, H / 2);
  const material = new THREE.MeshBasicMaterial({ color: ink, map, transparent: true, depthWrite: false });
  const object = new THREE.Mesh(geometry, material);
  object.renderOrder = 129;
  object.position.copy(line.position);
  return { object, dispose() { geometry.dispose(); material.dispose(); map.dispose(); } };
}
