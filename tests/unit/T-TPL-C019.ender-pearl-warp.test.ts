// 019 末影珍珠传送 allay.builtin.ender-pearl-warp 的验收测试（docs/template-catalog.md 第 2 节、docs/templates/ender-pearl-warp.md）。
// 画面本身由 test:engine 的 T-TPL-3、4、5 检查；这里测 manifest、运动公式和模板实际送给着色器的参数。
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { describe, expect, it, vi } from 'vitest';
import { ease } from '../../packages/engine/src/ease';
import { createRng } from '../../packages/engine/src/random';
import { applyPreset, defaultParams, localizePresetParams, parseManifest, sameValue, sanitizeParams, type ParamDef, type ParamValues, type SetupContext } from '../../packages/template-sdk/src/index';
import { eased, transitionWindows } from '../../packages/templates/_lib/src/timing';
import template from '../../packages/templates/ender-pearl-warp/src/index';
import { BAND, cellScale, farthestCorner, LAND_AT, pearlAt, portalOffset, portalShade, portalSize, thresholdIn, thresholdOut } from '../../packages/templates/ender-pearl-warp/src/layout';
import { randomParamSets } from '../engine/random-params';

const manifest = (() => {
  const r = parseManifest(JSON.parse(readFileSync(join(import.meta.dirname, '../../packages/templates/ender-pearl-warp/manifest.json'), 'utf8')));
  if (!r.ok) throw new Error(`manifest invalid: ${JSON.stringify(r)}`);
  return r.manifest;
})();
const defs = manifest.params ?? [];
const range = (key: string): [number, number] => {
  const p: ParamDef = defs.find((d) => d.key === key)!;
  if (p.type !== 'duration' && p.type !== 'integer') throw new Error(key);
  return [p.min, p.max];
};

const resolve = createRequire(new URL('../../packages/engine/package.json', import.meta.url)).resolve;
const THREE = await import(new URL('./three.module.js', pathToFileURL(resolve('three'))).href) as SetupContext['THREE'];

// 使用真实的场景和随机流，不提供游戏素材。粒子会合成一个纯色批次。
async function mount(params: ParamValues, width = 1920, height = 1080, fps = 60) {
  const scene = new THREE.Scene();
  const item = vi.fn(async () => null);
  const cue = vi.fn<SetupContext['audio']['cue']>();
  const instance = await template.setup({
    THREE, scene, params, ease, stage: { width, height, fps, aspect: width / height, pixelScale: 1 },
    random: (key = '') => createRng(Number(params.seed), key),
    resources: { texture: async () => null, item }, audio: { cue },
  } as unknown as SetupContext);
  const curtain = scene.children[0] as InstanceType<typeof THREE.Mesh>;
  const particles = scene.children[1] as InstanceType<typeof THREE.Mesh>;
  const pearl = scene.children[2];
  const uniforms = (curtain.material as InstanceType<typeof THREE.ShaderMaterial>).uniforms;
  const at = (t: number) => {
    instance.update(t);
    return { visible: curtain.visible, grow: uniforms.uCovIn!.value, shrink: uniforms.uCovOut!.value };
  };
  return { instance, at, item, cue, pearl, particles };
}

describe('T-TPL-C019 末影珍珠传送', () => {
  it('T-TPL-C019-1 manifest 合法，默认参数清洗后不变；转场、分组 particles、三段时间线、总时长在 0.1–30 秒；默认音效', () => {
    expect(manifest.id).toBe('allay.builtin.ender-pearl-warp');
    expect(manifest.category).toBe('transition');
    expect(manifest.tags?.[0]).toBe('particles');
    const d = defaultParams(defs, { locale: 'zh-CN' });
    expect(sanitizeParams(defs, d)).toEqual(d);
    expect(manifest.timeline?.segments.map((s) => s.param)).toEqual(['inDuration', 'hold', 'outDuration']);
    const [i, h, o] = [range('inDuration'), range('hold'), range('outDuration')];
    expect(i[0] + h[0] + o[0]).toBeGreaterThanOrEqual(0.1);
    expect(i[1] + h[1] + o[1]).toBeLessThanOrEqual(30);
    expect(d.throwSound).toBe('minecraft:entity.ender_pearl.throw');
    expect(d.teleportSound).toBe('minecraft:entity.player.teleport');
    // 粒子数上限：向外 + 落地 32 + 收拢一半
    const [, maxDensity] = range('density');
    expect(maxDensity + 32 + Math.round(maxDensity / 2)).toBeLessThanOrEqual(5000);
  });

  it('T-TPL-C019-2 每个自带预设都能载入：值经过清洗后不变', () => {
    expect(manifest.presets?.length).toBeGreaterThanOrEqual(2);
    for (const preset of manifest.presets ?? []) {
      for (const locale of ['zh-CN', 'en']) {
        const applied = applyPreset(defs, preset, { locale });
        for (const [k, v] of Object.entries(localizePresetParams(defs, preset.params, locale))) expect(sameValue(applied[k], v), `${preset.key}.${k} ${locale}`).toBe(true);
      }
    }
  });

  it('T-TPL-C019-3 珍珠：两端过起点和落点，中间高过两端', () => {
    const from: [number, number] = [-1000, -300];
    const to: [number, number] = [230, -110];
    expect(pearlAt(0, from, to, 400)).toEqual(from);
    const end = pearlAt(1, from, to, 400);
    expect(end[0]).toBeCloseTo(to[0], 9);
    expect(end[1]).toBeCloseTo(to[1], 9);
    expect(pearlAt(0.5, from, to, 400)[1]).toBeGreaterThan(Math.max(from[1], to[1]) + 300);
  });

  it('T-TPL-C019-4 幕布：剪辑点每一格都是整格（全不透明），首末都没有格；进入时离落点近的先长，退出时离出现点远的先消失', () => {
    const win = transitionWindows(60, 1, 0.2, 0.8);
    const ease = (x: number) => x;
    const land = win.in.start + LAND_AT * (win.in.end - win.in.start);
    const covIn = (t: number) => eased(t, { start: land, end: win.in.end }, ease) * (1 + BAND);
    const covOut = (t: number) => eased(t, win.out, ease) * (1 + BAND);
    const maxD = farthestCorner(0, 0, 960, 540);
    for (const t of [win.cutTime - 1 / 60, win.cutTime, win.cutTime + 1 / 60]) {
      for (let k = 0; k <= 20; k++) {
        const d = (k / 20) * maxD;
        for (const r of [0, 0.5, 0.9999]) expect(cellScale(thresholdIn(d, maxD, r), thresholdOut(d, maxD, r), covIn(t), covOut(t))).toBe(1);
      }
    }
    for (let k = 0; k <= 20; k++) {
      const d = (k / 20) * maxD;
      for (const r of [0, 0.5, 0.9999]) {
        expect(cellScale(thresholdIn(d, maxD, r), thresholdOut(d, maxD, r), covIn(win.in.start), 0)).toBe(0);
        expect(cellScale(thresholdIn(d, maxD, r), thresholdOut(d, maxD, r), 1 + BAND, covOut(win.duration - 1 / 60))).toBe(0);
      }
    }
    expect(thresholdIn(0, maxD, 0.5)).toBeLessThan(thresholdIn(maxD, maxD, 0.5));
    expect(thresholdOut(maxD, maxD, 0.5)).toBeLessThan(thresholdOut(0, maxD, 0.5));
    expect(farthestCorner(960, 540, 960, 540)).toBeCloseTo(Math.hypot(1920, 1080), 9);
  });

  it('T-TPL-C019-6 格心越过画角时，边缘格在整个剪辑窗口内完整覆盖', () => {
    // 1920 × 1080、格宽 86.4 时，第 (11, 6) 格的中心在右上角之外。
    const maxD = farthestCorner(0, 0, 960, 540);
    const d = Math.hypot(993.6, 561.6);
    expect(d).toBeGreaterThan(maxD);
    for (const r of [0, 0.0018132925033569336, 0.99999, 1]) {
      const enter = thresholdIn(d, maxD, r);
      const leave = thresholdOut(d, maxD, r);
      expect(enter).toBeLessThanOrEqual(1);
      expect(leave).toBeGreaterThanOrEqual(0);
      expect(cellScale(enter, leave, 1 + BAND, 0)).toBe(1);
    }
  });

  it('T-TPL-C019-5 传送门粒子：出生时在偏移处，先略往外再收回中心并落下；大小从 0 长满；亮度 0.4–1.0', () => {
    expect(portalOffset(0, 10, 20, 5)).toEqual([10, 25]);
    expect(portalOffset(0.25, 10, 0, 0)[0]).toBeGreaterThan(10);
    const end = portalOffset(1, 10, 20, 5);
    expect(end[0]).toBeCloseTo(0, 9);
    expect(end[1]).toBeCloseTo(0, 9);
    expect(portalSize(0)).toBe(0);
    expect(portalSize(1)).toBe(1);
    expect(portalShade(0)).toBeCloseTo(0.4, 9);
    expect(portalShade(1)).toBeCloseTo(1, 9);
  });

  it('T-TPL-C019-7 紫颂果在首帧余量结束后直接展开，不加载珍珠也不播放投掷声', async () => {
    const params = applyPreset(defs, manifest.presets!.find((p) => p.key === 'chorus')!);
    const { instance, at, item, cue, pearl, particles } = await mount(params);
    const win = transitionWindows(60, 0.7, 0.2, 0.8);
    expect(item).not.toHaveBeenCalled();
    expect(pearl).toBeUndefined();
    expect(cue.mock.calls.map(([id, t]) => [id, t])).toEqual([
      ['minecraft:item.chorus_fruit.teleport', win.in.start],
      ['minecraft:item.chorus_fruit.teleport', win.out.start],
    ]);
    expect(at(win.in.start).visible).toBe(false);
    const early = win.in.start + (win.in.end - win.in.start) / 4;
    expect(at(early)).toEqual({ visible: true, grow: expect.closeTo(0.125 * (1 + BAND), 9), shrink: 0 });
    const attrs = particles.geometry.getAttribute('aA');
    const births = Array.from({ length: attrs.count / 4 }, (_, i) => attrs.getZ(i * 4));
    expect(Math.min(...births)).toBeGreaterThanOrEqual(Math.fround(win.in.start));
    expect(births.filter((t) => t <= win.in.start + 0.05).length).toBeGreaterThanOrEqual(32);
    expect(instance.cutTime).toBe(win.cutTime);
    expect(instance.duration).toBe(win.duration);
    instance.dispose?.();
  });

  it('T-TPL-C019-8 默认仍先飞行 35%，落地才展开幕布并播放传送声', async () => {
    const { instance, at, cue, pearl } = await mount(defaultParams(defs));
    const win = transitionWindows(60, 1, 0.2, 0.8);
    const land = win.in.start + 0.35 * (win.in.end - win.in.start);
    expect(cue.mock.calls.map(([id, t]) => [id, t])).toEqual([
      ['minecraft:entity.ender_pearl.throw', win.in.start],
      ['minecraft:entity.player.teleport', land],
      ['minecraft:entity.player.teleport', win.out.start],
    ]);
    expect(at((win.in.start + land) / 2).visible).toBe(false);
    expect(pearl?.visible).toBe(true);
    expect(at((land + win.in.end) / 2).grow).toBeCloseTo((1 + BAND) / 2, 9);
    expect(pearl?.visible).toBe(false);
    instance.dispose?.();
  });

  it('T-TPL-C019-9 随机参数和零停留极值下，剪辑点前后一帧幕布全满，首尾收净', async () => {
    const formats = [[1920, 1080], [1080, 1920], [1080, 1080]] as const;
    const sets = randomParamSets(defs, 50, 20261113);
    for (const pearl of [false, true]) {
      sets.push({ ...defaultParams(defs), pearl, density: pearl ? 1500 : 0, inDuration: 0.3, hold: 0, outDuration: 0.2 });
    }
    for (const [i, values] of sets.entries()) {
      const params = sanitizeParams(defs, values);
      const [width, height] = formats[i % formats.length]!;
      const fps = [24, 30, 60][Math.floor(i / 3) % 3]!;
      const { instance, at } = await mount(params, width, height, fps);
      const cut = Number(params.inDuration) + Number(params.hold) / 2;
      expect(instance.cutTime).toBe(cut);
      expect(instance.duration).toBe(Number(params.inDuration) + Number(params.hold) + Number(params.outDuration));
      const inEnd = Math.min(Number(params.inDuration), cut - 1 / fps);
      expect(at(1 / fps + (inEnd - 1 / fps) / 4).visible).toBe(!params.pearl);
      for (const t of [cut + 1 / fps, cut - 1 / fps, cut]) {
        expect(at(t)).toEqual({ visible: true, grow: 1 + BAND, shrink: 0 });
      }
      for (const t of [0, 1 / fps, instance.duration - 1 / fps, instance.duration]) expect(at(t).visible).toBe(false);
      instance.dispose?.();
    }
  });
});
