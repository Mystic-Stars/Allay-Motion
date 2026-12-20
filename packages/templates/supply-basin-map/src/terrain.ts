import type { SetupContext } from '@allay/template-sdk';
import { island } from '../../_lib/src/island';

// 只调整本卡新建的程序地图。以中央屋顶为锚，岛城保持原大，远岸向内收。
export function coastOffset(x: number, y: number) {
  const west = Math.min(1, Math.max(0, (-x - 116) / 96));
  const east = Math.min(1, Math.max(0, (x - 116) / 76));
  return {
    dx: Math.round(5 * west - 6 * east),
    dy: Math.round((west - east) * Math.min(1, Math.max(0, -y / 70)) * 2.5),
  };
}

export function townMap(ctx: SetupContext) {
  const texture = island(ctx);
  const image = texture.image;
  if (!image || typeof image !== 'object' || !('data' in image) || !('width' in image) || !('height' in image)) return texture;
  const { data, width, height } = image;
  if (!(data instanceof Uint8Array) ||
      typeof width !== 'number' || !Number.isSafeInteger(width) || width <= 0 ||
      typeof height !== 'number' || !Number.isSafeInteger(height) || height <= 0 ||
      data.length !== width * height * 4) return texture;
  const source = data.slice();
  for (let row = 0; row < height; row++) for (let x = 0; x < width; x++) {
    const { dx, dy } = coastOffset(x - width / 2, height / 2 - row);
    const u = Math.max(0, Math.min(width - 1, x - dx));
    const v = Math.max(0, Math.min(height - 1, row + dy));
    const src = (v * width + u) * 4;
    const dst = (row * width + x) * 4;
    const r = source[src]!, g = source[src + 1]!, b = source[src + 2]!;
    const west = b > 110 && r < 46 && g < 74;
    const east = b > 110 && r >= 46 && r < 60 && g < 74;
    const shallow = b > 74 && b < 94 && g > 61 && g < 80 && r < 61;
    data[dst] = r + (west ? 2 : east ? -1 : shallow ? 4 : 0);
    data[dst + 1] = g + (west ? 3 : east ? -2 : shallow ? 1 : 0);
    data[dst + 2] = b - (east ? 2 : 0);
  }
  texture.magFilter = texture.minFilter = ctx.THREE.LinearFilter;
  texture.needsUpdate = true;
  return texture;
}
