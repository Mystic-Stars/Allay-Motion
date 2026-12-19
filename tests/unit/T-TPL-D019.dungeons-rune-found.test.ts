// D019。测模板入口、真实三维变换和字幕文字的落点，资源由测试现场生成。
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { pathToFileURL } from 'node:url';
import { describe, expect, it, vi } from 'vitest';
import {
  applyPreset, defaultParams, sanitizeParams, TemplateManifestSchema, type ParamValues, type SetupContext, type TextObject,
} from '../../packages/template-sdk/src/index';
import { prng, randomParamSets } from '../engine/random-params';
import template from '../../packages/templates/dungeons-rune-found/src/index';
import { FIELD, rowLayout, runeAt, runeContent, runeLayout, runeTiming, TURN } from '../../packages/templates/dungeons-rune-found/src/layout';
import { iconSize } from '../../packages/templates/dungeons-rune-found/src/rune';

const manifest = TemplateManifestSchema.parse(JSON.parse(readFileSync(
  new URL('../../packages/templates/dungeons-rune-found/manifest.json', import.meta.url), 'utf8',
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

async function mount(changes: ParamValues, stage = stages[0]!, animated = false) {
  const params = { ...defaults, ...changes };
  const scene = new THREE.Scene();
  const captions = new Map<string, TextObject>();
  const create = vi.fn(({ text, size }: { text: string; size: number }) => {
    const object = new THREE.Group();
    const setOpacity = vi.fn((value: number) => { object.userData.opacity = value; });
    const caption = { object, width: [...text].length * 7 * size, height: 9 * size, setOpacity };
    captions.set(text, caption);
    return caption;
  });
  const data = new THREE.DataTexture(new Uint8Array(8 * 4 * 4).fill(255), 8, 4);
  const release = vi.spyOn(data, 'dispose');
  const texture = vi.fn(async (id: string) => id === 'demo:missing' ? null : data);
  const animation = vi.fn(() => animated ? { frameWidth: 2, frameHeight: 4 } : null);
  const image = { object: new THREE.Group(), setSize: vi.fn(), setOpacity: vi.fn() };
  const sprite = vi.fn(() => image);
  const cue = vi.fn<SetupContext['audio']['cue']>();
  const random = vi.fn(seeded);
  const instance = await template.setup({
    THREE, params, scene, stage: { ...stage, fps: 60, pixelScale: 1, aspect: stage.width / stage.height },
    random, resources: { texture, animation }, sprite: { create: sprite }, text: { create }, audio: { cue },
  } as unknown as SetupContext);

  function sample(t: number) {
    instance.update(t);
    scene.updateMatrixWorld(true);
    const result: unknown[] = [];
    scene.traverse(node => {
      result.push(node.visible, node.matrixWorld.toArray(), node.userData.opacity);
      if (!(node instanceof THREE.Mesh)) return;
      if (node.material instanceof THREE.ShaderMaterial) result.push(JSON.stringify(node.material.uniforms));
      if (node.material instanceof THREE.MeshBasicMaterial) {
        result.push(node.material.opacity, node.material.color.toArray(), Array.from(node.geometry.getAttribute('position').array));
        const color = node.geometry.getAttribute('color');
        if (color) result.push(Array.from(color.array));
      }
    });
    return result;
  }
  return { params, instance, scene, create, captions, texture, animation, sprite, image, random, cue, sample, release, data };
}

describe('T-TPL-D019 秘密符文', () => {
  it('T-TPL-D019-1 清单、默认双语、两代预设和强制 Unicode 可加载', async () => {
    expect(manifest.id).toBe('allay.builtin.dungeons-rune-found');
    expect(manifest.category).toBe('overlay');
    expect(manifest.tags).toContain('dungeons');
    expect(manifest.timeline?.segments.map(s => s.param)).toEqual(['inDuration', 'hold', 'outDuration']);
    const presets = manifest.presets!;
    expect(presets.map(p => p.key)).toEqual(expect.arrayContaining(['first', 'second', 'force-unicode']));
    for (const locale of ['zh-CN', 'en'] as const) {
      expect(defaultParams(defs, { locale }).label).toBe(locale === 'en' ? 'Rune Found' : '发现符文');
      for (const def of defs) expect(def.label).toHaveProperty(locale);
      for (const preset of presets) {
        const values = applyPreset(defs, preset, { locale });
        expect(sanitizeParams(defs, values)).toEqual(values);
        const take = await mount(values);
        expect(take.instance.cutTime).toBeNull();
        take.sample(take.instance.duration / 2);
        expect(take.scene.children[0]!.visible).toBe(true);
        if (preset.key === 'force-unicode') {
          for (const [opts] of take.create.mock.calls) {
            expect(opts).toMatchObject({ font: { family: 'embedded:uniform' } });
          }
        }
        take.instance.dispose?.();
        take.data.dispose();
        expect(take.scene.children).toHaveLength(0);
      }
    }
  });

  it('T-TPL-D019-2 浮现一周转正、发光、进度替换、收缩在同一时间表', async () => {
    const take = await mount({});
    const plan = runeTiming(60, defaults);
    expect(plan.duration).toBeCloseTo(3.6);
    expect(plan.rise.end).toBeCloseTo(0.63266667);
    expect(runeAt(plan, plan.in.start)).toMatchObject({ visible: false, alpha: 0, scale: 0, yaw: -TURN });
    const half = (plan.in.start + plan.rise.end) / 2;
    expect(runeAt(plan, half).yaw).toBeCloseTo(-Math.PI);
    expect(runeAt({ ...plan, spin: -1 }, half).yaw).toBeCloseTo(Math.PI);
    expect(Math.abs(runeAt({ ...plan, spin: 0 }, half).yaw)).toBe(0);
    const peak = runeAt(plan, plan.rise.end);
    expect(peak.yaw).toBeCloseTo(0);
    expect(peak.scale).toBeGreaterThan(1);
    expect(peak).toMatchObject({ old: 0, current: 0, flash: 1, wave: 0 });
    expect(runeAt(plan, plan.in.end)).toMatchObject({ scale: 1, flash: 0, current: 1, title: 1, wave: 1 });
    expect(runeAt(plan, plan.out.end)).toMatchObject({ visible: false, scale: 0, alpha: 0, title: 0 });
    expect(take.create.mock.calls.map(([opts]) => opts.text)).toEqual(['发现符文', '1 / 7', '2 / 7']);
    take.sample(plan.previous.start);
    const before = take.captions.get('1 / 7')!;
    const after = take.captions.get('2 / 7')!;
    expect(before.object.visible).toBe(true);
    expect(after.object.visible).toBe(false);
    take.sample(plan.in.end);
    expect(before.object.visible).toBe(false);
    expect(after.object.visible).toBe(true);
    expect(after.setOpacity).toHaveBeenLastCalledWith(1);
    expect(take.cue.mock.calls).toEqual([[defaults.sound, plan.rise.end, { gain: defaults.volume }]]);
    take.instance.dispose?.();
    take.data.dispose();
  });

  it('T-TPL-D019-3 长文、跨位、空文字、零进度与越界值均保留有效的一行', async () => {
    expect(runeContent({ label: '  Found\nRune  ', progress: 30, total: 10 })).toEqual({
      label: 'Found Rune', previous: '9 / 10', current: '10 / 10',
    });
    expect(runeContent({ progress: -1, total: 0 })).toMatchObject({ previous: '', current: '0 / 1' });
    expect(runeContent({ progress: 9876, total: 1111 }).current).toBe('999 / 999');
    const title = { width: 2400, height: 99 };
    const before = { width: 235, height: 60 };
    const after = { width: 297, height: 68 };
    const row = rowLayout(title, before, after);
    expect(row.width).toBeCloseTo(FIELD.rowWidth);
    expect(row.titleX - title.width * row.titleScale / 2).toBeCloseTo(-row.width / 2);
    expect(row.countX + after.width * row.countScale / 2).toBeCloseTo(row.width / 2);
    expect(row.titleX + title.width * row.titleScale / 2).toBeCloseTo(row.divider - row.gap / 2);
    expect(rowLayout(null, before, after).countX).toBe(0);
    expect(rowLayout(title, null, null).titleX).toBe(0);
    const bare = await mount({ showProgress: false, label: '', sound: null, particles: false });
    bare.sample(1.4);
    expect(bare.create).not.toHaveBeenCalled();
    expect(bare.cue).not.toHaveBeenCalled();
    bare.instance.dispose?.();
    bare.data.dispose();
  });

  it('T-TPL-D019-4 三画幅九点停靠均留在画面内，石印有真实厚度、正反面和侧面', async () => {
    const anchors = defs.find(def => def.key === 'anchor');
    if (anchors?.type !== 'enum') throw new Error('缺少停靠选项');
    for (const stage of stages) {
      for (const anchor of anchors.options) {
        const { block } = runeLayout(stage, { anchor: anchor.value, scale: 2.6, margin: 160 });
        expect(block.x(0)).toBeGreaterThanOrEqual(-stage.width / 2);
        expect(block.y(0)).toBeLessThanOrEqual(stage.height / 2);
        expect(block.x(FIELD.width)).toBeLessThanOrEqual(stage.width / 2);
        expect(block.y(FIELD.height)).toBeGreaterThanOrEqual(-stage.height / 2);
      }
      const take = await mount({ label: '秘'.repeat(36), total: 999, progress: 100 }, stage);
      const { block, center } = runeLayout(stage, take.params);
      expect(center.x).toBeCloseTo(0);
      expect(center.y).toBeCloseTo(0);
      take.sample(1.6);
      const root = take.scene.children[0]!;
      const box = new THREE.Box3().setFromObject(root, true);
      expect(box.min.x).toBeGreaterThanOrEqual(-stage.width / 2);
      expect(box.min.y).toBeGreaterThanOrEqual(-stage.height / 2);
      expect(box.max.x).toBeLessThanOrEqual(stage.width / 2);
      expect(box.max.y).toBeLessThanOrEqual(stage.height / 2);
      expect(root.scale.x).toBeCloseTo(block.k);
      const stone = root.children[1]!.children[0]!;
      if (!(stone instanceof THREE.Mesh)) throw new Error('缺少原创符文');
      stone.geometry.computeBoundingBox();
      const bounds = stone.geometry.boundingBox!;
      expect(bounds.max.y - bounds.min.y).toBe(FIELD.icon);
      expect(bounds.min.z).toBeLessThan(-20);
      expect(bounds.max.z).toBeGreaterThan(20);
      const dispose = vi.spyOn(stone.geometry, 'dispose');
      expect(take.texture).not.toHaveBeenCalled();
      take.instance.dispose?.();
      expect(dispose).toHaveBeenCalledOnce();
      take.data.dispose();
    }
  });

  it('T-TPL-D019-5 可替换图标按静图或单帧比例适配，背面仍可读，缺图回到原创符文', async () => {
    expect(iconSize({ width: 0, height: 16 })).toEqual({ width: FIELD.icon, height: FIELD.icon });
    expect(iconSize(null)).toEqual(iconSize({ width: Infinity, height: 8 }));
    for (const animated of [false, true]) {
      const take = await mount({ rune: 'demo:rune', volume: 0 }, stages[0]!, animated);
      expect(take.texture).toHaveBeenCalledWith('demo:rune', { optional: true, filter: 'linear' });
      expect(take.animation).toHaveBeenCalledWith(take.data);
      expect(take.sprite).toHaveBeenCalledWith(take.data);
      expect(take.image.setSize.mock.calls[0]).toEqual(animated ? [116, 232] : [232, 116]);
      const plan = runeTiming(60, take.params);
      take.sample((plan.in.start + plan.rise.end) / 2);
      expect(take.image.object.rotation.y).toBeCloseTo(Math.PI);
      take.sample(1.7);
      expect(take.image.object.rotation.y).toBe(0);
      expect(take.image.setOpacity).toHaveBeenLastCalledWith(1);
      expect(take.cue).not.toHaveBeenCalled();
      take.instance.dispose?.();
      expect(take.release).not.toHaveBeenCalled();
      take.data.dispose();
    }
    const missing = await mount({ rune: 'demo:missing' });
    missing.sample(1.7);
    expect(missing.sprite).not.toHaveBeenCalled();
    expect(missing.scene.children[0]!.children[1]!.children[0]).toBeInstanceOf(THREE.Mesh);
    missing.instance.dispose?.();
    missing.data.dispose();
  });

  it('T-TPL-D019-6 乱序重放和重新装载复现全部顶点、变换、颜色、透明度和光效参数', async () => {
    const take = await mount({ seed: 3 });
    const again = await mount({ seed: 3 });
    const other = await mount({ seed: 4 });
    const mid = take.sample(0.747);
    for (const time of [take.instance.duration, 0, 1 / 60, take.instance.duration - 1 / 60]) {
      take.sample(time);
      expect(take.scene.children.every(node => !node.visible)).toBe(true);
    }
    take.sample(2.6);
    take.sample(0.33);
    expect(take.sample(0.747)).toEqual(mid);
    expect(again.sample(0.747)).toEqual(mid);
    expect(other.sample(0.747)).not.toEqual(mid);
    for (const trial of [take, again, other]) {
      expect(trial.random).toHaveBeenCalledOnce();
      expect(trial.cue).toHaveBeenCalledOnce();
      trial.instance.dispose?.();
      trial.data.dispose();
    }
  });

  it('T-TPL-D019-7 固定种子五十组及极值，总长至多三十秒，首尾各空一帧', () => {
    const max: ParamValues = {};
    const min: ParamValues = {};
    for (const def of defs) {
      if (def.type !== 'duration') continue;
      max[def.key] = def.max;
      min[def.key] = def.min;
    }
    expect(runeTiming(60, max).duration).toBeLessThanOrEqual(30);
    for (const values of [max, min, ...randomParamSets(defs, 50, 190019)]) {
      const params = sanitizeParams(defs, values);
      for (const fps of [24, 30, 60]) {
        const plan = runeTiming(fps, params);
        expect(plan.duration).toBeGreaterThanOrEqual(0.1);
        expect(plan.duration).toBeLessThanOrEqual(30);
        expect(plan.current.end).toBeLessThanOrEqual(plan.in.end);
        expect(runeAt(plan, 1 / fps).visible).toBe(false);
        expect(runeAt(plan, plan.duration - 1 / fps).visible).toBe(false);
        expect(runeAt(plan, plan.duration / 2).visible).toBe(true);
      }
    }
  });
});
