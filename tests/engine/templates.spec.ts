// pnpm test:engine：内置模板的验收测试（docs/04-templates.md 4.11 的 T-TPL-3、T-TPL-4、T-TPL-5）。
// 资源是测试脚本生成的纯色假资源栈（fake-resources.ts），不含任何原版贴图。窗口不显示、不抢焦点。
//
// 模板多了以后可以只跑一部分（tests/engine/shard.ts）：ALLAY_TPL_SHARD="i/n" 分片，ALLAY_TPL_ONLY="名字,名字" 指定模板。
// 分片只决定跑哪些模板，每个模板的检查不变；n 份合起来是全部。
//
// T-TPL-5 的基准图在 tests/fixtures/baselines/<模板 id>/ 下，由 `pnpm templates:baselines` 重新生成（同一份测试，
// 设 ALLAY_UPDATE_BASELINES=1 时写入而不是比较）。基准图在真实显卡上生成；软件渲染时判定放宽到 4/255（4.11）。
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { join, resolve } from 'node:path';
import { _electron as electron, expect, test, type ElectronApplication, type Page } from '@playwright/test';
import { decodePng, encodePng } from '../../scripts/mascot-bake/png';
import { parseManifest, TemplateManifestSchema, type FrameQuality, type TemplateManifest } from '../../packages/template-sdk/src/index';
import type { Harness } from './harness/harness';
import { prng, randomParamSets } from './random-params';
import { defaultTakes } from './reference-frames';
import { probeRenderTargets, type RtProbeVerdict } from './rt-probe';
import { selectionFromEnv, selectTemplateIds } from './shard';
import { isSoftwareRenderer } from './software';

const ROOT = resolve(import.meta.dirname, '../..');
const ELECTRON = createRequire(join(ROOT, 'apps/desktop/package.json'))('electron') as string;
export const BASELINE_DIR = join(ROOT, 'tests/fixtures/baselines');
const UPDATE = process.env.ALLAY_UPDATE_BASELINES === '1';
const STRESS = process.env.ALLAY_TPL_STRESS === '1';

// 目录规则与 scripts/build-templates.ts 的 templateDirs 一致。收集用例只读清单，不加载打包脚本及其桌面端依赖。
function sourceTemplateIds(): string[] {
  const root = join(ROOT, 'packages/templates');
  const ids: string[] = [];
  for (const dir of readdirSync(root, { withFileTypes: true })) {
    if (!dir.isDirectory() || dir.name.startsWith('_')) continue;
    const file = join(root, dir.name, 'manifest.json');
    if (!existsSync(file)) continue;
    const parsed = parseManifest(JSON.parse(readFileSync(file, 'utf8')));
    if (!parsed.ok) throw new Error(`${file}: ${JSON.stringify(parsed.issues)}`);
    ids.push(parsed.manifest.id);
  }
  return ids;
}

// Playwright 在 beforeAll 前收集用例。筛选时按引擎打包用的完整清单分片，不能只对专项涉及的几个 id 分片。
// 全量时直接注册所有专项，保留缺失的目标，让运行时明确报错。
const selection = selectionFromEnv(process.env);
const selectedIds = selection.shard?.trim() || selection.only?.split(',').some((name) => name.trim() !== '')
  ? new Set(selectTemplateIds(sourceTemplateIds(), selection))
  : undefined;

let app: ElectronApplication;
let page: Page;
/** 这一次要跑的内置模板（全部，或 ALLAY_TPL_SHARD / ALLAY_TPL_ONLY 挑出的那部分） */
let builtins: Record<string, TemplateManifest> = {};
/** 内置模板的总数（不受挑选影响） */
let builtinCount = 0;
/** 渲染目标稳定性探针的结论：不稳定时 T-TPL-3/4 里逐字节的 T-ENG-1 判定带理由跳过，其余判定照常（tests/engine/rt-probe.ts） */
let rt: RtProbeVerdict;

test.beforeAll(async () => {
  const env: Record<string, string> = {};
  for (const [k, v] of Object.entries(process.env)) if (v !== undefined && k !== 'ELECTRON_RUN_AS_NODE' && k !== 'NODE_OPTIONS') env[k] = v;
  app = await electron.launch({ executablePath: ELECTRON, args: [join(import.meta.dirname, 'electron-main.mjs')], env });
  page = await app.firstWindow();
  await page.waitForFunction(() => window.harnessReady === true);
  rt = await probeRenderTargets(app, page);
  console.log(`[templates] ${rt.summary}`);
  const raw = await call('builtins');
  builtinCount = Object.keys(raw).length;
  const selected = selectTemplateIds(Object.keys(raw), selection);
  if (selectedIds) expect(selected, '收集用例与引擎实际选中的模板不一致').toEqual([...selectedIds]);
  builtins = Object.fromEntries(selected.map((id) => [id, TemplateManifestSchema.parse(raw[id])]));
  const details = selectedIds ? `: ${selected.join(', ')}` : '';
  console.log(`[templates] ${selected.length} of ${builtinCount} built-in templates selected${details}`);
});

test.afterAll(async () => {
  await app?.close();
});

type Fn = { [K in keyof Harness]: Harness[K] extends (...a: infer A) => infer R ? (...a: A) => R : never };
function call<K extends keyof Harness>(name: K, ...args: Parameters<Fn[K]>): Promise<Awaited<ReturnType<Fn[K]>>> {
  return page.evaluate(
    ([n, a]) => (window.harness[n as keyof Harness] as (...x: unknown[]) => unknown)(...(a as unknown[])),
    [name, args] as const,
  ) as Promise<Awaited<ReturnType<Fn[K]>>>;
}

const STANDARD: FrameQuality = { subframes: 8, shutterAngle: 180 };
const ASPECTS = [
  { name: '16x9', width: 1920, height: 1080 },
  { name: '9x16', width: 1080, height: 1920 },
  { name: '1x1', width: 1080, height: 1080 },
] as const;

function reportTemplate(id: string, type = 'template'): void {
  const info = test.info();
  if (info.annotations.some((a) => a.type === type && a.description === id)) return;
  info.annotations.push({ type, description: id });
  console.log(`[templates] ${info.title} ${type}=${id}`);
}

// 一行可以是模板 id，也可以是以 id 开头的参数组。同一模板的多组判定都要执行。
function templateTest<T extends string | readonly [string, ...unknown[]]>(
  title: string, cases: readonly T[], check: (item: T) => Promise<void>,
): void {
  const idOf = (item: T) => typeof item === 'string' ? item : item[0];
  const targets = cases.filter((item) => !selectedIds || selectedIds.has(idOf(item)));
  if (targets.length === 0) return;
  test(title, async () => {
    for (const item of targets) {
      const id = idOf(item);
      expect(builtins[id], `缺少专项测试的目标模板 ${id}`).toBeDefined();
      reportTemplate(id);
      await check(item);
    }
  });
}

/** 4.6 第 6 条 */
const DURATION_RANGE = [0.1, 30] as const;

/** 软件渲染（CI 的 WARP）只放宽测试自身的时限（tests/engine/software.ts）；判定和显卡上一样 */
async function rendererRules(): Promise<{ software: boolean; gpu: string }> {
  const gpu = await call('gpu');
  const software = isSoftwareRenderer(gpu);
  return { software, gpu };
}

/**
 * 测试自身的时限按这一份选中的模板数算，每个模板一份预算，不少于原来的数。原来按 6 个模板写死（显卡 600 秒、1800 秒，
 * 软件渲染一小时）；38 个模板分 4 份时 CI 的软件渲染上每份 9–10 个，T-TPL-3、T-TPL-4 都撞了一小时（docs/decisions.md“v0.3.0 的发版准备”）。
 * 预算：显卡上 T-TPL-3 每个 100 秒、T-TPL-4 每个 300 秒（原来的数除以 6）；软件渲染两条都是每个 900 秒（一小时除以 6 再放宽一半）
 */
function perTemplateTimeout(base: number, perTemplate: number): number {
  return Math.max(base, Object.keys(builtins).length * perTemplate);
}

/** 剪辑点没盖满时把位置打进日志（CI 上看是边缘还是内部，docs/decisions.md M8） */
function reportCut(where: string, width: number, height: number, cut: { min: number; below: number; samples: [number, number, number][] } | null | undefined): void {
  if (!cut || cut.min >= 255) return;
  console.log(`[cut<255] ${where} ${width}x${height} below=${cut.below} min=${cut.min} samples(x,y,a)=${JSON.stringify(cut.samples)}`);
}

// 仅这五张转场按原片保留透明区域，见 docs/decisions.md「五张转场的可选实底」。
const optionalBackdrops = new Set([
  'allay.builtin.button-shutter', 'allay.builtin.dropweight-curtain', 'allay.builtin.sidecar-wipe',
  'allay.builtin.conveyor-sweep', 'allay.builtin.single-block-slider',
]);

function checkCut(id: string, manifest: TemplateManifest, where: string, width: number, height: number,
  cut: Awaited<ReturnType<Harness['tplCheck']>>['cut'], solidBackdrop: boolean) {
  if (optionalBackdrops.has(id)) {
    expect(manifest.category, where).toBe('transition');
    if (!solidBackdrop) {
      expect(cut?.min, `${where} transparent background`).toBe(0);
      expect(cut?.max, `${where} visible foreground`).toBeGreaterThan(0);
      return;
    }
  }
  reportCut(where, width, height, cut);
  if (manifest.category === 'transition') expect(cut?.min, `${where} cut frame`).toBe(255);
}

test('T-TPL-3 每个内置模板、三种画幅、默认参数：无警告，通过 T-ENG-1，首末帧全透明，剪辑点符合背景设置', async () => {
  const rules = await rendererRules();
  // 默认跑首末/剪辑点全分辨率检查 + 7 帧 1/4 尺度双 Worker 确定性抽样；设 ALLAY_TPL_STRESS=1 时恢复全帧全量压力扫一遍
  test.setTimeout(
    STRESS
      ? rules.software
        ? perTemplateTimeout(3_600_000, 900_000)
        : perTemplateTimeout(600_000, 100_000)
      : rules.software
        ? perTemplateTimeout(900_000, 120_000)
        : perTemplateTimeout(300_000, 30_000),
  );
  test.info().annotations.push({ type: 'renderer', description: rules.gpu }, { type: 'rt-probe', description: rt.summary });
  // 分片时这一份可以是空的（模板比份数少），但内置模板本身不能一个都没有
  expect(builtinCount).toBeGreaterThan(0);
  for (const [id, manifest] of Object.entries(builtins)) {
    for (const a of ASPECTS) {
      const sample = STRESS
        ? undefined
        : { frames: 7, output: { width: Math.round(a.width / 4), height: Math.round(a.height / 4), fps: 60 }, quality: { subframes: 1, shutterAngle: 180 } };
      const r = await call('tplCheck', id, { width: a.width, height: a.height, fps: 60 }, STANDARD, {}, true, sample);
      const where = `${id} ${a.name}`;
      expect(r.warnings, `${where} warnings`).toEqual([]);
      const take = defaultTakes.get(id);
      if (take) {
        expect(manifest.defaultOutput?.fps, `${where} ${take.card} 原片帧率`).toBe(take.fps);
        // 既有三画幅检查全程保持 60 fps。C209 的时长是 149/50 秒，对应 180 个 60 fps 输出帧。
        expect(r.total, `${where} ${take.card} 实际输出帧数`).toBe(take.fps === 60 ? take.frames : 180);
      }
      // 逐字节的 T-ENG-1：探针证明这块显卡会写坏渲染目标时跳过（rt-probe 注解里有探针的结果）
      if (rt.stable) {
        expect(r.mismatched, `${where} T-ENG-1 mismatched frames ${JSON.stringify(r.debug)}`).toEqual([]);
        expect(r.deterministic, `${where} T-ENG-1`).toBe(true);
      }
      if (STRESS) {
        // 全量模式要求一半以上的非停留帧互不相同
        const holdDef = manifest.params?.find((p) => p.key === 'hold');
        const holdSeconds = manifest.category !== 'transition' && holdDef?.type === 'duration' ? holdDef.default : 0;
        const still = Math.max(0, Math.floor(holdSeconds * 60) - 1);
        expect(r.distinct, `${where} distinct frames`).toBeGreaterThan((r.total - still) / 2);
      } else {
        // 抽样模式要求确实有动画变化（不能是一整段静止/全透明）
        expect(r.distinct, `${where} sampled distinct frames`).toBeGreaterThanOrEqual(2);
      }
      expect(r.first.max, `${where} first frame`).toBe(0);
      expect(r.last.max, `${where} last frame`).toBe(0);
      checkCut(id, manifest, where, a.width, a.height, r.cut, false);
      test.info().annotations.push({ type: where, description: `duration ${r.duration}, cut ${r.cutTime}, ${r.total} frames (checked ${r.checkedFrames}), ${r.cues} cues` });
    }
  }
});

test('T-TPL-4 每个内置模板随机合法参数：不抛错，三条断言仍成立，duration 在规定范围内', async () => {
  const rules = await rendererRules();
  test.setTimeout(
    STRESS
      ? rules.software
        ? perTemplateTimeout(3_600_000, 900_000)
        : perTemplateTimeout(1_800_000, 300_000)
      : rules.software
        ? perTemplateTimeout(900_000, 120_000)
        : perTemplateTimeout(300_000, 30_000),
  );
  test.info().annotations.push({ type: 'renderer', description: rules.gpu }, { type: 'rt-probe', description: rt.summary });
  const paramCount = STRESS ? 50 : 6;
  for (const [id, manifest] of Object.entries(builtins)) {
    const sets = randomParamSets(manifest.params ?? [], paramCount, 20261113);
    const r = prng(7);
    for (const [k, params] of sets.entries()) {
      // 画幅、帧率、画质、快门角也随机：首末帧透明、剪辑点不透明要在任意画质和 0–360° 快门角下成立
      const aspect = ASPECTS[k % 3]!;
      const scale = 1 / 8;
      const fps = [24, 30, 60][Math.floor(r() * 3)]!;
      const quality: FrameQuality = { subframes: [1, 2, 4, 8, 16][Math.floor(r() * 5)]!, shutterAngle: k % 5 === 0 ? 360 : Math.floor(r() * 361) };
      const output = { width: aspect.width * scale, height: aspect.height * scale, fps };
      const where = `${id} #${k} ${aspect.name} ${fps}fps N=${quality.subframes} A=${quality.shutterAngle} ${JSON.stringify(params)}`;
      const res = await call('tplCheck', id, output, quality, params, true, STRESS ? undefined : { frames: 3 });
      expect(res.duration, where).toBeGreaterThanOrEqual(DURATION_RANGE[0]);
      expect(res.duration, where).toBeLessThanOrEqual(DURATION_RANGE[1]);
      expect(res.warnings, where).toEqual([]);
      // 逐字节的 T-ENG-1：探针证明这块显卡会写坏渲染目标时跳过（同 T-TPL-3）
      if (rt.stable) expect(res.deterministic, `${where} T-ENG-1 ${JSON.stringify(res.debug)}`).toBe(true);
      expect(res.first.max, `${where} first frame`).toBe(0);
      expect(res.last.max, `${where} last frame`).toBe(0);
      checkCut(id, manifest, where, output.width, output.height, res.cut, params.solidBackdrop === true);
    }
  }
});

templateTest('T-TPL-LIB-CLK-3 可选实底默认透明，开启后剪辑点及相邻帧完全覆盖，首尾仍透明', [...optionalBackdrops].sort(), async (id) => {
  const manifest = builtins[id]!;
  expect(manifest.params?.find(p => p.key === 'solidBackdrop'), id).toMatchObject({ type: 'boolean', default: false });
  expect(manifest.params?.find(p => p.key === 'backdropColor'), id).toMatchObject({ type: 'color' });
  for (const aspect of ASPECTS) for (const fps of [24, 30, 60] as const) {
    const output = { width: aspect.width / 8, height: aspect.height / 8, fps };
    const where = `${id} ${aspect.name} ${fps}fps`;
    const params = { solidBackdrop: true, backdropColor: '#FF00FF' };
    const r = await call('tplCheck', id, output, STANDARD, params, false);
    expect(r.warnings, where).toEqual([]);
    expect(r.first.max, where).toBe(0);
    expect(r.last.max, where).toBe(0);
    checkCut(id, manifest, where, output.width, output.height, r.cut, true);
    const cut = r.cutIndex!;
    const solid = await call('tplFrames', id, output, STANDARD, params, cut - 1, 3);
    const transparent = await call('tplFrames', id, output, STANDARD, {}, cut, 1);
    expect([...solid.warnings, ...transparent.warnings], where).toEqual([]);
    expect(solid.frames, where).toHaveLength(3);
    const pixels = solid.frames.map(data => Buffer.from(data, 'base64'));
    for (const frame of pixels) {
      expect(frame.length, where).toBe(output.width * output.height * 4);
      expect(frame.every((value, i) => i % 4 !== 3 || value === 255), where).toBe(true);
    }
    const clear = Buffer.from(transparent.frames[0]!, 'base64');
    const center = pixels[1]!;
    let holes = 0, visible = 0, wrong = 0;
    for (let i = 0; i < clear.length; i += 4) {
      if (clear[i + 3] !== 0) { visible++; continue; }
      holes++;
      if (center[i] !== 255 || center[i + 1] !== 0 || center[i + 2] !== 255) wrong++;
    }
    expect(holes, where).toBeGreaterThan(0);
    expect(visible, where).toBeGreaterThan(0);
    expect(wrong, `${where} backdrop color`).toBe(0);
  }
});

/** 全帧扫描直通 alpha，防止中心像素正确、边角或透明替换图仍然漏底。 */
function alphaRange(data: string): [number, number] {
  const frame = Buffer.from(data, 'base64');
  let min = 255, max = 0;
  for (let i = 3; i < frame.length; i += 4) {
    min = Math.min(min, frame[i]!);
    max = Math.max(max, frame[i]!);
  }
  return [min, max];
}

templateTest('T-TPL-C209-8 50 fps 的第 148 帧仍有说明框，额外一帧全透明', ['allay.builtin.captioned-specimen'], async (id) => {
  const result = await call('tplFrames', id, { width: 640, height: 360, fps: 50 }, STANDARD, {}, 148, 2);
  expect(result.warnings).toEqual([]);
  expect(result.total).toBe(150);
  expect(result.frames).toHaveLength(2);
  expect(alphaRange(result.frames[0]!)[1]).toBeGreaterThan(0);
  expect(alphaRange(result.frames[1]!)).toEqual([0, 0]);
});

templateTest('T-TPL-C320-7 剪辑点三行六条边在原位，补光只影响泥土且保留幕色', ['allay.builtin.single-block-slider'], async (id) => {
  const output = { width: 640, height: 360, fps: 60 };
  const render = async (block: string, dirtLighting: boolean, solidBackdrop: boolean) => {
    const result = await call('tplFrames', id, output, STANDARD,
      { block, dirtLighting, solidBackdrop, backdropColor: '#79553C', motionBlur: false }, 37, 1);
    expect(result.warnings).toEqual([]);
    expect(result.total).toBe(59);
    expect(result.frames).toHaveLength(1);
    return Buffer.from(result.frames[0]!, 'base64');
  };
  const dirt = await render('minecraft:dirt', true, false);
  const source = await render('minecraft:dirt', false, false);
  const solid = await render('minecraft:dirt', true, true);
  let alphaMismatches = 0;
  for (let i = 3; i < dirt.length; i += 4) if (dirt[i] !== source[i]) alphaMismatches++;
  expect(alphaMismatches).toBe(0);
  for (const [y, first, end] of [[60, 104, 345], [180, 225, 345], [300, 225, 466]] as const) {
    const visible: number[] = [];
    for (let x = 0; x < 640; x++) {
      const p = 4 * (640 * y + x);
      if (dirt[p + 3]! >= 128) visible.push(x);
    }
    expect(Math.abs(visible[0]! - first)).toBeLessThanOrEqual(1);
    expect(Math.abs(visible.at(-1)! + 1 - end)).toBeLessThanOrEqual(1);
  }
  const at = (buf: Buffer, x: number) => [...buf.subarray((640 * 180 + x) * 4, (640 * 180 + x) * 4 + 4)];
  expect(at(dirt, 282)).not.toEqual(at(source, 282));
  expect(at(dirt, 282)).toEqual(at(solid, 282));
  expect(at(solid, 525)).toEqual([121, 85, 60, 255]);
  expect((await render('minecraft:stone', true, false)).equals(await render('minecraft:stone', false, false))).toBe(true);
});

templateTest('T-TPL-C313-6 数字、阴影和面板一起淡出，笔画中心仍为白色', ['allay.builtin.plain-tick'], async (id) => {
  const render = async (index: number) => {
    const result = await call('tplFrames', id, { width: 640, height: 360, fps: 60 }, STANDARD, {}, index, 1);
    expect(result.warnings).toEqual([]);
    expect(result.total).toBe(148);
    return Buffer.from(result.frames[0]!, 'base64');
  };
  const steady = await render(120);
  const fading = await render(135);
  let ink = 0, minChannel = 255, minAlpha = 255, maxAlpha = 0;
  for (let p = 0; p < steady.length; p += 4) {
    if (steady[p + 3] !== 255 || steady[p]! < 254) continue;
    ink++;
    minChannel = Math.min(minChannel, fading[p]!, fading[p + 1]!, fading[p + 2]!);
    minAlpha = Math.min(minAlpha, fading[p + 3]!);
    maxAlpha = Math.max(maxAlpha, fading[p + 3]!);
  }
  expect(ink).toBeGreaterThan(100);
  expect(minChannel).toBeGreaterThanOrEqual(253);
  expect(minAlpha).toBeGreaterThanOrEqual(169);
  expect(maxAlpha).toBeLessThanOrEqual(171);
});

templateTest('T-TPL-C238-13 最后一帧仍看得到缩小的滑钮，透明终点另计', ['allay.builtin.detent-slider'], async (id) => {
  const r = await call('tplFrames', id, { width: 640, height: 360, fps: 60 }, { subframes: 1, shutterAngle: 0 }, {}, 183, 2);
  expect(r.warnings).toEqual([]);
  expect(r.total).toBe(185);
  expect(r.frames).toHaveLength(2);
  const frame = Buffer.from(r.frames[0]!, 'base64');
  let width = 0;
  for (let x = 0; x < 640; x++) if (frame[4 * (640 * 180 + x) + 3]! >= 128) width++;
  expect(Math.abs(width - 59.6)).toBeLessThanOrEqual(1);
  expect(alphaRange(r.frames[1]!)).toEqual([0, 0]);
});

templateTest('T-TPL-C327-1 无像素台阶时圆窗有硬边，穿过圆心的两侧都能展开', ['allay.builtin.tint-wash-cut'], async (id) => {
  const r = await call('tplFrames', id, { width: 640, height: 360, fps: 60 },
    { subframes: 1, shutterAngle: 0 }, { band: 0, axis: 'vertical' }, 21, 1);
  expect(r.warnings).toEqual([]);
  expect(r.total).toBe(376);
  const raw = Buffer.from(r.frames[0]!, 'base64');
  const alpha = (x: number) => raw[4 * (640 * 180 + x) + 3];
  // f21 半径 84 个设计像素。圆心两侧越过边界的第一个像素应透明。
  expect([235, 236, 320, 403, 404].map(alpha)).toEqual([0, 255, 255, 255, 0]);
});

templateTest('T-TPL-C327-2 / T-TPL-D002-9 带透明孔的替换图在三种画幅、剪辑点及前后帧仍全覆盖', [
  ['allay.builtin.tint-wash-cut', { image: 'minecraft:item/diamond', band: 0, axis: 'vertical' }],
  ['allay.builtin.dungeons-mission-loading', { art: 'minecraft:item/diamond', push: 0 }],
] as const, async ([id, params]) => {
  for (const aspect of ASPECTS) {
    const output = { width: aspect.width / 8, height: aspect.height / 8, fps: 60 };
    const state = await call('tplCheck', id, output, STANDARD, params, false);
    expect(state.warnings).toEqual([]);
    expect([state.first.max, state.last.max]).toEqual([0, 0]);
    const cut = await call('tplFrames', id, output, STANDARD, params, state.cutIndex! - 1, 3);
    expect(cut.warnings).toEqual([]);
    expect(cut.frames.map(alphaRange), id + ' ' + aspect.name).toEqual([[255, 255], [255, 255], [255, 255]]);
  }
});

templateTest('T-TPL-C206-5 默认蛋模型不可用时，替代物和直接选择同一物品的尺寸一致', ['allay.builtin.locator-tab'], async (id) => {
  const output = { width: 320, height: 180, fps: 60 };
  const current = await call('tplFrames', id, output, STANDARD, {}, 107, 1);
  const explicit = await call('tplFrames', id, output, STANDARD, { item: 'minecraft:ender_eye' }, 107, 1);
  expect([...current.warnings, ...explicit.warnings]).toEqual([]);
  expect(alphaRange(current.frames[0]!)).toEqual([0, 255]);
  expect(Buffer.from(current.frames[0]!, 'base64').equals(Buffer.from(explicit.frames[0]!, 'base64'))).toBe(true);
});

templateTest('T-TPL-C269-6 揭幕时实底覆盖未揭开的区域，透明预设仍保留遮罩', ['allay.builtin.courier-chapter'], async (id) => {
  const output = { width: 320, height: 180, fps: 60 };
  for (const solid of [true, false]) {
    const r = await call('tplFrames', id, output, STANDARD, { solid }, 0, 30);
    expect(r.warnings).toEqual([]);
    expect(alphaRange(r.frames[0]!)).toEqual([0, 0]);
    expect(alphaRange(r.frames[29]!)).toEqual(solid ? [255, 255] : [0, 255]);
  }
});

templateTest('T-TPL-C303-5 参考片末帧仍有圆窗，下一帧才全透明', ['allay.builtin.roadside-profile'], async (id) => {
  const r = await call('tplFrames', id, { width: 640, height: 360, fps: 60 },
    { subframes: 1, shutterAngle: 0 }, { solid: true }, 444, 4);
  expect(r.warnings).toEqual([]);
  expect(r.total).toBe(448);
  const widths = r.frames.map(frame => {
    const data = Buffer.from(frame, 'base64');
    let visible = 0;
    for (let x = 0; x < 640; x++) if (data[(184 * 640 + x) * 4 + 3]! >= 128) visible++;
    return visible;
  });
  expect(widths).toHaveLength(4);
  for (const [i, expected] of [311, 256, 193, 0].entries()) expect(Math.abs(widths[i]! - expected)).toBeLessThanOrEqual(1);
  expect(alphaRange(r.frames[3]!)).toEqual([0, 0]);
});

templateTest('T-TPL-C116-13 队框里确实显示等比放大的头像，换成双人预设时外侧让空', ['allay.builtin.empty-seat-arrival'], async (id) => {
  const output = { width: 640, height: 360, fps: 60 };
  const normal = await call('tplFrames', id, output, STANDARD, {}, 104, 1);
  const pair = await call('tplFrames', id, output, STANDARD, { seats: 2 }, 104, 1);
  expect([...normal.warnings, ...pair.warnings]).toEqual([]);
  expect(normal.total).toBe(415);
  const a = Buffer.from(normal.frames[0]!, 'base64');
  const b = Buffer.from(pair.frames[0]!, 'base64');
  // 框架、文字、指针都不在这两块区域里。误用一格的尺寸画头像时几乎没有像素改变。
  for (const center of [152, 476]) {
    let changed = 0;
    for (let y = 120; y < 175; y++) for (let x = center - 26; x < center + 26; x++) {
      const i = (640 * y + x) * 4;
      if (Math.abs(a[i]! - b[i]!) + Math.abs(a[i + 1]! - b[i + 1]!) + Math.abs(a[i + 2]! - b[i + 2]!) > 45) changed++;
    }
    expect(changed).toBeGreaterThan(2400);
  }
});

templateTest('T-TPL-C316-6 / T-TPL-C193-5 小标题在实际输出中有清晰的字面，不能整行消失或只剩光晕', [
  ['allay.builtin.objective-prefix', 167, 20, 12, 285, 45, 550],
  ['allay.builtin.objective-prefix', 167, 20, 46, 285, 80, 350],
  ['allay.builtin.suspended-letterboard', 311, 165, 35, 475, 90, 500],
] as const, async ([id, frame, x0, y0, x1, y1, minPixels]) => {
  const result = await call('tplFrames', id, { width: 640, height: 360, fps: 60 }, STANDARD, {}, frame, 1);
  expect(result.warnings).toEqual([]);
  const pixels = Buffer.from(result.frames[0]!, 'base64');
  let ink = 0;
  for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) {
    const i = (640 * y + x) * 4;
    if (pixels[i]! > 212 && pixels[i + 1]! > 180 && pixels[i + 3]! > 200) ink++;
  }
  expect(ink, id + ' y=' + y0).toBeGreaterThan(minPixels);
});

const blade = 'allay.builtin.blade-component-plan';
const toneOutput = { width: 640, height: 360, fps: 60 };

async function toneFrame(frame: number, params: Record<string, number | string>) {
  const r = await call('tplFrames', blade, toneOutput, STANDARD, params, frame, 1);
  expect(r.warnings).toEqual([]);
  return Buffer.from(r.frames[0]!, 'base64');
}

templateTest('T-TPL-C227-7 褪色后切换到同样使用钻石和浮冰的工作台，与全新 Worker 逐字节相同', [blade], async () => {
  const next = 'allay.builtin.custom-bench-plan';
  reportTemplate(next, 'comparison');
  const r = await call('tplAfter', blade, next, toneOutput, STANDARD, { slot2: 'minecraft:packed_ice', fadeColor: '#FF0000FF' }, 440, 200);
  const fresh = await call('tplFrames', next, toneOutput, STANDARD, {}, 200, 1);
  expect([...r.warnings, ...fresh.warnings]).toEqual([]);
  expect(Buffer.from(r.firstFrame, 'base64').some(v => v > 0)).toBe(true);
  expect(Buffer.from(r.secondFrame, 'base64').equals(Buffer.from(fresh.frames[0]!, 'base64'))).toBe(true);
});

templateTest('T-TPL-C227-8 关闭强度与透明目标完全一致，换色不改变遮罩和亮度', [blade], async () => {
  const off = await toneFrame(440, { fadeStrength: 0, fadeColor: '#0000FFFF' });
  const clear = await toneFrame(440, { fadeColor: '#FF000000' });
  expect(off.equals(clear)).toBe(true);
  // 褪色起点之前，带着色器的版本与完全没有材质补丁的版本必须相同。
  expect((await toneFrame(400, {})).equals(await toneFrame(400, { fadeStrength: 0 }))).toBe(true);
  const gray = await toneFrame(440, {});
  const red = await toneFrame(440, { fadeColor: '#FF0000FF' });
  expect(gray.equals(off)).toBe(false);
  const linear = Array.from({ length: 256 }, (_, i) => i <= 10 ? i / 3294.6 : ((i / 255 + .055) / 1.055) ** 2.4);
  const y = (p: Buffer, i: number) => .2126 * linear[p[i]!]! + .7152 * linear[p[i + 1]!]! + .0722 * linear[p[i + 2]!]!;
  let changed = 0, alphaDiff = 0, error = 0;
  for (let i = 0; i < red.length; i += 4) {
    if (red[i + 3] !== off[i + 3] || gray[i + 3] !== off[i + 3]) alphaDiff++;
    if (red[i]! > gray[i]! + 10 && red[i + 1]! < gray[i + 1]!) changed++;
    error += Math.abs(y(red, i) - y(off, i));
  }
  expect(alphaDiff).toBe(0);
  expect(changed).toBeGreaterThan(toneOutput.width * toneOutput.height / 2);
  expect(error / (red.length / 4)).toBeLessThan(.003);
});

templateTest('T-TPL-C130-6 九格下沿的投影随面板平移，远离黑框后透明', ['allay.builtin.nine-cell-tracing'], async (id) => {
  const output = { width: 640, height: 360, fps: 60 };
  for (const [frame, bottom] of [[52, 308], [98, 303], [140, 305]] as const) {
    const r = await call('tplFrames', id, output, STANDARD, {}, frame, 1);
    expect(r.warnings).toEqual([]);
    const pixels = Buffer.from(r.frames[0]!, 'base64');
    const alpha = (dy: number) => pixels[((bottom + dy) * output.width + 320) * 4 + 3]!;
    expect(alpha(-2)).toBe(255);
    expect(alpha(3)).toBeGreaterThan(44);
    expect(alpha(3)).toBeLessThan(64);
    expect(alpha(6)).toBeLessThan(alpha(3));
    expect(alpha(10)).toBeLessThan(alpha(6));
    expect(alpha(10)).toBeGreaterThan(10);
    expect(alpha(24)).toBe(0);
  }
});

templateTest('T-TPL-C141-8 合书过脊时，快门前半段仍有右页，后半段露出封底', ['allay.builtin.ledger-spread'], async (id) => {
  const output = { width: 960, height: 540, fps: 60 };
  const r = await call('tplFrames', id, output, STANDARD, {}, 642, 1);
  expect(r.warnings).toEqual([]);
  const pixels = Buffer.from(r.frames[0]!, 'base64');
  // 书脊位于 x≈546。右页在快门前四次采样中从 x≈557 收至 548，背面翻到书脊左侧。
  const alpha = (x: number) => pixels[(270 * output.width + x) * 4 + 3]!;
  expect(alpha(540)).toBe(255);
  expect(alpha(550)).toBeGreaterThan(0);
  expect(alpha(550)).toBeLessThan(128);
  expect(alpha(554)).toBeGreaterThan(0);
  expect(alpha(558)).toBe(0);
});

templateTest('T-TPL-C154-8 灰底按快门覆盖，关闭后保留硬边，改变帧率和退场时长仍跟随帧心', ['allay.builtin.recipe-chalkline'], async (id) => {
  async function column(frame: number, quality: FrameQuality, params = {}, fps = 60) {
    const output = { width: 640, height: 360, fps };
    const r = await call('tplFrames', id, output, quality, params, frame, 1);
    expect(r.warnings).toEqual([]);
    const pixels = Buffer.from(r.frames[0]!, 'base64');
    return Array.from({ length: output.height }, (_, y) => pixels[(y * output.width + 44) * 4 + 3]!);
  }
  const edge = (a: number[], green: number) => a.findIndex(v => 40 + 156 * v / 255 > green);
  const standard = await column(216, STANDARD);
  const levels = [51, 80, 118, 160, 189];
  const rows = [99, 113, 131, 148, 161];
  levels.forEach((g, i) => expect(Math.abs(edge(standard, g) - rows[i]!)).toBeLessThanOrEqual(3));
  expect(new Set(standard).size).toBeGreaterThan(55);
  expect(standard.every((v, i) => i === 0 || v >= standard[i - 1]!)).toBe(true);
  const still = await column(216, STANDARD, { motionBlur: false });
  expect(still).toEqual(Array.from({ length: 360 }, (_, y) => y < 131 ? 0 : 255));
  expect(await column(216, { subframes: 8, shutterAngle: 0 })).toEqual(still);
  expect(await column(216, { subframes: 1, shutterAngle: 180 })).toEqual(still);
  // 30 fps 时退场从输出第 106 帧开始，0.8 秒含一帧余量，仍是 23 个运动间隔。
  expect(await column(110, STANDARD, { outDuration: .8 }, 30)).toEqual(standard);
  const width = (a: number[]) => edge(a, 189) - edge(a, 51);
  const slow = await column(220, STANDARD, { outDuration: 47 / 60 });
  expect(Math.abs(width(slow) - width(standard) / 2)).toBeLessThanOrEqual(2);
  for (const quality of [{ subframes: 4, shutterAngle: 180 }, { subframes: 8, shutterAngle: 90 }, { subframes: 8, shutterAngle: 360 }]) {
    const pixels = await column(216, quality);
    expect(new Set(pixels).size).toBeGreaterThan(quality.subframes + 1);
    expect(Math.abs(width(pixels) - width(standard) * quality.shutterAngle / 180)).toBeLessThanOrEqual(8);
  }
  expect((await column(26, STANDARD)).some(a => a > 0)).toBe(true);
  expect(Math.max(...await column(224, STANDARD))).toBe(0);
});

templateTest('T-TPL-C184-9 工位上沿按快门覆盖，静止时三格左上压暗、右下提亮，箭肩与格线对齐', ['allay.builtin.repair-bay'], async (id) => {
  const output = { width: 640, height: 360, fps: 60 };
  async function sample(frame: number, motionBlur = true) {
    const r = await call('tplFrames', id, output, STANDARD, { motionBlur }, frame, 1);
    expect(r.warnings).toEqual([]);
    const rgba = Buffer.from(r.frames[0]!, 'base64');
    const green = (x: number, y: number) => rgba[4 * (y * output.width + x) + 1]!;
    const column = Array.from({ length: output.height }, (_, y) => rgba[4 * (y * output.width + 16) + 3]!);
    const top = column.reduce((sum, a) => sum + (255 - a) / 255, 0);
    return { green, column, top };
  }
  for (const [frame, expected] of [[1, 360], [2, 249.56], [10, 89.99], [220, 92.65], [230, 283.84], [231, 350.72], [232, 360]] as const) {
    const { top, column } = await sample(frame);
    expect(Math.abs(top - expected), `f${frame}`).toBeLessThanOrEqual(1);
    if (expected === 360) expect(Math.max(...column)).toBe(0);
    else expect(column.some(a => a > 0 && a < 255)).toBe(true);
  }
  const still = await sample(10, false);
  expect(still.column).toEqual(Array.from({ length: 360 }, (_, y) => y < 90 ? 0 : 255));
  const { green } = await sample(32);
  for (const x of [125, 279, 462]) {
    expect(green(x + 18, 194)).toBeLessThan(60);
    expect(green(x + 1, 220)).toBeLessThan(60);
    expect(green(x + 20, 220)).toBe(138);
    expect(green(x + 55, 220)).toBe(255);
    expect(green(x + 18, 247)).toBe(255);
  }
  expect(green(407, 203)).toBe(197);
  expect(green(409, 203)).toBe(138);
});

templateTest('T-TPL-C184-11 耐久条盖住胸甲附魔光，进度随修复量改变', ['allay.builtin.repair-bay'], async (id) => {
  const output = { width: 640, height: 360, fps: 60 };
  async function sample(before: number) {
    const r = await call('tplFrames', id, output, STANDARD, { before }, 170, 1);
    expect(r.warnings).toEqual([]);
    const rgba = Buffer.from(r.frames[0]!, 'base64');
    return (x: number, y: number) => {
      const i = 4 * (y * output.width + x);
      return [...rgba.subarray(i, i + 3)];
    };
  }
  const damaged = await sample(24), restored = await sample(75);
  // 只取条面和黑底内部，避开斜面边缘。相同位置从木色底槽变为绿色进度。
  for (const [x, expected] of [[139, [128, 101, 49]], [152, [46, 36, 23]]] as const) {
    const actual = damaged(x, 239);
    expected.forEach((v, c) => expect(Math.abs(actual[c]! - v)).toBeLessThanOrEqual(1));
  }
  expect(restored(152, 239)[1]).toBeGreaterThan(160);
  for (const frame of [damaged, restored]) {
    for (const x of [139, 152, 160, 167]) expect(frame(x, 242)).toEqual([0, 0, 0]);
  }
});

templateTest('T-TPL-C224-8 星条从第一颗右尖揭开，半星沿中线分色，零星和五星只改变星形内部', ['allay.builtin.relic-assembly-sheet'], async (id) => {
  const output = { width: 640, height: 360, fps: 60 };
  async function sample(frame: number, stars = 3.5) {
    const r = await call('tplFrames', id, output, STANDARD, { stars }, frame, 1);
    expect(r.warnings).toEqual([]);
    const pixels = Buffer.from(r.frames[0]!, 'base64');
    return (x: number, y = 329) => pixels[(y * output.width + x) * 4 + 1]!;
  }
  // 只在原片的亮面内部取样，避开快门平均后的半透明边缘。
  const first = await sample(63);
  expect(first(175, 330)).toBeGreaterThan(203);
  expect(first(170, 330)).toBeLessThan(100);
  expect(first(163)).toBeLessThan(100);
  const middle = await sample(70);
  expect(middle(206)).toBeGreaterThan(203);
  expect(middle(206, 335)).toBeLessThan(100);
  expect(middle(220)).toBeLessThan(100);
  // 原片第 75、76 帧左尖 G 为 29、147。中心附近到第 84 帧才从深色过渡到 117。
  const beforeTip = await sample(75), tip = await sample(76), center = await sample(84);
  expect(beforeTip(239)).toBeLessThan(70);
  expect(tip(238)).toBeGreaterThan(110);
  expect(tip(239)).toBeGreaterThan(110);
  expect(tip(243)).toBeLessThan(70);
  expect(center(243)).toBeGreaterThan(100);
  // 第 82 帧半星右下仍留缺口，两帧后补齐。第五颗下方到第 100 帧才恢复底色。
  const notch = await sample(82), residue = await sample(98), closed = await sample(100);
  expect(notch(228, 332)).toBeLessThan(65);
  expect(center(228, 332)).toBeGreaterThan(70);
  expect(notch(233, 318)).toBeGreaterThan(85);
  expect(notch(230, 340)).toBeGreaterThan(85);
  expect(residue(244, 336)).toBeLessThan(75);
  expect(closed(244, 336)).toBeGreaterThan(85);
  const normal = await sample(200), empty = await sample(200, 0), full = await sample(200, 5);
  expect(normal(190, 344)).toBeGreaterThan(normal(190, 348) + 15);
  expect(normal(258)).toBeGreaterThan(normal(262) + 15);
  for (const x of [162, 182, 202, 219, 224, 241]) {
    expect(full(x)).toBeGreaterThan(230);
    expect(empty(x)).toBeGreaterThan(145);
    expect(empty(x)).toBeLessThan(190);
    expect(normal(x)).toBe(x < 222 ? full(x) : empty(x));
  }
  for (const [x, y] of [[152, 317], [152, 329], [152, 341], [172, 329], [252, 329]] as const) {
    expect(full(x, y)).toBe(empty(x, y));
  }
  expect(normal(152, 317)).toBeGreaterThan(normal(152) + 15);
  expect(normal(152, 341)).toBeGreaterThan(normal(152) + 15);
});

templateTest('T-TPL-C224-18 弧面进退、云纹明暗、首字起笔和字脚随快门正确显露', ['allay.builtin.relic-assembly-sheet'], async (id) => {
  const output = { width: 640, height: 360, fps: 60 };
  async function sample(frame: number, count = 1) {
    const r = await call('tplFrames', id, output, STANDARD, { title: 'CUSTOM TEXT', subtitle: 'RELICS' }, frame, count);
    expect(r.warnings).toEqual([]);
    expect(r.frames).toHaveLength(count);
    const frames = r.frames.map(data => Buffer.from(data, 'base64'));
    return (x: number, y: number, c = 0, i = 0) => frames[i]![4 * (y * output.width + x) + c]!;
  }
  // 取不受物品和格盘遮挡的列。八个子帧积分后在半透明边缘插值。
  for (const [f, samples] of [
    [10, [[60,321], [580,343.2]]], [35, [[0,64], [639,65.7]]],
    [351, [[0,79.6], [639,81.9]]], [360, [[40,276.9], [600,290.4]]],
  ] as const) {
    const pixel = await sample(f);
    for (const [x, expected] of samples) {
      const col = Array.from({ length: output.height }, (_, y) => pixel(x, y, 3));
      const i = col.findIndex(v => v >= 128);
      expect(i).toBeGreaterThan(0);
      const prev = col[i - 1]!;
      const edge = i - .5 + (127.5 - prev) / (col[i]! - prev);
      expect(Math.abs(edge - expected), `f${f} x${x} y${edge}`).toBeLessThanOrEqual(1);
    }
  }
  const start = await sample(39, 5);
  const peak = (i: number) => {
    let r = 0;
    for (let y = 61; y <= 70; y++) for (let x = 209; x < 217; x++) r = Math.max(r, start(x, y, 0, i));
    return r;
  };
  expect(peak(0)).toBeLessThan(42);
  expect(peak(1)).toBeGreaterThan(peak(0));
  expect(peak(2)).toBeGreaterThan(peak(1));
  expect(peak(3)).toBeGreaterThan(peak(2));
  expect(peak(4)).toBeGreaterThan(peak(3));
  const pixel = await sample(200);
  for (const x of [0, 639]) expect(pixel(x, 0, 3)).toBe(255);
  // 原片无水印的暗角、云团和明暗交界。保留三个通道，避免只看亮度漏掉色偏。
  const samples = [
    [20,42,8,3,4], [74,186,63,23,0], [106,66,43,16,2], [330,130,30,12,1], [340,154,49,18,2],
    [406,330,58,19,0], [466,330,31,11,0], [510,18,44,17,2], [564,114,45,17,0], [622,342,7,2,4],
  ] as const;
  for (let c = 0; c < 3; c++) {
    const error = samples.reduce((sum, p) => sum + Math.abs(pixel(p[0], p[1], c) - p[c + 2]!), 0);
    expect(error / samples.length, `云纹通道 ${c}`).toBeLessThanOrEqual(3);
  }
  // C 的亮面约 y=55–80，字脚到 88。O 的字腔两侧都是亮笔画。
  const rows = Array.from({ length: 50 }, (_, i) => i + 49).filter(y => pixel(210, y) > 200);
  expect(Math.abs(rows[0]! - 55)).toBeLessThanOrEqual(1);
  expect(Math.abs(rows.at(-1)! - 80)).toBeLessThanOrEqual(1);
  expect(pixel(210, 85)).toBeGreaterThan(85);
  expect(pixel(210, 85)).toBeLessThan(130);
  expect(pixel(210, 90)).toBeLessThan(55);
  expect(pixel(300, 66)).toBeLessThan(130);
  for (const x of [298, 303]) expect(pixel(x, 66)).toBeGreaterThan(220);
});

templateTest('T-TPL-C241-6 工作台推近到最大时，九个原料格、箭头和成品槽都在面板前面', ['allay.builtin.custom-bench-plan'], async (id) => {
  const output = { width: 640, height: 360, fps: 60 };
  const r = await call('tplFrames', id, output, STANDARD, {}, 60, 1);
  expect(r.warnings).toEqual([]);
  const pixels = Buffer.from(r.frames[0]!, 'base64');
  const checkFace = (x: number, y: number, value: number) => {
    const offset = (y * output.width + x) * 4;
    for (const channel of [0, 1, 2]) {
      expect(Math.abs(pixels[offset + channel]! - value), `f60 (${x}, ${y})`).toBeLessThanOrEqual(1);
    }
    expect(pixels[offset + 3]).toBe(255);
  };
  // 按参考片的格心取样。格盘、箭头、成品槽若被遮住，会读回面板的浅灰色。
  for (const x of [178, 233, 288]) for (const y of [148, 203, 258]) checkFace(x, y, 139);
  checkFace(341, 179, 139);
  checkFace(432, 179, 139);
  checkFace(130, 179, 203);
});

const KEY_FRAMES = ['p0', 'p25', 'cut', 'p75', 'p100'] as const;
const BASELINE_SIZES = [
  { name: '16x9', width: 640, height: 360 },
  { name: '9x16', width: 360, height: 640 },
  { name: '1x1', width: 480, height: 480 },
] as const;

test('T-TPL-5 每个内置模板 0%、25%、cutTime、75%、100% 五帧与基准图比较：平均绝对误差 ≤ 1.5/255（软件渲染 4/255）', async () => {
  const gpu = await call('gpu');
  const software = isSoftwareRenderer(gpu);
  // 和 T-TPL-3/4 一样按这一份选中的模板数给时限：原来写死 300 秒，模板到三百个左右时整份跑不完（docs/decisions.md“v0.4.0 发版的范围”）
  test.setTimeout(software ? perTemplateTimeout(900_000, 30_000) : perTemplateTimeout(300_000, 10_000));
  const limit = software ? 4 : 1.5;
  test.info().annotations.push({ type: 'renderer', description: `${gpu}（判定 ≤ ${limit}/255）` });
  for (const id of Object.keys(builtins)) {
    const dir = join(BASELINE_DIR, id);
    for (const size of BASELINE_SIZES) {
      const r = await call('tplKeyFrames', id, { width: size.width, height: size.height, fps: 60 }, STANDARD);
      expect(r.warnings).toEqual([]);
      for (const key of KEY_FRAMES) {
        const pixels = new Uint8Array(Buffer.from(r.frames[key]!, 'base64'));
        const file = join(dir, `${size.name}-${key}.png`);
        if (UPDATE) {
          mkdirSync(dir, { recursive: true });
          writeFileSync(file, encodePng({ width: size.width, height: size.height, data: pixels }));
          continue;
        }
        expect(existsSync(file), `baseline ${file} (run pnpm templates:baselines)`).toBe(true);
        const base = decodePng(readFileSync(file));
        expect([base.width, base.height]).toEqual([size.width, size.height]);
        let sum = 0;
        for (let i = 0; i < pixels.length; i++) sum += Math.abs(pixels[i]! - base.data[i]!);
        const mae = sum / pixels.length;
        test.info().annotations.push({ type: `${id} ${size.name} ${key}`, description: `MAE ${mae.toFixed(4)}/255 (frame ${r.indices[key]})` });
        expect(mae, `${id} ${size.name} ${key}`).toBeLessThanOrEqual(limit);
      }
    }
  }
});

templateTest('T-TPL-C238-6 档位滑钮停留帧（第 105–153 帧）：开模糊时彼此逐字节相同；开关模糊 alpha 逐字节相同、RGB 最大差 ≤ 2', ['allay.builtin.detent-slider'], async (id) => {
  test.setTimeout(300_000);
  // 参考片 425 第 117–153 帧逐帧无差（docs/templates/detent-slider.md）。累积目标是 RGBA16F（docs/02-engine.md），
  // 4–8 个 1/N 权重子帧与单个子帧的舍入不同，经 sRGB 编码后 RGB 允许 ±2；alpha 不经插值，必须逐字节相同
  const output = { width: 480, height: 270, fps: 60 };
  const from = 105, count = 49;
  const render = async (motionBlur: boolean) => {
    const r = await call('tplFrames', id, output, STANDARD, { motionBlur }, from, count);
    expect(r.warnings).toEqual([]);
    expect(r.frames).toHaveLength(count);
    return r.frames.map((b64) => Buffer.from(b64, 'base64'));
  };
  const on = await render(true), off = await render(false);
  for (let k = 1; k < count; k++) expect(on[k]!.equals(on[0]!), `blur on f${from + k} vs f${from}`).toBe(true);
  for (let k = 0; k < count; k++) {
    const a = on[k]!, b = off[k]!;
    let alpha = 0, rgb = 0;
    for (let i = 0; i < a.length; i += 4) {
      if (a[i + 3] !== b[i + 3]) alpha++;
      for (let c = 0; c < 3; c++) rgb = Math.max(rgb, Math.abs(a[i + c]! - b[i + c]!));
    }
    expect(alpha, `f${from + k} alpha`).toBe(0);
    expect(rgb, `f${from + k} rgb`).toBeLessThanOrEqual(2);
  }
});
