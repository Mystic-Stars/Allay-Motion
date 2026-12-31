// 离屏合成（tests/engine/compositor.spec.ts，docs/02-engine.md 2.12）的测试函数：模板源码由 spec 从
// tests/fixtures/templates/compositor.js 读出后传进来，按 scenario 参数选场景。像素在页面里算好统计量再交回。
import weightsUrl from '../../../packages/engine/assets/oidn/rt_hdr_alb_nrm.tza?url';
import { EngineHost, type WatchdogTimeouts } from '../../../apps/desktop/src/renderer/engine-host/EngineHost';
import { animationTemplateCode } from '../../../apps/desktop/src/shared/animation/compile';
import { AnimationDocSchema, newAnimationDoc } from '../../../apps/desktop/src/shared/animation/schema';
import { Engine } from '../../../packages/engine/src/index';
import { SpectralRecorder } from '../../../packages/engine/src/path-trace/spectral-scene';
import { askedModels, FAKE_STAMP, fakeResolveResource, setModelTrouble } from './fake-resources';
import { diagnosticOf, TemplateManifestSchema, type FrameQuality, type LoadRequest, type OutputSettings } from '../../../packages/template-sdk/src/index';

const manifest = TemplateManifestSchema.parse({
  formatVersion: 1,
  id: 'test.engine.compositor',
  version: '0.0.0',
  name: 'compositor',
  category: 'transition',
  params: [{ key: 'scenario', type: 'text', label: 'scenario', default: '' }],
});

async function sha256(bytes: Uint8Array<ArrayBuffer>): Promise<string> {
  const d = new Uint8Array(await crypto.subtle.digest('SHA-256', bytes));
  return Array.from(d, (b) => b.toString(16).padStart(2, '0')).join('');
}

function px(buf: Uint8Array, width: number, x: number, y: number): number[] {
  const o = (y * width + x) * 4;
  return [buf[o]!, buf[o + 1]!, buf[o + 2]!, buf[o + 3]!];
}

const failure = (error: unknown) => ({ diagnostic: diagnosticOf(error), name: (error as Error).name, message: (error as Error).message });

async function exportHost(code: string, scenario: string, output: OutputSettings, shader?: LoadRequest['shader']) {
  const host = await EngineHost.create({ mode: 'export', resolveResource: fakeResolveResource, strictDeterminism: true });
  try {
    const loaded = await host.load({ manifest, code, params: { scenario }, output, resourceStamp: FAKE_STAMP, ...(shader && { shader }) });
    return { host, loaded };
  } catch (error) {
    host.dispose();
    throw error;
  }
}

async function compareHosts(a: [code: string, scenario: string], b: [code: string, scenario: string], output: OutputSettings, quality: FrameQuality, indices: number[]) {
  const ea = await exportHost(a[0], a[1], output);
  const eb = await exportHost(b[0], b[1], output);
  try {
    const out: { index: number; differing: number; maxDiff: number; nonEmpty: number }[] = [];
    for (const index of indices) {
      const x = await ea.host.renderFrame(index, quality);
      const y = await eb.host.renderFrame(index, quality);
      let differing = 0;
      let maxDiff = 0;
      let nonEmpty = 0;
      for (let k = 0; k < x.length; k++) {
        const d = Math.abs(x[k]! - y[k]!);
        if (d) differing++;
        if (d > maxDiff) maxDiff = d;
        if ((k & 3) === 3 && x[k]! > 0) nonEmpty++;
      }
      out.push({ index, differing, maxDiff, nonEmpty });
    }
    return out;
  } finally {
    ea.host.dispose();
    eb.host.dispose();
  }
}

export const compositorHarness = {
  /**
   * 装载一个场景，按 indices 的顺序渲染（可重复，用来比 A→B→A、倒播），返回每次的 SHA-256 和若干像素。
   * before 里的场景先在同一个引擎上装载（失败也接着来），用来确认异常释放之后引擎仍然可用。出错时带上诊断；
   * keepGoing 时某帧出错只记下错误（hash 为空）、接着渲染后面的帧
   */
  async compFrames(code: string, scenario: string, output: OutputSettings, quality: FrameQuality, indices: number[], points: [number, number][], before: string[] = [], keepGoing = false, timeouts?: Partial<WatchdogTimeouts>, shader?: LoadRequest['shader']) {
    const host = await EngineHost.create({ mode: 'export', resolveResource: fakeResolveResource, strictDeterminism: true, timeouts });
    const frames: { index: number; hash: string; pixels: number[][]; error?: string }[] = [];
    const earlier: (ReturnType<typeof failure> | null)[] = [];
    try {
      for (const s of before) {
        try {
          await host.load({ manifest, code, params: { scenario: s }, output, resourceStamp: FAKE_STAMP });
          await host.renderFrame(0, quality);
          earlier.push(null);
        } catch (error) {
          earlier.push(failure(error));
        }
      }
      let warnings: string[];
      try {
        const loaded = await host.load({ manifest, code, params: { scenario }, output, resourceStamp: FAKE_STAMP, ...(shader && { shader }) });
        warnings = [...loaded.warnings, ...(loaded.shaderIssue ? [`shader: ${loaded.shaderIssue.code} ${loaded.shaderIssue.detail ?? ''}`] : [])];
      } catch (error) {
        return { phase: 'load' as const, ...failure(error), frames, warnings: [], earlier, dead: host.dead };
      }
      for (const index of indices) {
        try {
          const buf = await host.renderFrame(index, quality);
          frames.push({ index, hash: await sha256(buf), pixels: points.map(([x, y]) => px(buf, output.width, x, y)) });
        } catch (error) {
          if (!keepGoing) return { phase: 'render' as const, ...failure(error), frames, warnings, earlier, dead: host.dead };
          frames.push({ index, hash: '', pixels: [], error: (error as Error).message });
        }
      }
      // 用到才装的图层，装不上的警告在画到时才有
      if (!host.dead) warnings.push(...(await host.warnings()));
      return { phase: 'ok' as const, diagnostic: null, name: '', message: '', frames, warnings, earlier, dead: host.dead };
    } finally {
      host.dispose();
    }
  },

  /**
   * 用到才装（tests/engine/anim-load.spec.ts）：装载一次，按 indices 的顺序画。每一步记下新要了哪些模型；
   * 出错的那一步记下原因，接着画下一步。heal 是从第几步起素材恢复正常
   */
  async lazyFrames(code: string, output: OutputSettings, indices: number[], trouble: { delay?: number; broken?: string[]; heal?: number } = {}, timeouts?: Partial<WatchdogTimeouts>) {
    setModelTrouble(trouble);
    const host = await EngineHost.create({ mode: 'export', resolveResource: fakeResolveResource, strictDeterminism: true, timeouts });
    try {
      await host.load({ manifest, code, params: { scenario: '' }, output, resourceStamp: FAKE_STAMP });
      const atLoad = askedModels().length;
      const steps: { hash: string; asked: string[]; code: string | null; warnings: string[] }[] = [];
      for (const [i, index] of indices.entries()) {
        if (trouble.heal === i) setModelTrouble({});
        const before = askedModels().length;
        let hash = '';
        let failed: string | null = null;
        try {
          hash = await sha256(await host.renderFrame(index, { subframes: 2, shutterAngle: 180 }));
        } catch (error) {
          failed = failure(error).diagnostic?.code ?? (error as Error).name;
        }
        steps.push({ hash, asked: askedModels().slice(before), code: failed, warnings: host.dead ? [] : await host.warnings() });
        if (host.dead) break;
      }
      return { atLoad, steps };
    } finally {
      host.dispose();
      setModelTrouble({});
    }
  },

  /**
   * 高质量渲染（tests/engine/path-trace.spec.ts）：同一个引擎上按 indices 的顺序追踪，每次附上同一帧实时画的像素。
   * keep 时带回整张画面（base64 的 RGBA8），存图看用
   */
  async tracedFrames(code: string, scenario: string, output: OutputSettings, indices: number[], samples: number, points: [number, number][], opaque?: { key: string }, keep = false) {
    const { host } = await exportHost(code, scenario, output);
    const weights = await (await fetch(weightsUrl)).arrayBuffer();
    const base64 = (b: Uint8Array) => { let s = ''; for (let i = 0; i < b.length; i += 32768) s += String.fromCharCode(...b.subarray(i, i + 32768)); return btoa(s); };
    const at = (b: Uint8Array) => points.map(([x, y]) => px(b, output.width, x, y));
    try {
      const out: { reason: string | null; message: string; hash: string; traced: number[][]; realtime: number[][]; steps: string[]; ms: number; image?: string; live?: string }[] = [];
      for (const index of indices) {
        const live = await host.renderFrame(index, { subframes: 1, shutterAngle: 0 }, opaque);
        const steps: string[] = [];
        const from = performance.now();
        const r = await host.renderTraced(index, samples, weights, opaque, (stage, done) => { steps.push(`${stage} ${done}`); });
        out.push({ reason: r.ok ? null : r.reason, message: r.ok ? '' : r.message, hash: r.ok ? await sha256(r.pixels) : '', traced: r.ok ? at(r.pixels) : [], realtime: at(live), steps, ms: performance.now() - from, ...(keep && r.ok && { image: base64(r.pixels), live: base64(live) }) });
      }
      return out;
    } finally {
      host.dispose();
    }
  },

  /** 导出成 SpectralGI 的录制（tests/engine/spectral.spec.ts）。引擎直接在页面里跑：应用还没有入口，Worker 的接口里没有它 */
  async spectral(code: string, scenario: string, output: OutputSettings, times: number[], unitsPerBlock: number) {
    const engine = new Engine();
    try {
      await engine.init({ mode: 'export', strictDeterminism: true, canvas: undefined }, { resolveResource: fakeResolveResource, log: () => undefined });
      await engine.load({ manifest, code, params: { scenario }, output, resourceStamp: FAKE_STAMP });
      const recorder = new SpectralRecorder({ unitsPerBlock });
      await engine.visitTraceSources(times, (source, t) => recorder.capture(source, t));
      const { files, ...rest } = await recorder.finish();
      const text = (b: Uint8Array) => { let s = ''; for (let i = 0; i < b.length; i += 32768) s += String.fromCharCode(...b.subarray(i, i + 32768)); return btoa(s); };
      // 取完场景，引擎照常能画
      const after = await sha256(new Uint8Array(await engine.renderFrame(0, { subframes: 1, shutterAngle: 0 })));
      return { ...rest, after, files: Object.fromEntries([...files].map(([name, b]) => [name, text(b)])) };
    } finally {
      engine.dispose();
    }
  },

  /** 高质量渲染到一半取消：等到开始采样就 dispose，返回调用怎样结束、用了多久 */
  async tracedCancel(code: string, scenario: string, output: OutputSettings, samples: number) {
    const { host } = await exportHost(code, scenario, output);
    const weights = await (await fetch(weightsUrl)).arrayBuffer();
    let stopped = 0;
    try {
      await host.renderTraced(0, samples, weights, undefined, (stage) => {
        if (stage !== 'trace' || stopped) return;
        stopped = performance.now();
        host.dispose();
      });
      return { message: '', ms: 0 };
    } catch (error) {
      return { message: (error as Error).message, ms: performance.now() - stopped };
    } finally {
      host.dispose();
    }
  },

  /** 逐帧渲染的耗时（毫秒，含读回），先画 warm 帧预热 */
  async compTiming(code: string, scenario: string, output: OutputSettings, quality: FrameQuality, warm: number, frames: number) {
    const { host, loaded } = await exportHost(code, scenario, output);
    try {
      const ms: number[] = [];
      for (let i = -warm; i < frames; i++) {
        const start = performance.now();
        await host.renderFrame(Math.max(0, i) % output.fps, quality);
        if (i >= 0) ms.push(performance.now() - start);
      }
      return { ms, warnings: loaded.warnings };
    } finally {
      host.dispose();
    }
  },

  /** 一帧存成 PNG（base64）：截图用 */
  async compPng(code: string, scenario: string, output: OutputSettings, quality: FrameQuality, index: number) {
    const { host } = await exportHost(code, scenario, output);
    try {
      const buf = await host.renderFrame(index, quality);
      const canvas = new OffscreenCanvas(output.width, output.height);
      canvas.getContext('2d')!.putImageData(new ImageData(new Uint8ClampedArray(buf), output.width, output.height), 0, 0);
      const bytes = new Uint8Array(await (await canvas.convertToBlob({ type: 'image/png' })).arrayBuffer());
      let s = '';
      for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
      return btoa(s);
    } finally {
      host.dispose();
    }
  },

  /** 动画文档（补上缺省的头）生成的模板源码，交给这里的其他函数画 */
  animCode(layers: unknown[], extra: Record<string, unknown> = {}) {
    return Promise.resolve(animationTemplateCode(AnimationDocSchema.parse({ ...newAnimationDoc('Scene', 'B'), layers, ...extra })));
  },

  /** 两份模板源码同一帧逐字节比较 */
  compCompareCode(a: string, b: string, output: OutputSettings, quality: FrameQuality, indices: number[]) {
    return compareHosts([a, ''], [b, ''], output, quality, indices);
  },

  /** 两个场景同一帧逐字节比较（例如原位显示的合成与直接画）：每帧不同的字节数和最大差 */
  compCompare(code: string, a: string, b: string, output: OutputSettings, quality: FrameQuality, indices: number[]) {
    return compareHosts([code, a], [code, b], output, quality, indices);
  },

  /** 编辑模型的形状：只交形状和像素时的画面，要和存下来再装载的一模一样；清掉以后还原 */
  async compShape(code: string, savedCode: string, output: OutputSettings, layer: string, model: unknown, image: { width: number; height: number; pixels: number[] }, points: [number, number][]) {
    const canvas = document.createElement('canvas');
    document.body.append(canvas);
    const preview = await EngineHost.create({ mode: 'preview', canvas, resolveResource: fakeResolveResource, strictDeterminism: true });
    try {
      await preview.resize(output.width, output.height);
      const load = (c: string) => preview.load({ manifest, code: c, params: { scenario: '' }, output, resourceStamp: FAKE_STAMP });
      const same = (a: Uint8Array, b: Uint8Array) => a.every((v, i) => v === b[i]);
      await load(code);
      const before = await preview.readPreview(0);
      await preview.setPaint({ layers: [layer], yaw: 0, pitch: 0, images: [{ id: 'model-texture:0', width: image.width, height: image.height, pixels: new Uint8Array(image.pixels) }], model });
      const live = await preview.readPreview(0);
      const hits = await preview.pickPaint({ layer, t: 0, points: points.map(([x, y]) => [(x + 0.5) / output.width, (y + 0.5) / output.height] as [number, number]) });
      await preview.setPaint(null);
      const after = await preview.readPreview(0);
      await load(savedCode);
      const saved = await preview.readPreview(0);
      return { changed: !same(before, live), restored: same(before, after), matches: same(live, saved), hits };
    } finally {
      preview.dispose();
      canvas.remove();
    }
  },
  /** T-MDL-64：几份内容各自的骨骼在画面上的位置 */
  async compRig(codes: string[], output: OutputSettings, layer: string, point?: [number, number]) {
    const canvas = document.createElement('canvas');
    document.body.append(canvas);
    const preview = await EngineHost.create({ mode: 'preview', canvas, resolveResource: fakeResolveResource, strictDeterminism: true });
    try {
      await preview.resize(output.width, output.height);
      const out = [];
      for (const code of codes) {
        await preview.load({ manifest, code, params: { scenario: '' }, output, resourceStamp: FAKE_STAMP });
        out.push(await preview.rig({ layer, t: 0, ...(point ? { point } : {}) }));
      }
      return out;
    } finally {
      preview.dispose();
      canvas.remove();
    }
  },
  /**
   * T-MDL-20、T-MDL-21、T-MDL-30：对每个点求出贴图像素，再换上“全黑、只有这个像素是洋红”的贴图，读回这个点画出来的颜色；
   * bystander 是另一个玩家身上的一点，编辑中和取消后都该不变
   */
  async compPaint(code: string, output: OutputSettings, layer: string, t: number, points: [number, number][], bystander: [number, number], yaw = 0, pitch = 0) {
    const canvas = document.createElement('canvas');
    document.body.append(canvas);
    const preview = await EngineHost.create({ mode: 'preview', canvas, resolveResource: fakeResolveResource, strictDeterminism: true });
    try {
      await preview.resize(output.width, output.height);
      await preview.load({ manifest, code, params: { scenario: '' }, output, resourceStamp: FAKE_STAMP });
      const colour = (p: Uint8Array, [x, y]: [number, number]) => Array.from(p.subarray((y * output.width + x) * 4, (y * output.width + x) * 4 + 4));
      const before = await preview.readPreview(t);
      const source = await preview.paintSource(layer);
      const set = (magenta?: [string, number, number]) =>
        preview.setPaint({
          layers: [layer],
          yaw,
          pitch,
          images: source.map(({ id, width, height }) => {
            const pixels = new Uint8Array(width * height * 4);
            for (let i = 3; i < pixels.length; i += 4) pixels[i] = 255;
            if (magenta?.[0] === id) pixels.set([255, 0, 255, 255], (magenta[2] * width + magenta[1]) * 4);
            return { id, width, height, pixels };
          }),
        });
      await set();
      const picked = await preview.pickPaint({ layer, t, points: points.map(([x, y]) => [(x + 0.5) / output.width, (y + 0.5) / output.height] as [number, number]) });
      const results = [];
      for (const [k, hits] of picked.entries()) {
        const near = hits[0];
        if (!near) {
          results.push({ hits, painted: null, bystander: null });
          continue;
        }
        await set(near);
        const p = await preview.readPreview(t);
        results.push({ hits, painted: colour(p, points[k]!), bystander: colour(p, bystander) });
      }
      await preview.setPaint(null);
      const after = await preview.readPreview(t);
      return { source: source.map(({ id, width, height }) => ({ id, width, height })), before: colour(before, bystander), results, restored: before.every((v, i) => v === after[i]) };
    } finally {
      preview.dispose();
      canvas.remove();
    }
  },

  /** T-MDL-71：在画面的这几点上右键，各拿到哪几张贴图；不给点时的张数 */
  async compPaintKinds(code: string, output: OutputSettings, layer: string, points: [number, number][]) {
    const canvas = document.createElement('canvas');
    const preview = await EngineHost.create({ mode: 'preview', canvas, resolveResource: fakeResolveResource, strictDeterminism: true });
    try {
      await preview.resize(output.width, output.height);
      await preview.load({ manifest, code, params: { scenario: '' }, output, resourceStamp: FAKE_STAMP });
      const kinds = [];
      for (const [x, y] of points) kinds.push((await preview.paintSource(layer, { t: 0, point: [(x + 0.5) / output.width, (y + 0.5) / output.height] })).map((i) => i.id).sort());
      return { kinds, all: (await preview.paintSource(layer)).length };
    } finally {
      preview.dispose();
    }
  },

  /** 预览画布读回（预乘 alpha）与导出（直通 alpha）在同一 t、同一分辨率、N = 1 时比较：alpha 和预乘域的最大差 */
  async compPreviewVsExport(code: string, scenario: string, output: OutputSettings, indices: number[], shader?: LoadRequest['shader']) {
    const canvas = document.createElement('canvas');
    document.body.append(canvas);
    const preview = await EngineHost.create({ mode: 'preview', canvas, resolveResource: fakeResolveResource, strictDeterminism: true });
    const { host } = await exportHost(code, scenario, output, shader);
    try {
      await preview.resize(output.width, output.height);
      await preview.load({ manifest, code, params: { scenario }, output, resourceStamp: FAKE_STAMP, ...(shader && { shader }) });
      const results: { index: number; alpha: number; premul: number; nonEmpty: number }[] = [];
      for (const index of indices) {
        const p = await preview.readPreview(index / output.fps);
        const e = await host.renderFrame(index, { subframes: 1, shutterAngle: 180 });
        let alpha = 0;
        let premul = 0;
        let nonEmpty = 0;
        for (let k = 0; k < e.length; k += 4) {
          const a = e[k + 3]!;
          if (a > 0) nonEmpty++;
          alpha = Math.max(alpha, Math.abs(a - p[k + 3]!));
          for (let c = 0; c < 3; c++) premul = Math.max(premul, Math.abs(Math.round((e[k + c]! * a) / 255) - p[k + c]!));
        }
        results.push({ index, alpha, premul, nonEmpty });
      }
      return results;
    } finally {
      preview.dispose();
      host.dispose();
      canvas.remove();
    }
  },
};
