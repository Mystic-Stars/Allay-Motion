// D024。假资源验证进退时序、D011 血条坐标、三画幅和重放。
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { pathToFileURL } from 'node:url';
import { describe, expect, it, vi } from 'vitest';
import {
  applyPreset, defaultParams, sanitizeParams, TemplateManifestSchema, type ParamValues, type SetupContext,
} from '../../packages/template-sdk/src/index';
import { prng, randomParamSets } from '../engine/random-params';
import template from '../../packages/templates/dungeons-boss-intro/src/index';
import { BAR, barSlice, CARD, introAt, introLayout, introTiming, textFit } from '../../packages/templates/dungeons-boss-intro/src/layout';

const manifest = TemplateManifestSchema.parse(JSON.parse(readFileSync(
  new URL('../../packages/templates/dungeons-boss-intro/manifest.json', import.meta.url), 'utf8',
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
  const random = vi.fn(seeded);
  const cue = vi.fn<SetupContext['audio']['cue']>();
  const image = new THREE.DataTexture(new Uint8Array(8 * 4 * 4).fill(255), 8, 4);
  const release = vi.spyOn(image, 'dispose');
  const texture = vi.fn(async () => missing ? null : image);
  const portrait = { object: new THREE.Group(), setSize: vi.fn(), setOpacity: vi.fn() };
  const sprite = vi.fn(() => portrait);
  const create = vi.fn(({ text, size }: { text: string; size: number }) => {
    const object = new THREE.Group();
    const setOpacity = (alpha: number) => { object.userData.opacity = alpha; };
    return { object, width: [...text].length * 7 * size, height: 10 * size, setOpacity };
  });
  const instance = await template.setup({
    THREE, params, scene, stage: { ...stage, fps: 60, pixelScale: 1, aspect: stage.width / stage.height },
    random, audio: { cue }, resources: { texture, animation: () => null }, text: { create }, sprite: { create: sprite },
  } as unknown as SetupContext);
  function sample(t: number) {
    instance.update(t);
    scene.updateMatrixWorld(true);
    const result: unknown[] = [];
    scene.traverse(node => {
      result.push(node.visible, node.matrixWorld.toArray(), node.userData.opacity);
      if (!(node instanceof THREE.Mesh)) return;
      if (node.material instanceof THREE.ShaderMaterial) {
        for (const key of Object.keys(node.material.uniforms)) {
          const value: unknown = node.material.uniforms[key]!.value;
          if (!(value instanceof THREE.Texture)) result.push(JSON.stringify(value));
        }
      }
      if (node.material instanceof THREE.MeshBasicMaterial) {
        result.push(node.material.opacity);
        for (const key of ['position', 'color', 'uv']) {
          const attr = node.geometry.getAttribute(key);
          if (attr) result.push(Array.from(attr.array));
        }
      }
    });
    return result;
  }
  function dispose() {
    instance.dispose?.();
    expect(scene.children).toHaveLength(0);
    expect(release).not.toHaveBeenCalled();
    image.dispose();
  }
  return { instance, scene, params, texture, portrait, sprite, create, cue, random, sample, dispose };
}

describe('T-TPL-D024 Boss 登场', () => {
  it('T-TPL-D024-1 两种语言、两代和所有预设经公开入口装载，标题无剪辑点', async () => {
    expect(manifest.id).toBe('allay.builtin.dungeons-boss-intro');
    expect(manifest.category).toBe('title');
    expect(manifest.tags).toContain('dungeons');
    expect(manifest.timeline?.segments.map(s => s.param)).toEqual(['inDuration', 'hold', 'outDuration']);
    expect(manifest.presets!.map(p => p.key)).toEqual(expect.arrayContaining(['cauldron', 'second', 'force-unicode']));
    for (const locale of ['zh-CN', 'en'] as const) {
      for (const def of defs) expect(def.label).toHaveProperty(locale);
      for (const preset of manifest.presets!) {
        const values = applyPreset(defs, preset, { locale });
        expect(sanitizeParams(defs, values)).toEqual(values);
        const take = await mount(values);
        expect(take.instance.cutTime).toBeNull();
        take.sample(take.instance.duration / 2);
        expect(take.create.mock.calls.map(([o]) => o.text)).toContain(values.name);
        if (preset.key === 'force-unicode') {
          for (const [o] of take.create.mock.calls) expect(o).toMatchObject({ font: { family: 'embedded:uniform' } });
        }
        take.dispose();
      }
    }
  });

  it('T-TPL-D024-2 先压暗、侧滑，称号和金线跟进，随后仅留顶部血条', () => {
    const plan = introTiming(60, defaults);
    expect(plan.duration).toBeCloseTo(4.19);
    expect(introAt(plan, plan.slide.start)).toMatchObject({ travel: 1, name: 0, line: 0, bar: 0 });
    expect(introAt(plan, plan.title.start).dim).toBe(1);
    expect(introAt(plan, plan.title.start).epithet).toBe(0);
    expect(introAt(plan, plan.hit).name).toBe(1);
    expect(introAt(plan, plan.hit).line).toBe(0);
    expect(introAt(plan, plan.in.end)).toMatchObject({ travel: 0, line: 1, epithet: 1, bar: 0 });
    expect(introAt(plan, plan.bar.end)).toMatchObject({ bar: 1, name: 1, dim: 1 });
    expect(introAt(plan, plan.retire.end)).toMatchObject({ barAlpha: 1, dim: 0, name: 0, line: 0 });
    const bare = introTiming(60, { withBar: false });
    expect(introAt(bare, bare.out.start)).toMatchObject({ name: 1, dim: 1, bar: 0 });
  });

  it('T-TPL-D024-3 D011 顶部坐标、中心揭开、固定色标和圆点局部裁切', () => {
    const bar = introLayout(stages[0]!, defaults, false).bar!;
    expect(bar.rect(0, BAR.y, BAR.width, BAR.h)).toEqual({ x: 0, y: 425, width: 727, height: 16 });
    expect(bar.y(BAR.nameY)).toBe(490);
    expect(barSlice(1, 3).dots.map(d => d.x)).toEqual([727 / 3, 1454 / 3]);
    expect(barSlice(1, 1).dots).toHaveLength(0);
    const middle = barSlice(0.5, 4);
    expect(middle.left).toBe(727 / 4);
    expect(middle.dots[0]).toMatchObject({ u: 0.5, v: 1 });
    expect(middle.dots[2]).toMatchObject({ u: 0, v: 0.5 });
    expect(textFit(3000, 40, 900, 50)).toBeCloseTo(0.3);
  });

  it('T-TPL-D024-4 三画幅九点停靠，左右进场，立绘等比避开文字和顶部血条', async () => {
    const anchors = defs.find(def => def.key === 'anchor');
    if (anchors?.type !== 'enum') throw new Error('缺少停靠选项');
    for (const stage of stages) {
      for (const side of ['left', 'right']) {
        for (const option of anchors.options) {
          const layout = introLayout(stage, { ...defaults, side, anchor: option.value, margin: 0, scale: 2.5, barScale: 1.7 }, true);
          const { center, block, outsideX, bar } = layout;
          expect(Math.abs(center.x) + block.width * block.k / 2).toBeLessThanOrEqual(stage.width / 2 + 1e-6);
          expect(center.y + block.height * block.k / 2).toBeLessThan(bar!.y(BAR.height));
          expect(center.y - block.height * block.k / 2).toBeGreaterThanOrEqual(-stage.height / 2 - 1e-6);
          expect(Math.abs(outsideX) - block.width * block.k / 2).toBeGreaterThan(stage.width / 2);
          expect(Math.sign(outsideX)).toBe(side === 'left' ? -1 : 1);
          if (layout.stack) {
            expect(layout.portraitY - CARD.portraitHeight / 2).toBe(layout.textY + CARD.height / 2);
          } else {
            expect(Math.abs(layout.portraitX - layout.textX)).toBeGreaterThan((CARD.width + CARD.portraitWidth) / 2);
          }
        }
        const take = await mount({ side, portrait: 'demo:portrait' }, stage);
        take.sample(1.5);
        expect(take.portrait.setSize).toHaveBeenCalledWith(352, 176);
        const layout = introLayout(stage, take.params, true);
        const location = take.portrait.object.getWorldPosition(new THREE.Vector3());
        expect(location.x).toBeCloseTo(layout.center.x + layout.portraitX * layout.block.k);
        expect(location.y).toBeCloseTo(layout.center.y + layout.portraitY * layout.block.k);
        take.dispose();
      }
    }
  });

  it('T-TPL-D024-5 缺失资源、默认资源、空称号、静音与乱序重放', async () => {
    for (const missing of [true, false]) {
      const take = await mount({ portrait: 'demo:portrait' }, stages[1]!, missing);
      expect(take.sprite).toHaveBeenCalledTimes(missing ? 0 : 1);
      for (const id of ['demo:portrait', 'allay:dungeons/boss/bar_fill', 'allay:dungeons/boss/bar_tick']) {
        expect(take.texture).toHaveBeenCalledWith(id, { optional: true, filter: 'linear' });
      }
      const plan = introTiming(60, take.params);
      const at = (plan.bar.start + plan.bar.end) / 2;
      const first = take.sample(at);
      for (const t of [0, 1 / 60, plan.duration - 1 / 60, plan.duration]) {
        take.sample(t);
        expect(take.scene.children[0]!.visible).toBe(false);
      }
      take.sample(0.37);
      expect(take.sample(at)).toEqual(first);
      expect(take.random).toHaveBeenCalledOnce();
      expect(take.cue.mock.calls).toEqual([[defaults.sound, plan.hit, { gain: defaults.volume, rate: defaults.pitch }]]);
      take.dispose();
    }
    const silent = await mount({ withBar: false, sound: null, epithet: '', particles: false });
    silent.sample(1.8);
    expect(silent.cue).not.toHaveBeenCalled();
    expect(silent.texture).not.toHaveBeenCalled();
    expect(silent.create.mock.calls.every(([opts]) => opts.text === defaults.name)).toBe(true);
    silent.dispose();
  });

  it('T-TPL-D024-6 随机五十组与两端极值，时间窗守序，首尾保持一帧余量', () => {
    const max: ParamValues = {};
    const min: ParamValues = {};
    for (const def of defs) {
      if (def.type !== 'duration') continue;
      max[def.key] = def.max;
      min[def.key] = def.min;
    }
    expect(introTiming(60, max).duration).toBeLessThanOrEqual(30);
    for (const values of [min, max, ...randomParamSets(defs, 50, 240024)]) {
      for (const fps of [24, 30, 60]) {
        const plan = introTiming(fps, sanitizeParams(defs, values));
        expect(plan.bar.end).toBeLessThan(plan.retire.start);
        expect(plan.duration).toBeLessThanOrEqual(30);
        expect(introAt(plan, 1 / fps).visible).toBe(false);
        expect(introAt(plan, plan.duration - 1 / fps).visible).toBe(false);
      }
    }
  });
});
