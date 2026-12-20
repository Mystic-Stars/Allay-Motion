import { frameCount } from '../../packages/engine/src/frames';
import { createRequire } from 'node:module';
import { pathToFileURL } from 'node:url';
import type { SetupContext } from '../../packages/template-sdk/src/index';
import template from '../../packages/templates/trail-code/src/index';
import { readFileSync } from 'node:fs';
import { expect, it } from 'vitest';
import { applyPreset, sanitizeParams, TemplateManifestSchema } from '../../packages/template-sdk/src/index';
import { overlayWindows } from '../../packages/templates/_lib/src/timing';
import { timeAtRef, refFrameAt } from '../../packages/templates/_lib/src/ref-track';
import { CUES, SEG, pose, printSample, wallPose } from '../../packages/templates/trail-code/src/layout';
const manifest = TemplateManifestSchema.parse(JSON.parse(readFileSync(new URL('../../packages/templates/trail-code/manifest.json', import.meta.url), 'utf8')));
it('T-TPL-C194-1 砖墙先下落，三张照片错拍入场', () => {
  expect([12, 15, 18, 20, 22, 25].map(f => wallPose(f).edge)).toEqual([8, 51, 108, 156, 213, 325]);
  expect(pose(82, 1).y).toBeGreaterThan(pose(82, 0).y);
  expect(pose(82, 2).y).toBeLessThan(-120);
});
it('T-TPL-C194-6 砖墙先染红再后退，斜链随镜头向左右摆动', () => {
  expect([22, 32, 42].map(f => wallPose(f).sat)).toEqual([.15, .55, 1]);
  expect([44, 65, 76, 84, 100, 123].map(f => wallPose(f).pitch)).toEqual([102, 98, 93, 84, 76, 75.5]);
  const firstSeam = (f: number) => wallPose(f).seam - 2 * wallPose(f).pitch;
  expect([44, 65, 76].map(firstSeam)).toEqual([64, 79, 85]);
  expect(wallPose(123).seam - 3 * wallPose(123).pitch).toBeCloseTo(26.5);
  const chainX = (f: number) => wallPose(f).chains + pose(f).drift - 8;
  expect([123, 188, 239].map(f => Math.round(chainX(f)))).toEqual([94, 4, 41]);
  expect(pose(239)).toMatchObject({ x: 311.1, y: 176.7 });
});
it('T-TPL-C194-2 先摆向右侧再回左，右图最后着色', () => {
  expect(pose(123).x).toBeGreaterThan(pose(188).x);
  expect(pose(152, 0).colour).toBe(1);
  expect(pose(152, 2).colour).toBe(0);
  // 题签中心在原纸下缘往上 41 像素，折回超过 41 像素时题字倒置。
  expect(pose(83, 0).folded).toBeGreaterThan(41);
  expect(pose(83, 0).projection).toBe(104);
  expect(pose(87, 0).folded).toBeLessThan(41);
  expect(pose(95, 0).projection).toBe(165);
  expect(pose(97, 0).folded).toBe(0);
  expect(pose(83, 1).y).toBe(148);
  expect(pose(95, 1).y).toBe(167);
  expect(pose(310).shift).toBe(-182);
  expect(pose(314).shift).toBe(-631);
  expect(pose(315).shift).toBeLessThan(-640);
});
it('T-TPL-C194-7 三框各自摆动，回摆最快的两帧落在第 165 和 166 帧', () => {
  for (const [f, left, middle, right, angle] of [
    [123, 177.5, 409.1, 560.7, .191], [152, 176.8, 387.8, 555.7, .135],
    [165, 132.3, 333, 513.7, .079], [188, 87, 274.1, 472.3, -.013],
    [239, 124.7, 311.1, 503.1, -.016], [302, 124.5, 317.5, 511.1, .002]
  ] as const) {
    expect([0, 1, 2].map(i => pose(f, i).x)).toEqual([left, middle, right]);
    expect(pose(f).angle).toBeCloseTo(angle, 3);
  }
  const quick = Array.from({ length: 202 }, (_, i) => i + 101).filter(f => pose(f - 1).x - pose(f).x > 8);
  expect(quick).toEqual([165, 166]);
  for (const i of [0, 1, 2]) {
    const p = pose(100, i), q = pose(100 - 1e-5, i);
    expect(p.x).toBeCloseTo(q.x, 3);
    expect(p.y).toBeCloseTo(q.y, 3);
    expect(p.angle).toBeCloseTo(q.angle, 3);
  }
});
it('T-TPL-C194-8 相纸先行，砖墙右边的空底随后显出', () => {
  expect(pose(302).travel).toBe(0);
  for (const [f, left, edge] of [[303, 3, 640], [305, 22, 640], [307, 70, 638], [309, 179, 558], [310, 281, 458], [311, 423, 309], [312, 568, 173]] as const) {
    for (const i of [0, 1, 2]) {
      const v = pose(f, i);
      expect(Math.abs(v.x + v.travel - pose(302, i).x + left)).toBeLessThan(1);
      expect(v.shift + 640).toBe(edge);
    }
  }
  expect(pose(313).travel).toBeLessThan(-640);
  expect(pose(313).shift).toBeGreaterThan(-640);
});
it('T-TPL-C194-3 双语预设可往返，默认总帧数和参考片一致', () => {
  for (const locale of ['zh-CN', 'en']) {
    const values = manifest.presets!.map(p => applyPreset(manifest.params!, p, {
      locale
    }));
    expect(values[0]).toMatchObject({ photo1: '', photo2: '', photo3: '' });
    for (const k of ['item1', 'item2', 'item3']) expect(values[0]).not.toHaveProperty(k);
    expect(values[0]).not.toEqual(values[1]);
    for (const p of values) {
      expect(sanitizeParams(manifest.params!, JSON.parse(JSON.stringify(p)), {
        locale
      })).toEqual(p);
      const seconds = Number(p.inDuration) + Number(p.hold) + Number(p.outDuration);
      expect(seconds * 60).toBeCloseTo(324, 8);
      expect(frameCount(seconds, 60)).toBe(325);
    }
  }
});
it('T-TPL-C194-4 拉长停留后音画仍同步，倒序跳帧得到相同姿态', () => {
  const win = overlayWindows(30, .7, 8, .4);
  const frames = CUES.flatMap(f => [f - 1, f, f + 1]);
  for (const f of frames) expect(refFrameAt(timeAtRef(f, win, SEG), win, SEG)).toBeCloseTo(f);
  expect(frames.map(f => pose(f))).toEqual([...frames].reverse().map(f => pose(f)).reverse());
});

it('T-TPL-C194-5 三框上缘朝前，缺图保留空槽，横图裁切后逐框恢复颜色', async () => {
  const resolve = createRequire(new URL('../../packages/engine/package.json', import.meta.url)).resolve;
  const THREE = (await import(pathToFileURL(resolve('three')).href)) as SetupContext['THREE'];
  const defaults = applyPreset(manifest.params!, manifest.presets![0]!, { locale: 'en' });
  for (const mode of ['', 'missing', 'image']) {
    const scene = new THREE.Scene();
    const texture = new THREE.DataTexture(new Uint8Array(8), 2, 1);
    const ids: string[] = [];
    const instance = await template.setup({
      THREE, scene, stage: { width: 640, height: 360, fps: 60 }, audio: { cue() {} },
      params: mode ? { ...defaults, photo1: mode, photo2: mode, photo3: mode } : defaults,
      resources: { texture: async (id: string, options: { optional: boolean }) => {
        expect(options.optional).toBe(true);
        ids.push(id);
        return id === 'missing' ? null : texture;
      } },
      text: {
        create: () => ({ object: new THREE.Group(), width: 16, setOpacity() {} }),
        rasterize: () => ({ width: 2, height: 1, data: new Uint8Array([0, 1]) })
      }
    } as unknown as SetupContext);
    expect(ids).toEqual(mode ? Array(3).fill(mode) : []);
    const sample = (f: number) => {
      instance.update(f / 60);
      const result: number[][] = [];
      scene.traverse(o => {
        if (!(o instanceof THREE.Mesh) || !(o.material instanceof THREE.ShaderMaterial)) return;
        const u = o.material.uniforms;
        if (!u.usePhoto) return;
        expect(u.photo!.value).toBe(mode === 'image' ? texture : null);
        expect(u.usePhoto.value).toBe(mode === 'image' ? 1 : 0);
        if (mode === 'image') {
          expect(u.extent!.value.x).toBeCloseTo(162 / 240);
          expect(u.offset!.value.x).toBeCloseTo((1 - 162 / 240) / 2);
        }
        expect(o.parent!.rotation.x).toBe(0);
        result.push([u.sat!.value, u.folded!.value, u.projection!.value * o.parent!.scale.y]);
      });
      return result;
    };
    const first = sample(83);
    expect(first).toHaveLength(3);
    expect(first[0]![1]).toBeCloseTo(76);
    expect(first[0]![2]).toBeCloseTo(104);
    expect(sample(95).map(v => v[0])).toEqual([0, 1, 0]);
    expect(sample(152).map(v => v[0])).toEqual([1, 1, 0]);
    expect(sample(188).map(v => v[0])).toEqual([1, 1, 1]);
    expect(sample(83)).toEqual(first);
    instance.dispose?.();
    texture.dispose();
  }
});

it('T-TPL-C194-9 首个纸边按中心帧开关，左右两窗独立恢复颜色', () => {
  for (const [index, first] of [82, 77, 85].entries()) {
    expect(printSample(first - .8, first - 1, index).visible).toBe(false);
    expect(printSample(first - .2, first, index).visible).toBe(true);
    expect(printSample(first + .2, first, index).time).toBeCloseTo(first + .024);
    expect(printSample(165.2, 165, index).time).toBeCloseTo(165.2);
  }
  expect([105, 106, 109, 114].map(f => pose(f, 0).colour)).toEqual([0, .085, .44, 1]);
  expect([158, 159, 163, 168].map(f => pose(f, 2).colour)).toEqual([0, .04, .48, 1]);
  expect(pose(114, 2).colour).toBe(0);
});
