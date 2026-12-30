// 引擎 Worker 的入口（docs/02-engine.md 2.2–2.4）。预览、导出、杂务三种 Worker 都是这份代码。
// 启动后、装载任何模板之前先删掉联网和存储相关的全局，然后用 Comlink 暴露引擎。
import { Engine, removeNetworkGlobals } from '@allay/engine';
import * as Comlink from 'comlink';
import { z } from 'zod';
import { installDiagnosticErrorTransfer } from './error-transfer';
import { encodeThumbPng, type EngineWorkerApi } from './worker-api';

removeNetworkGlobals(self);
// 模板错误的结构化诊断随错误一起交给宿主（H5）
installDiagnosticErrorTransfer();

// 高质量渲染（docs/path-tracing.md）用到时才装载，另成一块
const engine = new Engine(async () => (await import('@allay/engine/path-trace')).openTracer);

const api: EngineWorkerApi = {
  setShader: (settings, data) => engine.setShader(settings, data),
  init: (opts, host) => engine.init({ ...opts, compileOnFirstFrame: z.boolean().default(false).parse(opts.compileOnFirstFrame) }, host),
  load: (req) => engine.load(req),
  setParams: (params, script) => engine.setParams(params, script),
  scriptReport: () => engine.scriptReport(),
  scriptSamples: (times) => engine.scriptSamples(times),
  contentBounds: (times) => engine.contentBounds(times),
  warnings: () => engine.warnings(),
  paintSource: (layer, at) => engine.paintSource(layer, at),
  setPaint: (paint) => engine.setPaint(paint),
  pickPaint: (pick) => engine.pickPaint(pick),
  rig: (request) => engine.rig(request),
  resize: (w, h) => engine.resize(w, h),
  render: (t, quality) => engine.render(t, quality),
  // 像素缓冲零拷贝传回（2.3）
  renderFrame: async (index, quality, opaque) => {
    const buf = await engine.renderFrame(index, quality, opaque);
    return Comlink.transfer(buf, [buf]);
  },
  renderTraced: async (index, request, opaque, progress) => {
    const result = await engine.renderTraced(index, request, opaque, (stage, done) => void progress(stage, done));
    return result.ok ? Comlink.transfer(result, [result.pixels]) : result;
  },
  renderThumbnail: async (req) => {
    const bitmap = await engine.renderThumbnail(req);
    return Comlink.transfer(bitmap, [bitmap]);
  },
  renderThumbnailPng: async (req) => {
    const png = await encodeThumbPng(await engine.renderThumbnail(req));
    return Comlink.transfer(png, [png]);
  },
  readPreview: async (t) => {
    const buf = await engine.readPreview(t);
    return Comlink.transfer(buf, [buf]);
  },
  checkDeterminism: (probe, others, quality) => engine.checkDeterminism(probe, others, quality),
  dispose: () => engine.dispose(),
};

// 装载模板前只接收一次私有端口。后续光影源码和宿主调用不经过全局 message 事件。
self.addEventListener('message', (event: MessageEvent<unknown>) => {
  Comlink.expose(api, z.instanceof(MessagePort).parse(event.data));
}, { once: true });
