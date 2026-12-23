// 用户在编辑器里画的纹理（docs/model-editor.md 1）：按 PNG 内容的 SHA-256 存在 userData/textures/，动画里写 user-texture:<ID>。
import { z } from 'zod';

export const MAX_TEXTURE_SIDE = 4096;
export const MAX_TEXTURE_PIXELS = 4096 * 1024;
export const MAX_TEXTURE_BYTES = 20 * 1024 * 1024;
export const TextureIdSchema = z.string().regex(/^[0-9a-f]{64}$/);
export const TextureBytesSchema = z.instanceof(Uint8Array).refine((b) => b.byteLength > 0 && b.byteLength <= MAX_TEXTURE_BYTES);
/** 存好的那一张的 ID；图不对或写不进去时为 null */
export const TextureSaveResultSchema = TextureIdSchema.nullable();
export const TextureReadResultSchema = TextureBytesSchema.nullable();
