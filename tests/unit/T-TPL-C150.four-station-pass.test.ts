import { readFileSync } from 'node:fs';
import { expect, it } from 'vitest';
import { applyPreset, sanitizeParams, TemplateManifestSchema } from '../../packages/template-sdk/src/index';
import { overlayWindows } from '../../packages/templates/_lib/src/timing';
import { timeAtRef, refFrameAt } from '../../packages/templates/_lib/src/ref-track';
import { frameCount } from '../../packages/engine/src/frames';
import { CUES, SEG, pose, smoke, stationY } from '../../packages/templates/four-station-pass/src/layout';

it('T-TPL-C150-6 三股烟分开扩散，中央半透明边界先下压，最后五帧全幅淡出', () => {
  expect(smoke(6).bottom.slice(2, 5)).toEqual([240, 248, 320]);
  expect(smoke(6).right.slice(2, 7)).toEqual([530, 560, 590, 580, 520]);
  expect(smoke(24).bottom.slice(0, 3)).toEqual([96, 104, 144]);
  expect(smoke(24).right.slice(-2)).toEqual([371, 461]);
  expect([163, 164, 166, 168, 169].map(f => smoke(f).exit)).toEqual([12, 36, 84, 132, 156]);
  expect([171, 172, 173, 174, 175, 176].map(f => smoke(f).fade)).toEqual([1, .79, .58, .37, .17, 0]);
  expect(smoke(165.5).exit).toBe(72);
});
const manifest = TemplateManifestSchema.parse(JSON.parse(readFileSync(new URL('../../packages/templates/four-station-pass/manifest.json', import.meta.url), 'utf8')));
it('T-TPL-C150-1 月盘保持以后缩小并下移', () => {
  expect(pose(90)).toMatchObject({
    cx: 304, cy: 170.625,
    r: 145.375
  });
  expect(pose(163)).toMatchObject({
    cx: 303.125, cy: 235,
    r: 114.5
  });
});
it('T-TPL-C150-2 盔甲先暗下来，再随退出音收走', () => {
  expect(pose(125).lit).toBeLessThan(pose(109).lit);
  expect(pose(CUES[1]).lit).toBe(0);
});
it('T-TPL-C150-3 双语预设可往返，默认总帧数和参考片一致', () => {
  for (const locale of ['zh-CN', 'en']) {
    const values = manifest.presets!.map(p => applyPreset(manifest.params!, p, {
      locale
    }));
    expect(values[0]).not.toEqual(values[1]);
    for (const p of values) {
      expect(sanitizeParams(manifest.params!, JSON.parse(JSON.stringify(p)), {
        locale
      })).toEqual(p);
      const duration = Number(p.inDuration) + Number(p.hold) + Number(p.outDuration);
      expect(duration * 60).toBeCloseTo(181, 10);
      expect(frameCount(duration, 60)).toBe(182);
    }
  }
});
it('T-TPL-C150-4 拉长停留后音画仍同步，倒序跳帧得到相同姿态', () => {
  const win = overlayWindows(30, .7, 8, .4);
  const frames = CUES.flatMap(f => [f - 1, f, f + 1]);
  for (const f of frames) expect(refFrameAt(timeAtRef(f, win, SEG), win, SEG)).toBeCloseTo(f);
  expect(frames.map(f => pose(f))).toEqual([...frames].reverse().map(f => pose(f)).reverse());
});

it('T-TPL-C150-5 退场按轮廓散焦，卷积对称且不损失中心亮点的覆盖量', async () => {
  const { soften } = await import('../../packages/templates/four-station-pass/src/defocus');
  const src = new Float32Array(25 * 25);
  const center = 12 * 25 + 12;
  src[center] = 1;
  const out = soften(src, 25, 3.5);
  expect(out.reduce((sum, x) => sum + x, 0)).toBeCloseTo(1, 5);
  expect(out[center + 3]).toBeCloseTo(out[center - 75]!, 6);
  expect(out[center]).toBeGreaterThan(out[center + 1]!);
  expect(pose(124).blur).toBe(0);
  expect(pose(141).blur).toBeLessThan(pose(150).blur);
  expect(pose(158).blur).toBe(1);
});

it('T-TPL-C150-7 烟柱分叉晚于右上烟头，左下凹谷和月下缺口分别收拢', () => {
  const early = smoke(8);
  expect(early.bottom[4]!).toBeGreaterThan(early.bottom[2]! + 90);
  expect(early.bottom[4]!).toBeGreaterThan(early.bottom[7]! + 50);
  expect(early.right[5]!).toBeGreaterThan(early.right[2]! + 50);
  expect(early.right[5]!).toBeGreaterThan(early.right[7]! + 30);
  expect(smoke(23).right[7]).toBe(468.5);
  expect(smoke(36).bottom[3]).toBeLessThan(0);
  expect(smoke(36).bottom[7]).toBe(48);
  expect(smoke(43).bottom.every(y => y < 0)).toBe(true);
  const frames = [1, 3, 6, 16, 26, 32.75, 36, 40, 67, 162, 171, 176];
  expect(frames.map(smoke)).toEqual([...frames].reverse().map(smoke).reverse());
});

it('T-TPL-C150-8 镜头拉远期间月盘边缘连续，轨迹经过每条实测截线', () => {
  for (const [f, top, bottom] of [[56, 23.6, 315.1], [110, 32.25, 318.75], [141, 63.25, 329.75],
    [150, 81.25, 336], [163, 120.5, 349.5]] as const) {
    expect(pose(f).cy - pose(f).r).toBeCloseTo(top, 1);
    expect(pose(f).cy + pose(f).r).toBeCloseTo(bottom, 1);
  }
  for (let f = 76; f < 175; f += .5) {
    expect(pose(f + .5).cy).toBeGreaterThanOrEqual(pose(f).cy);
    expect(pose(f + .5).r).toBeLessThanOrEqual(pose(f).r);
  }
});

it('T-TPL-C150-9 退镜时各件独立下移，不能让胸甲与护腿相接', () => {
  const row = (f: number) => [0, 1, 2, 3].map(i => stationY(f, i));
  expect(row(90)).toEqual([93, 171, 241, 295]);
  expect(row(115)).toEqual([99, 182, 250, 303]);
  expect(row(158)).toEqual([150, 219, 281, 326]);
  expect(row(90)).toEqual([93, 171, 241, 295]);
  const w = overlayWindows(60, 38 / 60, .9, 89 / 60);
  for (const f of [23, 56, 92, 141, 165, 175, 176]) expect(refFrameAt(f / 60, w, SEG)).toBeCloseTo(f, 8);
});
