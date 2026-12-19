// T-TPL-D014。运行模板入口和真实三维矩阵，不需要窗口、游戏或渲染器。
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { pathToFileURL } from 'node:url';
import { describe, expect, it, vi } from 'vitest';
import {
  applyPreset, defaultParams, sanitizeParams, TemplateManifestSchema, type ParamValues, type SetupContext, type TextObject,
} from '../../packages/template-sdk/src/index';
import template from '../../packages/templates/dungeons-item-unlocked/src/index';
import { MAX_CARDS, parseReward, rewards } from '../../packages/templates/dungeons-item-unlocked/src/items';
import { BLEED, cardAt, stackLayout, stackTiming } from '../../packages/templates/dungeons-item-unlocked/src/layout';
import { RARITY_STYLES } from '../../packages/templates/_lib/src/dungeons/rarity';
import { randomParamSets } from '../engine/random-params';

const manifest = TemplateManifestSchema.parse(JSON.parse(readFileSync(
  new URL('../../packages/templates/dungeons-item-unlocked/manifest.json', import.meta.url), 'utf8',
)));
const defs = manifest.params!;
const defaults = defaultParams(defs, { locale: 'zh-CN' });
const resolve = createRequire(new URL('../../packages/engine/package.json', import.meta.url)).resolve;
const THREE = await import(new URL('./three.module.js', pathToFileURL(resolve('three'))).href) as SetupContext['THREE'];
const stages = [{ width: 1920, height: 1080 }, { width: 1080, height: 1920 }, { width: 1080, height: 1080 }];

async function mount(changes: ParamValues, stage = stages[0]!, missing = false) {
  const params = { ...defaults, ...changes };
  const scene = new THREE.Scene();
  const cue = vi.fn<SetupContext['audio']['cue']>();
  const models: InstanceType<typeof THREE.Group>[] = [];
  const single = vi.fn(() => {
    const model = new THREE.Group();
    models.push(model);
    return model;
  });
  const item = vi.fn(async (id: string, options: { optional: boolean }) => {
    expect(options.optional).toBe(true);
    return missing || id === 'minecraft:absent' ? null : { kind: 'item', single };
  });
  const labels: TextObject[] = [];
  const create = vi.fn((options: { text: string; size: number; color: string }) => {
    const line = {
      object: new THREE.Object3D(),
      width: Array.from(options.text).length * 8 * options.size,
      height: 9 * options.size,
      setOpacity: vi.fn(),
    };
    labels.push(line);
    return line;
  });
  const ctx = {
    THREE, scene, params, stage: { ...stage, aspect: stage.width / stage.height, fps: 60, pixelScale: 1 },
    audio: { cue }, resources: { item }, text: { create },
  } as unknown as SetupContext;
  const instance = await template.setup(ctx);
  const sample = (t: number) => {
    instance.update(t);
    scene.updateMatrixWorld(true);
    const state: unknown[] = [];
    scene.traverse(node => {
      state.push(node.visible, node.matrixWorld.toArray());
      if (!(node instanceof THREE.Mesh)) return;
      if (node.material instanceof THREE.ShaderMaterial) state.push(JSON.stringify(node.material.uniforms));
      if (node.material instanceof THREE.MeshBasicMaterial) state.push(node.material.opacity);
    });
    return state;
  };
  return { scene, params, item, single, models, cue, create, labels, instance, sample };
}

describe('T-TPL-D014 获得物品', () => {
  it('T-TPL-D014-1 双语默认值、两代和强制 Unicode 预设都能清洗并进入模板', async () => {
    expect(manifest.id).toBe('allay.builtin.dungeons-item-unlocked');
    expect(manifest.category).toBe('overlay');
    expect(manifest.tags?.[0]).toBe('dungeons');
    expect(JSON.stringify(manifest.name)).not.toMatch(/地下城|Dungeons/);
    expect(manifest.timeline?.segments.map(s => s.param)).toEqual(['inDuration', 'lifetime', 'outDuration']);
    expect(manifest.presets?.some(p => p.key === 'force-unicode')).toBe(true);
    expect(manifest.presets?.some(p => p.params.generation === '2')).toBe(true);
    for (const locale of ['zh-CN', 'en'] as const) {
      const initial = defaultParams(defs, { locale });
      expect(rewards(initial)[0]!.name).toBe(locale === 'en' ? 'Diamond Sword' : '钻石剑');
      for (const values of [initial, ...manifest.presets!.map(p => applyPreset(defs, p, { locale }))]) {
        expect(sanitizeParams(defs, values)).toEqual(values);
        const take = await mount(values);
        take.sample(take.instance.duration / 2);
        expect(take.scene.children.length).toBe(rewards(values).length);
        expect(take.single).toHaveBeenCalledWith({ view: 'gui' });
        expect(take.instance.cutTime).toBeNull();
        take.instance.dispose?.();
        expect(take.scene.children).toHaveLength(0);
      }
    }
  });

  it('T-TPL-D014-2 多行分隔、中文稀有度、镀金、缺字段、战力边界与资源 ID 校验', () => {
    expect(parseReward(' bow，弓，远程武器， 12.8，稀有，镀金 ')).toEqual({
      id: 'minecraft:bow', name: '弓', type: '远程武器', power: 13, rarity: 'rare', gilded: true,
    });
    expect(parseReward('minecraft:diamond_sword | Blade, No. 2 | Sword | 99999 | UNIQUE | gilded')).toMatchObject({
      name: 'Blade, No. 2', power: 9999, rarity: 'unique', gilded: true,
    });
    expect(parseReward('iron_sword')).toMatchObject({ name: 'iron sword', rarity: 'common', power: 0 });
    expect(parseReward('bow\t弓\t远程\t-1\t独特')).toMatchObject({ power: 0, rarity: 'unique' });
    for (const id of ['../bow', 'asset:icon', 'file:icon', 'foo:/bar', 'minecraft:foo//bar', 'x'.repeat(257)]) {
      expect(parseReward(id + ',空格,,Infinity,other')).toMatchObject({ id: '', name: '空格', power: 0, rarity: 'common' });
    }
    expect(rewards({ items: '\r\n  \n' })).toEqual([]);
    expect(rewards({ items: '\n弓,弓\r\n' + 'bow,短弓\n'.repeat(9) })).toHaveLength(MAX_CARDS);
    expect(rewards({ ...defaults, mode: 'single', name: '甲\n乙', gilded: true })[0]).toMatchObject({ name: '甲 乙', gilded: true });
  });

  it('T-TPL-D014-3 每行停满指定时间且顺序退出，长间隔自动收短，固定种子 50 组和最大值在 30 秒内', () => {
    const limits = Object.fromEntries(defs.filter(d => d.type === 'duration').map(d => [d.key, d.max]));
    const fast = { inDuration: 0.16, lifetime: 0.2, outDuration: 0.16, stagger: 2 };
    for (const values of [defaults, limits, fast, ...randomParamSets(defs, 50, 20261113)]) {
      for (const fps of [24, 30, 60]) {
        const plan = stackTiming(fps, values, MAX_CARDS);
        expect(plan.duration).toBeLessThanOrEqual(30);
        for (const [i, entry] of plan.entries.entries()) {
          expect(entry.enter.start).toBeCloseTo(1 / fps + i * plan.stagger);
          expect(entry.leave.start - entry.enter.end).toBeCloseTo(Number(values.lifetime));
          expect(entry.enter.end).toBeGreaterThan(entry.cueAt);
          expect(entry.leave.end).toBeGreaterThan(entry.leave.start);
          expect(cardAt(entry, 1 / fps).visible).toBe(false);
          expect(cardAt(entry, plan.duration - 1 / fps).visible).toBe(false);
          expect(cardAt(entry, entry.enter.end)).toMatchObject({ shift: 0, visible: true });
          expect(cardAt(entry, entry.leave.end).shift).toBe(1);
        }
      }
    }
    expect(stackTiming(60, fast, 4).stagger).toBeLessThan(0.05);
    expect(stackTiming(60, defaults, 3).stagger).toBe(0.35);
    expect(stackTiming(60, limits, 4).duration).toBe(30);
  });

  it('T-TPL-D014-4 三画幅、两代、左右和上下堆叠，极限缩放时投影不相交，滑出后整卡离屏', () => {
    for (const stage of stages) {
      for (const generation of ['1', '2']) {
        for (const anchor of ['topRight', 'left', 'bottomLeft']) {
          for (const stack of ['up', 'down']) {
            const { block, frame, slotY, restX, outsideX } = stackLayout(stage, {
              generation, anchor, stack, gap: 16, scale: 2.5, margin: 0,
            }, MAX_CARDS);
            expect(Math.abs(outsideX) - block.width * block.k / 2).toBeGreaterThan(stage.width / 2);
            expect(Math.abs(restX) + block.width * block.k / 2).toBeLessThanOrEqual(stage.width / 2 + 1e-6);
            expect(Math.sign(outsideX)).toBe(anchor === 'topRight' ? 1 : -1);
            const height = (frame.height + 2 * BLEED) * block.k;
            for (let i = 0; i < MAX_CARDS; i++) {
              expect(Math.abs(slotY(i)) + height / 2).toBeLessThanOrEqual(stage.height / 2 + 1e-6);
              if (i > 0) expect((slotY(i) - slotY(i - 1)) * (stack === 'up' ? 1 : -1)).toBeCloseTo(height);
            }
          }
        }
      }
    }
  });

  it('T-TPL-D014-5 重复模型复用句柄，空槽保留文字，长名字和四位战力各在自己的分栏，乱序重放一致', async () => {
    const long = '矿'.repeat(60);
    const items = 'bow,' + long + ',远程武器,9999,rare\nbow,弓,远程,10,common\nabsent,缺图,近战,9,unique\nfile:bad,空槽,其他,0';
    for (const stage of stages) {
      const take = await mount({ items, stack: 'up', anchor: 'bottomLeft' }, stage);
      expect(take.item).toHaveBeenCalledTimes(2);
      expect(take.single).toHaveBeenCalledTimes(2);
      const { entries } = stackTiming(60, take.params, 4);
      expect(take.cue.mock.calls.map(c => c[1])).toEqual(entries.map(e => e.cueAt));
      expect(take.cue.mock.calls[0]![2]).toEqual({ gain: defaults.volume });
      const mid = take.sample(1.72);
      const { frame, block } = stackLayout(stage, take.params, 4);
      const name = take.create.mock.calls.findIndex(([opts]) => opts.text === long);
      expect(take.create.mock.calls[name]![0].color).toBe(RARITY_STYLES.rare.color);
      const text = take.labels[name]!;
      expect(text.width * text.object.scale.x).toBeLessThanOrEqual((frame.divider - frame.textX) * block.k);
      expect(take.create.mock.calls.some(([opts]) => opts.text === '缺图')).toBe(true);
      for (const t of [take.instance.duration, 1 / 60, 0, take.instance.duration - 1 / 60]) {
        take.sample(t);
        expect(take.scene.children.some(node => node.visible)).toBe(false);
      }
      take.sample(0.1);
      expect(take.scene.children.filter(node => node.visible)).toHaveLength(1);
      expect(take.sample(1.72)).toEqual(mid);
      expect(take.cue).toHaveBeenCalledTimes(4);
      take.instance.dispose?.();
    }
  });

  it('T-TPL-D014-6 未装物品、同时拾取、静音和空清单均有确定行为', async () => {
    const take = await mount({ stagger: 0 }, stages[1]!, true);
    take.sample(1.2);
    expect(take.scene.children.every(node => node.visible)).toBe(true);
    expect(take.single).not.toHaveBeenCalled();
    expect(take.cue).toHaveBeenCalledOnce();
    take.instance.dispose?.();
    async function verifySilent(changes: ParamValues, expectedCards: number) {
      const silent = await mount(changes);
      silent.sample(1.5);
      expect(silent.cue).not.toHaveBeenCalled();
      expect(silent.scene.children.filter(node => node.visible)).toHaveLength(expectedCards);
      silent.instance.dispose?.();
    }
    const count = rewards(defaults).length;
    await verifySilent({ items: '' }, 0);
    await verifySilent({ sound: null }, count);
    await verifySilent({ volume: 0 }, count);
  });

  it('T-TPL-D014-7 面板在物品后方且启用深度测试，空提示语收紧文字，替换图标各自回弹', async () => {
    const take = await mount({ heading: '', items: 'bow,弓,远程,13,rare\nbow,长弓,远程,87,unique' });
    const plan = stackTiming(60, take.params, 2);
    take.sample(plan.entries[0]!.cueAt + 0.16);
    const first = take.models[0]!;
    const second = take.models[1]!;
    expect(first.scale.x).toBeGreaterThan(second.scale.x);
    expect(take.create).toHaveBeenCalledTimes(6);
    const panel = take.scene.children[0]!.children.find(node => node instanceof THREE.Mesh);
    if (!(panel instanceof THREE.Mesh) || !(panel.material instanceof THREE.ShaderMaterial)) throw new Error('缺少卡片底板');
    expect(panel.material.depthTest).toBe(true);
    expect(panel.getWorldPosition(new THREE.Vector3()).z).toBeLessThan(first.getWorldPosition(new THREE.Vector3()).z);
    const name = take.labels[0]!;
    expect(-name.object.position.y).toBeLessThan(-panel.position.y);
    take.instance.dispose?.();
  });
});
