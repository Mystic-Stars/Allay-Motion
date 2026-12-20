import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { describe, expect, it, vi } from 'vitest';
import { applyPreset, defaultParams, parseManifest, sanitizeParams, type SetupContext } from '../../packages/template-sdk/src/index';
import { refFrameAt, timeAtRef } from '../../packages/templates/_lib/src/ref-track';
import { overlayWindows } from '../../packages/templates/_lib/src/timing';
import template from '../../packages/templates/mosaic-countdown/src/index';
import { beatAt, blockInk, digitAt, dotAt, exposureAt, finishAt, finishInk, PARTICLES, pixel, SEG, streakAt } from '../../packages/templates/mosaic-countdown/src/layout';

const parsed = parseManifest(JSON.parse(readFileSync(join(import.meta.dirname, '../../packages/templates/mosaic-countdown/manifest.json'), 'utf8')));
if (!parsed.ok) throw new Error(JSON.stringify(parsed));
const { params = [], presets = [] } = parsed.manifest;
const defaults = defaultParams(params, { locale: 'en' });
const win = overlayWindows(60, Number(defaults.inDuration), Number(defaults.hold), Number(defaults.outDuration));
const frame = (f: number) => refFrameAt(f / 60, win, SEG);
function takes() {
  for (const locale of ['zh-CN', 'en'] as const) {
    for (const preset of presets) {
      const result = applyPreset(params, preset, { locale });
      expect(sanitizeParams(params, result)).toEqual(result);
    }
  }
  return presets.map((p) => applyPreset(params, p, { locale: 'en' }));
}

describe('T-TPL-C286 点阵倒计时', () => {
  it('T-TPL-C286-1 三到二的交集常亮，差集逐渐变化', () => {
    let common = 0;
    for (let y = 0; y < 9; y++) for (let x = 0; x < 15; x++) {
      if (!pixel(3, x, y) || !pixel(2, x, y)) continue;
      common++;
      for (const f of [72, 74, 78, 80, 81]) expect(dotAt(beatAt(f, 3, true), x, y)).toBe(1);
    }
    expect(common).toBeGreaterThan(20);
    expect(dotAt(beatAt(76.5, 3, true), 4, 5)).toBe(0.5);
  });
  it('T-TPL-C286-2 各拍数均包含一，终点仅一次转零', () => {
    for (const start of [1, 3, 5, 10]) {
      const values = Array.from({ length: 250 }, (_, i) => beatAt(i, start, true).value);
      expect([...new Set(values)]).toEqual(Array.from({ length: start + 1 }, (_, i) => start - i));
      expect(values.indexOf(0)).toBe(235);
    }
  });
  it('T-TPL-C286-3 三拍开场切换为点阵倒数', () => {
    const p = takes()[1]!;
    expect(p).toMatchObject({ descending: true, start: 3, dotSize: 12 });
    expect([40, 115, 195, 235].map((f) => beatAt(frame(f), Number(p.start), true).value)).toEqual([3, 2, 1, 0]);
  });
  it('T-TPL-C286-4 正数换拍前后、结束词上冲、光环和余帧', () => {
    expect([80, 81, 82, 155, 156, 157, 80].map((f) => beatAt(frame(f), 3, false).value)).toEqual([1, 2, 2, 2, 3, 3, 1]);
    expect(finishAt(254).y).toBeLessThan(finishAt(278).y);
    expect([297, 298, 299, 300].map((f) => finishAt(f).radius)).toEqual([24, 41, 41, 59]);
    expect([307, 308, 309].map((f) => finishAt(f).inner)).toEqual([310, 353, 366]);
    expect([302, 305, 310, 320, 327].map((f) => finishAt(f).angle)).toEqual([-27.8, -1.1, 12.4, 27.2, 30.5]);
    expect([320, 324, 327].map((f) => finishAt(f).core)).toEqual([69, 31, 6]);
    expect(finishAt(327).fade).toBeGreaterThan(0);
    expect(finishAt(328).fade).toBe(0);
  });
  it('T-TPL-C286-5 正数拍的字高和叠化来自各自时钟', () => {
    const height = (n: number, index: number) => Math.round(134 * digitAt(frame(n), index, 3).scale);
    expect([4, 5, 10, 15, 20, 40, 60].map((n) => height(n, 0))).toEqual([0, 3, 23, 63, 88, 126, 134]);
    expect([83, 84, 89, 94, 99, 84].map((n) => height(n, 1))).toEqual([0, 3, 23, 63, 88, 3]);
    expect(digitAt(frame(84), 0, 3).alpha).toBeGreaterThan(0.1);
    expect(digitAt(frame(160), 1, 3).alpha).toBeCloseTo(0.142);
    expect(height(165, 2)).toBe(23);
    expect(blockInk(1, 10, 15)).toBe(true);
    expect(blockInk(2, 49, 43)).toBe(false);
    expect(blockInk(3, 44, 55)).toBe(true);
  });
  it('T-TPL-C286-6 光迹下落、结束词抖动和旋转停帧', () => {
    for (const locale of ['zh-CN', 'en'] as const) expect(defaultParams(params, { locale }).finish).toBe('GO');
    const trail = PARTICLES.streaks[1]!;
    expect(streakAt(229, trail)).toBeNull();
    expect(streakAt(240, trail)).toEqual({ top: 101, bottom: 173 });
    expect(streakAt(244, trail)).toEqual({ top: 158, bottom: 259 });
    expect(finishInk(117, 45)).toBe(false);
    expect(finishInk(181, 60)).toBe(false);
    expect(finishInk(154, 60)).toBe(true);
    expect([241, 247, 258, 279, 286, 287, 292, 287].map((n) => Math.round(114 - finishAt(frame(n)).y)))
      .toEqual([352, 252, 170, 122, 117, 128, 103, 128]);
    expect([286, 287, 288, 291, 292, 293].map((n) => finishAt(n).x)).toEqual([-7, -19, -19, 2, 5, 3]);
    expect([310, 311, 312, 313, 314].map((n) => finishAt(n).angle)).toEqual([12.4, 12.4, 12.4, 17.7, 17.7]);
    expect([302, 303, 304].map((n) => finishAt(n).core)).toEqual([55, 85, 94]);
  });
  it('T-TPL-C286-7 旋转关键帧精确取值，子帧和跨帧区间仍线性插值', () => {
    expect([308, 304.5, 305, 306, 308].map((f) => finishAt(f).angle)).toEqual([6.3, -7.35, -1.1, -1.55, 6.3]);
    expect(finishAt(301.5).alpha).toBe(0.28);
    expect(streakAt(241.5, PARTICLES.streaks[1]!)).toEqual({ top: 122.375, bottom: 205.25 });
  });
  it('T-TPL-C286-8 每条光迹释放自建材质，共用几何体只释放一次', async () => {
    const { resolve } = createRequire(new URL('../../packages/engine/package.json', import.meta.url));
    const moduleUrl = new URL('./three.module.js', pathToFileURL(resolve('three')));
    const THREE = await import(moduleUrl.href) as SetupContext['THREE'];
    const scene = new THREE.Scene();
    const ctx: Pick<SetupContext, 'THREE' | 'scene' | 'params' | 'stage'> = {
      THREE, scene, params: { ...defaults, sound: null },
      stage: { width: 1920, height: 1080, aspect: 16 / 9, fps: 60, pixelScale: 1 },
    };
    const instance = await template.setup(ctx as SetupContext);
    const trails = scene.children.flatMap((mesh) =>
      mesh instanceof THREE.Mesh && mesh.material instanceof THREE.MeshBasicMaterial ? [{ mesh, material: mesh.material }] : [],
    );
    expect(trails).toHaveLength(PARTICLES.streaks.length);
    const geometry = trails[0]!.mesh.geometry;
    const releaseGeometry = vi.spyOn(geometry, 'dispose');
    const releases = trails.map(({ mesh, material }) => {
      expect(mesh.geometry).toBe(geometry);
      return vi.spyOn(material, 'dispose');
    });
    // 网格换成外部材质数组后，模板仍只负责创建时的材质。
    const replacement = new THREE.MeshBasicMaterial();
    const releaseReplacement = vi.spyOn(replacement, 'dispose');
    trails[0]!.mesh.material = [replacement];
    instance.dispose?.();
    for (const release of releases) expect(release).toHaveBeenCalledOnce();
    expect(releaseGeometry).toHaveBeenCalledOnce();
    expect(releaseReplacement).not.toHaveBeenCalled();
    replacement.dispose();
  });
  it('T-TPL-C286 默认帧数与变速后的事件映射', () => {
    expect(win.duration * 60).toBeCloseTo(369);
    const changed = overlayWindows(30, 0.43, 2.1, 0.65);
    for (const f of [SEG.inEnd, SEG.outStart, 15, SEG.outEnd, 15]) {
      expect(refFrameAt(timeAtRef(f, changed, SEG), changed, SEG)).toBeCloseTo(f);
    }
  });
});

it('T-TPL-C286-9 三拍首笔、末拍上冲和星芒曝光互不提前', () => {
  for (const [i, start] of [5, 84, 160].entries()) {
    expect(digitAt(start - 1, i, 3).scale).toBe(0);
    expect(digitAt(start, i, 3).alpha).toBeCloseTo(i ? .59 : 1);
    expect(digitAt(start + 3, i, 3).alpha).toBe(1);
  }
  expect(digitAt(65, 0, 3).x).toBeCloseTo(-7.73);
  expect(finishAt(240).alpha).toBe(0);
  expect(finishAt(241).alpha).toBe(1);
  expect(exposureAt(301)).toMatchObject({ wash: 0, lift: 6 });
  expect(exposureAt(302).wash).toBeCloseTo(.16);
  expect([323, 325, 327, 328].map(f => exposureAt(f).tail)).toEqual([.84, .48, .22, 0]);
});
