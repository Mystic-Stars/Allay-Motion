// 用户自己的图片（第 8 批加入，docs/templates/batch-8.md）：频道标志、账号图标、头像、旗面上的图。
// 取图、量宽高比、按“整张放进框里”或“铺满框、裁掉多出的”算大小和贴图坐标。视频沿用同一套裁切。
import type { ParamValue, SetupContext, VideoHandle } from '@allay/template-sdk';

type Texture = InstanceType<SetupContext['THREE']['Texture']>;

export interface UserImage {
  texture: Texture;
  /** 宽 ÷ 高 */
  aspect: number;
}

/** texture 参数的值 → 贴图；空字符串、不是字符串、取不到时是 null（不记警告） */
export async function loadImage(ctx: SetupContext, value: ParamValue | undefined): Promise<UserImage | null> {
  if (typeof value !== 'string' || value.trim() === '') return null;
  const texture = await ctx.resources.texture(value, { optional: true });
  if (!texture) return null;
  return { texture, aspect: imageAspect(texture) };
}

/** 贴图的宽高比；量不出来时按正方形 */
export function imageAspect(texture: Texture): number {
  const img = texture.image as { width?: number; height?: number } | null;
  const w = img?.width ?? 0;
  const h = img?.height ?? 0;
  return w > 0 && h > 0 ? w / h : 1;
}

/** 宽高比 aspect 的图整张放进 boxW × boxH 的框里（不裁），返回放进去的宽高 */
export function containSize(aspect: number, boxW: number, boxH: number): { width: number; height: number } {
  const a = aspect > 0 && Number.isFinite(aspect) ? aspect : 1;
  if (boxW <= 0 || boxH <= 0) return { width: 0, height: 0 };
  return boxW / boxH > a ? { width: boxH * a, height: boxH } : { width: boxW, height: boxW / a };
}

/** 宽高比 aspect 的图铺满宽高比 boxAspect 的框，居中裁掉多出的部分：返回贴图坐标 [u0, v0, u1, v1]（0–1，v 从上往下） */
export function coverUv(aspect: number, boxAspect: number): [number, number, number, number] {
  const a = aspect > 0 && Number.isFinite(aspect) ? aspect : 1;
  const b = boxAspect > 0 && Number.isFinite(boxAspect) ? boxAspect : 1;
  if (a > b) {
    const k = b / a;
    return [(1 - k) / 2, 0, (1 + k) / 2, 1];
  }
  const k = a / b;
  return [0, (1 - k) / 2, 1, (1 + k) / 2];
}

/** 只裁平面的 UV，不改共享贴图。视频贴图由引擎持有，不随平面释放。 */
export function videoPlane(ctx: SetupContext, video: VideoHandle, width: number, height: number) {
  const { THREE } = ctx;
  const geometry = new THREE.PlaneGeometry(width, height);
  const [left, top, right, bottom] = coverUv(video.aspect, width / height);
  // PlaneGeometry 四个顶点依次是左上、右上、左下、右下。贴图的顶部在 v = 1。
  geometry.setAttribute('uv', new THREE.BufferAttribute(new Float32Array([
    left, 1 - top, right, 1 - top, left, 1 - bottom, right, 1 - bottom,
  ]), 2));
  const material = new THREE.MeshBasicMaterial({ map: video.texture, transparent: true, depthWrite: false });
  const object = new THREE.Mesh(geometry, material);
  return {
    object,
    update(t: number, opacity: number) {
      object.visible = opacity > 0;
      material.opacity = opacity;
      if (object.visible) video.sample(t);
    },
    dispose() {
      geometry.dispose();
      material.dispose();
    },
  };
}
