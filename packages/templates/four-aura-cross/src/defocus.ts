import type { SetupContext } from '@allay/template-sdk';
import { blurAlpha } from '../../_lib/src/soft-silhouette';

// 保留物品本色。先预乘再卷积，避免透明像素里的黑色污染边缘。
// 用固定大小的离焦层，让高分辨率资源包的模糊范围与默认物品一致。
export function blurredItem(src: Uint8Array, w: number, h: number) {
  const size = 64, pad = 12;
  const channel = new Uint8Array(size * size);
  const pixels = new Uint8Array((size + 2 * pad) ** 2 * 4);
  for (let c = 3; c >= 0; c--) {
    for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
      const u = Math.floor((x + .5) * w / size);
      const v = Math.floor((y + .5) * h / size);
      const i = 4 * (v * w + u);
      const alpha = src[i + 3] ?? 0;
      channel[y * size + x] = c === 3 ? alpha : Math.round((src[i + c] ?? 0) * alpha / 255);
    }
    const soft = blurAlpha(channel, size, size, pad, 6);
    for (let i = 0; i < soft.length; i++) {
      const v = Math.round(soft[i]! * 255);
      const alpha = pixels[4 * i + 3]!;
      pixels[4 * i + c] = c === 3 ? v : Math.min(255, Math.round(v * 255 / Math.max(1, alpha)));
    }
  }
  return { pixels, side: size + 2 * pad, scale: (size + 2 * pad) / size };
}

export function defocus(ctx: SetupContext, map: InstanceType<SetupContext['THREE']['Texture']>, size: number) {
  const image = map.image as { data?: unknown; width?: number; height?: number } | null;
  if (!image || !(image.data instanceof Uint8Array) || !image.width || !image.height) return null;
  const { THREE } = ctx;
  const { pixels, side, scale } = blurredItem(image.data, image.width, image.height);
  const texture = new THREE.DataTexture(pixels, side, side, THREE.RGBAFormat);
  texture.flipY = map.flipY;
  texture.colorSpace = map.colorSpace;
  texture.magFilter = texture.minFilter = THREE.LinearFilter;
  texture.needsUpdate = true;
  const geometry = new THREE.PlaneGeometry(size * scale, size * scale);
  const material = new THREE.MeshBasicMaterial({ map: texture, transparent: true, depthWrite: false });
  const object = new THREE.Mesh(geometry, material);
  object.renderOrder = -2;
  return { object, material, dispose() { geometry.dispose(); material.dispose(); texture.dispose(); } };
}
