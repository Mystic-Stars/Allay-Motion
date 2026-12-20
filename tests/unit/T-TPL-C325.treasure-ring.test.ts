// T-TPL-C325 环围珍物。用引擎的物品句柄和程序生成的假数据检查模板入口，画面交给 T-TPL-3/4/5。
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { pathToFileURL } from 'node:url';
import { describe, expect, it, vi } from 'vitest';
import { frameCount } from '../../packages/engine/src/frames';
import { createItemHandle } from '../../packages/engine/src/items';
import { EngineResources } from '../../packages/engine/src/resources';
import { applyPreset, defaultParams, parseManifest, sanitizeParams, type CompositionEffects, type ParamValues, type SetupContext } from '../../packages/template-sdk/src/index';
import { itemAppearAt, multiPoseAt } from '../../packages/templates/_lib/src/multi-item';
import { refDurations, timeAtRef } from '../../packages/templates/_lib/src/ref-track';
import { overlayWindows } from '../../packages/templates/_lib/src/timing';
import template from '../../packages/templates/treasure-ring/src/index';
import { SEG, TRACKS } from '../../packages/templates/treasure-ring/src/layout';

const parsed = parseManifest(JSON.parse(readFileSync(new URL('../../packages/templates/treasure-ring/manifest.json', import.meta.url), 'utf8')));
if (!parsed.ok) throw new Error(JSON.stringify(parsed));
const manifest = parsed.manifest;
const defs = manifest.params ?? [];
const defaults = defaultParams(defs, { locale: 'zh-CN' });
const win = overlayWindows(60, Number(defaults.inDuration), Number(defaults.hold), Number(defaults.outDuration));
const pose = (i: number, f: number) => multiPoseAt(TRACKS, i, f / 60, win, SEG, 1080);
const appear = (i: number) => Math.round((itemAppearAt(TRACKS, i, win, SEG) - itemAppearAt(TRACKS, 0, win, SEG)) * 60);
const first = [8, 48, 51, 58, 63, 68, 73, 78];
const last = [294, 258, 262, 266, 270, 274, 278, 282];

const resolve = createRequire(new URL('../../packages/engine/package.json', import.meta.url)).resolve;
const THREE = await import(new URL('./three.module.js', pathToFileURL(resolve('three'))).href) as SetupContext['THREE'];
const makeLayer = () => ({
  scene: new THREE.Scene(), object: new THREE.Group(),
  setEffects: vi.fn<(effects: CompositionEffects) => void>(), dispose: vi.fn(),
});

async function setup(params: ParamValues, { width = 1920, height = 1080, fps = 60, potion = 'standard' } = {}) {
  const layers: ReturnType<typeof makeLayer>[] = [];
  const ids: string[] = [];
  const warnings: string[] = [];
  const cue = vi.fn<(id: string, at: number, opts: { gain: number }) => void>();
  const warn = (message: string) => warnings.push(message);
  const res = new EngineResources(async (kind, id) => {
    if (kind === 'item-model' && id === 'minecraft:splash_potion' && potion !== 'missing') {
      const model = [{ type: 'generated', layers: [
        { texture: 'minecraft:item/potion_overlay', tint: [0.2, 0.3, 0.4], tintKind: 'potion' },
        { texture: 'minecraft:item/splash_potion', tint: null },
        ...(potion === 'custom' ? [{ texture: 'test:item/extra', tint: null }] : []),
      ] }];
      if (potion === 'reversed') model[0]!.layers.reverse();
      return { kind, data: { model, gui: model, warnings: [] } };
    }
    if (kind !== 'texture') return null;
    return { kind: 'rgba', width: 16, height: 16, data: new Uint8Array(16 * 16 * 4).fill(255) };
  }, (_level, message) => warn(message));
  const scene = new THREE.Scene();
  const materials: InstanceType<typeof THREE.Material>[] = [];
  const instance = await template.setup({
    THREE, scene, params, stage: { width, height, fps }, audio: { cue },
    resources: {
      async item(id: string, opts?: unknown) {
        expect(opts).toBeUndefined();
        ids.push(id);
        const handle = await createItemHandle(res, id, warn);
        return {
          kind: handle.kind,
          single(options: Parameters<typeof handle.single>[0]) {
            const model = handle.single(options);
            model.traverse(node => {
              if (node instanceof THREE.Mesh && !Array.isArray(node.material)) materials.push(node.material);
            });
            return model;
          },
        };
      },
    },
    compositions: { create() { const layer = makeLayer(); layers.push(layer); return layer; } },
  } as unknown as SetupContext);
  if (potion !== 'missing') expect(warnings).toEqual([]);
  const models = layers.map(l => l.scene.children[0]!);
  const effects = layers.map(l => l.setEffects.mock.calls[0]![0]);
  const sample = (t: number) => {
    instance.update(t);
    return layers.map(({ object }) => [object.visible, object.position.x, object.position.y, object.scale.x]);
  };
  function dispose() {
    instance.dispose?.();
    for (const layer of layers) expect(layer.dispose).toHaveBeenCalledOnce();
    res.dispose();
  }
  return { instance, layers, ids, models, effects, cue, sample, dispose, materials, warnings };
}

function materialOf(node: InstanceType<typeof THREE.Object3D>) {
  if (!(node instanceof THREE.Mesh) || !(node.material instanceof THREE.MeshBasicMaterial)) throw new Error('缺少物品显示层');
  return node.material;
}

describe('T-TPL-C325 环围珍物', () => {
  it('manifest 合法：默认参数能装载，叠加层；8 件物品；默认时长按参考片三段、首末各留一帧', () => {
    expect(manifest.id).toBe('allay.builtin.treasure-ring');
    expect(manifest.category).toBe('overlay');
    expect(TRACKS.length).toBe(8);
    expect(defaults).toMatchObject({
      item1: 'minecraft:splash_potion', yaw: 0, potionColor: '#E900F5', colorFruit: true, shadow: 0.18,
      inDuration: 92 / 60, hold: 145 / 60, outDuration: 242 / 60,
    });
    expect(frameCount(win.duration, 60)).toBe(480);
    for (const locale of ['zh-CN', 'en'] as const) {
      const d = defaultParams(defs, { locale });
      expect(sanitizeParams(defs, d)).toEqual(d);
    }
    const r = refDurations(SEG);
    const get = (k: string) => defs.find((d) => d.key === k)?.default;
    expect(get('inDuration')).toBeCloseTo(r.inDuration, 3);
    expect(get('hold')).toBeCloseTo(r.hold, 3);
    expect(get('outDuration')).toBeCloseTo(r.outDuration, 3);
  });

  it('T-TPL-C325-1 按参考片逐帧：中间那件先冒出来往上飞；七件从正上方起顺时针相隔 3–7 帧冒出来；按同样的顺序收；中间那件最后收没', () => {
    expect([1, 2, 3, 4, 5, 6, 7].map(appear)).toEqual([40, 43, 50, 55, 60, 65, 70]);
    expect(pose(0, 20).y).toBeLessThan(pose(0, 60).y - 100);
    expect(pose(1, 150).y).toBeGreaterThan(pose(0, 150).y + 300);
    expect(pose(5, 150).y).toBeLessThan(pose(0, 150).y - 250);
    expect(pose(3, 150).x).toBeGreaterThan(pose(0, 150).x + 300);
    expect(pose(1, 265).scale).toBe(0);
    expect(pose(7, 265).scale).toBeGreaterThan(0.9);
    expect(pose(0, 280).scale).toBeGreaterThan(1);
    for (let i = 0; i < 8; i++) expect(pose(i, 294.6).scale).toBe(0);
  });

  it('T-TPL-C325-2 首末全空（时长改变也成立）；预设没有未知键', () => {
    for (const [i, h, o] of [[1.425, 2.517, 0.875], [0.2, 0.2, 0.2], [3, 12, 3], [3, 12, 6]] as const) {
      const w = overlayWindows(60, i, h, o);
      for (let k = 0; k < TRACKS.length; k++) {
        expect(multiPoseAt(TRACKS, k, 0, w, SEG, 1080).scale).toBe(0);
        expect(multiPoseAt(TRACKS, k, w.duration, w, SEG, 1080).scale).toBe(0);
      }
    }
    expect(manifest.presets?.map(p => p.key)).toEqual(['standard', 'gems']);
    const keys = new Set(defs.map((x) => x.key));
    for (const x of manifest.presets ?? []) for (const k of Object.keys(x.params)) expect(keys.has(k)).toBe(true);
  });

  it('T-TPL-C325-3 默认全片 480 帧逐帧核对八件首尾、音效和乱序回取', async () => {
    const standard = applyPreset(defs, manifest.presets![0]!, { locale: 'en' });
    const { instance, layers, cue, sample, ids, effects, models, dispose } = await setup(standard);
    expect(instance.cutTime).toBeNull();
    expect(instance.duration).toBeCloseTo(479 / 60, 10);
    expect(ids).toEqual(['minecraft:splash_potion', ...Array<string>(7).fill('minecraft:chorus_fruit')]);
    expect(cue).toHaveBeenCalledTimes(8);
    cue.mock.calls.forEach(([id, at, { gain }], i) => {
      expect(id).toBe('minecraft:entity.item.pickup');
      expect(gain).toBe(0.4);
      expect(at * 60).toBeCloseTo(first[i]! - 0.5, 8);
    });
    for (let f = 0; f < 480; f++) {
      instance.update(f / 60);
      expect(layers.map(l => l.object.visible), `第 ${f} 帧`).toEqual(first.map((start, i) => f >= start && f <= last[i]!));
    }
    const still = sample(150 / 60);
    expect(layers[5]!.object.position.x).toBeCloseTo(800.9 - 960);
    expect(layers[5]!.object.position.y).toBeCloseTo(540 - 882.2);
    expect(models[0]!.scale.x).toBeCloseTo(325);
    expect(models[1]!.scale.x).toBeCloseTo(250);
    expect(models.every(m => m.rotation.y === 0)).toBe(true);
    expect(effects.every(e => e.shadow === 0.18)).toBe(true);
    expect(models[0]!.rotation.z).toBeCloseTo(0);
    expect(materialOf(models[0]!.children[0]!).color.getHex()).toBe(0xe900f5);
    expect(materialOf(models[0]!.children[1]!).color.getHex()).toBe(0xffffff);
    expect(new Set(models.slice(1).map(m => materialOf(m).color.getHex())).size).toBe(7);
    expect(layers[0]!.object.renderOrder).toBeGreaterThan(layers[7]!.object.renderOrder);
    sample(294 / 60);
    sample(8 / 60);
    expect(sample(150 / 60)).toEqual(still);
    expect(cue).toHaveBeenCalledTimes(8);
    dispose();
  });

  it('T-TPL-C325-4 只改本件药液与外围紫颂果的乘色，保留模型材质、附加层和其他物品', async () => {
    const params = { ...defaults, potionColor: '#18AD73', item3: 'minecraft:splash_potion', item4: 'minecraft:diamond' };
    const { models, materials, dispose } = await setup(params);
    const liquid = materialOf(models[0]!.children[0]!);
    expect(liquid).toBe(materials[0]);
    expect(liquid.color.getHex()).toBe(0x18ad73);
    expect(materialOf(models[0]!.children[1]!)).toBe(materials[1]);
    expect(materialOf(models[0]!.children[1]!).color.getHex()).toBe(0xffffff);
    expect(materialOf(models[1]!)).toBe(materials[2]);
    expect(materialOf(models[3]!).color.getHex()).toBe(0xffffff);
    const other = materialOf(models[2]!.children[0]!);
    expect(other.map).toBe(liquid.map);
    expect(other.color.getHex()).toBe(0x334d66);
    dispose();

    const custom = await setup(defaults, { potion: 'custom' });
    expect(custom.models[0]!.children.map(m => materialOf(m).color.getHex())).toEqual([0x334d66, 0xffffff, 0xffffff]);
    custom.dispose();
    const reversed = await setup(defaults, { potion: 'reversed' });
    expect(reversed.models[0]!.children.map(m => materialOf(m).color.getHex())).toEqual([0xffffff, 0x334d66]);
    reversed.dispose();
  });

  it('T-TPL-C325-5 分色可关，宝石预设保留附魔和原色，关闭声音不注册事件', async () => {
    const plain = await setup({ ...defaults, colorFruit: false, sound: null, shadow: 0 });
    expect(plain.models.slice(1).every(m => materialOf(m).color.getHex() === 0xffffff)).toBe(true);
    expect(plain.effects.every(e => e.shadow === 0)).toBe(true);
    expect(plain.cue).not.toHaveBeenCalled();
    plain.dispose();
    const params = applyPreset(defs, manifest.presets![1]!, { locale: 'zh-CN' });
    const gems = await setup(params);
    expect(gems.ids).toEqual(Array.from({ length: 8 }, (_, i) => params[`item${i + 1}`]));
    expect(gems.models.every(m => materialOf(m).color.getHex() === 0xffffff)).toBe(true);
    gems.sample(150 / 60);
    expect(gems.models[0]!.getObjectByName('glint')).toBeDefined();
    expect(gems.models[0]!.rotation.z).toBeCloseTo(-22 * Math.PI / 180);
    expect(gems.layers.every(l => l.object.visible)).toBe(true);
    gems.sample(gems.instance.duration);
    expect(gems.layers.every(l => !l.object.visible)).toBe(true);
    gems.dispose();
  });

  it('T-TPL-C325-6 三种画幅调时仍跟随各段，保留快门余量和透明尾段', async () => {
    for (const [width, height, fps, enter, hold, exit] of [
      [1920, 1080, 60, 1.425, 2.517, 0.875], [1080, 1920, 24, 0.2, 0.2, 0.2], [1080, 1080, 30, 3, 12, 6],
    ] as const) {
      const params = { ...defaults, inDuration: enter, hold, outDuration: exit, volume: 0.7 };
      const { instance, layers, models, cue, sample, dispose } = await setup(params, { width, height, fps });
      const w = overlayWindows(fps, enter, hold, exit);
      expect(instance.duration).toBeCloseTo(enter + hold + exit);
      expect(cue).toHaveBeenCalledTimes(8);
      for (const [i, [, at, options]] of cue.mock.calls.entries()) {
        expect(options.gain).toBe(0.7);
        expect(at).toBeCloseTo(timeAtRef(first[i]! - 0.5, w, SEG), 8);
        sample(timeAtRef(first[i]! - 1, w, SEG));
        expect(layers[i]!.object.visible).toBe(false);
        sample(timeAtRef(first[i]!, w, SEG));
        expect(layers[i]!.object.visible).toBe(true);
      }
      sample(timeAtRef(150, w, SEG));
      for (const [i, { object }] of layers.entries()) {
        const half = object.scale.x * models[i]!.scale.x / 2;
        expect(Math.abs(object.position.x) + half).toBeLessThan(width / 2);
        expect(Math.abs(object.position.y) + half).toBeLessThan(height / 2);
      }
      for (const t of [0, 0.5 / fps, timeAtRef(295, w, SEG), w.duration - 0.5 / fps, w.duration]) {
        sample(t);
        expect(layers.every(l => !l.object.visible)).toBe(true);
      }
      dispose();
    }
  });

  it('T-TPL-C325-7 转至左侧、侧面和背面时使用真实厚度，阴影保持朝右下', async () => {
    for (const yaw of [315, 90, 180]) {
      const { models, layers, effects, sample, dispose } = await setup({ ...defaults, yaw, thickness: 4, shadow: 0.45, item8: 'minecraft:stone' });
      sample(150 / 60);
      for (const [i, model] of models.entries()) {
        expect(model.rotation.y).toBeCloseTo(yaw * Math.PI / 180);
        expect(model.scale.z / model.scale.x).toBeCloseTo(i === 7 ? 1 : 4);
        expect(layers[i]!.object.rotation.z).toBe(0);
        expect(effects[i]!.shadow).toBe(0.45);
        expect(effects[i]!.shadowX).toBeGreaterThan(0);
        expect(effects[i]!.shadowY).toBeCloseTo(-effects[i]!.shadowX!);
        expect(effects[i]!.shadowRadius).toBeGreaterThan(0);
      }
      const size = new THREE.Box3().setFromObject(models[0]!).getSize(new THREE.Vector3());
      if (yaw === 90) expect(size.x).toBeCloseTo(325 * 4 / 16);
      if (yaw === 180) expect(size.x).toBeCloseTo(325);
      dispose();
    }
  });

  it('T-TPL-C325-8 缺少喷溅药水模型时保留引擎占位和警告', async () => {
    const { models, warnings, ids, sample, dispose } = await setup(defaults, { potion: 'missing' });
    expect(warnings).toHaveLength(1);
    expect(warnings[0]).toContain('minecraft:splash_potion');
    expect(ids).toHaveLength(8);
    expect(materialOf(models[0]!).color.getHex()).toBe(0xffffff);
    expect(sample(8 / 60)[0]![0]).toBe(true);
    dispose();
  });
});

it('T-TPL-C325-9 真实瓶身从下边缘进入，校正果肉大小与分色，替换物不沿用补偿', async () => {
  const rig = await setup(defaults);
  rig.sample(8 / 60);
  expect(rig.layers[0]!.object.position.y).toBeLessThan(-530);
  rig.sample(150 / 60);
  expect(rig.layers[1]!.object.scale.x).toBeGreaterThan(1.18);
  expect(rig.models[1]!.position.x).toBeCloseTo(-10);
  expect(materialOf(rig.models[1]!).color.g).toBeGreaterThan(1);
  const again = rig.sample(100 / 60);
  rig.sample(276 / 60);
  expect(rig.sample(100 / 60)).toEqual(again);
  rig.dispose();
  const other = await setup({ ...defaults, item2: 'minecraft:stone' });
  other.sample(150 / 60);
  expect(other.models[1]!.position.x).toBe(0);
  expect(other.layers[1]!.object.scale.x).toBeLessThan(1.02);
  other.dispose();
});
