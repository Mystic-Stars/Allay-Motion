// 程序生成的柔光贴图（C138 读数框的辉光；docs/templates/seven-place-lock.md）。
// 贴图只存 alpha（RGB 为白），颜色由材质的 color 染；在 setup 里建一次，update 里只改缩放和不透明度。
import type { SetupContext } from '@allay/template-sdk';

type Texture = InstanceType<SetupContext['THREE']['DataTexture']>;

/**
 * 圆角矩形外的柔光：贴图中间 inner（0–1，占边长的比例）是实心，往外按高斯衰减到 0。
 * 返回第 (x, y) 个像素的 alpha（0–1），纯函数，供测试和建贴图用。
 */
export function softRectAlpha(x: number, y: number, size: number, inner: number, hollow = false): number {
  const u = Math.abs((x + 0.5) / size - 0.5) * 2;
  const v = Math.abs((y + 0.5) / size - 0.5) * 2;
  // hollow：只要框外的一圈，实心区里为 0（放在半透明的底下面时不会把底染亮）
  if (hollow && u <= inner && v <= inner) return 0;
  const dx = Math.max(0, u - inner) / Math.max(1e-6, 1 - inner);
  const dy = Math.max(0, v - inner) / Math.max(1e-6, 1 - inner);
  const d = Math.min(1, Math.hypot(dx, dy));
  return d >= 1 ? 0 : Math.exp(-d * d * 4) * (1 - d);
}

function alphaTexture(ctx: SetupContext, w: number, h: number, alpha: (x: number, y: number) => number): Texture {
  const { THREE } = ctx;
  const data = new Uint8Array(w * h * 4);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const k = (y * w + x) * 4;
      data[k] = data[k + 1] = data[k + 2] = 255;
      data[k + 3] = Math.round(255 * Math.min(1, Math.max(0, alpha(x, y))));
    }
  }
  const tex = new THREE.DataTexture(data, w, h, THREE.RGBAFormat);
  tex.magFilter = THREE.LinearFilter;
  tex.minFilter = THREE.LinearFilter;
  tex.needsUpdate = true;
  return tex;
}

/** 柔光贴图（128 × 128）；hollow 时只有实心区外的一圈 */
export function softRectTexture(ctx: SetupContext, inner: number, hollow = false): Texture {
  return alphaTexture(ctx, 128, 128, (x, y) => softRectAlpha(x, y, 128, inner, hollow));
}

