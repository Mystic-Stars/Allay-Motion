// T-TPL-D013。用公开契约的桩和真实的三维矩阵检查时序、投影和可重放性，像素由引擎测试检查。
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { pathToFileURL } from 'node:url';
import { describe, expect, it, vi } from 'vitest';
import {
  applyPreset, defaultParams, sanitizeParams, TemplateManifestSchema, type ParamValues, type SetupContext,
} from '../../packages/template-sdk/src/index';
import template from '../../packages/templates/dungeons-loot-beam/src/index';
import { FIELD, floorScale, lootAt, lootLayout, lootTiming } from '../../packages/templates/dungeons-loot-beam/src/layout';
import { MOTES } from '../../packages/templates/dungeons-loot-beam/src/effects';
import { prng, randomParamSets } from '../engine/random-params';

const manifest = TemplateManifestSchema.parse(JSON.parse(readFileSync(
  new URL('../../packages/templates/dungeons-loot-beam/manifest.json', import.meta.url), 'utf8',
)));
const defs = manifest.params!;
const defaults = defaultParams(defs, { locale: 'zh-CN' });
const resolve = createRequire(new URL('../../packages/engine/package.json', import.meta.url)).resolve;
const THREE = await import(new URL('./three.module.js', pathToFileURL(resolve('three'))).href) as SetupContext['THREE'];
const stages = [{ width: 1920, height: 1080 }, { width: 1080, height: 1920 }, { width: 1080, height: 1080 }];

async function mount(changes: ParamValues, stage = stages[0]!, missing = false) {
  const params = { ...defaults, ...changes };
  const scene = new THREE.Scene();
  const model = new THREE.Object3D();
  const single = vi.fn(() => model);
  const item = vi.fn(async () => missing ? null : { kind: 'item', single });
  const floor = { object: new THREE.Group(), commit: vi.fn(), setOpacity: vi.fn(), dispose: vi.fn() };
  const structure = vi.fn(async () => missing ? null : { size: [6, 2, 4], mesh: () => floor });
  const cue = vi.fn<SetupContext['audio']['cue']>();
  const setCamera = vi.fn((camera: InstanceType<typeof THREE.Camera>) => camera.updateMatrixWorld(true));
  const create = vi.fn(({ text, size }: { text: string; size: number }) => ({
    object: new THREE.Object3D(), width: text.length * 8 * size, height: 9 * size, setOpacity: vi.fn(),
  }));
  const random = vi.fn((key: string) => {
    const next = prng(Number(key.split(':')[1]));
    return { next, range: (a: number, b: number) => a + (b - a) * next() };
  });
  const ctx = {
    THREE, scene, params, stage: { ...stage, fps: 60, pixelScale: 1, aspect: stage.width / stage.height },
    setCamera, resources: { item, structure }, text: { create }, random, audio: { cue },
  } as unknown as SetupContext;
  const instance = await template.setup(ctx);
  const sample = (t: number) => {
    instance.update(t);
    scene.updateMatrixWorld(true);
    const state: unknown[] = [];
    scene.traverse((node) => {
      state.push(node.visible, node.matrixWorld.toArray());
      if (!(node instanceof THREE.Mesh)) return;
      const material = node.material;
      if (material instanceof THREE.ShaderMaterial) state.push(JSON.stringify(material.uniforms));
      if (material instanceof THREE.MeshBasicMaterial) {
        state.push(material.opacity, Array.from(node.geometry.getAttribute('position').array));
      }
    });
    return state;
  };
  return { params, scene, model, single, item, structure, floor, create, random, cue, setCamera, instance, sample };
}

describe('T-TPL-D013 掉落光柱', () => {
  it('T-TPL-D013-1 双语清单、两代预设和三档稀有度、镀金、强制 Unicode 都能加载', async () => {
    expect(manifest.id).toBe('allay.builtin.dungeons-loot-beam');
    expect(manifest.category).toBe('overlay');
    expect(manifest.tags?.[0]).toBe('dungeons');
    expect(JSON.stringify(manifest.name)).not.toMatch(/地下城|Dungeons/);
    expect(manifest.timeline?.segments.map(s => s.param)).toEqual(['inDuration', 'hold', 'outDuration']);
    const presets = manifest.presets!;
    expect(presets.map(p => p.key)).toEqual(expect.arrayContaining(['common', 'rare', 'unique', 'gilded', 'force-unicode']));
    expect(presets.some(p => p.params.generation === '2')).toBe(true);
    for (const locale of ['zh-CN', 'en'] as const) {
      const initial = defaultParams(defs, { locale });
      expect(sanitizeParams(defs, initial)).toEqual(initial);
      for (const preset of presets) {
        const values = applyPreset(defs, preset, { locale });
        expect(sanitizeParams(defs, values)).toEqual(values);
        const take = await mount(values);
        take.sample(take.instance.duration / 2);
        expect(take.single).toHaveBeenCalledWith({ view: 'model' });
        expect(take.instance.duration).toBe(lootTiming(60, values).duration);
        take.instance.dispose?.();
      }
    }
  });

  it('T-TPL-D013-2 抛物线、触地、回弹、光柱、靠近和收束按同一时钟求值', () => {
    const plan = lootTiming(60, defaults);
    const impact = plan.rise.start;
    const half = (plan.flight.start + impact) / 2;
    expect(lootAt(plan, half).x).toBeCloseTo(-84, 9);
    expect(lootAt(plan, half)).toMatchObject({ height: 222, light: 0, label: 0 });
    expect(lootAt(plan, impact)).toMatchObject({ height: 48, reach: 0, groundY: 0 });
    expect(Math.abs(lootAt(plan, impact).x)).toBe(0);
    const bounce = impact + 0.27 * (plan.rise.end - impact);
    expect(lootAt(plan, bounce).height).toBeCloseTo(81);
    expect(lootAt({ ...plan, bounce: 0 }, bounce).height).toBe(48);
    expect(lootAt(plan, plan.in.end)).toMatchObject({ reach: 1, light: 1, label: 0 });
    expect(lootAt(plan, plan.label.end).label).toBe(1);
    expect(lootAt(plan, plan.faceAt).yaw).toBeCloseTo(0);
    expect(lootAt(plan, 2).pulse).not.toBe(lootAt(plan, 2.2).pulse);
    expect(lootAt(plan, plan.out.end)).toMatchObject({ alpha: 0, label: 0, light: 0, visible: false });
    expect(MOTES.count.unique).toBeGreaterThan(MOTES.count.rare);
  });

  it('T-TPL-D013-3 三画幅任意停靠不裁切，镜头真实投影对准轨迹，极端结构受限于落点边界', async () => {
    for (const stage of stages) {
      for (const anchor of ['topLeft', 'center', 'bottomRight']) {
        const { block } = lootLayout(stage, { anchor, margin: 145, scale: 2.5 });
        expect(block.x(0)).toBeGreaterThanOrEqual(-stage.width / 2);
        expect(block.x(block.width)).toBeLessThanOrEqual(stage.width / 2);
        expect(block.y(0)).toBeLessThanOrEqual(stage.height / 2);
        expect(block.y(block.height)).toBeGreaterThanOrEqual(-stage.height / 2);
      }
      const take = await mount({ anchor: 'bottomRight', showFloor: true, source: 'right' }, stage);
      const { origin, block, pitch } = lootLayout(stage, take.params);
      const plan = lootTiming(60, take.params);
      for (const t of [0.2, plan.rise.start, 2]) {
        take.sample(t);
        const pose = lootAt(plan, t);
        const projected = take.model.getWorldPosition(new THREE.Vector3()).project(take.setCamera.mock.calls[0]![0]);
        expect(projected.x * stage.width / 2).toBeCloseTo(origin.x + pose.x * block.k);
        expect(projected.y * stage.height / 2).toBeCloseTo(origin.y + (pose.height + pose.groundY) * block.k);
      }
      for (const [w, h, d] of [[1, 512, 1], [120, 10, 200], [4, 2, 4]] as const) {
        const k = floorScale([w, h, d], pitch);
        expect(k * Math.hypot(w, d)).toBeLessThanOrEqual(FIELD.floorWidth + 1e-6);
        expect(k * (h * Math.cos(pitch) + Math.hypot(w, d) * Math.sin(pitch) / 2)).toBeLessThan(FIELD.below);
      }
      expect(take.structure).toHaveBeenCalledWith(defaults.structure, { optional: true, shading: true });
      take.instance.dispose?.();
      expect(take.floor.dispose).toHaveBeenCalledOnce();
    }
  });

  it('T-TPL-D013-4 音效在触地时注册，位置、稀有度音高和静音正确，缺失资源也能重放', async () => {
    const rates = new Set<number>();
    for (const rarity of ['common', 'rare', 'unique']) {
      const take = await mount({ rarity, anchor: 'left', showFloor: true }, stages[1]!, true);
      expect(take.item).toHaveBeenCalledWith(defaults.item, { optional: true });
      expect(take.single).not.toHaveBeenCalled();
      const [sound, at, options] = take.cue.mock.calls[0]!;
      expect(sound).toBe(defaults.dropSound);
      expect(at).toBe(lootTiming(60, take.params).rise.start);
      expect(options?.position?.x).toBeLessThan(0);
      expect(options?.rate).toBeGreaterThan(0);
      rates.add(options!.rate!);
      const mid = take.sample(2.15);
      for (const t of [0, 1 / 60, take.instance.duration - 1 / 60, take.instance.duration]) {
        take.sample(t);
        expect(take.scene.children.every(child => !child.visible)).toBe(true);
      }
      take.sample(0.32);
      expect(take.sample(2.15)).toEqual(mid);
      expect(take.cue).toHaveBeenCalledTimes(rarity === 'unique' ? 2 : 1);
      expect(take.random).toHaveBeenCalledOnce();
      take.instance.dispose?.();
      expect(take.scene.children).toHaveLength(0);
    }
    expect(rates.size).toBe(3);
    const silent = await mount({ dropSound: null, showLabel: false, particles: false });
    silent.sample(1.9);
    expect(silent.cue).not.toHaveBeenCalled();
    expect(silent.create).not.toHaveBeenCalled();
    expect(silent.structure).not.toHaveBeenCalled();
    silent.instance.dispose?.();
  });

  it('T-TPL-D013-5 固定种子 50 组参数与最大时间轴，24、30、60 帧首尾各留一帧', () => {
    const limits = Object.fromEntries(defs.filter(d => d.type === 'duration').map(d => [d.key, d.max]));
    for (const values of [limits, ...randomParamSets(defs, 50, 20261113)]) {
      for (const fps of [24, 30, 60]) {
        const plan = lootTiming(fps, values);
        expect(plan.duration).toBeLessThanOrEqual(30);
        expect(plan.label.end).toBeLessThan(plan.out.start);
        expect(lootAt(plan, 1 / fps).visible).toBe(false);
        expect(lootAt(plan, plan.duration - 1 / fps).visible).toBe(false);
        expect(lootAt(plan, plan.duration / 2).visible).toBe(true);
      }
    }
  });

  it('T-TPL-D013-6 触地时地面光圈在模型和结构之间且启用深度测试，结构透明度每帧提交', async () => {
    const take = await mount({ showFloor: true });
    const plan = lootTiming(60, take.params);
    take.sample(plan.rise.start + 0.05);
    const camera = take.setCamera.mock.calls[0]![0];
    const pool = take.scene.children[0]!.children.find(node => node instanceof THREE.Mesh);
    if (!(pool instanceof THREE.Mesh) || !(pool.material instanceof THREE.ShaderMaterial)) throw new Error('缺少落点光圈');
    expect(pool.material.depthTest).toBe(true);
    const model = take.model.getWorldPosition(new THREE.Vector3()).project(camera);
    const center = take.floor.object.localToWorld(new THREE.Vector3(3, 2, 2)).project(camera);
    for (const y of [-153, 0, 153]) {
      const point = pool.localToWorld(new THREE.Vector3(0, y, 0)).project(camera);
      expect(point.z).toBeGreaterThan(model.z);
      expect(point.z).toBeLessThan(center.z);
      if (y === 0) {
        expect(point.x).toBeCloseTo(center.x);
        expect(point.y).toBeCloseTo(center.y);
      }
    }
    expect(take.floor.setOpacity).toHaveBeenLastCalledWith(1);
    take.sample(plan.duration);
    expect(take.floor.setOpacity).toHaveBeenLastCalledWith(0);
    expect(take.floor.commit).toHaveBeenCalledTimes(2);
    take.instance.dispose?.();
  });
});
