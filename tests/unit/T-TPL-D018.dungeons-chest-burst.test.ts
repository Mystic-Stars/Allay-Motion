// D018。用真实三维矩阵和假资源检查公开入口，最终像素交给引擎验收。
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { pathToFileURL } from 'node:url';
import { describe, expect, it, vi } from 'vitest';
import {
  applyPreset, defaultParams, sanitizeParams, TemplateManifestSchema, type ParamValues, type SetupContext,
} from '../../packages/template-sdk/src/index';
import { prng, randomParamSets } from '../engine/random-params';
import template from '../../packages/templates/dungeons-chest-burst/src/index';
import { SPARKS } from '../../packages/templates/dungeons-chest-burst/src/effects';
import {
  CHESTS, chestAt, chestLayout, chestTiming, FIELD, floorScale, lootAt, lootIds,
} from '../../packages/templates/dungeons-chest-burst/src/layout';

const manifest = TemplateManifestSchema.parse(JSON.parse(readFileSync(
  new URL('../../packages/templates/dungeons-chest-burst/manifest.json', import.meta.url), 'utf8',
)));
const defs = manifest.params!;
const defaults = defaultParams(defs, { locale: 'zh-CN' });
const resolve = createRequire(new URL('../../packages/engine/package.json', import.meta.url)).resolve;
const THREE = await import(new URL('./three.module.js', pathToFileURL(resolve('three'))).href) as SetupContext['THREE'];
const stages = [{ width: 1920, height: 1080 }, { width: 1080, height: 1920 }, { width: 1080, height: 1080 }];

function seeded(key: string) {
  const next = prng(Number(key.split(':')[1]));
  return { next, range: (a: number, b: number) => a + (b - a) * next() };
}

async function mount(changes: ParamValues, stage = stages[0]!, missing = false) {
  const params = { ...defaults, ...changes };
  const scene = new THREE.Scene();
  const model = new THREE.Group();
  const setPose = vi.fn();
  const entity = vi.fn(async () => missing ? null : { object: model, setPose });
  const models: InstanceType<typeof THREE.Group>[] = [];
  const single = vi.fn(() => {
    const object = new THREE.Group();
    models.push(object);
    return object;
  });
  const item = vi.fn(async (id: string) => missing || id === 'demo:missing'
    ? null : { kind: id === 'minecraft:stone' ? 'block' : 'item', single });
  const floor = { object: new THREE.Group(), commit: vi.fn(), setOpacity: vi.fn(), dispose: vi.fn() };
  const structure = vi.fn(async () => missing ? null : { size: [9, 3, 7], mesh: () => floor });
  const setCamera = vi.fn((camera: InstanceType<typeof THREE.Camera>) => camera.updateMatrixWorld(true));
  const cue = vi.fn<SetupContext['audio']['cue']>();
  const create = vi.fn(({ text }: { text: string }) => ({
    object: new THREE.Object3D(), width: text.length * 56, height: 67, setOpacity: vi.fn(),
  }));
  const random = vi.fn(seeded);
  const instance = await template.setup({
    THREE, params, scene, setCamera, stage: { ...stage, fps: 60, pixelScale: 1, aspect: stage.width / stage.height },
    resources: { item, entity, structure }, text: { create }, random, audio: { cue },
  } as unknown as SetupContext);

  function sample(t: number) {
    instance.update(t);
    scene.updateMatrixWorld(true);
    const result: unknown[] = [];
    scene.traverse(node => {
      result.push(node.visible, node.matrixWorld.toArray());
      if (!(node instanceof THREE.Mesh)) return;
      if (node.material instanceof THREE.ShaderMaterial) result.push(JSON.stringify(node.material.uniforms));
      if (node.material instanceof THREE.MeshBasicMaterial) {
        result.push(node.material.opacity, Array.from(node.geometry.getAttribute('position').array));
        const color = node.geometry.getAttribute('color');
        if (color) result.push(Array.from(color.array));
      }
    });
    return result;
  }
  return { params, scene, instance, sample, model, entity, setPose, single, models, item, floor, structure, setCamera, cue, random, create };
}

describe('T-TPL-D018 开宝箱', () => {
  it('T-TPL-D018-1 双语清单和所有预设走公开入口，三种箱子使用对应实体，物品使用模型', async () => {
    expect(manifest.id).toBe('allay.builtin.dungeons-chest-burst');
    expect(manifest.category).toBe('transition');
    expect(manifest.tags).toContain('dungeons');
    expect(manifest.timeline?.segments.map(s => s.param)).toEqual(['inDuration', 'hold', 'outDuration']);
    const presets = manifest.presets!;
    expect(presets.map(p => p.key)).toEqual(expect.arrayContaining(['normal', 'supply', 'obsidian', 'second', 'force-unicode']));
    for (const locale of ['zh-CN', 'en'] as const) {
      for (const def of defs) expect(def.label).toHaveProperty(locale);
      for (const preset of presets) {
        const values = applyPreset(defs, preset, { locale });
        expect(sanitizeParams(defs, values)).toEqual(values);
        const take = await mount(values);
        const palette = CHESTS[values.chest as keyof typeof CHESTS];
        expect(take.entity).toHaveBeenCalledWith('minecraft:chest', { variant: palette.variant, optional: true });
        expect(take.single).toHaveBeenCalledWith({ view: 'model' });
        take.sample(take.instance.cutTime!);
        expect(take.setPose).toHaveBeenLastCalledWith({ controls: { lid: 1 } });
        if (preset.key === 'force-unicode') {
          expect(take.create).toHaveBeenCalledWith(expect.objectContaining({
            font: expect.objectContaining({ family: 'embedded:uniform' }), text: locale === 'en' ? 'Loot' : '战利品',
          }));
        }
        take.instance.dispose?.();
        expect(take.scene.children).toHaveLength(0);
      }
    }
  });

  it('T-TPL-D018-2 先抖动，再开盖、出箱与满屏，退场先收物品后收光', () => {
    const plan = chestTiming(60, defaults);
    const layout = chestLayout(stages[0]!, defaults);
    expect(plan.duration).toBeCloseTo(2.56);
    expect(plan.cutTime).toBeCloseTo(1.64);
    const early = chestAt(plan, plan.shake.start + (plan.shake.end - plan.shake.start) * 0.3125);
    expect(Math.abs(early.tremor)).toBeGreaterThan(0.5);
    expect(early).toMatchObject({ lid: 0, burst: 0, spread: 0 });
    const launch = chestAt(plan, plan.burst.start);
    expect(launch.lid).toBeGreaterThan(0);
    expect(lootAt(launch, layout, 1, 3)).toMatchObject({ x: 0, y: layout.mouth, size: 0 });
    const middle = chestAt(plan, plan.flood.start);
    expect(middle).toMatchObject({ lid: 1, spread: 0 });
    expect(lootAt(middle, layout, 1, 3).y).toBeGreaterThan(lootAt(middle, layout, 0, 3).y);
    const cut = chestAt(plan, plan.cutTime);
    expect(cut).toMatchObject({ lid: 1, burst: 1, spread: 1, label: 1 });
    const exit = chestAt(plan, (plan.out.start + plan.out.end) / 2);
    expect(lootAt(exit, layout, 1, 3).size).toBe(0);
    expect(exit.spread).toBeCloseTo(0.5);
    expect(chestAt(plan, plan.out.end)).toMatchObject({ size: 0, spread: 0, light: 0, visible: false });
  });

  it('T-TPL-D018-3 三画幅投影、覆盖四角、侧向停靠、平顶结构以及最长清单均适配', async () => {
    for (const stage of stages) {
      for (const anchor of ['topLeft', 'center', 'bottomRight']) {
        const take = await mount({
          anchor, margin: 0, scale: 2.6, showFloor: true, items: 'emerald,diamond,stone,bow,arrow',
        }, stage);
        const layout = chestLayout(stage, take.params);
        const { block, center, origin } = layout;
        const camera = take.setCamera.mock.calls[0]![0];
        const t = take.instance.cutTime!;
        take.sample(t);
        const floorCenter = take.floor.object.localToWorld(new THREE.Vector3(4.5, 3, 3.5)).project(camera);
        expect(floorCenter.x * stage.width / 2).toBeCloseTo(origin.x);
        expect(floorCenter.y * stage.height / 2).toBeCloseTo(origin.y);
        expect(take.floor.setOpacity).toHaveBeenLastCalledWith(1);
        const flood = take.scene.children.find(node => node instanceof THREE.Mesh);
        if (!(flood instanceof THREE.Mesh) || !(flood.material instanceof THREE.ShaderMaterial)) throw new Error('缺少满屏光');
        expect(flood.material.uniforms.uSpread!.value).toBe(1);
        expect(flood.material.depthTest).toBe(true);
        const box = flood.geometry.getAttribute('position');
        for (let i = 0; i < box.count; i++) {
          const corner = flood.localToWorld(new THREE.Vector3().fromBufferAttribute(box, i)).project(camera);
          expect(Math.abs(corner.x)).toBeGreaterThan(1);
          expect(Math.abs(corner.y)).toBeGreaterThan(1);
          const distance = Math.hypot(Math.sign(corner.x) * stage.width / 2 - center.x, Math.sign(corner.y) * stage.height / 2 - center.y);
          expect(distance).toBeLessThanOrEqual(layout.radius);
        }
        const frame = chestAt(chestTiming(60, take.params), t);
        take.models.forEach((object, i) => {
          const projected = object.getWorldPosition(new THREE.Vector3()).project(camera);
          const pose = lootAt(frame, layout, i, 5);
          expect(projected.x * stage.width / 2).toBeCloseTo(origin.x + pose.x * block.k);
          expect(projected.y * stage.height / 2).toBeCloseTo(origin.y + pose.y * block.k);
          expect(Math.abs(pose.x) + pose.size * 0.75).toBeLessThan(FIELD.width / 2);
          expect(pose.y + pose.size * 0.75).toBeLessThan(FIELD.above);
        });
        const ratio = floorScale([1, 1024, 1], layout.pitch);
        expect(ratio * 1024 * Math.cos(layout.pitch)).toBeLessThan(172);
        take.sample(take.instance.duration);
        expect(take.floor.setOpacity).toHaveBeenLastCalledWith(0);
        take.instance.dispose?.();
        expect(take.floor.dispose).toHaveBeenCalledOnce();
      }
    }
  });

  it('T-TPL-D018-4 清单拒绝越界和文件路径，空槽、漏资源与全缺资源都能乱序重放', async () => {
    expect(lootIds('file:x asset:img ../path demo:a/../x demo://a demo:. ' + 'x'.repeat(260))).toEqual([]);
    expect(lootIds('arrow，bow  demo:a/b,stone\nemerald,diamond')).toEqual([
      'minecraft:arrow', 'minecraft:bow', 'demo:a/b', 'minecraft:stone', 'minecraft:emerald',
    ]);
    for (const missing of [false, true]) {
      const take = await mount({ showFloor: true, items: 'arrow demo:missing stone', chest: 'supply' }, stages[1]!, missing);
      expect(take.single).toHaveBeenCalledTimes(missing ? 0 : 2);
      expect(take.item).toHaveBeenCalledWith('demo:missing', { optional: true });
      const before = take.sample(1.09);
      for (const time of [0, 1 / 60, take.instance.duration - 1 / 60, take.instance.duration]) {
        take.sample(time);
        expect(take.scene.children.every(child => !child.visible)).toBe(true);
      }
      take.sample(0.21);
      expect(take.sample(1.09)).toEqual(before);
      expect(take.random).toHaveBeenCalledOnce();
      expect(take.cue).toHaveBeenCalledTimes(2);
      take.instance.dispose?.();
    }
    const empty = await mount({ items: '', showFloor: false, openSound: null, burstVolume: 0, particles: false });
    empty.sample(1.1);
    expect(empty.item).not.toHaveBeenCalled();
    expect(empty.cue).not.toHaveBeenCalled();
    expect(empty.structure).not.toHaveBeenCalled();
    expect(empty.create).not.toHaveBeenCalled();
    empty.instance.dispose?.();
  });

  it('T-TPL-D018-5 音效按有效时间窗同步和定位，种子只控制光屑', async () => {
    const take = await mount({ anchor: 'left', seed: 19, chest: 'obsidian', inDuration: 2.3 });
    const plan = chestTiming(60, take.params);
    const [open, burst] = take.cue.mock.calls;
    expect(open).toMatchObject([defaults.openSound, plan.lid.start, { gain: defaults.volume, rate: CHESTS.obsidian.rate }]);
    expect(open![2]!.position!.x).toBeLessThan(0);
    expect(burst).toMatchObject([defaults.burstSound, plan.burst.start, { gain: defaults.burstVolume }]);
    const other = await mount({ ...take.params, seed: 20 });
    expect(take.sample(1.91)).not.toEqual(other.sample(1.91));
    expect(take.setPose.mock.calls).toEqual(other.setPose.mock.calls);
    take.instance.dispose?.();
    other.instance.dispose?.();
  });

  it('T-TPL-D018-6 固定种子五十组、最短和最长时长均满足首尾及剪辑点余量', () => {
    const maxima: ParamValues = {};
    const minima: ParamValues = {};
    for (const def of defs) {
      if (def.type !== 'duration') continue;
      maxima[def.key] = def.max;
      minima[def.key] = def.min;
    }
    expect(chestTiming(60, maxima).duration).toBeLessThanOrEqual(30);
    for (const values of [minima, maxima, ...randomParamSets(defs, 50, 180018)]) {
      const params = sanitizeParams(defs, values);
      for (const fps of [24, 30, 60]) {
        const plan = chestTiming(fps, params);
        const pad = 1 / fps;
        expect(plan.duration).toBeGreaterThanOrEqual(0.1);
        expect(plan.duration).toBeLessThanOrEqual(30);
        expect(chestAt(plan, pad).visible).toBe(false);
        expect(chestAt(plan, plan.duration - pad).visible).toBe(false);
        for (const t of [plan.cutTime - pad, plan.cutTime, plan.cutTime + pad]) {
          expect(chestAt(plan, t).spread).toBe(1);
        }
      }
    }
  });

  it('T-TPL-D018-7 底部零边距时极限光屑连同光晕都在标题上方和画面内', () => {
    const radius = SPARKS.radius[1];
    const half = SPARKS.size[1] * Math.max(SPARKS.haloSize, SPARKS.glintLength) / 2;
    for (const stage of stages) {
      const { block, mouth, origin } = chestLayout(stage, { anchor: 'bottomRight', margin: 0, scale: 2.6 });
      const low = mouth + Math.cos(SPARKS.fan * Math.PI) * radius - SPARKS.gravity - SPARKS.drift - half;
      const high = mouth + radius + SPARKS.drift + half;
      expect(low).toBeGreaterThan(FIELD.captionY + 32);
      expect(origin.y + low * block.k).toBeGreaterThan(-stage.height / 2);
      expect(origin.y + high * block.k).toBeLessThan(stage.height / 2);
      expect(origin.x + (radius + half) * block.k).toBeLessThan(stage.width / 2);
    }
  });
});
