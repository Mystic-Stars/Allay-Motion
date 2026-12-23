// 宿主给的模型载荷：逐项校验。单独一个文件，resources.ts 和 model-object.ts 不互相依赖（同 structure-payload.ts）
import { ModelDataSchema, type ModelData } from '@allay/assets';
import type { ModelPayload } from '@allay/template-sdk';

export interface LoadedModel {
  data: ModelData;
  images: ModelPayload['images'];
}

/** Worker 也逐项校验一次 */
export function parseModelPayload(raw: ModelPayload): LoadedModel {
  const data = ModelDataSchema.parse(raw.data);
  if (raw.images.length !== data.textures.length || raw.images.some((m, i) => m.width !== data.textures[i]!.width || m.height !== data.textures[i]!.height)) throw new TypeError('images do not match the textures');
  return { data, images: raw.images };
}
