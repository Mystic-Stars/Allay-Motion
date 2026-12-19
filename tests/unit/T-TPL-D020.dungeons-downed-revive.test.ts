// D020 以假资源和真实场景对象验证公开模板入口，GPU 像素和实机节奏交给批次验收。
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { pathToFileURL } from 'node:url';
import { describe, expect, it, vi } from 'vitest';
import {
  applyPreset, defaultParams, sanitizeParams, TemplateManifestSchema, type ParamValues, type SetupContext,
} from '../../packages/template-sdk/src/index';
import template from '../../packages/templates/dungeons-downed-revive/src/index';
import { heartAt, rescueAt, rescueLayout, rescuePlan } from '../../packages/templates/dungeons-downed-revive/src/layout';
import { cooldownSector, sectorCovers } from '../../packages/templates/_lib/src/dungeons/mask';
import { randomParamSets } from '../engine/random-params';

const manifest = TemplateManifestSchema.parse(JSON.parse(readFileSync(
  new URL('../../packages/templates/dungeons-downed-revive/manifest.json', import.meta.url), 'utf8',
)));
const defs = manifest.params!;
const defaults = defaultParams(defs, { locale: 'zh-CN' });
const resolve = createRequire(new URL('../../packages/engine/package.json', import.meta.url)).resolve;
const THREE = await import(new URL('./three.module.js', pathToFileURL(resolve('three'))).href) as SetupContext['THREE'];
const sizes = [{ width: 1920, height: 1080 }, { width: 1080, height: 1920 }, { width: 1080, height: 1080 }];

async function mount(changes: ParamValues, missing = false, stage = sizes[0]!) {
  const params = { ...defaults, ...changes };
  const scene = new THREE.Scene();
  const source = new THREE.Texture();
  const texture = vi.fn(async () => missing ? null : source);
  const cue = vi.fn<SetupContext['audio']['cue']>();
  const create = ({ text, size }: { text: string; size: number }) => {
    const object = new THREE.Object3D();
    object.name = text;
    return {
      object, width: Array.from(text).length * size * 8, height: size * 9,
      setOpacity(alpha: number) { object.userData.alpha = alpha; },
    };
  };
  const ctx = {
    THREE, params, scene, stage: { ...stage, aspect: stage.width / stage.height, fps: 60, pixelScale: 1 },
    resources: { texture }, audio: { cue }, text: { create },
  } as unknown as SetupContext;
  const instance = await template.setup(ctx);
  const sample = (t: number) => {
    instance.update(t);
    scene.updateMatrixWorld(true);
    const state: unknown[] = [];
    scene.traverse(node => {
      state.push(node.visible, node.matrixWorld.toArray(), node.userData.alpha);
      if (!(node instanceof THREE.Mesh)) return;
      if (node.material instanceof THREE.ShaderMaterial) {
        for (const uniform of Object.values(node.material.uniforms)) {
          const value: unknown = uniform.value;
          if (typeof value === 'number') state.push(value);
        }
      }
      if (node.material instanceof THREE.MeshBasicMaterial) state.push(node.material.opacity);
    });
    return state;
  };
  return { scene, params, texture, source, cue, instance, sample };
}

describe('T-TPL-D020 倒下与复活', () => {
  it('T-TPL-D020-1 双语清单与每个预设都可加载，三种模式、二代和强制 Unicode 齐全', async () => {
    expect(manifest.id).toBe('allay.builtin.dungeons-downed-revive');
    expect(manifest.category).toBe('overlay');
    expect(manifest.tags?.[0]).toBe('dungeons');
    expect(JSON.stringify(manifest.name)).not.toMatch(/地下城|Dungeons/);
    expect(manifest.timeline?.segments.map(s => s.param)).toEqual(['inDuration', 'hold', 'outDuration']);
    const presets = manifest.presets!;
    expect(presets.map(p => p.params.mode)).toEqual(expect.arrayContaining(['solo', 'revive', 'team']));
    expect(presets.some(p => p.params.generation === '2')).toBe(true);
    expect(presets.some(p => p.key === 'force-unicode')).toBe(true);
    for (const locale of ['zh-CN', 'en'] as const) {
      for (const values of [defaultParams(defs, { locale }), ...presets.map(p => applyPreset(defs, p, { locale }))]) {
        expect(sanitizeParams(defs, values)).toEqual(values);
        const take = await mount(values);
        take.sample(take.instance.duration / 2);
        expect(take.instance.duration).toBe(rescuePlan(60, values).duration);
        expect(take.instance.cutTime).toBeNull();
        take.instance.dispose?.();
        expect(take.scene.children).toHaveLength(0);
        take.source.dispose();
      }
    }
  });

  it('T-TPL-D020-2 等待白圈退去，救援绿圈按时填满，状态切换与音效同刻', async () => {
    const take = await mount({ playerName: '同行者' });
    const plan = rescuePlan(60, take.params);
    expect(plan.in.end).toBe(0.5);
    expect(plan.rescue.start).toBeCloseTo(1.28);
    expect(plan.rescue.end).toBeCloseTo(3.68);
    const half = (plan.rescue.start + plan.rescue.end) / 2;
    expect(rescueAt(plan, 0.5)).toMatchObject({ remaining: 1, green: 0, helping: false, saved: false });
    expect(rescueAt(plan, half).green).toBeCloseTo(0.5);
    const quarter = { inner: 0.77, outer: 0.92, ...cooldownSector(0.25) };
    expect(sectorCovers(0.6, 0.6, quarter)).toBe(false);
    expect(sectorCovers(-0.6, 0.6, quarter)).toBe(true);
    take.sample(half);
    expect(take.scene.getObjectByName(String(defaults.reviveText))?.visible).toBe(true);
    take.sample(plan.rescue.end);
    expect(take.scene.getObjectByName(String(defaults.savedText))?.visible).toBe(true);
    expect(rescueAt(plan, plan.rescue.end)).toMatchObject({ green: 1, saved: true, helping: false });
    expect(take.cue.mock.calls.map(([id, at]) => [id, at])).toEqual([
      [defaults.downSound, plan.in.start], [defaults.reviveSound, plan.rescue.end],
    ]);
    expect(rescueAt(plan, plan.out.start).red).toBe(0);
    expect(take.texture).toHaveBeenCalledWith(defaults.vignette, { optional: true, filter: 'linear' });
    take.instance.dispose?.();
    take.source.dispose();
  });

  it('T-TPL-D020-3 单人递减到零，队伍生命先减右侧，反向补回与零变化都有准确端点', async () => {
    const solo = await mount({ mode: 'solo' }, true);
    const plan = rescuePlan(60, solo.params);
    for (const [time, label] of [[0.5, '4'], [1.5, '3'], [3.8, '1'], [4.5, '0']] as const) {
      solo.sample(time);
      expect(solo.scene.getObjectByName(label)?.visible).toBe(true);
      expect(rescueAt(plan, time).green).toBe(0);
    }
    expect(solo.cue).toHaveBeenCalledOnce();
    solo.instance.dispose?.();
    solo.source.dispose();
    const team = rescuePlan(60, { mode: 'team', livesFrom: 5, livesTo: 2 });
    expect(heartAt(team, 4, 0.2).fill).toBeLessThan(1);
    expect(heartAt(team, 3, 0.2).fill).toBe(1);
    for (let from = 0; from <= 6; from++) {
      for (let to = 0; to <= 6; to++) {
        const count = (u: number) => Array.from({ length: 6 }, (_, i) => heartAt({ ...team, from, to }, i, u).fill)
          .reduce((sum, fill) => sum + fill, 0);
        expect(count(0)).toBe(from);
        expect(count(1)).toBe(to);
      }
    }
  });

  it('T-TPL-D020-4 三画幅与最大缩放下，倒计时外光、失败标题和角落生命条不碰边不相交', () => {
    for (const stage of sizes) {
      for (const anchor of ['top', 'center', 'bottom']) {
        for (const generation of ['1', '2']) {
          const values = { ...defaults, scale: 1.8, anchor, margin: 120, generation, livesFrom: 6 };
          const { block, diameter } = rescueLayout(stage, values, rescuePlan(60, values));
          expect(Math.abs(block.x(block.width / 2)) + 350 * 1.17 * block.k).toBeLessThan(stage.width / 2);
          expect(Math.abs(block.y(block.height / 2)) + diameter * 1.17 * block.k).toBeLessThan(stage.height / 2);
          const team = rescueLayout(stage, values, rescuePlan(60, { ...values, mode: 'team' }));
          expect(team.tray.x(0)).toBeGreaterThan(-stage.width / 2);
          expect(team.tray.y(team.tray.height)).toBeGreaterThan(82 * 1.17 * team.block.k);
        }
      }
    }
  });

  it('T-TPL-D020-5 假资源缺失、置空声音和乱序取帧，所有模式首末都隐藏全部根节点', async () => {
    for (const mode of ['solo', 'revive', 'team']) {
      for (const stage of sizes) {
        const take = await mount({ mode, downSound: null, reviveSound: null, livesTo: 0 }, true, stage);
        const frame = take.sample(1.15);
        expect(take.sample(1.32)).not.toEqual(frame);
        const duration = take.instance.duration;
        for (const time of [duration, 0, duration - 1 / 60, 1 / 60]) {
          take.sample(time);
          expect(take.scene.children.every(node => !node.visible)).toBe(true);
        }
        take.sample(3.92);
        expect(take.sample(1.15)).toEqual(frame);
        expect(take.cue).not.toHaveBeenCalled();
        expect(take.texture).toHaveBeenCalledOnce();
        take.instance.dispose?.();
        take.source.dispose();
      }
    }
  });

  it('T-TPL-D020-6 最大时长与可重放的 50 组参数，三种帧率下施救和生命变化均在停留内结束', () => {
    const limits = Object.fromEntries(defs.filter(d => d.type === 'duration').map(d => [d.key, d.max]));
    const shortest = { hold: 0.4, reviveAt: 10, reviveTime: 15 };
    expect(rescuePlan(60, limits).duration).toBe(30);
    for (const values of [shortest, limits, ...randomParamSets(defs, 50, 20261113)]) {
      for (const fps of [24, 30, 60]) {
        const plan = rescuePlan(fps, values);
        expect(plan.duration).toBeLessThanOrEqual(30);
        expect(plan.rescue.start).toBeGreaterThanOrEqual(plan.hold.start);
        expect(plan.rescue.end).toBeLessThan(plan.out.start);
        expect(plan.change.end).toBeLessThan(plan.out.start);
        expect(rescueAt(plan, 1 / fps).visible).toBe(false);
        expect(rescueAt(plan, plan.duration - 1 / fps).visible).toBe(false);
      }
    }
  });
});
