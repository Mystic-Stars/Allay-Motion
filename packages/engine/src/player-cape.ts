// 披风（docs/02-engine.md 2.12.3）：挂在玩家的身体上，10 × 16 × 1 像素，分成几段，可以弯。
// 贴图按披风的格式：64 × 32（或等比放大、旧的 22 × 17），外面在 (1, 1) 10 × 16，里面在 (12, 1)；
// 其他比例的图整张铺在外面和里面，所以随便一张图都能当披风。不给贴图时是一块纯色。
import type { CapePose, PlayerCape } from '@allay/template-sdk';
import * as THREE from 'three';
import { createEntityMaterial, setEntityLights } from './player-model';
import { makeDataTexture, textureInfo, type Warn } from './resources';

const ROWS = 12;
const [WIDTH, LENGTH, DEPTH] = [10, 16, 1];
export const CAPE_REST: Required<CapePose> = { top: [6, 0], bottom: [6, 0] };

/** 从上到下每一段的中线：[往角色左边, 往下, 往后]，和那里朝外的方向。角度从上到下均匀变过去 */
export function capeLine(pose: CapePose): { at: [number, number, number]; out: [number, number, number]; across: [number, number, number] }[] {
  const num = (v: number | undefined, or: number, lo: number, hi: number) => THREE.MathUtils.degToRad(Math.min(hi, Math.max(lo, Number.isFinite(v) ? v! : or)));
  const top = pose.top ?? CAPE_REST.top;
  const bottom = pose.bottom ?? top;
  const a = [num(top[0], 6, 0, 170), num(bottom[0], 6, 0, 170)] as const;
  const b = [num(top[1], 0, -80, 80), num(bottom[1], 0, -80, 80)] as const;
  const line: ReturnType<typeof capeLine> = [];
  const at: [number, number, number] = [0, 0, 0];
  for (let i = 0; i <= ROWS; i++) {
    const s = i / ROWS;
    const [back, side] = [a[0] + (a[1] - a[0]) * s, b[0] + (b[1] - b[0]) * s];
    // 往下的方向：先往后抬 back，再往旁边歪 side
    const down = [Math.sin(side) * Math.cos(back), Math.cos(side) * Math.cos(back), Math.sin(back)] as const;
    const out: [number, number, number] = [-Math.sin(side) * Math.sin(back), -Math.cos(side) * Math.sin(back), Math.cos(back)];
    line.push({ at: [...at], out, across: [Math.cos(side), -Math.sin(side), 0] });
    for (let k = 0; k < 3; k++) at[k]! += (down[k]! * LENGTH) / ROWS;
  }
  return line;
}

export async function attachCape(
  body: THREE.Object3D,
  cape: PlayerCape,
  chest: boolean,
  textures: { texture(id: string, warn: Warn, optional: boolean): Promise<THREE.Texture | null> },
  lights: readonly [readonly [number, number, number], readonly [number, number, number]],
  warn: Warn,
): Promise<(pose: CapePose | undefined) => void> {
  const found = cape.texture ? await textures.texture(cape.texture, warn, false) : null;
  const hex = Number.parseInt((/^#[0-9a-f]{6}$/i.test(cape.color ?? '') ? cape.color! : '#A12722').slice(1), 16);
  const texture = found ?? makeDataTexture(1, 1, new Uint8Array([(hex >> 16) & 255, (hex >> 8) & 255, hex & 255, 255]));
  const material = createEntityMaterial(texture);
  if (!found) material.addEventListener('dispose', () => texture.dispose());
  setEntityLights(material, lights[0], lights[1]);
  const info = found ? textureInfo(found) : null;
  const ratio = info ? info.width / info.height : 0;
  const sheet = ratio === 2 ? [64, 32] : ratio === 22 / 17 ? [22, 17] : null;
  // [左, 上, 右, 下]（0–1，左上角为原点）
  const area = (x0: number, y0: number, x1: number, y1: number, whole: readonly [number, number, number, number]) => (sheet ? ([x0 / sheet[0]!, y0 / sheet[1]!, x1 / sheet[0]!, y1 / sheet[1]!] as const) : whole);
  const outer = area(1, 1, 11, 17, [0, 0, 1, 1]);
  const inner = area(12, 1, 22, 17, [0, 0, 1, 1]);
  const [sideA, sideB] = [area(0, 1, 1, 17, [0, 0, 0.05, 1]), area(11, 1, 12, 17, [0.95, 0, 1, 1])];
  const [capTop, capBottom] = [area(1, 0, 11, 1, [0, 0, 1, 0.05]), area(11, 0, 21, 1, [0, 0.95, 1, 1])];
  const quads = ROWS * 4 + 2;
  const position = new THREE.Float32BufferAttribute(new Float32Array(quads * 12), 3);
  const normal = new THREE.Float32BufferAttribute(new Float32Array(quads * 12), 3);
  const uv: number[] = [];
  const index: number[] = [];
  const mix = (a: number, b: number, k: number) => a + (b - a) * k;
  const strip = (r: readonly [number, number, number, number], flip: boolean) => {
    for (let i = 0; i < ROWS; i++) {
      const [v0, v1] = [1 - mix(r[1], r[3], i / ROWS), 1 - mix(r[1], r[3], (i + 1) / ROWS)];
      const [u0, u1] = flip ? [r[2], r[0]] : [r[0], r[2]];
      uv.push(u0, v0, u1, v0, u1, v1, u0, v1);
    }
  };
  // 第一、二个顶点是角色左边 → 右边；从背后看，角色的左边就是画面的左边
  strip(outer, false);
  strip(inner, true);
  strip(sideA, false);
  strip(sideB, false);
  for (const r of [capTop, capBottom]) uv.push(r[0], 1 - r[1], r[2], 1 - r[1], r[2], 1 - r[3], r[0], 1 - r[3]);
  for (let i = 0; i < quads; i++) index.push(i * 4, i * 4 + 1, i * 4 + 2, i * 4, i * 4 + 2, i * 4 + 3);
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', position);
  g.setAttribute('normal', normal);
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(index);
  g.boundingSphere = new THREE.Sphere(new THREE.Vector3(), LENGTH + WIDTH);
  const mesh = new THREE.Mesh(g, material);
  mesh.name = 'cape';
  // 后背在 z = 2；穿着胸甲时再往后一点
  mesh.position.set(0, 0, chest ? 3.1 : 2.05);
  body.add(mesh);
  const pose = (p: CapePose | undefined) => {
    const line = capeLine(p ?? CAPE_REST);
    type Row = (typeof line)[number];
    const corner = (row: Row, side: 1 | -1, thick: 0 | 1) => [0, 1, 2].map((k) => row.at[k]! + row.across[k]! * side * (WIDTH / 2) + row.out[k]! * thick * DEPTH) as [number, number, number];
    let q = 0;
    const put = (points: [number, number, number][], normals: readonly (readonly number[])[]) => {
      points.forEach((c, k) => {
        position.setXYZ(q * 4 + k, ...c);
        normal.setXYZ(q * 4 + k, normals[k]![0]!, normals[k]![1]!, normals[k]![2]!);
      });
      q++;
    };
    const flat = (v: readonly number[]) => [v, v, v, v];
    const neg = (v: readonly number[]) => v.map((n) => -n);
    const rows = Array.from({ length: ROWS }, (_, i) => [line[i]!, line[i + 1]!] as const);
    for (const [a, b] of rows) put([corner(a, 1, 1), corner(a, -1, 1), corner(b, -1, 1), corner(b, 1, 1)], [a.out, a.out, b.out, b.out]);
    for (const [a, b] of rows) put([corner(a, 1, 0), corner(a, -1, 0), corner(b, -1, 0), corner(b, 1, 0)], [neg(a.out), neg(a.out), neg(b.out), neg(b.out)]);
    for (const [a, b] of rows) put([corner(a, 1, 0), corner(a, 1, 1), corner(b, 1, 1), corner(b, 1, 0)], flat(a.across));
    for (const [a, b] of rows) put([corner(a, -1, 1), corner(a, -1, 0), corner(b, -1, 0), corner(b, -1, 1)], flat(neg(a.across)));
    const [first, last] = [line[0]!, line[ROWS]!];
    put([corner(first, 1, 0), corner(first, -1, 0), corner(first, -1, 1), corner(first, 1, 1)], flat([0, -1, 0]));
    put([corner(last, 1, 1), corner(last, -1, 1), corner(last, -1, 0), corner(last, 1, 0)], flat([0, 1, 0]));
    position.needsUpdate = true;
    normal.needsUpdate = true;
  };
  pose(undefined);
  return pose;
}
