/** 几张直通 alpha 的 sRGB RGBA8 在线性空间里、按 alpha 加权平均：高质量渲染的运动模糊 */
const LINEAR = Float32Array.from({ length: 256 }, (_, i) => {
  const c = i / 255;
  return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
});
const encode = (c: number) => (c <= 0.0031308 ? c * 12.92 : 1.055 * c ** (1 / 2.4) - 0.055);

export class LinearMean {
  private readonly sum: Float32Array;
  constructor(length: number) {
    this.sum = new Float32Array(length);
  }

  add(pixels: Uint8Array): void {
    const { sum } = this;
    for (let i = 0; i < sum.length; i += 4) {
      const a = pixels[i + 3]! / 255;
      sum[i] = sum[i]! + LINEAR[pixels[i]!]! * a;
      sum[i + 1] = sum[i + 1]! + LINEAR[pixels[i + 1]!]! * a;
      sum[i + 2] = sum[i + 2]! + LINEAR[pixels[i + 2]!]! * a;
      sum[i + 3] = sum[i + 3]! + a;
    }
  }

  result(count: number): Uint8Array<ArrayBuffer> {
    const { sum } = this;
    const out = new Uint8Array(sum.length);
    for (let i = 0; i < sum.length; i += 4) {
      const a = sum[i + 3]!;
      if (a <= 0) continue;
      for (let k = 0; k < 3; k++) out[i + k] = Math.round(255 * Math.min(1, encode(sum[i + k]! / a)));
      out[i + 3] = Math.round((255 * a) / count);
    }
    return out;
  }
}
