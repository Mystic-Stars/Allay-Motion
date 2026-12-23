// 画皮肤的像素操作（docs/model-editor.md 1）：64 × 64、直通 alpha 的 RGBA8，第一行是顶部。都是纯函数或就地改传进来的那份。
export const SKIN_SIZE = 64;
export const SKIN_BYTES = SKIN_SIZE * SKIN_SIZE * 4;

export type SkinTool = 'brush' | 'eraser' | 'fill' | 'pick';
export type Rgba = readonly [number, number, number, number];
export type Pixel = readonly [number, number];

/** 皮肤图里每个部件占的一块：[x, y, 宽, 高, 是不是外层]。画笔和填充不越过块的边，免得串到别的部件上 */
const BLOCKS: readonly (readonly [number, number, number, number, boolean])[] = [
  [0, 0, 32, 16, false],
  [32, 0, 32, 16, true],
  [0, 16, 16, 16, false],
  [16, 16, 24, 16, false],
  [40, 16, 16, 16, false],
  [0, 32, 16, 16, true],
  [16, 32, 24, 16, true],
  [40, 32, 16, 16, true],
  [0, 48, 16, 16, true],
  [16, 48, 16, 16, false],
  [32, 48, 16, 16, false],
  [48, 48, 16, 16, true],
];

const blockAt = (x: number, y: number) => BLOCKS.findIndex(([bx, by, w, h]) => x >= bx && x < bx + w && y >= by && y < by + h);

/** 这个像素在外层上（帽子、外套、袖子、裤腿）；不属于任何部件时为 null */
export function isOuter(x: number, y: number): boolean | null {
  return BLOCKS[blockAt(x, y)]?.[4] ?? null;
}

const at = (x: number, y: number) => (y * SKIN_SIZE + x) * 4;

export function readPixel(pixels: Uint8Array, x: number, y: number): Rgba {
  const i = at(x, y);
  return [pixels[i]!, pixels[i + 1]!, pixels[i + 2]!, pixels[i + 3]!];
}

export const toHex = ([r, g, b]: Rgba): string => `#${[r, g, b].map((v) => v.toString(16).padStart(2, '0')).join('').toUpperCase()}`;
export const fromHex = (hex: string): Rgba => [1, 3, 5].map((i) => Number.parseInt(hex.slice(i, i + 2), 16)).concat(255) as unknown as Rgba;

/**
 * 射线依次穿过的像素里，这一笔落在哪一个：画外层时取最近的外层，画本体时穿过外层取最近的本体；
 * 取色时取最近的看得见的
 */
export function chooseHit(pixels: Uint8Array, hits: readonly Pixel[], outer: boolean, tool: SkinTool): Pixel | null {
  if (tool === 'pick') return hits.find(([x, y]) => pixels[at(x, y) + 3]! >= 26) ?? null;
  return hits.find(([x, y]) => isOuter(x, y) === outer) ?? null;
}

/** 以 (x, y) 为准画一个 size × size 的点。橡皮：外层变透明，本体恢复成 base 里的颜色（本体不能透明） */
export function stamp(pixels: Uint8Array, base: Uint8Array, [x, y]: Pixel, size: number, tool: 'brush' | 'eraser', color: Rgba): void {
  const block = blockAt(x, y);
  if (block < 0) return;
  const from = Math.floor((size - 1) / 2);
  for (let dy = 0; dy < size; dy++)
    for (let dx = 0; dx < size; dx++) {
      const [px, py] = [x - from + dx, y - from + dy];
      if (px < 0 || py < 0 || blockAt(px, py) !== block) continue;
      const i = at(px, py);
      if (tool === 'brush') pixels.set(color, i);
      else if (BLOCKS[block]![4]) pixels.fill(0, i, i + 4);
      else pixels.set(base.subarray(i, i + 4), i);
    }
}

/** 从 (x, y) 起把相连的同色像素换成 color，不越过部件的边 */
export function fill(pixels: Uint8Array, [x, y]: Pixel, color: Rgba): void {
  const block = blockAt(x, y);
  if (block < 0) return;
  const from = readPixel(pixels, x, y);
  const same = (px: number, py: number) => readPixel(pixels, px, py).every((v, i) => v === from[i]);
  if (from.every((v, i) => v === color[i])) return;
  const queue: [number, number][] = [[x, y]];
  while (queue.length > 0) {
    const [px, py] = queue.pop()!;
    if (blockAt(px, py) !== block || !same(px, py)) continue;
    pixels.set(color, at(px, py));
    queue.push([px + 1, py], [px - 1, py], [px, py + 1], [px, py - 1]);
  }
}

/** 两个像素之间的直线（含两端） */
export function line([x0, y0]: Pixel, [x1, y1]: Pixel): Pixel[] {
  const n = Math.max(Math.abs(x1 - x0), Math.abs(y1 - y0), 1);
  return Array.from({ length: n + 1 }, (_, i) => [Math.round(x0 + ((x1 - x0) * i) / n), Math.round(y0 + ((y1 - y0) * i) / n)] as const);
}

/** 只看本体时：外层全部透明的一份 */
export function withoutOuter(pixels: Uint8Array): Uint8Array<ArrayBuffer> {
  const out = new Uint8Array(pixels);
  for (const [x, y, w, h, outer] of BLOCKS) if (outer) for (let row = y; row < y + h; row++) out.fill(0, at(x, row), at(x, row) + w * 4);
  return out;
}

/** 没有皮肤可读时的起点：本体灰色，外层透明 */
export function blankSkin(): Uint8Array {
  const out = new Uint8Array(SKIN_BYTES);
  for (const [x, y, w, h, outer] of BLOCKS) if (!outer) for (let py = y; py < y + h; py++) for (let px = x; px < x + w; px++) out.set([150, 150, 150, 255], at(px, py));
  return out;
}
