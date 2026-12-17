// shader-kit.ts 的 GLSL_NOISE 里那几个散列和噪声的 JS 版（第 4 批，docs/templates/batch-4.md“性能”）：
// 整数散列按 uint32 运算，和着色器逐位相同；值噪声、分形噪声用双精度算，和着色器里的单精度只差最后几位。
// 用途：格子上的噪声、每一步的种子这类“同一格、同一帧里每个像素都一样”的量，在 setup 或 update 里算好放进贴图或 uniform，
// 着色器只读出来，不必每个像素再算一遍（核显上 32 位整数乘法慢，每个像素几十次散列就是几毫秒）。纯函数，不依赖 ctx。

/** 同 GLSL 的 hashU(uint)（lowbias32） */
export function hashU(x: number): number {
  let h = x >>> 0;
  h = (h ^ (h >>> 16)) >>> 0;
  h = Math.imul(h, 0x7feb352d) >>> 0;
  h = (h ^ (h >>> 15)) >>> 0;
  h = Math.imul(h, 0x846ca68b) >>> 0;
  return (h ^ (h >>> 16)) >>> 0;
}

/** 同 GLSL 的 hashU(uvec2) */
export function hashU2(x: number, y: number): number {
  return hashU((x >>> 0) ^ hashU(y));
}

/** 同 GLSL 的 hashU(uvec3) */
export function hashU3(x: number, y: number, z: number): number {
  return hashU((x >>> 0) ^ hashU((y >>> 0) ^ hashU(z)));
}

/** 同 GLSL 的 hashF：[0, 1) */
export function hashF(h: number): number {
  return (h >>> 8) / 16777216;
}

/** 同 GLSL 的 rand2(ivec2, uint)：负的整数先挪到正数（±2^20 格以内） */
export function rand2(cx: number, cy: number, seed: number): number {
  return hashF(hashU3(cx + 1048576, cy + 1048576, seed));
}

/** 同 GLSL 的 vnoise(vec2, uint)：[0, 1]，格点间三次插值 */
export function vnoise(x: number, y: number, seed: number): number {
  const ix = Math.floor(x);
  const iy = Math.floor(y);
  const fx = x - ix;
  const fy = y - iy;
  const ux = fx * fx * (3 - 2 * fx);
  const uy = fy * fy * (3 - 2 * fy);
  const a = rand2(ix, iy, seed);
  const b = rand2(ix + 1, iy, seed);
  const d = rand2(ix, iy + 1, seed);
  const e = rand2(ix + 1, iy + 1, seed);
  const top = a + (b - a) * ux;
  const bottom = d + (e - d) * ux;
  return top + (bottom - top) * uy;
}

/** 同 GLSL 的 fbm(vec2, uint)：四层值噪声，[0, 1] */
export function fbm(x: number, y: number, seed: number): number {
  let s = 0;
  let w = 0.5;
  let px = x;
  let py = y;
  for (let k = 0; k < 4; k++) {
    s += w * vnoise(px, py, (seed + k * 7919) >>> 0);
    px = px * 2.03 + 17.3;
    py = py * 2.03 - 9.1;
    w *= 0.5;
  }
  return s / 0.9375;
}
