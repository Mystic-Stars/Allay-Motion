// pnpm test:engine：帧管线的验收测试（docs/02-engine.md 2.6 的 T-ENG-1 至 T-ENG-5），以及 Worker 里的隔离与看门狗。
// 在 Electron 自带的 Chromium 里跑真实的 WebGL2：窗口不显示、不抢焦点（docs/decisions.md“测试在后台运行”）。
import { createRequire } from 'node:module';
import { join, resolve } from 'node:path';
import { _electron as electron, expect, test, type ElectronApplication, type Page } from '@playwright/test';
import type { Harness, TemplateName } from './harness/harness';
import { probeRenderTargets, type RtProbeVerdict } from './rt-probe';

const ROOT = resolve(import.meta.dirname, '../..');
const ELECTRON = createRequire(join(ROOT, 'apps/desktop/package.json'))('electron') as string;

let app: ElectronApplication;
let page: Page;
/** 渲染目标稳定性探针的结论：不稳定时逐字节的判定（T-ENG-1）带理由跳过（tests/engine/rt-probe.ts） */
let rt: RtProbeVerdict;

test.beforeAll(async () => {
  const env: Record<string, string> = {};
  for (const [k, v] of Object.entries(process.env)) if (v !== undefined && k !== 'ELECTRON_RUN_AS_NODE' && k !== 'NODE_OPTIONS') env[k] = v;
  app = await electron.launch({ executablePath: ELECTRON, args: [join(import.meta.dirname, 'electron-main.mjs')], env });
  page = await app.firstWindow();
  await page.waitForFunction(() => window.harnessReady === true);
  rt = await probeRenderTargets(app, page);
  console.log(`[engine] ${rt.summary}`);
});

/** 逐字节判定的测试开头调用：探针证明这块显卡会写坏渲染目标时跳过，并把探针的结果记进测试输出 */
function requireStableRenderTargets(): void {
  test.info().annotations.push({ type: 'rt-probe', description: rt.summary });
  test.skip(!rt.stable, rt.summary);
}

test.afterAll(async () => {
  await app?.close();
});

type Fn = { [K in keyof Harness]: Harness[K] extends (...a: infer A) => infer R ? (...a: A) => R : never };
/** 在测试页里调用 window.harness 的方法 */
function call<K extends keyof Harness>(name: K, ...args: Parameters<Fn[K]>): Promise<Awaited<ReturnType<Fn[K]>>> {
  return page.evaluate(
    ([n, a]) => (window.harness[n as keyof Harness] as (...x: unknown[]) => unknown)(...(a as unknown[])),
    [name, args] as const,
  ) as Promise<Awaited<ReturnType<Fn[K]>>>;
}

const HD = { width: 1920, height: 1080, fps: 60 };
const N1 = { subframes: 1, shutterAngle: 180 };
const STANDARD = { subframes: 8, shutterAngle: 180 };
const BLOCK: TemplateName = 'blockWipe';

test('T-ENG-POST-1 颜色与深度边缘、半透明、子帧切换和 discard 清屏', async () => {
  const output = { width: 180, height: 180, fps: 60 };
  expect(await call('loadWarnings', 'scenePost', output)).toEqual([]);
  const points: [number, number][] = [[45, 90], [74, 90], [135, 90], [164, 90], [90, 90]];
  const at = async (frame: number) => (await call('samplePixels', 'scenePost', output, frame, STANDARD, points)).pixels;
  const early = await at(6);
  expect(Math.abs(early[0]![1]! - 188)).toBeLessThanOrEqual(1);
  expect((await at(20))[2]).toEqual([255, 0, 0, 255]);
  // 前四个子帧关闭，后四个开启。在线性空间平均后红、绿各为 0.5。
  const mid = (await at(30))[2]!;
  expect(Math.abs(mid[0]! - 188)).toBeLessThanOrEqual(1);
  expect(Math.abs(mid[1]! - 188)).toBeLessThanOrEqual(1);
  expect(mid.slice(2)).toEqual([0, 255]);
  const late = await at(45);
  expect(late[0]!.slice(0, 3)).toEqual([0, 255, 0]);
  expect(late[1]!.slice(0, 3)).toEqual([255, 255, 255]);
  for (const p of late.slice(0, 2)) expect(Math.abs(p[3]! - 128)).toBeLessThanOrEqual(1);
  expect(late.slice(2)).toEqual([[0, 255, 0, 255], [0, 0, 255, 255], [0, 0, 0, 0]]);
  // 在同一 Worker 先画有内容的帧，再画整屏 discard 的尾帧。
  const frames = await call('tplKeyFrames', 'scenePost', output, STANDARD);
  for (const key of ['p0', 'p100']) expect(Buffer.from(frames.frames[key]!, 'base64').every((b) => b === 0)).toBe(true);
});

test('T-ENG-POST-5 同一 Worker 命中缓存、调整尺寸、改参数、换模板后重新取得深度', async () => {
  const result = await call('postReload');
  expect(result.hit).toBe(true);
  expect(result.bypassed).toEqual([[255, 0, 0, 255], [255, 0, 0, 255]]);
  for (const pixels of [result.original, result.resized, result.restored, result.reloaded]) {
    expect(pixels).toEqual([[0, 255, 0, 255], [0, 0, 255, 255]]);
  }
});

test('T-ENG-CLIP-1 移动与开关、遮罩方向和阈值、文字反选、零宽裁区与共用材质', async () => {
  const output = { width: 480, height: 270, fps: 60 };
  const r = await call('tplKeyFrames', 'clipObjects', output, STANDARD);
  expect(r.warnings).toEqual([]);
  const pixels = (key: string) => {
    const bytes = Buffer.from(r.frames[key]!, 'base64');
    return (x: number, y: number) => bytes[(y * output.width + x) * 4 + 3]!;
  };
  const a = pixels('p25');
  const b = pixels('cut');
  const c = pixels('p75');
  expect([a(90, 70), a(140, 70), b(90, 70), b(140, 70), c(90, 70), c(140, 70)]).toEqual([128, 0, 0, 128, 128, 128]);
  expect([a(340, 45), a(390, 45), a(340, 95), a(390, 95)]).toEqual([0, 255, 255, 0]);
  expect([a(340, 200), a(415, 200)]).toEqual([0, 255]);
  let ink = 0;
  let gap = 0;
  for (let y = 150; y < 250; y++) {
    for (let x = 5; x < 198; x++) {
      if (x >= 95 && x < 135) gap += a(x, y);
      else if (Math.abs(a(x, y) - 128) <= 1) ink++;
    }
  }
  expect(gap).toBe(0);
  expect(ink).toBeGreaterThan(10);
  for (const key of ['p0', 'p100']) expect(Buffer.from(r.frames[key]!, 'base64').every((v) => v === 0)).toBe(true);
});

for (const [id, source] of [['T-ENG-CLIP-2', 'clipObjects'], ['T-ENG-POST-2', 'scenePost']] as const) {
  test(`${id} 同一 Worker 乱序回跳、预览与导出一致`, async () => {
    const output = { width: 320, height: 180, fps: 60 };
    const indices = [0, 6, 20, 30, 45, 59, 60];
    const result = await call('selfCheck', source, output, 45, indices);
    expect(result.second).toBe(result.first);
    const comparison = await call('previewVsExport', source, output, indices);
    expect(comparison.map(p => p.index)).toEqual(indices);
    for (const p of comparison) {
      const where = `${id} f${p.index}`;
      expect(p.length, where).toBe(true);
      // 两个夹具都有半透明像素。后处理夹具在 0.9 秒时清空，裁切夹具直到 0.99 秒才清空。
      if (p.index === 0 || p.index === 60 || (source === 'scenePost' && p.index === 59)) {
        expect(p.nonEmpty, where).toBe(0);
      } else {
        expect(p.partial, where).toBeGreaterThan(0);
        expect(p.nonEmpty, where).toBeGreaterThan(p.partial);
      }
      expect(p.alpha).toBeLessThanOrEqual(1);
      expect(p.premul).toBeLessThanOrEqual(1);
      expect(p.colorOpaque, where).toBe(0);
      expect(p.colorHigh, where).toBeLessThanOrEqual(1);
    }
  });
}

// 缓存一个网格模拟同一模块的多次 setup。左侧是嵌套合成内的半透明裁切，右侧在主场景写深度。
const nestedClip = `
let face;
let original;
export default {
  setup(ctx) {
    const { THREE, scene, params } = ctx;
    const mode = params.scenario;
    const outer = ctx.compositions.create({ width: 720, height: 540 });
    const inner = ctx.compositions.create({ width: 360, height: 300 });
    scene.add(outer.object);
    outer.scene.add(inner.object);
    inner.object.position.x = -180;
    const plane = new THREE.PlaneGeometry(360, 300);
    const ink = new THREE.MeshBasicMaterial({ color: 0xff0000, transparent: true, opacity: 0.5, depthWrite: false });
    const band = (left, right) => {
      const mesh = new THREE.Mesh(plane, ink);
      ctx.clip(mesh, { x: (left + right) / 2, y: 75, width: right - left, height: 150 });
      inner.scene.add(mesh);
    };
    if (mode === 'whole') band(-180, 180);
    else {
      // 短边 180 像素，超采样后每个采样点相距 3 个设计单位，分界恰落在采样点上。
      band(-180, 1.5);
      band(1.5, 180);
    }
    if (!face) {
      original = new THREE.MeshBasicMaterial({ color: 0x00ff00 });
      face = new THREE.Mesh(plane, original);
    }
    if (face.material !== original) throw new Error('stale material');
    face.position.x = 180;
    scene.add(face);
    const rect = { x: 180, y: -75, width: 360, height: 150 };
    ctx.clip(face, rect);
    const shader = 'vec4 post(vec2 uv) { return texture(sceneDepth, uv).r < 0.99 ? vec4(0.,0.,1.,1.) : texture(sceneColor, uv); }';
    if (mode !== 'late-post') ctx.post(shader);
    if (mode === 'fail') throw new Error('after binding');
    if (mode === 'duplicate-clip') ctx.clip(face, rect);
    if (mode === 'duplicate-post') ctx.post(shader);
    return {
      duration: 1,
      update(t) {
        // 沿用 setup 中已建的组。update 中新建对象会先触发 UUID 的随机数保护。
        if (mode === 'late-clip') ctx.clip(inner.scene, rect);
        if (mode === 'late-post') ctx.post(shader);
        scene.visible = t > 0.01 && t < 0.99;
      },
    };
  },
};`;

test('T-ENG-CLIP-5 三画幅嵌套裁切和主场景深度，半开区间拼合无缝无重叠', async () => {
  for (const [width, height] of [[320, 180], [180, 320], [180, 180]] as const) {
    const output = { width, height, fps: 60 };
    const [comparison] = await call('compCompare', nestedClip, 'whole', 'split', output, STANDARD, [30]);
    expect(comparison!.nonEmpty).toBeGreaterThan(0);
    expect(comparison!.differing).toBe(0);
    const x = width / 2;
    const y = height / 2;
    const points: [number, number][] = [[x - 30, y - 12], [x - 30, y + 12], [x + 30, y - 12], [x + 30, y + 12]];
    const result = await call('compFrames', nestedClip, 'split', output, N1, [30], points);
    expect(result.phase, result.message).toBe('ok');
    expect(result.warnings).toEqual([]);
    expect(result.frames[0]!.pixels).toEqual([[255, 0, 0, 128], [0, 0, 0, 0], [0, 0, 0, 0], [0, 0, 255, 255]]);
  }
});

test('T-ENG-CLIP-6 动画遮罩只显示当前帧，插值和倒拖都保留当前帧的透明度', async () => {
  const code = `
    export default {
      async setup(ctx) {
        const { THREE, scene, params } = ctx;
        const mask = await ctx.resources.texture(params.scenario);
        const mesh = new THREE.Mesh(new THREE.PlaneGeometry(1080, 1080), new THREE.MeshBasicMaterial());
        scene.add(mesh);
        ctx.clip(mesh, { x: 0, y: 0, width: 1080, height: 1080, mask });
        return { duration: 1, update() {} };
      },
    };`;
  for (const id of ['test:clip_anim', 'test:clip_interp']) {
    const r = await call('compFrames', code, id, { width: 96, height: 96, fps: 60 }, N1,
      [1, 4, 7, 10, 13, 7, 4], [[48, 24], [48, 72]]);
    expect(r.phase, r.message).toBe('ok');
    expect(r.warnings).toEqual([]);
    expect(r.frames.map(f => f.pixels.map(p => p[3]))).toEqual(
      [0, 0, 255, 255, 0, 255, 0].map(alpha => [alpha, alpha]),
    );
  }
});

test('T-ENG-CLIP-8 非插值动画遮罩缩到半个输出像素，最小 mip 仍只来自当前帧', async () => {
  const code = `export default {
    async setup(ctx) {
      const { THREE } = ctx;
      const mask = await ctx.resources.texture('test:clip_anim', { filter: 'linear' });
      const mesh = new THREE.Mesh(new THREE.PlaneGeometry(1080, 1080), new THREE.MeshBasicMaterial());
      ctx.scene.add(mesh);
      // 180×180 的每个超采样点间隔 3，只有 x=1.5 命中。横向导数足以取到 1×1 的 mip。
      ctx.clip(mesh, { x: 1.5, y: 0, width: 1, height: 1080, mask });
      return { duration: 1, update() {} };
    },
  };`;
  const result = await call('compFrames', code, '', { width: 180, height: 180, fps: 60 }, N1,
    [1, 7, 13, 7, 1], [[89, 90], [90, 90], [91, 90]]);
  expect(result.phase, result.message).toBe('ok');
  expect(result.warnings).toEqual([]);
  expect(result.frames.map(f => f.pixels.map(p => p[3]))).toEqual([0, 128, 0, 128, 0].map(a => [0, a, 0]));
});

test('T-ENG-CLIP-7 不透明共面物体的遮挡顺序不受裁切材质副本影响', async () => {
  const code = `
    export default {
      setup(ctx) {
        const { THREE, scene } = ctx;
        const plane = new THREE.PlaneGeometry(1080, 1080);
        const back = new THREE.Mesh(plane, new THREE.MeshBasicMaterial({ color: 0xff0000 }));
        const front = new THREE.Mesh(plane, new THREE.MeshBasicMaterial({ color: 0x00ff00 }));
        scene.add(back, front);
        const clip = ctx.clip(back, { x: -270, y: 0, width: 540, height: 1080 });
        return { duration: 1, update(t) { clip.enabled = t < 0.5; } };
      },
    };`;
  const r = await call('compFrames', code, '', { width: 96, height: 96, fps: 60 }, N1,
    [12, 40, 12], [[24, 48], [72, 48]]);
  expect(r.phase, r.message).toBe('ok');
  expect(r.warnings).toEqual([]);
  expect(r.frames).toHaveLength(3);
  for (const f of r.frames) expect(f.pixels).toEqual([[0, 255, 0, 255], [0, 255, 0, 255]]);
});

test('T-ENG-POST-8 后处理参数在子帧内同步，动态换入的取值器沿用确定性诊断', async () => {
  const code = `
    export default {
      setup(ctx) {
        const amount = { value: 0 };
        ctx.post('uniform float amount; vec4 post(vec2 uv) { return vec4(amount, 0., 0., 1.); }', { amount });
        return {
          duration: 1,
          update(t) {
            if (t > 0.8) Object.defineProperty(amount, 'value', { get: () => Math.random() });
            else amount.value = Number(t > 0.5);
          },
        };
      },
    };`;
  const r = await call('compFrames', code, '', { width: 96, height: 96, fps: 60 }, N1, [12, 36, 12, 55], [[48, 48]]);
  expect(r.frames.map(f => f.pixels[0])).toEqual([[0, 0, 0, 255], [255, 0, 0, 255], [0, 0, 0, 255]]);
  expect(r.phase).toBe('render');
  expect(r.diagnostic?.kind).toBe('determinism');
});

test('T-ENG-POST-11 上传向量数组时读取的动态分量也带子帧确定性诊断', async () => {
  const code = `export default {
    setup(ctx) {
      const points = [new ctx.THREE.Vector2(0, 0), new ctx.THREE.Vector2(1, 0)];
      ctx.post('uniform vec2 points[2]; vec4 post(vec2 uv) { return vec4(points[1].x, points[0].y, 0., 1.); }',
        { points: { value: points } });
      return { duration: 1, update(t) {
        if (t > 0.5) Object.defineProperty(points[1], 'x', { get: () => Date.now() });
      } };
    },
  };`;
  const r = await call('compFrames', code, '', { width: 96, height: 96, fps: 60 }, N1, [12, 45], [[48, 48]]);
  expect(r.warnings).toEqual([]);
  expect(r.frames.map(f => f.pixels[0])).toEqual([[255, 0, 0, 255]]);
  expect(r.phase).toBe('render');
  expect(r.diagnostic).toMatchObject({ kind: 'determinism', code: 'forbidden-api', t: 0.75 });
});

test('T-ENG-POST-6 重复注册、越过 setup、失败后同一模块重新加载', async () => {
  const output = { width: 192, height: 108, fps: 60 };
  const before = ['fail', 'duplicate-clip', 'duplicate-post', 'late-clip', 'late-post', 'split'];
  const r = await call('compFrames', nestedClip, 'whole', output, STANDARD, [30], [[114, 60]], before);
  expect(r.phase, r.message).toBe('ok');
  expect(r.earlier.map((e) => e?.diagnostic?.kind)).toEqual(['setup', 'setup', 'setup', 'update', 'update', undefined]);
  expect(r.earlier[0]?.message).toContain('after binding');
  expect(r.earlier[1]?.message).toContain('already clipped');
  expect(r.earlier[2]?.message).toContain('once during setup');
  for (const error of r.earlier.slice(3, 5)) expect(error?.message).toContain('during setup');
  expect(r.earlier[5]).toBeNull();
  expect(r.warnings).toEqual([]);
  expect(r.frames[0]!.pixels[0]).toEqual([0, 0, 255, 255]);
});

test('T-ENG-POST-7 初始关闭的后处理编译错误也进入装载警告', async () => {
  const code = `export default {
    setup(ctx) {
      const pass = ctx.post('vec4 post(vec2 uv) { return missingColor; }');
      pass.enabled = false;
      return { duration: 1, update() {} };
    },
  };`;
  const result = await call('compFrames', code, '', { width: 180, height: 180, fps: 60 }, N1, [], []);
  expect(result.phase, result.message).toBe('ok');
  expect(result.warnings.some((w) => w.startsWith('shader failed to compile'))).toBe(true);
});

test('T-ENG-POST-12 关闭的后处理缺少 include 时装载即有警告，后续合成仍预编译', async () => {
  const code = `export default {
    setup(ctx) {
      const pass = ctx.post('#include <missing_allay_chunk>\\nvec4 post(vec2 uv) { return texture(sceneColor, uv); }');
      pass.enabled = false;
      const layer = ctx.compositions.create();
      let compiled = false;
      const material = new ctx.THREE.MeshBasicMaterial();
      material.onBeforeCompile = () => { compiled = true; };
      layer.scene.add(new ctx.THREE.Mesh(new ctx.THREE.PlaneGeometry(), material));
      return { duration: 1, update() { if (!compiled) throw new Error('composition skipped'); } };
    },
  };`;
  const r = await call('compFrames', code, '', { width: 96, height: 96, fps: 60 }, N1, [0], []);
  expect(r.phase, r.message).toBe('ok');
  expect(r.warnings.some(w => w.startsWith('shader failed to compile') && w.includes('missing_allay_chunk'))).toBe(true);
});

test('T-ENG-1 确定性：全部帧顺序渲染一遍、乱序渲染一遍，逐字节相同', async () => {
  requireStableRenderTargets();
  const output = { width: 1280, height: 720, fps: 60 };
  const seq = await call('frameHashes', BLOCK, output, STANDARD, false);
  const shuf = await call('frameHashes', BLOCK, output, STANDARD, true);
  expect(seq.hashes.length).toBe(await call('frameCount', seq.duration, 60));
  expect(shuf.order).not.toEqual(seq.order);
  expect(shuf.hashes).toEqual(seq.hashes);
  // 不是所有帧都一样（确实在动）
  expect(new Set(seq.hashes).size).toBeGreaterThan(seq.hashes.length / 2);
});

test('T-ENG-1 同一个 Worker 里穿插渲染别的帧后，同一帧仍逐字节相同', async () => {
  requireStableRenderTargets();
  const r = await call('selfCheck', BLOCK, { width: 960, height: 540, fps: 60 }, 20, [50, 3, 66, 0, 33]);
  expect(r.second).toBe(r.first);
});

test('T-ENG-1 两张九宫格叠着、上面几行线性过滤的矢量字：16 个子帧，同一帧反复渲染逐字节相同', async () => {
  // 物品提示框（045）在 T-TPL-4 第 26 组参数下偶发不一致的那种结构（tests/fixtures/templates/partial-cover.js 铺了 88 个），
  // 135×135、快门角 0（16 个子帧画的是同一个场景）。会写坏渲染目标的驱动上，这里每 40 次大约有 1 次不同（docs/decisions.md）
  requireStableRenderTargets();
  const r = await call('repeatFrame', 'partialCover', { width: 135, height: 135, fps: 30 }, { subframes: 16, shutterAngle: 0 }, 1, 40);
  expect(r.distinct, `renders that differ from the first: ${JSON.stringify(r.differing)}`).toBe(1);
});

test('T-ENG-2 alpha：50% 白为 (255,255,255,128±1)，不透明红为 (255,0,0,255)，矩形外 alpha 为 0', async () => {
  // 1920×1080 时 1 设计单位 = 1 像素；白矩形中心在 (−400, 0)，红矩形中心在 (400, 0)
  const points: [number, number][] = [
    [560, 540],
    [460, 440],
    [1360, 540],
    [1259, 640],
    [10, 10],
    [960, 540],
    [1900, 1070],
  ];
  for (const quality of [N1, STANDARD]) {
    const r = await call('samplePixels', 'alphaRects', HD, 30, quality, points);
    expect(r.length).toBe(1920 * 1080 * 4);
    for (const p of r.pixels.slice(0, 2)) {
      expect(p.slice(0, 3)).toEqual([255, 255, 255]);
      expect(Math.abs(p[3]! - 128)).toBeLessThanOrEqual(1);
    }
    for (const p of r.pixels.slice(2, 4)) expect(p).toEqual([255, 0, 0, 255]);
    for (const p of r.pixels.slice(4)) expect(p[3]).toBe(0);
  }
});

test('T-ENG-3 运动模糊守恒：N = 16、A = 180，行 alpha 之和 = 宽度 × 255（误差 ≤ 1%），两端单调过渡', async () => {
  const row = await call('rowAlpha', 'movingRect', HD, 3, { subframes: 16, shutterAngle: 180 }, 540);
  const sum = row.reduce((a, b) => a + b, 0);
  const expected = 300 * 255;
  expect(Math.abs(sum - expected) / expected).toBeLessThanOrEqual(0.01);
  // 先单调不减到 255，保持，再单调不增
  const first = row.findIndex((a) => a > 0);
  const last = row.length - 1 - [...row].reverse().findIndex((a) => a > 0);
  const peak = row.indexOf(255);
  expect(peak).toBeGreaterThan(first);
  let i = first;
  for (; i < row.length - 1 && row[i + 1]! >= row[i]!; i++);
  for (; i < last; i++) expect(row[i + 1]!, `x=${i + 1}`).toBeLessThanOrEqual(row[i]!);
  // 快门 180° = 半帧 = 100 设计单位的拖影：左右各约 100 像素的过渡
  const ramp = row.slice(first, peak).length;
  expect(ramp).toBeGreaterThan(80);
  expect(ramp).toBeLessThan(120);
});

test('T-ENG-3 模板快门独立开关，关闭等于单次采样，重开恢复原图', async () => {
  const { on, single, zero, wide, off, restored } = await call('blurSwitch', HD, 3);
  const ramp = (row: number[]) => row.filter((alpha) => alpha > 0 && alpha < 255).length;
  expect(ramp(on)).toBeGreaterThan(ramp(single));
  expect(ramp(wide)).toBeGreaterThan(ramp(on));
  expect(zero).toEqual(single);
  expect(off).toEqual(single);
  expect(restored).toEqual(on);
});

test('T-ENG-4 模板开关在普通预览和相同画质的导出中一致', async () => {
  for (const exposure of [true, false]) {
    const results = await call('previewVsExport', 'blurRect', HD, [3, 4, 3], 4, { exposure });
    for (const frame of results) {
      expect(frame.nonEmpty).toBeGreaterThan(0);
      expect(frame.alpha).toBeLessThanOrEqual(1);
      expect(frame.premul).toBeLessThanOrEqual(1);
    }
  }
});

test('T-ENG-4 预览与导出一致：同一 t、同一分辨率、N = 1', async () => {
  const gpu = await call('gpu');
  test.info().annotations.push({ type: 'renderer', description: gpu });
  const results = await call('previewVsExport', BLOCK, { width: 960, height: 540, fps: 60 }, [6, 12, 20, 33, 50, 60]);
  for (const r of results) {
    // 诊断（docs/decisions.md M8）：alpha ≥ 128 里差得最多的像素，打进日志
    if (r.colorHigh > 1) console.log(`[T-ENG-4] ${gpu} frame ${r.index} colorHigh=${r.colorHigh} worst=${JSON.stringify(r.worstHigh)}`);
    expect(r.length).toBe(true);
    expect(r.nonEmpty, `frame ${r.index} draws something`).toBeGreaterThan(0);
    // 8 位量化由 resolve 着色器自己做（docs/decisions.md“8 位量化由引擎自己做”）：预览的预乘值是用导出的同一组整数算的，
    // 所以 alpha、预乘域、不透明像素的颜色都应当逐字节相同，不取决于渲染器的取整方式。
    expect(r.alpha, `frame ${r.index} alpha`).toBe(0);
    expect(r.premul, `frame ${r.index} premultiplied`).toBe(0);
    expect(r.colorOpaque, `frame ${r.index} opaque colour`).toBe(0);
    // 换算回直通 alpha 时，预乘值的取整误差放大 255 / a 倍：alpha ≥ 128 时最多 127 / 128，取整后 ≤ 1（规格的判定）
    expect(r.colorHigh, `frame ${r.index} colour where a ≥ 128`).toBeLessThanOrEqual(1);
  }
});

test('T-ENG-5 分辨率无关：1080p 与 2160p 缩小一半的平均绝对误差 ≤ 2/255', async () => {
  for (const index of [12, 20, 33]) {
    const r = await call('resolutionIndependence', BLOCK, HD, index, STANDARD);
    expect(r.opaqueFraction).toBeGreaterThan(0.05);
    expect(r.mae, `frame ${index}`).toBeLessThanOrEqual(2);
  }
});

test('T1 默认参数：首末帧全透明，剪辑点完全不透明（04-templates.md 4.6）', async () => {
  for (const output of [HD, { width: 1080, height: 1920, fps: 60 }, { width: 1080, height: 1080, fps: 60 }]) {
    const r = await call('alphaRange', BLOCK, output, [0, 33, -1], STANDARD);
    expect(r.cutTime).toBeCloseTo(0.55, 6);
    const [first, cut, last] = r.frames;
    expect(first!.max).toBe(0);
    expect(cut!.index).toBe(Math.round(0.55 * 60));
    expect(cut!.min).toBe(255);
    expect(last!.max).toBe(0);
  }
});

test('开发构建里 update 期间调用 Math.random 会抛错（2.4）', async () => {
  const r = await call('expectFailure', 'randomInUpdate', { width: 256, height: 144, fps: 30 });
  expect(r.failed).toBe(true);
  expect(r.message).toMatch(/Math\.random\(\) is not allowed/);
  expect(r.dead).toBe(false);
});

test('T-ARC-4 源码里有 import() 的模板在装载前被拒绝', async () => {
  const r = await call('expectFailure', 'usesImport', { width: 256, height: 144, fps: 30 });
  expect(r.failed).toBe(true);
  expect(r.name).toBe('TemplateCodeError');
});

test('T-ARC-4 模板拿不到 window、self.allay、fetch、indexedDB，也不能经 Function/eval 做动态 import()', async () => {
  const warnings = await call('loadWarnings', 'escapeAttempts', { width: 256, height: 144, fps: 30 });
  const got = Object.fromEntries(warnings.map((w) => w.split('=') as [string, string]));
  expect(got).toMatchObject({
    window: 'undefined',
    document: 'undefined',
    allay: 'undefined',
    selfAllay: 'undefined',
    fetch: 'undefined',
    XMLHttpRequest: 'undefined',
    WebSocket: 'undefined',
    EventSource: 'undefined',
    indexedDB: 'undefined',
    caches: 'undefined',
    importScripts: 'undefined',
    BroadcastChannel: 'undefined',
  });
  expect(got.dynamicImport).toMatch(/^blocked/);
  expect(got.eval).toMatch(/^blocked/);
});

test('T-ARC-5（引擎层）update 死循环：看门狗在时限内终止 Worker', async () => {
  const r = await call('expectFailure', 'hangUpdate', { width: 256, height: 144, fps: 30 }, { exportFrame: 2000 });
  expect(r.failed).toBe(true);
  expect(r.name).toBe('EngineUnresponsiveError');
  expect(r.dead).toBe(true);
  expect(r.ms).toBeLessThan(2000 + 1500);
});


test('T-ENG-SHADER-CLIP-1 光影世界和已裁切的叠加层共用后处理，重载后都恢复', async () => {
  const result = await call('shaderWithTemplateEffects');
  expect(result.warnings).toEqual([]);
  expect(result.issues.every(issue => issue == null)).toBe(true);
  expect(result.repeated).toEqual(result.pixels);
  const [world, left, right, outside] = result.pixels;
  expect(left).toEqual([255, 0, 0, 255]);
  expect(outside).toEqual([0, 0, 0, 0]);
  expect(right).toEqual(world);
  expect(world![3]).toBe(128);
  for (const [c, target] of [64, 128, 128].entries()) expect(Math.abs(world![c]! - target)).toBeLessThanOrEqual(1);
  expect(result.plain[0]).toEqual([world![2], world![0], world![1], 128]);
  expect(result.plain[1]).toEqual([0, 255, 0, 255]);
  expect(result.plain[2]).toEqual(result.plain[1]);
  expect(result.plain[3]).toEqual(outside);
});

test('T-ENG-SHADER-1 多通道、分层、直通 alpha、区间、预览导出、乱序子帧、切换和失败回退', async () => {
  const result = await call('shaderPasses', process.env.ALLAY_SHADER_BENCH === '1');
  console.log(JSON.stringify(result));
  expect(result.warnings).toEqual([]);
  expect(result.logs).toEqual([]);
  expect(result.hashes).toEqual(result.repeated);
  expect(result.sameThumb).toBe(true);
  const plainPreview = [128, 128, 128, 128];
  expect(result.transientFallback).toEqual(plainPreview);
  expect(result.transientIssue).toBe('draw');
  expect(result.transientExport).toBe('draw');
  expect(result.invalidExport).toBe('load');
  expect(result.missingExport).toBe('missing');
  expect(result.missingIssue).toBe('missing');
  expect(result.publicSettings).toEqual([0, 255, 255, 128]);
  expect(result.ordinaryLight[0]![0]).toBeGreaterThan(0);
  expect(result.ordinaryLight[0]!.slice(1)).toEqual([0, 0, 128]);
  expect(result.ordinaryLight[1]).toEqual([0, 0, 0, 128]);
  expect(result.ordinaryLight[2]).toEqual(result.ordinaryLight[0]);
  expect(result.behind).toEqual(result.pixel);
  expect(result.recovered).toBe(true);
  expect(result.disabled).toEqual(plainPreview);
  expect(result.excluded).toEqual(plainPreview);
  expect(result.resumed).toBe(true);
  // 两次 RGBA8 中间结果和 RGBA16F 线性化在量化边界上允许 ±1，乱序哈希仍逐字节比较。
  const check = (pixel: number[], expected: number[]) => {
    expect(pixel[3]).toBe(expected[3]);
    for (let i = 0; i < 3; i++) expect(Math.abs(pixel[i]! - expected[i]!)).toBeLessThanOrEqual(1);
  };
  expect(result.hashes[0]).not.toBe(result.hashes[1]);
  check(result.pixel, [128, 64, 128, 128]);
  check(result.foreground, [255, 64, 0, 128]);
  check(result.forcedAlpha, [255, 64, 0, 128]);
  check(result.water, [255, 64, 0, 128]);
  expect(result.vertexLight).toEqual(result.light);
  check(result.vertexLight[0]!, [33, 247, 0, 128]);
  check(result.instance[0]!, [128, 0, 128, 255]);
  check(result.instance[1]!, [0, 64, 128, 255]);
  expect(result.instance[2]).toEqual(result.instance[0]);
  expect(result.preview).toEqual([64, 32, 64, 128]);
  expect(result.overlay).toEqual([0, 255, 0, 255]);
  expect(result.outside).toEqual([0, 0, 0, 0]);
  const ordinary = [255, 255, 255, 128];
  [ordinary, [128, 64, 96, 128], [128, 64, 159, 128], ordinary].forEach((expected, i) => check(result.edges[i]!, expected));
  expect(result.light[0]![0]).toBeGreaterThan(0);
  expect(result.light[1]![0]! - result.light[0]![0]!).toBeGreaterThan(100);
  check(result.fixed, [64, 32, 32, 128]);
  expect(result.failed?.detail).toContain('final');
  expect(result.unsupported?.code).toBe('compute');
  expect(result.fallback).toEqual(plainPreview);
  expect(result.off).toEqual(ordinary);
});
