// 用户自己的图片（第 8 批加入，docs/templates/batch-8.md）：频道标志、账号图标、头像、旗面上的图。
// 取图（可选，留空或取不到时是 null、不记警告）、量宽高比、按“整张放进框里”或“铺满框、裁掉多出的”算大小和贴图坐标。纯函数之外只有 loadImage。
import type { ParamValue, SetupContext } from '@allay/template-sdk';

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
