// D021。用公开接口的记录桩检查资源选择、合成参数、位置和声音，普通 Vitest 可重放。
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { pathToFileURL } from 'node:url';
import { describe, expect, it, vi } from 'vitest';
import {
  applyPreset, defaultParams, sanitizeParams, TemplateManifestSchema,
  type CompositionEffects, type ParamValues, type PlayerSkin, type SetupContext,
} from '../../packages/template-sdk/src/index';
import template from '../../packages/templates/dungeons-coop-players/src/index';
import { healthAt, partyAt, partyLayout, partyPlan } from '../../packages/templates/dungeons-coop-players/src/layout';
import { joinMessage, parsePlayers, skinOf, TEAM_COLORS } from '../../packages/templates/dungeons-coop-players/src/roster';
import { randomParamSets } from '../engine/random-params';

const manifest = TemplateManifestSchema.parse(JSON.parse(readFileSync(
  new URL('../../packages/templates/dungeons-coop-players/manifest.json', import.meta.url), 'utf8',
)));
const defs = manifest.params!;
const defaults = defaultParams(defs, { locale: 'zh-CN' });
const resolve = createRequire(new URL('../../packages/engine/package.json', import.meta.url)).resolve;
const THREE = await import(new URL('./three.module.js', pathToFileURL(resolve('three'))).href) as SetupContext['THREE'];
const stages = [{ width: 1920, height: 1080 }, { width: 1080, height: 1920 }, { width: 1080, height: 1080 }];

function composition(size: { width: number; height: number }) {
  const scene = new THREE.Scene();
  const object = new THREE.Object3D();
  const setEffects = (effects: CompositionEffects) => {
    object.userData.saturation = effects.saturation;
    object.userData.brightness = effects.brightness;
  };
  return { scene, object, size, setEffects, setMatte: vi.fn(), dispose: vi.fn(() => object.removeFromParent()) };
}

async function mount(changes: ParamValues, assets: 'normal' | 'missing' | 'legacy' = 'normal', stage = stages[0]!) {
  const params = { ...defaults, ...changes };
  const scene = new THREE.Scene();
  const cue = vi.fn<SetupContext['audio']['cue']>();
  const image = new THREE.DataTexture(new Uint8Array(8 * 4 * 4), 8, 4);
  const texture = vi.fn(async (id: string) => id === 'file:portrait' ? image : null);
  const entity = vi.fn(async (id: string, opts: { optional: boolean; skin: PlayerSkin }) => {
    expect(id).toBe('minecraft:player_head');
    expect(opts.optional).toBe(true);
    if (assets === 'missing' || (assets === 'legacy' && opts.skin !== 'minecraft:entity/steve')) return null;
    return { object: new THREE.Group() };
  });
  const layers: ReturnType<typeof composition>[] = [];
  const create = (size: { width: number; height: number }) => {
    const layer = composition(size);
    layers.push(layer);
    return layer;
  };
  const label = ({ text, size }: { text: string; size: number }) => {
    const object = new THREE.Object3D();
    object.name = text;
    return {
      object, width: Array.from(text).length * size * 8, height: size * 9,
      setOpacity(alpha: number) { object.userData.alpha = alpha; },
    };
  };
  const ctx = {
    THREE, params, scene, stage: { ...stage, fps: 60, pixelScale: 1, aspect: stage.width / stage.height },
    resources: { entity, texture }, text: { create: label }, compositions: { create }, audio: { cue },
  } as unknown as SetupContext;
  const instance = await template.setup(ctx);
  const sample = (t: number) => {
    instance.update(t);
    scene.updateMatrixWorld(true);
    const result: unknown[] = [];
    scene.traverse(node => {
      result.push(node.visible, node.matrixWorld.toArray(), node.userData.saturation, node.userData.alpha);
      if (node instanceof THREE.Mesh && node.material instanceof THREE.ShaderMaterial) {
        result.push(JSON.stringify(node.material.uniforms));
      }
    });
    return result;
  };
  const dispose = () => {
    instance.dispose?.();
    image.dispose();
    expect(scene.children).toHaveLength(0);
    for (const layer of layers) expect(layer.dispose).toHaveBeenCalledOnce();
  };
  return { scene, params, instance, entity, texture, layers, cue, sample, dispose };
}

describe('T-TPL-D021 合作玩家', () => {
  it('T-TPL-D021-1 两代、强制 Unicode 和双语清单的每个预设均可装载', async () => {
    expect(manifest.id).toBe('allay.builtin.dungeons-coop-players');
    expect(manifest.category).toBe('overlay');
    expect(manifest.tags?.[0]).toBe('dungeons');
    expect(JSON.stringify(manifest.name)).not.toMatch(/地下城|Dungeons/);
    expect(manifest.presets?.some(p => p.key === 'force-unicode')).toBe(true);
    expect(manifest.presets?.some(p => p.params.generation === '2')).toBe(true);
    expect(manifest.timeline?.segments.map(s => s.param)).toEqual(['inDuration', 'hold', 'outDuration']);
    for (const locale of ['zh-CN', 'en'] as const) {
      const initial = defaultParams(defs, { locale });
      expect(parsePlayers(initial.players)).toHaveLength(4);
      for (const values of [initial, ...manifest.presets!.map(p => applyPreset(defs, p, { locale }))]) {
        expect(sanitizeParams(defs, values)).toEqual(values);
        const take = await mount(values);
        take.sample(take.instance.duration / 2);
        expect(take.scene.children.some(node => node.visible)).toBe(true);
        expect(take.instance.duration).toBe(partyPlan(60, values, 4).duration);
        expect(take.instance.cutTime).toBeNull();
        take.dispose();
      }
    }
  });

  it('T-TPL-D021-2 名单接受中英分隔、换槽和可选百分比，丢弃空行并限制四人和皮肤来源', () => {
    const members = parsePlayers('甲，#ffaabb，4，62%\r\n\n乙|bad|file:wrong|-30\n丙\t#222222\tavatar1\t105\n丁\n多余');
    expect(members).toEqual([
      { name: '甲', color: '#ffaabb', slot: 4, health: 0.62 },
      { name: '乙', color: TEAM_COLORS[1], slot: 2, health: 0 },
      { name: '丙', color: '#222222', slot: 1, health: 1 },
      { name: '丁', color: TEAM_COLORS[3], slot: 4, health: 1 },
    ]);
    expect(parsePlayers('  \n  ')).toEqual([]);
    expect(parsePlayers('星'.repeat(90))[0]!.name).toHaveLength(48);
    expect(joinMessage('{name} 加入了队伍', '$&')).toBe('$& 加入了队伍');
    expect(skinOf({ source: 'user', model: 'wide', id: 'bad' })).toBeNull();
    expect(skinOf({ source: 'default', model: 'wide' })).toBeNull();
  });

  it('T-TPL-D021-3 插入中间一行先让位，三画幅两代各角和侧边都容纳血条、头像与提示', () => {
    for (const stage of stages) {
      for (const generation of ['1', '2']) {
        for (const anchor of ['topLeft', 'left', 'topRight', 'right', 'bottomLeft', 'bottomRight']) {
          const params = { ...defaults, generation, anchor, joinIndex: 2, scale: 2.5, margin: 128, gap: 20 };
          const plan = partyPlan(60, params, 4);
          const layout = partyLayout(stage, params, 4, plan.join);
          const { block, width, height, x, y, toastY } = layout;
          expect(block.x(0)).toBeGreaterThanOrEqual(-stage.width / 2);
          expect(block.x(block.width)).toBeLessThanOrEqual(stage.width / 2);
          expect(block.y(0)).toBeLessThanOrEqual(stage.height / 2);
          expect(block.y(block.height)).toBeGreaterThanOrEqual(-stage.height / 2);
          expect(x(1) > stage.width / 2 || x(1) + width * block.k < -stage.width / 2).toBe(true);
          for (const fraction of [0, 0.3, 0.7, 1]) {
            const t = plan.open.start + (plan.open.end - plan.open.start) * fraction;
            const phase = partyAt(plan, t);
            expect(y(0, phase.gap) - y(2, phase.gap)).toBeGreaterThanOrEqual(height * block.k);
          }
          expect(partyAt(plan, plan.arrive.start).gap).toBe(1);
          const positions = [0, 1, 2, 3].map(i => ({ y: y(i, 1), height }));
          positions.push({ y: toastY, height: 54 });
          positions.sort((a, b) => b.y - a.y);
          for (const [i, row] of positions.slice(0, -1).entries()) {
            expect(row.y - row.height * block.k).toBeGreaterThan(positions[i + 1]!.y);
          }
        }
      }
    }
  });

  it('T-TPL-D021-4 同一玩家先加入再掉血，延迟条和头像去色在归零后结束，乱序声音和姿态可重放', async () => {
    for (const stage of stages) {
      const take = await mount({ joinIndex: 2, joinAt: 1.3, downIndex: 2, downAt: 0, healthTo: 0 }, 'normal', stage);
      const plan = partyPlan(60, take.params, 4);
      expect(plan.change.start).toBe(plan.arrive.end);
      expect(take.cue.mock.calls.map(([sound, time]) => [sound, time])).toEqual([
        [defaults.joinSound, plan.arrive.start], [defaults.downSound, plan.change.start],
      ]);
      expect(healthAt(plan, 1, 1, plan.change.end)).toMatchObject({ health: 0, trail: 1, gray: 0 });
      expect(healthAt(plan, 1, 1, plan.rest.end)).toMatchObject({ health: 0, trail: 0, gray: 1 });
      expect(healthAt(plan, 0, 0.84, plan.rest.end).health).toBe(0.84);
      const mid = take.sample(plan.change.start + 0.13);
      expect(take.scene.children.filter(node => node.visible)).toHaveLength(5);
      take.sample(plan.rest.end);
      expect(take.layers.filter(layer => layer.object.userData.saturation === -1)).toHaveLength(1);
      for (const t of [0, 1 / 60, plan.duration, plan.duration - 1 / 60]) {
        take.sample(t);
        expect(take.scene.children.every(node => !node.visible)).toBe(true);
      }
      take.sample(plan.open.start);
      expect(take.scene.children.filter(node => node.visible)).toHaveLength(3);
      expect(take.sample(plan.change.start + 0.13)).toEqual(mid);
      expect(take.cue).toHaveBeenCalledTimes(2);
      take.dispose();
    }
  });

  it('T-TPL-D021-5 图片优先并保留宽高比，重复槽独立实例，共用圆角遮罩，用户皮肤按哈希装载', async () => {
    const skin = { source: 'user', id: 'a'.repeat(64), model: 'slim' };
    const take = await mount({
      players: '甲,,2\n乙,,1\n丙,,2\n丁,,3', avatar1: 'file:portrait', skin2: skin, round: 1, joinIndex: 0,
    });
    expect(take.texture).toHaveBeenCalledWith('file:portrait', { optional: true, filter: 'linear' });
    expect(take.entity).toHaveBeenCalledTimes(2);
    expect(take.entity).toHaveBeenCalledWith('minecraft:player_head', { skin, optional: true });
    expect(take.layers).toHaveLength(5);
    const [matte, first, image, third] = take.layers;
    expect(first!.setMatte).toHaveBeenCalledWith(matte);
    expect(third!.setMatte).toHaveBeenCalledWith(matte);
    expect(first!.scene.children[0]).not.toBe(third!.scene.children[0]);
    expect(first!.scene.children[0]!.scale.x).toBe(2 * first!.size.width);
    const plane = image!.scene.children[0]!;
    if (!(plane instanceof THREE.Mesh) || !(plane.material instanceof THREE.ShaderMaterial)) throw new Error('头像缺少裁切遮罩');
    expect(plane.material.uniforms.uAspect!.value).toBe(2);
    expect(plane.material.uniforms.uRound!.value).toBe(1);
    take.dispose();
  });

  it('T-TPL-D021-6 缺图及旧版皮肤回退，空名单和越界事件静音，恢复生命不会触发受伤声', async () => {
    const legacy = await mount({ players: '甲', avatar1: 'file:missing', round: 0 }, 'legacy');
    expect(legacy.entity.mock.calls.map(([, o]) => o.skin)).toEqual([null, 'minecraft:entity/steve']);
    expect(legacy.layers).toHaveLength(1);
    legacy.dispose();
    const miss = await mount({ players: '甲\n乙', joinIndex: 3, downIndex: 4 }, 'missing');
    const state = miss.sample(1.5);
    expect(miss.layers).toHaveLength(0);
    expect(miss.scene.children).toHaveLength(2);
    miss.sample(0);
    expect(miss.sample(1.5)).toEqual(state);
    expect(miss.cue).not.toHaveBeenCalled();
    miss.dispose();
    const silentCases: ParamValues[] = [
      { players: '' }, { joinSound: null, downSound: null }, { joinVolume: 0, downVolume: 0 },
      { joinIndex: 0, downIndex: 1, healthFrom: 0, healthTo: 1 },
    ];
    for (const params of silentCases) {
      const silent = await mount(params);
      silent.sample(1.8);
      expect(silent.cue).not.toHaveBeenCalled();
      if (params.players === '') expect(silent.scene.children).toHaveLength(0);
      silent.dispose();
    }
  });

  it('T-TPL-D021-7 最大总长 30 秒，固定 50 组参数与短停留极值在 24、30、60 帧下留足前后余量', () => {
    const limits = Object.fromEntries(defs.filter(d => d.type === 'duration').map(d => [d.key, d.max]));
    expect(partyPlan(60, limits, 4).duration).toBe(30);
    const shortest = { hold: 0.6, joinIndex: 4, joinAt: 16, downIndex: 4, downAt: 0 };
    for (const values of [shortest, limits, ...randomParamSets(defs, 50, 20261113)]) {
      for (const fps of [24, 30, 60]) {
        const plan = partyPlan(fps, values, 4);
        expect(plan.duration).toBeLessThanOrEqual(30);
        expect(plan.rest.end).toBeLessThanOrEqual(plan.out.start + 1e-9);
        expect(plan.retract.end).toBeLessThanOrEqual(plan.out.start + 1e-9);
        if (plan.join === plan.down && plan.join >= 0) expect(plan.change.start).toBeGreaterThanOrEqual(plan.arrive.end);
        expect(partyAt(plan, 1 / fps).visible).toBe(false);
        expect(partyAt(plan, plan.duration - 1 / fps).visible).toBe(false);
      }
    }
  });
});
