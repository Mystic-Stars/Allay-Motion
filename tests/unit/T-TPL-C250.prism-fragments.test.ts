import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { describe, expect, it } from 'vitest';
import { frameCount, subframeTimes } from '../../packages/engine/src/frames';
import { defaultParams, parseManifest, sanitizeParams, type SetupContext } from '../../packages/template-sdk/src/index';
import { refFrameAt, timeAtRef } from '../../packages/templates/_lib/src/ref-track';
import { overlayWindows } from '../../packages/templates/_lib/src/timing';
import { cutFace, type Vertex } from '../../packages/templates/prism-fragments/src/cut';
import { fracture, SHARDS, type Point } from '../../packages/templates/prism-fragments/src/fracture';
import { bucketPose, sceneUnit, SEG, SIZE } from '../../packages/templates/prism-fragments/src/layout';
import { flightAt } from '../../packages/templates/prism-fragments/src/motion';
import template from '../../packages/templates/prism-fragments/src/index';

const parsed = parseManifest(JSON.parse(readFileSync(join(import.meta.dirname, '../../packages/templates/prism-fragments/manifest.json'), 'utf8')));
if (!parsed.ok) throw new Error(JSON.stringify(parsed));
const manifest = parsed.manifest;
const defs = manifest.params ?? [];
const defaults = defaultParams(defs, { locale: 'en' });

const win = overlayWindows(60, Number(defaults.inDuration), Number(defaults.hold), Number(defaults.outDuration));
const pose = (frame: number) => bucketPose(refFrameAt(frame / 60, win, SEG));

function area(points: readonly Point[]) {
  return points.reduce((sum, [x, y], i) => {
    const next = points[(i + 1) % points.length]!;
    return sum + (x * next[1] - y * next[0]) / 2;
  }, 0);
}

describe('T-TPL-C250 棱片碎物', () => {
  it('T-TPL-C250-1 原片 155 帧，首现、上升减速、停留与第 75 帧最后一次整件抖动', () => {
    expect(manifest.id).toBe('allay.builtin.prism-fragments');
    expect(manifest.category).toBe('overlay');
    expect(defaults).toMatchObject({ inDuration: 60 / 60, hold: 16 / 60, outDuration: 78 / 60, pieces: 71, seed: 27, radius: 70 });
    expect(frameCount(win.duration, 60)).toBe(155);
    expect(defaults.item).toBe('minecraft:axolotl_bucket');
    for (const locale of ['zh-CN', 'en'] as const) {
      const d = defaultParams(defs, { locale });
      expect(sanitizeParams(defs, d)).toEqual(d);
    }
    expect(pose(4).visible).toBe(false);
    expect(180 + pose(4).y - SIZE / 2).toBeGreaterThan(360);
    expect(pose(5).visible).toBe(true);
    expect(pose(5).y).toBeCloseTo(227.2);
    expect(pose(12).y).toBeCloseTo(114.5);
    expect(pose(20).y).toBeCloseTo(61.4);
    expect(pose(60).y).toBeCloseTo(-0.33);
    const drop = (n: number) => pose(n).y - pose(n + 4).y;
    expect(drop(8)).toBeGreaterThan(drop(20));
    expect(drop(20)).toBeGreaterThan(drop(40));
    expect(pose(72)).toMatchObject({ x: 2, y: -1.3 });
    expect(pose(75)).toMatchObject({ x: -1.48, y: 2.8, broken: false });
  });

  it('T-TPL-C250-2 裂片完整覆盖图面，裁切保留 UV 和顶点色，空区域无三角面', () => {
    expect(SHARDS).toHaveLength(71);
    for (const count of [3, 7, 14, 71]) {
      const pieces = fracture(count, 11);
      expect(pieces).toHaveLength(count);
      expect(fracture(count, 11)).toEqual(pieces);
      expect(pieces.reduce((sum, s) => sum + area(s.polygon), 0)).toBeCloseTo(24 * 24, 6);
      for (const { polygon } of pieces) {
        for (let i = 2; i < polygon.length; i++) {
          expect(area([polygon[0]!, polygon[i - 1]!, polygon[i]!])).toBeGreaterThan(0);
        }
      }
    }
    const point = (x: number, y: number): Vertex => ({ x, y, z: 1, u: x / 2, v: y / 2, r: x / 2, g: 0, b: 0 });
    const face = [point(0, 0), point(2, 0), point(0, 2)];
    expect(cutFace(face, [[3, 3], [4, 3], [3, 4]])).toEqual([]);
    const cut = cutFace(face, [[1, -1], [4, -1], [1, 4]]);
    expect(cut.map((p) => p.u)).toContain(0.5);
    expect(area(cut.map(({ x, y }) => [x, y]))).toBeCloseTo(0.5);
    for (const p of cut) expect([p.u, p.v, p.r]).toEqual([p.x / 2, p.y / 2, p.x / 2]);
  });

  it('T-TPL-C250-3 预设可装载，变更种子和扩散距离影响轨迹，调时保留事件顺序', () => {
    const presets = manifest.presets ?? [];
    expect(presets[1]?.params).toMatchObject({ pieces: 3, seed: 11 });
    for (const preset of presets) {
      const params = { ...defaults, ...preset.params };
      expect(sanitizeParams(defs, params)).toEqual(params);
    }
    const first = SHARDS[0]!;
    expect(flightAt(first, 0, 96, 27, 1)).not.toEqual(flightAt(first, 0, 96, 11, 1));
    expect(flightAt(first, 0, 96, 27, 1).y).not.toEqual(flightAt(first, 0, 96, 27, 0.5).y);
    for (const [width, height] of [[640, 360], [360, 360], [360, 640]] as const) {
      expect(sceneUnit(width, height) * SIZE).toBeLessThan(width - 32);
    }
    for (const [i, h, o] of [[1, 16 / 60, 1.3], [0.1, 0.1, 0.1], [3, 12, 3]] as const) {
      const w = overlayWindows(60, i, h, o);
      for (const f of [10, 70, 100]) expect(refFrameAt(timeAtRef(f, w, SEG), w, SEG)).toBeCloseTo(f, 6);
    }
  });

  it('T-TPL-C250-4 第 76 帧开裂，边片和顶片分别追到第 112、145 帧，乱序回取一致', () => {
    const states = [75, 76, 77].map(pose);
    expect(states.map((s) => s.broken)).toEqual([false, true, true]);
    expect(states[1]).toMatchObject({ x: 2.7, y: -3.1 });
    const left = SHARDS.find((s) => s.path === 'leftTip')!;
    const top = SHARDS.find((s) => s.path === 'crest')!;
    expect(flightAt(left, 0, 84, 27, 1)).toMatchObject({ x: 207, y: 190 });
    expect(flightAt(left, 0, 112, 27, 1)).toMatchObject({ x: 19, y: 301 });
    expect(flightAt(top, 0, 140, 27, 1)).toMatchObject({ x: 311, y: 304 });
    expect(pose(145).visible).toBe(true);
    expect(pose(146).visible).toBe(false);
    for (const n of [0, 75, 76, 154]) {
      for (const t of subframeTimes(n / 60, 8, 360, 60, win.duration)) {
        const state = bucketPose(refFrameAt(t, win, SEG));
        if (n === 0 || n === 154) expect(state.visible).toBe(false);
        else expect(state.broken).toBe(n === 76);
      }
    }
    expect([75, 76, 77].map(pose)).toEqual(states);
  });

  it('T-TPL-C250-5 九片独立轨迹按各自的曝光边界离场，顶片最后贴底', () => {
    const ends = [
      ['base', 98], ['rightTip', 105], ['leftTip', 117], ['rightEdge', 120], ['rightWing', 127],
      ['leftWing', 133], ['leftGill', 140], ['rightGill', 142], ['crest', 146],
    ] as const;
    expect(SHARDS.filter(s => s.path)).toHaveLength(ends.length);
    for (const [path, off] of ends) {
      const i = SHARDS.findIndex(s => s.path === path);
      expect(i, path).toBeGreaterThanOrEqual(0);
      const sample = (frame: number) => flightAt(SHARDS[i]!, i, frame, 27, 1);
      expect([off - 1, off - 0.51, off - 0.5, off, off - 1].map(f => sample(f).visible), path)
        .toEqual([true, true, false, false, true]);
      if (path === 'crest') expect(sample(145)).toMatchObject({ x: 314, y: 358.5, visible: true });
    }
  });

  it('T-TPL-C250-6 从离屏合成移到主场景后，左侧尖片和顶片按帧退出，倒拖恢复', async () => {
    const resolve = createRequire(new URL('../../packages/engine/package.json', import.meta.url)).resolve;
    const THREE = await import(new URL('./three.module.js', pathToFileURL(resolve('three'))).href) as SetupContext['THREE'];
    const scene = new THREE.Scene();
    const local = { scene: new THREE.Scene(), object: new THREE.Group(), setEffects() {}, dispose() {} };
    const whole = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), new THREE.MeshBasicMaterial());
    const instance = await template.setup({
      THREE, scene, stage: { width: 640, height: 360, fps: 60 }, params: defaults,
      resources: { item: async () => ({ single: () => whole }) },
      compositions: { create: () => local }, audio: { cue() {} },
    } as unknown as SetupContext);
    try {
      const debris = local.scene.children.find(child => child !== whole)!;
      expect(debris.children).toHaveLength(71);
      const left = debris.children[SHARDS.findIndex(s => s.path === 'leftTip')]!;
      const crest = debris.children[SHARDS.findIndex(s => s.path === 'crest')]!;
      expect(left.children.length).toBeGreaterThan(0);
      expect(crest.children.length).toBeGreaterThan(0);
      for (const n of [75, 76, 116, 117, 145, 146, 145, 116, 75]) {
        instance.update(n / 60);
        expect(whole.visible).toBe(n === 75);
        expect(local.object.visible).toBe(n <= 76);
        expect(debris.parent).toBe(n <= 76 ? local.scene : scene);
        expect(debris.visible).toBe(n >= 76 && n < 146);
        if (!debris.visible) continue;
        expect(left.visible).toBe(n < 117);
        expect(crest.visible).toBe(true);
        if (n === 116) {
          expect(left.position.x).toBeCloseTo(-325, 5);
          expect(left.position.y).toBeCloseTo(-152, 5);
        }
        if (n === 145) {
          expect(crest.position.x).toBeCloseTo(-6, 5);
          expect(crest.position.y).toBeCloseTo(-178.5, 5);
        }
      }
    } finally {
      instance.dispose?.();
      whole.geometry.dispose();
      whole.material.dispose();
    }
  });
});

it('T-TPL-C250-7 末片位于额头实面，补偿开裂面积，收尾散片按各自时刻退场', async () => {
  const { shardScale } = await import('../../packages/templates/prism-fragments/src/motion');
  const top = SHARDS.findIndex(s => s.path === 'crest');
  expect(SHARDS[top]!.center).toEqual([.25, -5.75]);
  expect(flightAt(SHARDS[top]!, top, 76, 27, 1)).toMatchObject({ x: 321.5, y: 145.5 });
  expect([76, 84, 96, 112].map(shardScale)).toEqual([1, 1.115, 1.13, 1]);
  const sample = (i: number, f: number) => flightAt(SHARDS[i]!, i, f, 27, 1);
  expect(sample(70, 128)).toMatchObject({ x: 252, y: 221 });
  expect(sample(70, 144).visible).toBe(true);
  expect(sample(70, 145).visible).toBe(false);
  expect(sample(69, 140).x).toBeCloseTo(147);
  expect(sample(top, 145).visible).toBe(true);
});
