// 场景积木的纹理和几何。灰度纹理由图层单独着色；多色的窗格、木箱和标志各有独立调色板。
// 只用自有命名空间和显式定义的几何，不依赖默认模型、游戏文件或网络。
import { bitmap, random, rgb, shade, type Bitmap } from './blocks';

const faces = ['up', 'down', 'north', 'south', 'east', 'west'];
type XYZ = [number, number, number];
function cube(from: XYZ = [0, 0, 0], to: XYZ = [16, 16, 16], top = 'paint') {
  return { from, to, faces: Object.fromEntries(faces.map((side) =>
    [side, { texture: '#' + (side === 'up' ? top : 'paint'), uv: [0, 0, 16, 16] }])) };
}

// 纹理单元为 24×24。颗粒和边线跟着积木重复，镜头拉近也能辨认。
const patterns = {
  rock: (x, y, n) => shade(0xe7e7e7, 1 + 0.13 * n + 0.07 * Math.cos(Math.floor(y / 3) * 13 + Math.floor(x / 4) * 15)),
  plank: (x, y, n) => {
    const v = y % 6, u = (x + Math.floor(y / 6) * 8) % 24;
    return shade(0xececec, (v === 0 || u === 0 ? 0.61 : v === 1 ? 1.1 : 0.91) + n * 0.09 + Math.cos(y * 4 + Math.floor(x / 6)) * 0.06);
  },
  bark: (x, y, n) => shade(0xdadada, 0.97 + n * 0.07 + 0.2 * Math.cos(4 * x + Math.floor(y / 13) * 2)),
  brick: (x, y, n) => {
    const v = y % 8, u = (x + Math.floor(y / 8) * 6) % 12;
    return shade(0xe0e0e0, (v === 0 || !u ? 0.49 : v === 1 || u === 1 ? 1.16 : v === 7 ? 0.78 : 0.96) + n * 0.09);
  },
  tile: (x, y, n) => shade(0xf8f8f8, (x === 0 || y === 0 ? 1 : x === 23 || y === 23 ? 0.68 : 0.9 + Math.floor((x + y) / 15) * 0.03) + n * 0.02),
  ore: (x, y, n) => {
    const d = Math.abs(x - 11) + Math.abs(y - 11);
    return shade(0xffffff, (d < 8 ? x + y < 20 ? 1 : 0.72 : d < 10 ? 0.3 : 0.5) + n * 0.09);
  },
  crown: (x, y, n) => shade(0xeeeeee, 0.82 + 0.23 * Math.sin(43 * Math.floor(y / 2) + Math.floor(x / 3) * 12) + n * 0.12),
  turf: (x, y, n) => shade(y < 6 + Math.floor(1.4 * Math.cos(0.7 * x)) ? 0x8ac54b : 0x945b37, 0.94 + n * 0.18),
  grass: (x, y, n) => shade(0x80ba3f, 1 + n * 0.14 + Math.sin(x * 53 + y) * 0.05),
  window: (x, y) => x % 12 < 2 || y % 12 < 2 ? 0x823625 : x + y < 22 ? 0xfff0aa : 0xffb54e,
  power: (x, y, n) => {
    const d = Math.max(Math.abs(x - 11.5), Math.abs(y - 11.5));
    return shade(d === 11.5 || d === 7.5 ? 0x424254 : d < 4 ? 0xffba36 : d < 7 ? 0x374058 : 0xadb1bc, 1 + 0.07 * n);
  },
  danger: (x, y, n) => {
    if (y <= 3 || y >= 20) return (x + y) % 8 < 4 ? 0x311b28 : 0xffc023;
    if (Math.abs(x - 11.5) < 2 && ((y > 5 && y < 14) || (y >= 16 && y < 19))) return 0xfff3ca;
    return shade(x < 2 || x > 21 ? 0x992730 : 0xf24427, 1 + 0.07 * n);
  },
  flame: (x, y, n) => shade(0xffffff, 0.79 + 0.15 * Math.sin(x * 0.74 + 0.44 * y) + 0.32 * Math.cos(y * 0.89 + Math.floor(x / 3)) + 0.08 * n),
  chest: (x, y, n) => {
    const edge = Math.min(x, y, 23 - x, 23 - y);
    if (edge < 2) return edge === 1 ? 0x80481a : 0x34232c;
    if (x === 2 || y === 2) return 0xffd470;
    if (Math.abs(x - 11.5) < 2 && y < 8) return 0xffb631;
    return shade(y % 5 ? 0xb36424 : 0x783e1d, 1 + 0.12 * n);
  },
  books: (x, y) => {
    if (y % 12 < 2 || x % 4 === 0) return 0x522e26;
    if (y % 12 === 4 || y % 12 === 10) return 0xffda7d;
    return [0xade065, 0xc24b3c, 0x45adc2, 0x9274cf, 0xe89928][(Math.floor(x / 4) + Math.floor(y / 12) * 3) % 5]!;
  },
  glass: (x, y) => Math.max(Math.abs(x - 11.5), Math.abs(y - 11.5)) > 10 || (x + y) % 20 === 3 ? 0xaff9ff : 0,
} satisfies Record<string, (x: number, y: number, n: number) => number>;

type Finish = keyof typeof patterns;
export function tiles() {
  const images = new Map<string, () => Bitmap>();
  const metadata = new Map<string, string>();
  const variants: Record<string, { model: string }> = {};
  const json = (path: string, value: object) => metadata.set(path + '.json', JSON.stringify(value) + '\n');
  for (const [index, id] of (Object.keys(patterns) as Finish[]).entries()) {
    images.set('block/' + id, () => {
      const out = bitmap(24, 24);
      const rng = random(1171 + 17 * index);
      for (let y = 0; y < 24; y++) for (let x = 0; x < 24; x++) {
        const color = patterns[id](x, y, rng() * 2 - 1);
        out.data.set([...rgb(color), color ? 255 : 0], (y * 24 + x) * 4);
      }
      return out;
    });
    const texture = 'cover:block/' + id;
    variants['finish=' + id] = { model: texture };
    const lawn = id === 'turf';
    json('models/block/' + id, {
      textures: { paint: texture, particle: texture, ...(lawn && { green: 'cover:block/grass' }) },
      elements: [cube(undefined, undefined, lawn ? 'green' : 'paint')],
    });
  }
  // 空箱和栏杆也走标准模型烘焙路径，用户仍能换材质、尺寸和朝向。
  for (const [id, texture, elements] of [
    ['open', 'chest', [cube([0, 0, 0], [16, 2, 16]), cube([0, 2, 0], [2, 10, 16]), cube([14, 2, 0], [16, 10, 16]),
      cube([2, 2, 14], [14, 10, 16]), cube([2, 2, 0], [14, 10, 2]), cube([0, 10, -1], [16, 24, 1])]],
    ['rail', 'plank', [cube([6, 0, 6], [10, 16, 10]), cube([0, 3, 7], [16, 5, 9]), cube([0, 11, 7], [16, 13, 9])]],
    ['rod', 'bark', [cube([6, 0, 6], [10, 16, 10])]],
    ['gem', 'ore', [cube([2, 3, 3], [14, 13, 13]), cube([0, 5, 5], [16, 11, 11]), cube([5, 0, 5], [11, 16, 11])]],
  ] as const) {
    variants['finish=' + id] = { model: 'cover:block/' + id };
    json('models/block/' + id, { textures: { paint: 'cover:block/' + texture, particle: '#paint' }, elements });
  }
  json('blockstates/stage', { variants });
  json('lang/zh_cn', { 'block.cover.stage': '布景积木' });
  json('lang/en_us', { 'block.cover.stage': 'Scenery block' });
  return { images, metadata };
}
