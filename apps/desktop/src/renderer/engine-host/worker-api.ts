// 引擎 Worker 对宿主暴露的接口：引擎接口加上只在这个应用里用的几项（docs/02-engine.md 2.3）
import type { Engine, EngineApi } from '@allay/engine';
import type { ThumbRequest } from '@allay/template-sdk';

export type EngineWorkerApi = EngineApi &
  Pick<Engine, 'setShader' | 'renderTraced' | 'warnings'> & {
    /** 缩略图画好后就在 Worker 里编码：在界面线程上编码每张要占几毫秒，偶尔几十毫秒（T-PICK-E2E-3） */
    renderThumbnailPng(req: ThumbRequest): Promise<ArrayBuffer>;
  };

/** 位图编码成 PNG（位图用完即关） */
export async function encodeThumbPng(bitmap: ImageBitmap): Promise<ArrayBuffer> {
  const canvas = new OffscreenCanvas(bitmap.width, bitmap.height);
  const g = canvas.getContext('2d');
  if (!g) throw new Error('2d context unavailable');
  g.drawImage(bitmap, 0, 0);
  bitmap.close();
  return (await canvas.convertToBlob({ type: 'image/png' })).arrayBuffer();
}
