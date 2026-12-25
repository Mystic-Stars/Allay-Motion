import { describe, expect, it } from 'vitest';
import { animationTemplateCode, draftTemplateCode } from '../../apps/desktop/src/shared/animation/compile';
import { bindTo, exposeAsParam, unbind } from '../../apps/desktop/src/shared/animation/params';
import { resolveDoc } from '../../apps/desktop/src/shared/animation/resolve';
import { FACE_PROPS, ROLE_PROPS, ROLES } from '../../apps/desktop/src/shared/animation/roles';
import { AnimationDocSchema, DOC_PARAM, newAnimationDoc, serializeAnimation, compositionPeak, MAX_LIVE_COMPOSITIONS } from '../../apps/desktop/src/shared/animation/schema';
import { layerExtent } from '../../apps/desktop/src/shared/animation/stage-geometry';
import { createEntityHandle } from '../../packages/engine/src/entity';
import { createPlayerHandle } from '../../packages/engine/src/player-model';
import type { EntityOptions, PlayerOptions, PlayerSkin } from '../../packages/template-sdk/src/index';
import { runAnimation, THREE } from './helpers/anim-runtime';

const player = { id: 'actor', name: 'Actor', type: 'player' };
const mob = { id: 'mob', name: 'Mob', type: 'entity', entity: 'minecraft:pig' };
const doc = (...layers: unknown[]) => AnimationDocSchema.parse({ ...newAnimationDoc('Test'), layers });
const resources = { texture: async () => new THREE.DataTexture(new Uint8Array(64 * 64 * 4).fill(255), 64, 64) };
const fail = (message: string) => { throw new Error(message); };
const roles = {
  player: async (skin: PlayerSkin, opts?: PlayerOptions) => (await createPlayerHandle(resources, skin, opts, fail, async () => new THREE.Group()))!,
  entity: async (id: string, opts?: EntityOptions) => (await createEntityHandle(resources, id, opts, fail))!,
};

describe('T-ANIM-85 角色图层', () => {
  it('四足和人形的成年、幼年和变种六个部件均存在，生成的模板按步幅和局部时钟更新真实模型', async () => {
    for (const entity of ['minecraft:pig', 'minecraft:cow', 'minecraft:sheep', 'minecraft:fox', 'minecraft:zombie', 'minecraft:skeleton'] as const) for (const baby of [false, true]) for (const variant of ROLES[entity].variants[0]!) {
      const rig = ROLES[entity];
      const d = doc({ ...mob, entity, variant, baby, action: 'walk', props: { headY: 10, stride: 0.5 } });
      const run = await runAnimation(d, {}, undefined, roles);
      const part = (name: string) => run.scene.getObjectByName(name)!;
      run.instance.update(0);
      for (const name of Object.values(rig.parts)) expect(part(name), `${entity}/${name}`).toBeDefined();
      expect(part('head').rotation.y).toBeCloseTo(Math.PI / 18);
      const leg = () => part(rig.parts.rightLeg!).rotation.x;
      const first = leg();
      expect(Math.abs(first)).toBeCloseTo(1.4 * 0.55 * 0.5);
      run.instance.update(0.5);
      expect(leg()).toBeCloseTo(-first);
      run.instance.update(0);
      expect(leg()).toBe(first);
      run.instance.dispose?.();
    }
  });

  it('倒放合成的步态叠加手臂关键帧、手持物和装备，同一帧乱序恢复', async () => {
    const d = doc({ id: 'g', name: 'G', type: 'group', composite: true, remap: { keys: [{ t: 0, v: 1 }, { t: 1, v: 0 }] } }, {
      ...player, parent: 'g', action: 'walk', armor: { chest: 'elytra' }, items: { mainHand: 'minecraft:apple' },
      props: { rightArmX: { keys: [{ t: 0, v: 0 }, { t: 1, v: 60 }] }, opacity: 0.4 }, blend: 'screen',
    });
    for (const code of [draftTemplateCode(), animationTemplateCode(d)]) {
      const run = await runAnimation(d, { [DOC_PARAM]: serializeAnimation(d) }, code, roles);
      const at = (t: number) => {
        run.instance.update(t);
        run.scene.updateMatrixWorld(true);
        return run.scene.getObjectByName('rightArm')!.rotation.x;
      };
      const first = at(0.75);
      expect(first).toBeCloseTo(15 * Math.PI / 180 + Math.sin(5 * 0.067) * 0.05 - Math.PI / 10);
      expect(at(0.5)).not.toBeCloseTo(first);
      expect(at(0.75)).toBe(first);
      expect(run.scene.getObjectByName('elytra')).toBeDefined();
      expect(run.scene.children[0]!.children[0]!.children[0]!.userData).toMatchObject({ opacity: 0.4, blend: 'screen' });
    }
  });

  it('未设值的部件旋转和步幅可直接暴露为参数，已有关键帧或链接不能被覆盖', () => {
    for (const layer of [player, mob]) for (const prop of ROLE_PROPS) {
      const target = { kind: 'prop', layer: layer.id, prop } as const;
      if (layer === mob && FACE_PROPS.some((p) => p === prop)) {
        // 表情只有玩家有
        const d = AnimationDocSchema.parse({ ...doc(layer), params: [{ key: 'n', label: 'N', type: 'number', default: 0, min: 0, max: 1 }] });
        expect(exposeAsParam(d, target, 'Value', 'value')).toBeNull();
        expect(bindTo(d, target, 'n')).toBeNull();
        continue;
      }
      const exposed = exposeAsParam(doc(layer), target, 'Value', 'value')!;
      const parsed = AnimationDocSchema.parse(exposed.doc);
      const expected = prop === 'stride' || prop === 'gaze' || prop.startsWith('overlay') || prop.endsWith('Scale') || prop.endsWith('Ik') ? 1 : 0;
      expect(parsed.params[0]).toMatchObject({ type: 'number', default: expected });
      expect(resolveDoc(parsed).layers[0]!.props[prop]).toBe(expected);
      expect(resolveDoc(parsed, { value: 0.5 }).layers[0]!.props[prop]).toBe(0.5);
    }
    const target = { kind: 'prop', layer: 'actor', prop: 'headX' } as const;
    const expose = (layer: object) => exposeAsParam(doc(layer, mob), target, 'Tilt', 'tilt');
    expect(expose({ ...player, props: { headX: { keys: [{ t: 0, v: 5 }] } } })).toBeNull();
    expect(expose({ ...player, links: { headX: { source: 'mob', prop: 'headX', factor: 1, offset: 0 } } })).toBeNull();
    expect(expose({ ...player, type: 'rect' })).toBeNull();
  });

  it('合法皮肤参数和错误回退在编辑器、草稿、正式模板一致，解除绑定恢复默认值', async () => {
    const target = { kind: 'field', layer: 'actor', field: 'skin' } as const;
    const d = AnimationDocSchema.parse(exposeAsParam(doc(player), target, 'Skin', 'skin')!.doc);
    const skin = { source: 'user', model: 'slim', id: 'a'.repeat(64) };
    for (const value of [skin, { ...skin, id: '../x' }, { ...skin, model: 'other' }, { ...skin, extra: 0 }, 'file:x']) {
      const expected = value === skin ? skin : { source: 'default', model: 'wide' };
      expect(resolveDoc(d, { skin: value }).layers[0]).toMatchObject({ skin: expected });
      for (const code of [draftTemplateCode(), animationTemplateCode(d)]) {
        let used: PlayerSkin = null;
        await runAnimation(d, { [DOC_PARAM]: serializeAnimation(d), skin: value }, code, { player: async (v: PlayerSkin) => { used = v; return roles.player(v); } });
        expect(used).toEqual(expected);
      }
    }
    expect(unbind(d, target)?.layers[0]).toMatchObject({ skin: { source: 'default', model: 'wide' } });
  });

  it('拒绝未知模型、错误槽位、普通图层的骨骼轨、跨类型错误链接和超预算合成', () => {
    for (const layer of [
      { ...mob, entity: 'minecraft:unknown' }, { ...mob, variant: 'constructor' }, { ...mob, items: { mainHand: 'minecraft:apple' } },
      { ...mob, baby: true, controls: { saddle: true } }, { ...player, armor: { feet: 'elytra' } }, { ...player, armor: { chest: 'turtle_scute' } },
      { ...player, skin: { $param: 'missing' } }, { ...player, speed: -1 }, { ...player, repeat: { mode: 'grid' } }, { ...mob, repeat: { mode: 'linear' } },
      { ...player, type: 'rect', props: { headZ: 5 } }, { ...player, type: 'rect', links: { x: { source: 'actor', prop: 'headZ' } } },
    ]) expect(() => doc(layer)).toThrow();
    const layers = Array.from({ length: MAX_LIVE_COMPOSITIONS + 1 }, (_, i) => ({ ...player, id: `p${i}` }));
    expect(() => doc(...layers)).toThrow();
    expect(doc(...layers.slice(1)).layers).toHaveLength(MAX_LIVE_COMPOSITIONS);
  });

  it('幼狐睡姿选择雪狐睡眠贴图，叼物跟随链接的头部旋转，乱序恢复与新实例一致', async () => {
    const textures: string[] = [];
    const d = doc({ ...mob, entity: 'minecraft:fox', baby: true, variant: 'snow', controls: { pose: 2 }, action: 'still',
      items: { mainHand: 'minecraft:apple' }, links: { headZ: { source: 'actor', prop: 'leftArmX', factor: -1 } } },
    { ...player, props: { leftArmX: { keys: [{ t: 0, v: 0 }, { t: 1, v: 45 }] } } });
    const create = () => runAnimation(d, {}, undefined, { ...roles,
      entity: async (id: string, opts?: EntityOptions) => (await createEntityHandle({ texture: async (name) => {
        textures.push(name);
        return resources.texture();
      } }, id, opts, fail, undefined, async () => new THREE.Group()))!,
    });
    const run = await create();
    expect(textures).toEqual(['minecraft:entity/fox/fox_snow_sleep_baby']);
    const at = (instance: typeof run, t: number) => {
      instance.instance.update(t);
      instance.scene.updateMatrixWorld(true);
      const carry = instance.scene.getObjectByName('carry')!;
      expect(carry.parent!.name).toBe('nose');
      return carry.matrixWorld.toArray();
    };
    const first = at(run, 0.2);
    expect(at(run, 0.8)).not.toEqual(first);
    expect(at(run, 0.2)).toEqual(first);
    expect(at(await create(), 0.2)).toEqual(first);
  });

  it('成年狐转头时叼物跟随，骷髅端弓读取头部轨道，头部本身只转一次', async () => {
    const handles = { ...roles, entity: async (id: string, opts?: EntityOptions) =>
      (await createEntityHandle(resources, id, opts, fail, undefined, async () => new THREE.Group()))! };
    const props = { headY: { keys: [{ t: 0, v: 0 }, { t: 1, v: 30 }] } };
    for (const pose of [0, 1, 2, 3]) {
      const run = await runAnimation(doc({ ...mob, entity: 'minecraft:fox', controls: { pose }, items: { mainHand: 'minecraft:apple' }, action: 'still', props }), {}, undefined, handles);
      const at = (t: number) => {
        run.instance.update(t);
        return run.scene.getObjectByName('carry')!.getWorldPosition(new THREE.Vector3());
      };
      const first = at(0);
      const head = run.scene.getObjectByName('head')!;
      const start = head.rotation.y;
      expect(at(1).distanceTo(first)).toBeGreaterThan(1);
      expect(head.rotation.y - start).toBeCloseTo(Math.PI / 6);
      expect(at(0)).toEqual(first);
    }
    const run = await runAnimation(doc({ ...mob, entity: 'minecraft:skeleton', controls: { aggressive: true }, items: { mainHand: 'minecraft:bow' }, action: 'still', props }), {}, undefined, handles);
    run.instance.update(1);
    expect(run.scene.getObjectByName('head')!.rotation.y).toBeCloseTo(Math.PI / 6);
    expect(run.scene.getObjectByName('right_arm')!.rotation.y).toBeCloseTo(Math.PI / 6 - 0.1);
  });

  it('角色兼作遮罩只计一份，新增整组合成仍受同一预算约束', () => {
    const actors = Array.from({ length: 8 }, (_, i) => ({ ...player, id: `p${i}` }));
    const masked = { ...actors[0], matte: { source: 'p1', mode: 'alpha' } };
    expect(doc(masked, ...actors.slice(1)).layers).toHaveLength(8);
    expect(() => doc(masked, ...actors.slice(1), { id: 'group', type: 'group', name: 'Group', composite: true })).not.toThrow();
    // 角色一份、遮罩源不另算：八份，加上整组合成是九份
    expect(compositionPeak(doc(masked, ...actors.slice(1)).layers)).toBe(8);
    expect(compositionPeak(doc(masked, ...actors.slice(1), { id: 'group', type: 'group', name: 'Group', composite: true }).layers)).toBe(9);
  });

  it('外框跟随格大小、侧转和幼年模型，镜头跟踪原点在身体中心', async () => {
    const d = doc({ ...player, size: 160 }, mob, { ...mob, id: 'b', baby: true });
    const [p, a, b] = resolveDoc(d).layers;
    expect(layerExtent(p!, 0, 0).hh).toBe(160);
    expect(layerExtent(a!, 0, 90).hw).toBeCloseTo(160);
    expect(layerExtent(b!, 0, 0).hh).toBeLessThan(layerExtent(a!, 0, 0).hh);
    const run = await runAnimation(d, {}, undefined, roles);
    run.instance.update(0);
    expect(run.scene.children[0]!.children[0]!.children[0]!.children[0]!.children[0]!.position.y).toBe(-1);
  });
});
