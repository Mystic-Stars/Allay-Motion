// 024 翻页 allay.builtin.book-flip 的验收测试（docs/template-catalog.md 第 2 节、docs/templates/book-flip.md）。
// 画面本身（首末帧透明、剪辑点不透明、确定性、三种画幅）由 test:engine 的 T-TPL-3、4、5 检查；这里测 manifest、几何和音效时刻。
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { describe, expect, it } from 'vitest';
import { ease } from '../../packages/engine/src/ease';
import { applyPreset, defaultParams, localizePresetParams, parseManifest, sameValue, sanitizeParams, type ParamValues, type SetupContext } from '../../packages/template-sdk/src/index';
import { eased, transitionWindows } from '../../packages/templates/_lib/src/timing';
import template from '../../packages/templates/book-flip/src/index';
import { enterAngle, exitAngle, pageProfile, pageProgress, SEGMENTS } from '../../packages/templates/book-flip/src/layout';

const manifest = (() => {
  const r = parseManifest(JSON.parse(readFileSync(join(import.meta.dirname, '../../packages/templates/book-flip/manifest.json'), 'utf8')));
  if (!r.ok) throw new Error(`manifest invalid: ${JSON.stringify(r)}`);
  return r.manifest;
})();
const defs = manifest.params ?? [];
const { resolve } = createRequire(new URL('../../packages/engine/package.json', import.meta.url));
const THREE = await import(new URL('./three.module.js', pathToFileURL(resolve('three'))).href) as SetupContext['THREE'];

// 只记录 setup 声明的音效，不加载贴图或声音。进入、退出不等长，停留为零时还要给剪辑帧留余量。
async function setupFlip(overrides: ParamValues, fps = 24) {
  const params = { ...defaultParams(defs), inDuration: 1, hold: 0, outDuration: 0.5, ...overrides };
  const stage = { width: 1920, height: 1080, fps };
  const scene = new THREE.Scene();
  const cues: number[] = [];
  const instance = await template.setup({
    THREE, scene, stage, params, ease,
    createStageCamera: () => new THREE.PerspectiveCamera(),
    setCamera() {},
    resources: { texture: async () => null },
    audio: { cue: (_sound: string | null, at: number) => cues.push(at) },
  } as unknown as SetupContext);
  const win = transitionWindows(stage.fps, params.inDuration, params.hold, params.outDuration);
  return { instance, scene, cues, win };
}

describe('T-TPL-C024 翻页', () => {
  it('T-TPL-C024-1 manifest 合法，默认参数清洗后不变；转场、分组 items；默认音效是翻书', () => {
    expect(manifest.id).toBe('allay.builtin.book-flip');
    expect(manifest.category).toBe('transition');
    expect(manifest.tags?.[0]).toBe('items');
    const d = defaultParams(defs, { locale: 'zh-CN' });
    expect(sanitizeParams(defs, d)).toEqual(d);
    expect(manifest.timeline?.segments.map((s) => s.param)).toEqual(['inDuration', 'hold', 'outDuration']);
    expect(d.sound).toBe('minecraft:item.book.page_turn');
  });

  it('T-TPL-C024-2 每个自带预设都能载入，时长在 0.1–30 秒之间', () => {
    expect(manifest.presets?.length).toBeGreaterThanOrEqual(2);
    for (const preset of manifest.presets ?? []) {
      for (const locale of ['zh-CN', 'en']) {
        const applied = applyPreset(defs, preset, { locale });
        for (const [k, v] of Object.entries(localizePresetParams(defs, preset.params, locale))) expect(sameValue(applied[k], v), `${preset.key}.${k} ${locale}`).toBe(true);
        const total = (applied.inDuration as number) + (applied.hold as number) + (applied.outDuration as number);
        expect(total).toBeLessThanOrEqual(30);
      }
    }
  });

  it('T-TPL-C024-3 几页错开起步：第一页在 0 起步、最后一页在 1 翻完；阶段两端所有页都在端点', () => {
    for (const n of [1, 2, 3, 5]) {
      for (let i = 0; i < n; i++) {
        expect(pageProgress(0, i, n)).toBe(0);
        expect(pageProgress(1, i, n)).toBe(1);
      }
      expect(pageProgress(1e-3, 0, n)).toBeGreaterThan(0);
      expect(pageProgress(1 - 1e-3, n - 1, n)).toBeLessThan(1);
    }
    expect(enterAngle(0)).toBe(Math.PI / 2);
    expect(enterAngle(1)).toBe(0);
    expect(exitAngle(0)).toBe(0);
    expect(exitAngle(1)).toBe(Math.PI / 2);
  });

  it('T-TPL-C024-4 纸的截面：平铺和翻过去时是平的（铺满 / 整页在书脊另一侧），弧长不变', () => {
    const L = 1920;
    for (const lag of [1, -1] as const) {
      const flat = pageProfile(0, 1, L, lag);
      expect(flat.x[SEGMENTS]).toBeCloseTo(L, 6);
      expect(Math.max(...flat.z.map(Math.abs))).toBeCloseTo(0, 6);
      const over = pageProfile(Math.PI, 1, L, lag);
      expect(over.x[SEGMENTS]).toBeCloseTo(-L, 6);
      // 立着（进入的起点、退出的终点）：每一点都在书脊外侧或正上方（x ≤ 0），透视下也在画外
      for (const curl of [0, 0.5, 1]) {
        const upright = pageProfile(Math.PI / 2, curl, L, lag);
        expect(Math.max(...upright.x.map(Math.abs))).toBeLessThan(1e-9);
        expect(upright.z[SEGMENTS]).toBeCloseTo(L, 6);
      }
      // 翻到一半：弯着，外沿离书脊比 L 近，但每段长度加起来还是 L
      const mid = pageProfile(Math.PI / 4, 1, L, lag);
      let len = 0;
      for (let j = 1; j <= SEGMENTS; j++) len += Math.hypot(mid.x[j]! - mid.x[j - 1]!, mid.z[j]! - mid.z[j - 1]!);
      expect(len).toBeCloseTo(L, 6);
      expect(Math.hypot(mid.x[SEGMENTS]!, mid.z[SEGMENTS]!)).toBeLessThan(L);
    }
  });

  it.each([
    { pages: 1, easing: 'cubicInOut' },
    { pages: 2, easing: 'backIn' },
    { pages: 3, easing: 'cubicInOut' },
    { pages: 4, easing: 'linear' },
    { pages: 5, easing: 'elasticOut' },
    { pages: 3, easing: [1 / 3, 1, 2 / 3, -1] },
  ])('T-TPL-C024-5 $pages 页、$easing 的进出音效都对准各页首次起翻', async ({ pages, easing }) => {
    const { instance, cues, win } = await setupFlip({ pages, easing });
    const curve = ease.from(easing);
    expect(cues).toHaveLength(2 * pages);
    for (const [phase, window] of [win.in, win.out].entries()) {
      for (let i = 0; i < pages; i++) {
        const at = cues[phase * pages + i]!;
        const progressAt = (t: number) => pageProgress(eased(t, window, curve), i, pages);
        expect(progressAt(at - 1e-6)).toBe(0);
        expect(progressAt(at + 1e-6)).toBeGreaterThan(0);
        // 这条贝塞尔曲线在 1/8 之前已带动第二页，到一半又退回去，不能误选后一次起翻。
        if (Array.isArray(easing) && i === 1) expect(at).toBeLessThan(window.start + (window.end - window.start) / 8);
      }
    }
    instance.dispose?.();
  });

  it('T-TPL-C024-6 五页静音、零停留时，首末余量内纸页侧立，剪辑点前后全铺开', async () => {
    const { instance, scene, win, cues } = await setupFlip({ pages: 5, sound: null });
    expect(cues).toEqual([]);
    expect(instance.cutTime).toBe(win.cutTime);
    expect(instance.duration).toBe(win.duration);
    const pages = scene.children[0]!.children;
    expect(pages).toHaveLength(5);
    for (const t of [0, win.in.start, win.in.end, win.cutTime, win.out.start, win.out.end, win.duration]) {
      instance.update(t);
      for (const page of pages) {
        if (!(page instanceof THREE.Mesh)) throw new Error('缺少书页网格');
        const pos = page.geometry.getAttribute('position');
        expect(pos.getX(0)).toBe(t >= win.out.end ? -960 : 960);
        expect(pos.getX(pos.count - 1)).toBe(t <= win.in.start ? 960 : -960);
      }
    }
    instance.dispose?.();
  });

  it('T-TPL-C024-7 连翻三页预设在 60 fps 时的六个音效时刻符合 cubicInOut 解析解', async () => {
    const preset = manifest.presets!.find((p) => p.key === 'riffle')!;
    const { instance, cues } = await setupFlip(applyPreset(defs, preset), 60);
    // 三页的起点都在曲线前半段 p = 4t³。进出各 1 秒，首末各让出一帧，停留 0.2 秒。
    const fractions = [0, 0.45, 0.9].map((offset) => Math.cbrt(offset / 1.9 / 4));
    const expected = [1 / 60, 1.2].flatMap((start) => fractions.map((t) => start + t * 59 / 60));
    expect(cues).toHaveLength(expected.length);
    expected.forEach((at, index) => expect(cues[index]).toBeCloseTo(at, 8));
    instance.dispose?.();
  });
});
