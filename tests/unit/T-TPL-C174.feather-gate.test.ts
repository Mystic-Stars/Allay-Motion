import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { pathToFileURL } from 'node:url';
import { describe, expect, it, vi } from 'vitest';
import { frameCount, frameTime, subframeTimes } from '../../packages/engine/src/frames';
import {
  applyPreset, defaultParams, sanitizeParams, TemplateManifestSchema, type ParamValues, type SetupContext,
} from '../../packages/template-sdk/src/index';
import template from '../../packages/templates/feather-gate/src/index';
import {
  choreography, CUE, letterPose, metalAt, placement, SEG, splitText, titleSlots, wingPose,
} from '../../packages/templates/feather-gate/src/layout';
import { labelPose } from '../../packages/templates/feather-gate/src/labels';
import { refDurations, timeAtRef } from '../../packages/templates/_lib/src/ref-track';

const manifest = TemplateManifestSchema.parse(JSON.parse(readFileSync(
  new URL('../../packages/templates/feather-gate/manifest.json', import.meta.url), 'utf8',
)));
const defs = manifest.params!;
const defaults = defaultParams(defs);
const resolve = createRequire(new URL('../../packages/engine/package.json', import.meta.url)).resolve;
const THREE = await import(new URL('./three.module.js', pathToFileURL(resolve('three'))).href) as SetupContext['THREE'];
type Mesh = InstanceType<typeof THREE.Mesh>;
type Shader = InstanceType<typeof THREE.ShaderMaterial>;

const formats = [[1920, 1080], [1080, 1920], [1080, 1080]] as const;
const stage = (width: number, height: number, fps: number) => ({ width, height, aspect: width / height, pixelScale: 1, fps });

async function mount(changes: ParamValues = {}, width = 1920, height = 1080, fps = 60) {
  const scene = new THREE.Scene();
  const layer = {
    scene: new THREE.Scene(), object: new THREE.Group(),
    setEffects: vi.fn(), dispose: vi.fn(),
  };
  const cue = vi.fn();
  const rasterize = vi.fn(({ text }: { text: string }) => ({
    width: 3, height: 3,
    data: text === '∅' ? new Uint8Array(9) : Uint8Array.of(1, 1, 1, 1, 0, 1, 1, 1, 1),
  }));
  const ctx = {
    THREE, scene, params: { ...defaults, ...changes }, stage: stage(width, height, fps),
    compositions: { create: () => layer },
    text: { rasterize }, audio: { cue }, ease: { from: () => (t: number) => t * t },
  } as unknown as SetupContext;
  const instance = await template.setup(ctx);
  const root = layer.scene.children[0]!;
  const meshes = root.children as Mesh[];
  const at = (frame: number) => {
    instance.update(frame / fps);
    layer.scene.updateMatrixWorld(true);
    return meshes.map(mesh => ({
      visible: layer.object.visible && root.visible && mesh.visible, matrix: mesh.matrixWorld.toArray(),
      uniforms: JSON.stringify((mesh.material as Shader).uniforms),
    }));
  };
  return { ctx, instance, root, meshes, scene, layer, at, cue, rasterize };
}

describe('T-TPL-C174 羽门题屏', () => {
  it('T-TPL-C174-1 三画幅读帧容得下字面和最宽长羽，窄幅飞行时羽尖也在安全区内', () => {
    for (const [width, height] of formats) {
      for (const span of [.45, .68, .84]) {
        for (const anchor of ['topLeft', 'center', 'bottomRight'] as const) {
          const box = placement({ width, height }, anchor, 1.5, 96, span);
          let excess = 0;
          for (let f = 18; f <= 280; f++) {
            for (const side of ['left', 'right'] as const) {
              const p = wingPose(f, side, span, box);
              const extent = Math.abs(p.ax) + Math.abs(p.bx);
              excess = Math.max(excess, box.left - p.x + extent, p.x + extent - box.right);
            }
          }
          expect(excess).toBe(0);
          for (const slot of titleSlots('☾CLEAR 2')) {
            const p = letterPose(140, slot, box);
            expect(2 * p.by * box.unit).toBeGreaterThan(100);
            expect(p.x - p.ax).toBeGreaterThan(box.left);
            expect(p.x + p.ax).toBeLessThan(box.right);
          }
        }
      }
    }
  });

  it('T-TPL-C174-2 单翼 3、6、10 片改变实物几何，主标题和两行小字仍按相同轨迹收束', async () => {
    const counts = new Set<number>();
    const poses = new Set<string>();
    for (const feathers of [3, 6, 10]) {
      const take = await mount({ feathers });
      const states = [49, 50, 62, 63, 82, 120, 140, 235, 252].map(f => take.at(f).slice(3));
      poses.add(JSON.stringify(states));
      counts.add(take.meshes[1]!.geometry.getAttribute('position').count);
      take.instance.dispose!();
    }
    expect(counts.size).toBe(3);
    expect(poses.size).toBe(1);
    expect(labelPose(49, true).reveal).toBe(0);
    expect(labelPose(50, true).reveal).toBeGreaterThan(0);
    expect(labelPose(62, false).reveal).toBe(0);
    expect(labelPose(63, false).reveal).toBeGreaterThan(0);
    expect(labelPose(82, false).reveal).toBe(1);
    expect(labelPose(252, false).opacity).toBe(0);
  });

  it('T-TPL-C174-3 双语参数和两套出厂预设通过清洗，短翼在翼根固定时收窄', async () => {
    expect(manifest.id).toBe('allay.builtin.feather-gate');
    expect(manifest.category).toBe('title');
    expect(manifest.timeline!.segments.map(s => s.param)).toEqual(['inDuration', 'hold', 'outDuration']);
    expect(manifest.presets!).toHaveLength(2);
    expect(manifest.presets![1]!.params).toEqual({ feathers: 4, span: .52 });
    for (const locale of ['zh-CN', 'en'] as const) {
      const base = defaultParams(defs, { locale });
      expect(base).toMatchObject({ ...refDurations(SEG), headline: '☾CLEAR 2', chapter: 'ACT XI',
        caption: 'HINTS AT A TRAGIC BACKSTORY...', feathers: 6, span: .68 });
      for (const def of defs) expect(def.label).toHaveProperty(locale);
      for (const preset of manifest.presets!) {
        expect(preset.name).toHaveProperty(locale);
        const params = applyPreset(defs, preset, { locale });
        expect(sanitizeParams(defs, { ...base, ...preset.params })).toEqual({ ...base, ...preset.params });
        const take = await mount(params);
        expect(take.instance.duration).toBeCloseTo(281 / 60, 10);
        expect(frameCount(take.instance.duration, 60)).toBe(282);
        expect(take.instance.cutTime).toBeNull();
        expect(take.at(140).every(m => m.visible)).toBe(true);
        const mat = take.meshes[1]!.material as Shader;
        const center = mat.uniforms.center!.value as InstanceType<typeof THREE.Vector3>;
        const axis = mat.uniforms.axesX!.value as InstanceType<typeof THREE.Vector3>;
        expect(center.x + axis.x).toBeCloseTo(151.5);
        expect(axis.x).toBeCloseTo(51.5 * Number(params.span) / .68);
        expect(take.at(281).some(m => m.visible)).toBe(false);
        expect(take.rasterize).not.toHaveBeenCalled();
        take.instance.dispose!();
        expect(take.scene.children).toHaveLength(0);
        expect(take.layer.scene.children).toHaveLength(0);
        expect(take.layer.dispose).toHaveBeenCalledTimes(1);
      }
    }
  });

  it('T-TPL-C174-4 事件前后帧任意回跳，顶点、遮挡、金光和小字一致，提示音只注册一次', async () => {
    const take = await mount();
    const clock = choreography(take.ctx);
    for (let n = 0; n < 282; n++) {
      const time = frameTime(n, 60, take.instance.duration);
      expect(clock.frameAt(time)).toBeCloseTo(n, 8);
      take.instance.update(time);
      expect(take.layer.object.visible).toBe(n >= 1 && n <= 279);
    }
    const light = take.meshes[0]!.geometry.getAttribute('position');
    const sample = (f: number) => {
      const state = take.at(f);
      return { state, shafts: Array.from(light.array), effects: take.layer.setEffects.mock.lastCall };
    };
    for (const event of [3, 9, 19, 23, 32, 50, 63, 82, 120, 186, 221, 235, 250, 275, 279]) {
      for (const frame of [event + 1, event - 1, event]) {
        expect(clock.frameAt(frame / 60)).toBeCloseTo(frame, 8);
        expect(timeAtRef(frame, clock.windows, SEG) * 60).toBeCloseTo(frame, 8);
        const first = sample(frame);
        take.at(165.25);
        take.at(9);
        expect(sample(frame)).toEqual(first);
      }
    }
    expect(take.at(279).some(m => m.visible)).toBe(true);
    expect(take.at(280).some(m => m.visible)).toBe(false);
    expect(take.cue).toHaveBeenCalledTimes(1);
    expect(take.cue).toHaveBeenCalledWith('minecraft:item.book.page_turn', expect.closeTo(CUE / 60, 9), { gain: .4 });
    take.instance.dispose!();
  });

  it('T-TPL-C174-5 七个字位分批入场，读帧保留倾角和厚度，最后只剩第二字和左翼', async () => {
    const slots = titleSlots('☾CLEAR 2');
    const box = placement(stage(1920, 1080, 60), 'center', 1, 48, .68);
    const at = (f: number) => slots.map(slot => letterPose(f, slot, box));
    expect(at(1).map(p => p.opacity)).toEqual([0, 1, 0, 0, 0, 0, 0]);
    expect(at(2).map(p => p.opacity)).toEqual([0, 1, 0, 0, 0, 0, 1]);
    expect(at(10).map(p => p.opacity)).toEqual([0, 1, 0, 1, 1, 0, 1]);
    expect(at(53)[0]!.y).toBeLessThan(90);
    expect(at(53)[1]!.y).toBeGreaterThan(210);
    expect(at(140).map(p => [p.x, p.y])).toEqual([
      [183, 165], [221, 173], [260, 167], [298, 171], [342, 174], [387, 170], [445, 169],
    ]);
    expect(at(100)[0]!.bx).toBeLessThan(0);
    expect(at(279).map(p => p.opacity)).toEqual([0, 1, 0, 0, 0, 0, 0]);
    expect(wingPose(279, 'left', .68, box)).toMatchObject({ y: 316, opacity: 1 });
    expect(wingPose(279, 'right', .68, box).opacity).toBe(0);
    const take = await mount();
    const position = take.meshes[5]!.geometry.getAttribute('position');
    const depths = new Set(Array.from({ length: position.count }, (_, i) => position.getZ(i)));
    expect(depths.has(-1) && depths.has(0)).toBe(true);
    expect(Math.max(...depths)).toBeGreaterThan(0);
    for (const mesh of take.meshes) {
      const vertices = mesh.geometry.getAttribute('position');
      expect(Array.from(vertices.array).every(Number.isFinite)).toBe(true);
      const index = mesh.geometry.getIndex()!;
      expect(index.count % 3).toBe(0);
      expect(Array.from(index.array).every(i => i >= 0 && i < vertices.count)).toBe(true);
    }
    take.instance.dispose!();
  });

  it('T-TPL-C174-6 多帧率、短时长、上限和 50 组参数保持首尾余量，变速保留提示音锚点', async () => {
    for (let i = 0; i < 52; i++) {
      const fps = [24, 30, 60][i % 3]!;
      const [width, height] = formats[i % 3]!;
      const ratio = (k: number) => i < 2 ? i : ((i * k) % 53) / 52;
      const take = await mount({
        inDuration: .2 + 2.8 * ratio(17), hold: .2 + 11.8 * ratio(29), outDuration: .2 + 2.8 * ratio(43),
        easing: i % 2 ? 'quadIn' : 'linear', sound: null, span: .45 + .39 * ratio(7), feathers: 3 + i % 8,
      }, width, height, fps);
      const clock = choreography(take.ctx);
      const { duration } = take.instance;
      expect(duration).toBeGreaterThanOrEqual(.6);
      expect(duration).toBeLessThanOrEqual(18);
      expect(clock.frameAt(clock.cueTime)).toBeCloseTo(23, 8);
      const shutter = (t: number) => subframeTimes(t, 16, 360, fps, duration);
      for (const t of [0, .5 / fps, ...shutter(0), duration - 1 / fps, ...shutter(duration), duration]) {
        take.instance.update(t);
        expect(take.root.visible).toBe(false);
        expect(take.layer.object.visible).toBe(false);
      }
      const mid = (clock.windows.in.end + clock.windows.out.start) * .5;
      take.instance.update(mid);
      expect(take.root.visible).toBe(true);
      expect(take.cue).not.toHaveBeenCalled();
      take.instance.dispose!();
    }
  });

  it('T-TPL-C174-7 可空内容、组合字、用户字体、缺墨字形和零音量', async () => {
    expect(splitText('风e\u0301🪶界', 3)).toEqual(['风', 'e\u0301', '🪶']);
    expect(titleSlots('羽'.repeat(60))).toHaveLength(40);
    for (const headline of ['', '  ', '∅', '风e\u0301🪶', '羽'.repeat(40)]) {
      const take = await mount({
        headline, chapter: '', caption: '', headlineFont: { family: 'system:sans' }, volume: 0, glow: 0,
      }, 1080, 1920);
      const first = take.at(.74 * take.instance.duration * 60);
      take.at(.18 * take.instance.duration * 60);
      expect(take.at(.74 * take.instance.duration * 60)).toEqual(first);
      expect(take.meshes[1]!.visible).toBe(true);
      expect(take.meshes[3]!.visible || take.meshes[4]!.visible).toBe(false);
      expect(take.rasterize).toHaveBeenCalledTimes(titleSlots(headline).length);
      for (const mesh of take.meshes) expect(Array.from(mesh.geometry.getAttribute('position').array).every(Number.isFinite)).toBe(true);
      expect(take.cue).not.toHaveBeenCalled();
      take.instance.dispose!();
    }
  });

  it('T-TPL-C174-8 退场弯折处保留第六字的投影，左翼主羽和第一枚羽片之间有透空', async () => {
    const take = await mount();
    const title = take.meshes[5]!.material as Shader;
    const centers = title.uniforms.centers!.value as InstanceType<typeof THREE.Vector3>[];
    const down = title.uniforms.down!.value as InstanceType<typeof THREE.Vector3>[];
    for (const [f, y, halfHeight] of [[251, 265.78, 47.75], [254, 280.6, 45.75], [256, 292.17, 44.73], [258, 306.46, 45]] as const) {
      take.instance.update(f / 60);
      expect(Math.abs(centers[5]!.y - y)).toBeLessThan(.1);
      expect(Math.abs(down[5]!.y - halfHeight)).toBeLessThan(.1);
    }
    take.instance.update(140 / 60);
    const wing = take.meshes[1]!.geometry.getAttribute('position');
    // 按读帧的横纵半轴复原局部坐标，求曲边与 x=100 的交点。
    function crossing(rank: number, edge: number) {
      for (let i = edge + 2; i < wing.count; i += 2) {
        if (Math.abs(wing.getZ(i) - rank) > .001 || wing.getX(i - 2) > 0 || wing.getX(i) < 0) continue;
        const t = -wing.getX(i - 2) / (wing.getX(i) - wing.getX(i - 2));
        return 155 + 29 * (wing.getY(i - 2) * (1 - t) + wing.getY(i) * t);
      }
      throw new Error('羽片没有经过量测线');
    }
    const bottom = crossing(0, 1);
    const top = crossing(1 / 6, 0);
    expect(Math.abs(bottom - 156)).toBeLessThan(1);
    expect(Math.abs(top - 157.5)).toBeLessThan(1);
    expect(top - bottom).toBeGreaterThan(1);
    take.instance.dispose!();
  });
  it('T-TPL-C174-9 开头铜色亮度、读帧焦点和最后残弧按各自时间变化', async () => {
    const app = await mount();
    const material = app.meshes[5]!.material as Shader;
    const exposure = material.uniforms.exposure!.value as InstanceType<typeof THREE.Vector3>;
    for (const f of [1, 2, 23, 140, 279, 140, 2]) {
      app.at(f);
      const sample = metalAt(f);
      expect(exposure.toArray()).toEqual([sample.red, sample.green, sample.warmth]);
      expect(app.layer.setEffects.mock.lastCall![0].blur).toBeCloseTo(sample.blur * app.root.scale.x);
    }
    expect(metalAt(1).red).toBeCloseTo(1.64);
    expect(metalAt(2).green).toBeCloseTo(1.28);
    expect(metalAt(140)).toMatchObject({ blur: .64, glow: .044, red: 1, green: 1, warmth: 1 });
    expect(metalAt(279).warmth).toBeCloseTo(.24);
    expect(app.at(280).every(m => !m.visible)).toBe(true);
    app.instance.dispose!();
  });

  it('T-TPL-C174-10 羽根进场亮度独立变化，左右投影和阅读时刻保持不变', async () => {
    const app = await mount();
    const view = placement(app.ctx.stage, 'center', 1, 48, .68);
    for (const f of [19, 23, 28, 32, 140, 279]) {
      app.at(f);
      for (const [i, side] of (['left', 'right'] as const).entries()) {
        const p = wingPose(f, side, .68, view);
        const center = (app.meshes[i + 1]!.material as Shader).uniforms.center!.value as InstanceType<typeof THREE.Vector3>;
        expect(center.x).toBeCloseTo(p.x);
        expect(center.y).toBeCloseTo(p.y);
        expect(center.z).toBeCloseTo(p.opacity * metalAt(f).wing);
      }
    }
    expect(metalAt(23).wing).toBeCloseTo(.532);
    expect(metalAt(32).wing).toBe(1);
    app.instance.dispose!();
  });
});
