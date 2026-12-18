// 宿主一侧的结构编辑器视口：建 Worker、把 <canvas> 交过去、转发相机和结构（docs/structures.md 13.3）。
import * as Comlink from 'comlink';
import { resolveResource } from '../../engine-host/resource-client';
import type { StructureViewApi } from './view.worker';

export interface ViewHost {
  api: Comlink.Remote<StructureViewApi>;
  dispose(): void;
}

export async function createViewHost(canvas: HTMLCanvasElement, background: string): Promise<ViewHost> {
  // new URL(..., import.meta.url) 必须写成字面量，Vite 才会把 Worker 单独打包
  const worker = new Worker(new URL('./view.worker.ts', import.meta.url), { type: 'module', name: 'structure-editor' });
  const api = Comlink.wrap<StructureViewApi>(worker);
  const offscreen = canvas.transferControlToOffscreen();
  const rect = canvas.getBoundingClientRect();
  await api.init(Comlink.transfer(offscreen, [offscreen]), Math.max(1, Math.round(rect.width)), Math.max(1, Math.round(rect.height)), window.devicePixelRatio, background, Comlink.proxy(resolveResource));
  return {
    api,
    dispose() {
      void api.dispose().catch(() => undefined);
      api[Comlink.releaseProxy]();
      worker.terminate();
    },
  };
}
