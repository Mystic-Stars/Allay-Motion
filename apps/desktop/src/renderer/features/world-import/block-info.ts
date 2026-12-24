// 俯视图的方块颜色，以及哪些方块画不出来（docs/structures.md 第 15 节）。颜色取资源栈里方块顶面贴图的平均色，不带任何颜色表。
import { AIR, textureIdToPath, type BakedBlock } from '@allay/assets';
import { bakeStatesForEditor } from '../../engine-host/structure-client';

export type Rgb = [number, number, number];

/** 一次最多烘焙这么多种，免得一批太大 */
const BATCH = 256;

async function bake(states: readonly string[]): Promise<(BakedBlock | null)[]> {
  const out: (BakedBlock | null)[] = [];
  for (let i = 0; i < states.length; i += BATCH) out.push(...(await bakeStatesForEditor([AIR, ...states.slice(i, i + BATCH)])).baked.slice(1));
  return out;
}

/** 当前的资源画不出来的方块状态：没有模型（会画成占位方块），或者只会是空的 */
export async function unsupportedBlocks(states: readonly string[]): Promise<string[]> {
  const baked = await bake(states);
  return states.filter((_, i) => !baked[i] || baked[i].fallback === 'placeholder' || baked[i].fallback === 'hidden');
}

/** 没有贴图的方块：按名字定一个暗淡的颜色，同一种方块总是一样 */
export function fallbackColor(name: string): Rgb {
  let h = 7;
  for (let i = 0; i < name.length; i++) h = (Math.imul(h, 31) + name.charCodeAt(i)) >>> 0;
  return [0, 8, 16].map((s) => 90 + (((h >>> s) & 255) * 80) / 255) as Rgb;
}

async function averageColor(path: string): Promise<Rgb | null> {
  const bytes = await window.allay.resources.read(path);
  if (!bytes) return null;
  const image = await createImageBitmap(new Blob([bytes.slice()], { type: 'image/png' }));
  try {
    // 动画贴图是竖着排的好几帧：只取第一帧。先缩小再平均，高清资源包也一样快
    const side = Math.min(image.width, image.height);
    const canvas = new OffscreenCanvas(16, 16);
    const g = canvas.getContext('2d', { willReadFrequently: true })!;
    g.drawImage(image, 0, 0, side, side, 0, 0, 16, 16);
    const { data } = g.getImageData(0, 0, 16, 16);
    const sum = [0, 0, 0, 0];
    for (let i = 0; i < data.length; i += 4) {
      const a = data[i + 3]!;
      for (let k = 0; k < 3; k++) sum[k]! += data[i + k]! * a;
      sum[3]! += a;
    }
    return sum[3]! > 0 ? [sum[0]! / sum[3]!, sum[1]! / sum[3]!, sum[2]! / sum[3]!] : null;
  } finally {
    image.close();
  }
}

/** 按方块名取颜色；取过的记着。资源栈变了要换一个新的 */
export class BlockColors {
  private readonly colors = new Map<string, Rgb>();
  private readonly textures = new Map<string, Promise<Rgb | null>>();

  async get(names: readonly string[]): Promise<ReadonlyMap<string, Rgb>> {
    const fresh = names.filter((n) => !this.colors.has(n));
    const baked = await bake(fresh);
    await Promise.all(
      fresh.map(async (name, i) => {
        const quads = baked[i]?.parts.flatMap((p) => p.choices[0]?.quads ?? []) ?? [];
        const quad = quads.find((q) => q.dir === 'up') ?? quads[0];
        const path = quad && baked[i]?.fallback !== 'placeholder' ? textureIdToPath(quad.texture) : null;
        let color: Rgb | null = null;
        if (path) {
          let p = this.textures.get(path);
          if (!p) this.textures.set(path, (p = averageColor(path).catch(() => null)));
          color = await p;
        }
        this.colors.set(name, color ? (color.map((c, k) => c * (quad?.tint?.[k] ?? 1)) as Rgb) : fallbackColor(name));
      }),
    );
    return this.colors;
  }
}
