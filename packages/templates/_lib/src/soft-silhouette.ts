// 物品的柔和投影 / 光晕：在 setup 里读物品贴图的不透明度，模糊成一张柔和的剪影贴图（C253 钻石堆的投影；docs/templates/labelled-cache.md）。
// 引擎的物品贴图是 DataTexture（像素在 image.data 里，第 0 行在下面）；读不到像素的贴图（没有 data）返回 null，调用方照常不画投影。
import type { SetupContext } from '@allay/template-sdk';

type Texture = InstanceType<SetupContext['THREE']['Texture']>;
type DataTexture = InstanceType<SetupContext['THREE']['DataTexture']>;

/** 剪影贴图：原图四周各加 pad 格，按半径 radius 格做高斯模糊；返回贴图和它比原图大出的比例（scale = (w + 2 × pad) / w） */
export interface SoftSilhouette {
  texture: DataTexture;
  scale: number;
}

/** 纯函数：alpha（w × h，0–255）四周加 pad、做两遍一维高斯模糊（sigma = radius / 2），返回 (w + 2pad) × (h + 2pad) 的 0–1 */
export function blurAlpha(alpha: Uint8Array, w: number, h: number, pad: number, radius: number): Float32Array {
  return blurChannel(alpha, w, h, pad, radius, 1, 0);
}

/** 一个通道（stride 个字节一像素里的第 offset 个）的高斯模糊，原图四周各加 pad 格；返回 0–1 */
function blurChannel(src: Uint8Array, w: number, h: number, pad: number, radius: number, stride: number, offset: number): Float32Array {
  const W = w + 2 * pad;
  const H = h + 2 * pad;
  const a = new Float32Array(W * H);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) a[(y + pad) * W + x + pad] = (src[(y * w + x) * stride + offset] ?? 0) / 255;
  const sigma = Math.max(0.3, radius / 2);
  const r = Math.ceil(radius * 1.5);
  const kernel: number[] = [];
  let sum = 0;
  for (let i = -r; i <= r; i++) {
    const v = Math.exp(-(i * i) / (2 * sigma * sigma));
    kernel.push(v);
    sum += v;
  }
  for (let i = 0; i < kernel.length; i++) kernel[i] = (kernel[i] ?? 0) / sum;
  const tmp = new Float32Array(W * H);
  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      let s = 0;
      for (let i = -r; i <= r; i++) {
        const xx = x + i;
        if (xx >= 0 && xx < W) s += (a[y * W + xx] ?? 0) * (kernel[i + r] ?? 0);
      }
      tmp[y * W + x] = s;
    }
  }
  const out = new Float32Array(W * H);
  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      let s = 0;
      for (let i = -r; i <= r; i++) {
        const yy = y + i;
        if (yy >= 0 && yy < H) s += (tmp[yy * W + x] ?? 0) * (kernel[i + r] ?? 0);
      }
      out[y * W + x] = Math.min(1, s);
    }
  }
  return out;
}

/**
 * 物品贴图 → 柔和剪影（白色，alpha 是模糊后的不透明度；颜色由材质染）。pad、radius 按原图的像素算。
 * mode 'bright' 时只算亮的像素（亮度超过 threshold 的部分按比例算不透明度）：模糊出来是高光的光晕
 */
export function softSilhouette(ctx: SetupContext, map: Texture, pad: number, radius: number, mode: 'alpha' | 'bright' = 'alpha', threshold = 0.6): SoftSilhouette | null {
  const { THREE } = ctx;
  const img = map.image as { data?: unknown; width?: number; height?: number } | null;
  if (!img || !(img.data instanceof Uint8Array) || !img.width || !img.height) return null;
  const w = img.width;
  const h = img.height;
  const src = img.data;
  const alpha = new Uint8Array(w * h);
  for (let i = 0; i < w * h; i++) {
    const a = src[i * 4 + 3] ?? 0;
    if (mode === 'alpha') {
      alpha[i] = a;
      continue;
    }
    const lum = (0.2126 * (src[i * 4] ?? 0) + 0.7152 * (src[i * 4 + 1] ?? 0) + 0.0722 * (src[i * 4 + 2] ?? 0)) / 255;
    alpha[i] = Math.round(a * Math.max(0, Math.min(1, (lum - threshold) / Math.max(1e-6, 1 - threshold))));
  }
  const blurred = blurAlpha(alpha, w, h, pad, radius);
  const W = w + 2 * pad;
  const H = h + 2 * pad;
  const data = new Uint8Array(W * H * 4);
  for (let i = 0; i < W * H; i++) {
    data[i * 4] = data[i * 4 + 1] = data[i * 4 + 2] = 255;
    data[i * 4 + 3] = Math.round(255 * (blurred[i] ?? 0));
  }
  // 行序和原图一样（第 0 行在下面），flipY 也一样
  const texture = new THREE.DataTexture(data, W, H, THREE.RGBAFormat);
  texture.magFilter = THREE.LinearFilter;
  texture.minFilter = THREE.LinearFilter;
  texture.flipY = map.flipY;
  texture.needsUpdate = true;
  return { texture, scale: W / w };
}
