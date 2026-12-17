import type { SetupContext } from '@allay/template-sdk';
import type { showcase } from '../../_lib/src/showcase';

// 六种独立展品共用有厚度的切面。坐标原点在展卡中心，左上亮、右下暗。
export function exhibit(ctx: SetupContext, s: ReturnType<typeof showcase>, index: number) {
  const { THREE } = ctx;
  const pos: number[] = [], rgb: number[] = [];
  const color = new THREE.Color();
  type Point = [number, number];
  let depth = 0;
  function facet(points: Point[], paint: number, brightness: number, z: number) {
    color.set(paint);
    for (let j = 1; j < points.length - 1; j++) {
      for (const i of [0, j, j + 1]) {
        const [x, y] = points[i]!;
        pos.push(x, -y, z);
        rgb.push(color.r * brightness, color.g * brightness, color.b * brightness);
      }
    }
  }
  function piece(points: Point[], paint: number, slope = 0.24) {
    const x = points.reduce((sum, p) => sum + p[0], 0) / points.length;
    const y = points.reduce((sum, p) => sum + p[1], 0) / points.length;
    const inner: Point[] = points.map(([u, v]) => [u + (x - u) * slope, v + (y - v) * slope]);
    depth += 0.8;
    for (const [j, a] of points.entries()) {
      const k = (j + 1) % points.length, b = points[k]!;
      const level = (b[0] - a[0] - b[1] + a[1]) / Math.max(1, Math.hypot(b[1] - a[1], b[0] - a[0]));
      facet([a, b, [b[0] + 3, b[1] + 4], [a[0] + 3, a[1] + 4]], paint, 0.23, depth - 0.35);
      facet([a, b, inner[k]!, inner[j]!], paint, level > 0 ? 1 + 1.2 * level : 0.46, depth);
    }
    facet(inner, paint, 0.91, depth + 0.01);
  }
  function bar(x: number, y: number, a: number, b: number, w: number, paint: number) {
    const r = w / (2 * Math.hypot(a - x, b - y));
    const u = (b - y) * r, v = (x - a) * r;
    piece([[x + u, y + v], [a + u, b + v], [a - u, b - v], [x - u, y - v]], paint, 0.29);
  }
  function gem(x: number, y: number, w: number, h: number, paint: number) {
    piece([[x, y - h], [x + w, y], [x, y + h], [x - w, y]], paint, 0.43);
  }
  if (index === 0) {
    bar(1, -78, -9, 65, 6, 0xff9060);
    piece([[-58, -39], [47, -74], [32, -20], [-19, 4], [-49, -10]], 0xe46332);
    for (let k = 0; k < 5; k++) bar(-2, -15, -52 + 21 * k, -40 - k * 7, 2, 0xffcc83);
    gem(-8, 66, 18, 19, 0xfa724a);
  } else if (index === 1) {
    bar(-16, 84, 10, -68, 12, 0xf6bb60);
    for (const t of [0.08, 0.86]) bar(-25 + t * 26, 81 - t * 152, -7 + t * 26, 85 - t * 152, 10, 0xfdd271);
    gem(11, -75, 15, 20, 0xffdc83);
  } else if (index === 2) {
    bar(12, -68, 36, 74, 7, 0x862033);
    for (const t of [0.22, 0.31, 0.68, 0.76, 0.84]) bar(6 + t * 24, -67 + t * 142, 18 + t * 24, -69 + t * 142, 4, 0xf26d6c);
    piece([[-59, -46], [-36, -71], [3, -86], [38, -79], [46, -64], [13, -65], [-29, -61], [-55, -41]], 0xbc2730);
    piece([[-6, -82], [17, -92], [41, -85], [47, -69], [28, -63], [21, -34], [6, -47]], 0xc22230);
    gem(14, -75, 12, 13, 0xff4f4b);
    bar(32, 67, 41, 85, 6, 0xb14c45);
  } else if (index === 3) {
    bar(24, -67, 19, 68, 2.4, 0xe8dbff);
    bar(2, -23, -1, 23, 11, 0x9878de);
    for (const sign of [-1, 1]) {
      const x = -sign * 3;
      bar(x, 21 * sign, x - 16, 46 * sign, 14, 0x9c86d9);
      bar(x - 16, 46 * sign, x + 13, 74 * sign, 16, 0xd9bdff);
      bar(x + 3, 63 * sign, x + 25, 81 * sign, 9, 0x7567c6);
      bar(x - 2, 72 * sign, x + 13, 86 * sign, 5, 0xfefaff);
      bar(x - 14, 30 * sign, x - 23, 14 * sign, 6, 0xb9a7ed);
      gem(x, 21 * sign, 11, 10, 0xe3d2ff);
      gem(x - 15, 45 * sign, 11, 12, 0xf8eaff);
    }
  } else if (index === 4) {
    bar(-3, -31, 11, 80, 5, 0x389447);
    piece([[-12, -93], [-5, -98], [1, -87], [1, -38], [-8, -36]], 0x8be866);
    bar(-25, -28, 15, -43, 6, 0x8dda5d);
    gem(-4, -37, 8, 9, 0x9bec69);
    gem(0, -7, 8, 11, 0x62ca49);
    gem(10, 72, 7, 10, 0x318d30);
  } else {
    bar(-3, -38, -4, 82, 13, 0x975e49);
    bar(-4, 36, -4, 53, 19, 0xe4a972);
    piece([[-48, -85], [39, -72], [40, -27], [-47, -36]], 0x639bce);
    piece([[-48, -85], [-23, -78], [-23, -32], [-48, -36]], 0x9cceff);
    gem(-24, -56, 9, 20, 0xf7c27f);
  }
  const geo = s.keep(new THREE.BufferGeometry());
  geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(pos), 3));
  geo.setAttribute('color', new THREE.BufferAttribute(new Float32Array(rgb), 3));
  return new THREE.Mesh(geo, s.keep(new THREE.MeshBasicMaterial({ vertexColors: true, side: THREE.DoubleSide })));
}
