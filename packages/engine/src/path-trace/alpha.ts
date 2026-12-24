/** 离 0、1 这么近就是全空、盖满（累加的浮点误差；比 8 位的一半还小得多） */
export const SURE = 0.0005;

/**
 * 降噪以后的不透明度（docs/path-tracing.md）。降噪是神经网络，盖满的地方也会给出 0.997，8 位里就成了 254，剪辑软件会当成半透明。
 * 盖满和全空是追踪已经确定的事，照用追踪的结果；中间的才取降噪的。
 * 虚化时（soft）轮廓附近采样再多也可能碰巧全中，单独一个像素说了不算：周围一圈都一样才认，免得渐变里出现孤立的点。
 * raw、denoised 每像素 4 个数：raw 看第 4 个，denoised 看第 1 个。结果每像素一个数，行序不变
 */
export function settleAlpha(raw: Float32Array, denoised: Float32Array, width: number, height: number, soft: boolean): Float32Array {
  const out = new Float32Array(width * height);
  /** 1 盖满，0 全空，−1 说不准 */
  const sure = (x: number, y: number): number => {
    const a = raw[(y * width + x) * 4 + 3]!;
    return a >= 1 - SURE ? 1 : a <= SURE ? 0 : -1;
  };
  const agreed = (x: number, y: number, v: number): boolean => {
    for (let j = Math.max(0, y - 1); j <= Math.min(height - 1, y + 1); j++)
      for (let i = Math.max(0, x - 1); i <= Math.min(width - 1, x + 1); i++) if (sure(i, j) !== v) return false;
    return true;
  };
  for (let y = 0; y < height; y++)
    for (let x = 0; x < width; x++) {
      const v = sure(x, y);
      out[y * width + x] = v >= 0 && (!soft || agreed(x, y, v)) ? v : Math.min(1, Math.max(0, denoised[(y * width + x) * 4]!));
    }
  return out;
}
