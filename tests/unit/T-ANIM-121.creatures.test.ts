import { describe, expect, it } from 'vitest';
import { creatureNames } from '../../apps/desktop/src/renderer/features/animation/creatureLabels';
import { resources as text } from '../../apps/desktop/src/renderer/i18n';
import { CREATURE_RIGS, CREATURES, isObject, FLAGS, joinVariant, PICKS, splitVariant, type Creature, type Drive } from '../../apps/desktop/src/shared/animation/creatures';
import { animationTemplateCode, draftTemplateCode } from '../../apps/desktop/src/shared/animation/compile';
import { limbAt } from '../../apps/desktop/src/shared/animation/limbs';
import { resolveDoc } from '../../apps/desktop/src/shared/animation/resolve';
import { actionsOf, jointsOf, retargetCreature, roleSize, type CreatureFields } from '../../apps/desktop/src/shared/animation/roles';
import { AnimationDocSchema, DOC_PARAM, newAnimationDoc, serializeAnimation } from '../../apps/desktop/src/shared/animation/schema';
import { createEntityHandle, ENTITY_IDS } from '../../packages/engine/src/entity';
import { ALL_ENTITY_MODELS } from '../../packages/engine/src/entity-models';
import type { EntityOptions } from '../../packages/template-sdk/src/index';
import { corners, layerFrames, stretchOf } from '../../apps/desktop/src/shared/animation/stage-geometry';
import { runAnimation, THREE } from './helpers/anim-runtime';

type Three<K extends 'Object3D' | 'ShaderMaterial' | 'Vector3' | 'Texture' | 'Material'> = InstanceType<(typeof THREE)[K]>;

/** 引擎有模型、但不是生物的 */
const NOT_CREATURES = [
  'banner', 'bed', 'bell', 'chest', 'conduit', 'copper_golem_statue', 'creeper_head', 'decorated_pot', 'double_chest', 'dragon_head', 'piglin_head', 'player_head',
  'shield', 'shulker_box', 'skeleton_skull', 'wall_banner', 'wither_skeleton_skull', 'zombie_head',
].map((id) => `minecraft:${id}`);
/** 大小是最早估的，改了会挪动旧工程的画面 */
const ESTIMATED: readonly Creature[] = ['minecraft:pig', 'minecraft:cow', 'minecraft:sheep', 'minecraft:fox', 'minecraft:zombie', 'minecraft:skeleton'];

const texture = async (name: string) => Object.assign(new THREE.DataTexture(new Uint8Array(64 * 64 * 4).fill(255), 64, 64), { name });
const fail = (message: string) => { throw new Error(message); };
const item = async () => new THREE.Mesh(new THREE.BoxGeometry(), new THREE.MeshBasicMaterial());
// 展示框的方块模型只有靠墙的一薄片
const block = async (state: string) => {
  const mesh = await item();
  if (state.includes('item_frame')) mesh.geometry.scale(0.75, 0.75, 1 / 16).translate(0, 0, 0.46875);
  return mesh;
};
const entity = async (id: string, opts?: EntityOptions) => (await createEntityHandle({ texture } as never, id, opts, fail, isObject(id as never) ? block as never : undefined, item as never))!;
const layer = (id: Creature, fields: object = {}) => ({ id: 'mob', name: 'Mob', type: 'entity', entity: id, props: {}, ...fields });
const doc = (l: object) => AnimationDocSchema.parse({ ...newAnimationDoc('Test'), layers: [l] });
const valid = (l: object) => AnimationDocSchema.safeParse({ ...newAnimationDoc('Test'), layers: [l] }).success;

/** 看得见的每一块：在哪、用哪张贴图、什么颜色 */
function snapshot(root: Three<'Object3D'>): string {
  root.updateMatrixWorld(true);
  const out: string[] = [];
  const visit = (o: Three<'Object3D'>) => {
    if (!o.visible) return;
    if (o instanceof THREE.Mesh) {
      const m = o.material as Three<'ShaderMaterial'>;
      const tint = m.uniforms?.tint?.value as Three<'Vector3'> | undefined;
      if (m.visible) out.push(`${(m.uniforms?.map?.value as Three<'Texture'> | undefined)?.name ?? ''} ${tint?.toArray().map((v) => v.toFixed(3)).join(' ') ?? ''} ${o.matrixWorld.elements.map((v) => v.toFixed(4)).join(' ')}`);
    }
    o.children.forEach(visit);
  };
  visit(root);
  return out.join('\n');
}
// 和编辑器一样，调动作只替换文档参数。每次都把文档嵌进源码会让模块缓存保留几千份解释器。
const previewCode = draftTemplateCode();
async function play(id: Creature, fields: object = {}) {
  const d = doc(layer(id, fields));
  const run = await runAnimation(d, { [DOC_PARAM]: serializeAnimation(d) }, previewCode, { entity });
  return (t: number) => {
    run.instance.update(t);
    return snapshot(run.scene);
  };
}
/** 走起来才看得出来的姿势 */
const WHEN_MOVING = ['swim', 'search', 'layEgg'];
const TIMES = [0.05, 0.35, 0.8, 1.7, 2.9];
const ages = (id: Creature) => (CREATURE_RIGS[id].baby ? [false, true] : [false]);

describe('T-ANIM-121 生物图层', () => {
  it('引擎有模型的生物都在，变种和引擎的一样', () => {
    expect([...CREATURES].sort()).toEqual(ENTITY_IDS.filter((id) => !NOT_CREATURES.includes(id)).sort());
    for (const id of CREATURES) {
      const { variants, poses } = CREATURE_RIGS[id];
      const all = new Set(variants.reduce<string[][]>((heads, axis) => heads.flatMap((h) => axis.map((v) => [...h, v])), [[]]).map(joinVariant));
      const engine = Object.keys(ALL_ENTITY_MODELS[id]!.variants);
      // 姿势自己换的贴图不单独列出来
      const hidden = (v: string) => poses?.some((p) => p.suffix && v.endsWith(p.suffix));
      expect([...all].sort(), id).toEqual(engine.filter((v) => !hidden(v)).sort());
      for (const v of all) expect(joinVariant(splitVariant(id, v)!), `${id} ${v}`).toBe(v);
    }
  });

  it('大小和静止时的模型一致，原点在身体中心', async () => {
    for (const id of CREATURES) for (const baby of ages(id)) for (const variant of [undefined, ...Object.keys(CREATURE_RIGS[id].sized ?? {})]) {
      if (ESTIMATED.includes(id)) continue;
      const handle = await entity(id, { baby, ...(variant && { variant }) });
      handle.setPose({});
      const box = new THREE.Box3();
      const v = new THREE.Vector3();
      const visit = (o: Three<'Object3D'>) => {
        if (!o.visible) return;
        if (o instanceof THREE.Mesh && (o.material as Three<'Material'>).visible) for (let i = 0, p = o.geometry.getAttribute('position'); i < p.count; i++) box.expandByPoint(v.fromBufferAttribute(p, i).applyMatrix4(o.matrixWorld));
        o.children.forEach(visit);
      };
      handle.object.updateMatrixWorld(true);
      visit(handle.object as unknown as Three<'Object3D'>);
      const [w, h, d, base = 0] = roleSize({ type: 'entity', entity: id, baby, ...(variant && { variant }) });
      const name = `${id} ${baby ? 'baby' : ''} ${variant ?? ''}`;
      expect(Math.abs(w - 2 * Math.max(-box.min.x, box.max.x)), `${name} 宽`).toBeLessThan(0.02);
      expect(Math.abs(h - (box.max.y - box.min.y)), `${name} 高`).toBeLessThan(0.02);
      expect(Math.abs(d - 2 * Math.max(-box.min.z, box.max.z)), `${name} 深`).toBeLessThan(0.02);
      expect(Math.abs(base - box.min.y), `${name} 底`).toBeLessThan(0.05);
    }
  });

  it('用到的控制量引擎都认；每个部件、姿势、开关、选项都真的改变画面', async () => {
    const problems: string[] = [];
    for (const id of CREATURES) for (const baby of ages(id)) {
      const rig = CREATURE_RIGS[id];
      const name = `${id}${baby ? ' 幼年' : ''}`;
      const { controls } = await entity(id, { baby });
      const used = [...[rig.always, rig.waiting, rig.gait?.move, rig.gait?.run, ...(rig.poses ?? []).map((p) => p.set)].flatMap((d: Readonly<Record<string, Drive>> | undefined) => Object.keys(d ?? {})), ...(baby ? [] : [...Object.keys(rig.flags ?? {}), ...Object.keys(rig.picks ?? {})])];
      for (const key of new Set(used)) if (!controls.includes(key)) problems.push(`${name}: 引擎没有控制量 ${key}`);
      const plain = new Map<string, string[]>();
      /** 和只有 context 时比 */
      const same = async (what: string, fields: { controls?: object; [key: string]: unknown }, context: { controls?: object; [key: string]: unknown } = {}) => {
        const key = JSON.stringify(context);
        const before = plain.get(key) ?? TIMES.map(await play(id, { baby, action: 'idle', ...context }));
        plain.set(key, before);
        const at = await play(id, { baby, action: 'idle', ...context, ...fields, ...(context.controls && { controls: { ...context.controls, ...fields.controls } }) });
        const changed = !TIMES.every((t, i) => at(t) === before[i]);
        if (!changed) problems.push(`${name}: ${what} 没有变化`);
      };
      for (const joint of jointsOf({ type: 'entity', entity: id, baby })) await same(joint, { props: { [`${joint}Z`]: 20 } }, rig.poses?.[0]?.key === 'armsCrossed' ? { controls: { pose: 1 } } : {});
      for (let i = 1; i < (rig.poses?.length ?? 0); i++) await same(`姿势 ${rig.poses![i]!.key}`, { controls: { pose: i } }, WHEN_MOVING.includes(rig.poses![i]!.key) && rig.gait && !rig.poses![i]!.mode ? { action: 'walk' } : {});
      if (rig.gait) for (const action of ['walk', 'run']) await same(action, { action });
      if (baby) continue;
      for (const flag of FLAGS) if (rig.flags?.[flag] !== undefined) await same(`开关 ${flag}`, { controls: { [flag]: !rig.flags[flag] } }, flag !== 'ridden' ? {} : id === 'minecraft:happy_ghast' ? { variant: 'red' } : { controls: { saddle: true } });
      for (const key of PICKS) for (let i = 0; i < (rig.picks?.[key]?.[0].length ?? 0); i++) if (i !== rig.picks![key]![1]) await same(`${key} ${i}`, { controls: { [key]: i } }, key === 'turn' ? { items: { mainHand: 'minecraft:stone' } } : {});
    }
    expect(problems).toEqual([]);
  }, 60_000);

  it('画面只看时刻：每种姿势乱序取帧结果一样；静止的姿势不动；正式模板和预览一致', async () => {
    for (const id of CREATURES) for (const [i, pose] of (CREATURE_RIGS[id].poses ?? [{ key: 'stand' as const, mode: undefined }]).entries()) {
      const fields = { action: actionsOf({ type: 'entity', entity: id, ...(i > 0 && { controls: { pose: i } }) }).at(-1), ...(i > 0 && { controls: { pose: i } }) };
      const at = await play(id, fields);
      const first = TIMES.map(at);
      expect([...TIMES].reverse().map(at).reverse(), `${id} ${pose.key}`).toEqual(first);
      if (pose.mode === 'hold') expect(new Set(first).size, `${id} ${pose.key}`).toBe(1);
      const d = doc(layer(id, fields));
      const made = await runAnimation(d, {}, animationTemplateCode(d), { entity });
      for (const [index, t] of TIMES.entries()) {
        made.instance.update(t);
        expect(snapshot(made.scene), `${id} ${pose.key} @${t}`).toBe(first[index]);
      }
    }
    // 每次改动都要重新装载的预览代码不能太大：多出来的只是全部生物的骨架。预览总带着脚本的运行时，所以和带脚本的模板比
    expect(draftTemplateCode().length - animationTemplateCode({ ...doc(layer('minecraft:pig')), script: { code: 'onFrame(() => {});' } }).length).toBeLessThan(30_000);
  });

  it('只走一遍的姿势从图层入点开始', async () => {
    const die = CREATURE_RIGS['minecraft:creaking'].poses!.findIndex((p) => p.key === 'die');
    const early = await play('minecraft:creaking', { controls: { pose: die } });
    const late = await play('minecraft:creaking', { controls: { pose: die }, from: 1 });
    expect(late(1.5)).toBe(early(0.5));
    expect(late(1.5)).not.toBe(early(1.5));
  });

  it('能指定手脚目标的：编辑器算的脚底位置和模型一致，目标放在那里脚不动', async () => {
    const able = CREATURES.filter((id) => CREATURE_RIGS[id].reach);
    expect(able.length).toBeGreaterThan(15);
    expect(valid(layer('minecraft:enderman', { ik: { leftFoot: {} } }))).toBe(false);
    for (const id of able) for (const baby of ages(id)) for (const aimed of [false, true]) {
      const plain = doc(layer(id, { baby, size: 100, action: 'still' }));
      const guess = limbAt(resolveDoc(plain).layers[0]!, 'rightFoot', 0, () => (x) => x);
      const d = aimed ? doc(layer(id, { baby, size: 100, action: 'still', ik: { rightFoot: {} }, props: { rightFootGoalX: guess[0], rightFootGoalY: guess[1], rightFootGoalZ: guess[2] } })) : plain;
      const run = await runAnimation(d, {}, undefined, { entity });
      run.instance.update(0);
      run.scene.updateMatrixWorld(true);
      const sole = new THREE.Vector3(0, 12, 0).applyMatrix4(run.scene.getObjectByName('right_leg')!.matrixWorld);
      expect(sole.distanceTo(new THREE.Vector3(...guess)), `${id} ${baby ? '幼年' : ''} ${aimed ? '有目标' : ''}`).toBeLessThan(6 * CREATURE_RIGS[id].reach!);
    }
  });

  it('T-ANIM-156 每种生物（含幼年）都能分轴缩放和挤压拉伸：模型、编辑器的框、手脚目标都按三个方向算', async () => {
    const shape = { scaleX: 1.5, scaleY: 0.8, scaleZ: 1.2, stretch: 1.3 };
    const k = stretchOf((p) => shape[p]);
    const start = async (d: ReturnType<typeof doc>) => {
      const run = await runAnimation(d, {}, undefined, { entity });
      run.instance.update(0);
      run.scene.updateMatrixWorld(true);
      return run.scene;
    };
    const bounds = async (d: ReturnType<typeof doc>) => {
      const box = new THREE.Box3();
      const v = new THREE.Vector3();
      const visit = (o: Three<'Object3D'>) => {
        if (!o.visible) return;
        if (o instanceof THREE.Mesh && (o.material as Three<'Material'>).visible) for (let i = 0, p = o.geometry.getAttribute('position'); i < p.count; i++) box.expandByPoint(v.fromBufferAttribute(p, i).applyMatrix4(o.matrixWorld));
        o.children.forEach(visit);
      };
      visit(await start(d) as unknown as Three<'Object3D'>);
      return [box.min.toArray(), box.max.toArray()];
    };
    const framed = (d: ReturnType<typeof doc>) => {
      const [a, b, c] = corners(layerFrames(resolveDoc(d), 0, () => (x) => x)[0]!);
      return [Math.hypot(b!.x - a!.x, b!.y - a!.y), Math.hypot(c!.x - b!.x, c!.y - b!.y)];
    };
    for (const id of CREATURES) for (const baby of ages(id)) {
      const name = `${id} ${baby ? '幼年' : ''}`;
      const [plain, wide] = [{}, shape].map((props) => doc(layer(id, { baby, size: 100, action: 'still', props: { rotX: 0, rotY: 0, ...props } }))) as [ReturnType<typeof doc>, ReturnType<typeof doc>];
      const [was, now] = [await bounds(plain), await bounds(wide)];
      now.forEach((corner, i) => corner.forEach((v, axis) => expect(Math.abs(v - was[i]![axis]! * k[axis]!), `${name} ${axis}`).toBeLessThan(0.01)));
      framed(wide).forEach((v, axis) => expect(v, `${name} 框 ${axis}`).toBeCloseTo(framed(plain)[axis]! * k[axis]!, 4));
      if (!CREATURE_RIGS[id].reach) continue;
      const guess = limbAt(resolveDoc(wide).layers[0]!, 'rightFoot', 0, () => (x) => x);
      const aimed = doc(layer(id, { baby, size: 100, action: 'still', ik: { rightFoot: {} }, props: { rotX: 0, rotY: 0, ...shape, rightFootGoalX: guess[0], rightFootGoalY: guess[1], rightFootGoalZ: guess[2] } }));
      for (const d of [wide, aimed]) {
        const sole = new THREE.Vector3(0, 12, 0).applyMatrix4((await start(d)).getObjectByName('right_leg')!.matrixWorld);
        expect(sole.distanceTo(new THREE.Vector3(...guess)), `${name} ${d === aimed ? '有目标' : ''}`).toBeLessThan(6 * CREATURE_RIGS[id].reach! * Math.max(...k));
      }
    }
  });

  it('没有的动作、部件和装备写不进去；换种类后剩下的总能用', () => {
    expect(valid(layer('minecraft:slime', { action: 'walk' }))).toBe(false);
    expect(valid(layer('minecraft:allay', { baby: true }))).toBe(false);
    expect(valid(layer('minecraft:allay', { action: 'run', controls: { pose: 1, holding: true } }))).toBe(true);
    expect(valid(layer('minecraft:allay', { controls: { pose: 2 } }))).toBe(false);
    expect(valid(layer('minecraft:horse', { controls: { armor: 6, saddle: true } }))).toBe(true);
    expect(valid(layer('minecraft:horse', { controls: { armor: 7 } }))).toBe(false);
    expect(valid(layer('minecraft:horse', { baby: true, controls: { armor: 1 } }))).toBe(false);
    expect(valid(layer('minecraft:villager', { armor: { head: { item: 'minecraft:lantern' } } }))).toBe(true);
    expect(valid(layer('minecraft:villager', { armor: { head: 'iron' } }))).toBe(false);
    expect(valid(layer('minecraft:giant', { armor: { head: 'iron' } }))).toBe(true);
    expect(valid(layer('minecraft:villager', { variant: 'desert/farmer/3' }))).toBe(true);
    for (const variant of ['desert/3', 'desert/nitwit/2', 'desert/farmer/6', '/farmer']) expect(valid(layer('minecraft:villager', { variant })), variant).toBe(false);

    for (const from of CREATURES) {
      const rig = CREATURE_RIGS[from];
      const full = {
        baby: false, action: rig.gait ? 'run' : 'idle', variant: joinVariant(rig.variants.map((axis) => axis.at(-1)!)),
        ...((rig.flags || rig.picks || rig.poses) && { controls: {
          ...Object.fromEntries(Object.entries(rig.flags ?? {}).map(([k, v]) => [k, !v])), ...Object.fromEntries(Object.entries(rig.picks ?? {}).map(([k, [options]]) => [k, options.length - 1])),
          ...(rig.poses && { pose: rig.poses.length - 1 }),
        } }),
        ...(rig.reach && { ik: { leftFoot: {} } }),
        ...((rig.hands || rig.mouth) && { items: { mainHand: 'minecraft:stone', ...(rig.hands && { offHand: 'minecraft:stone' }) } }),
        ...((rig.hat || rig.armor) && { armor: { ...(rig.hat ? { head: { item: 'minecraft:stone' } } : { head: 'iron' }), ...(rig.armor && { chest: 'iron' }) } }),
      };
      const source = layer(from, full);
      expect(valid(source), from).toBe(true);
      for (const to of CREATURES) if (!valid(retargetCreature(source as unknown as CreatureFields, to))) expect.fail(`${from} → ${to}`);
      if (rig.baby && !valid(retargetCreature({ ...source, baby: true } as unknown as CreatureFields))) expect.fail(`${from} 变幼年`);
    }
  });

  it('名称、变种、姿势、开关两种语言都有', () => {
    for (const language of ['zh-CN', 'en'] as const) {
      const all = text[language].translation;
      const words = all.anim.creatures as unknown as Record<string, Record<string, string>> & { variants: Record<string, Record<string, string>> };
      const missing: string[] = [];
      const need = (group: string, key: string) => words[group]![key] || missing.push(`${group}.${key}`);
      const option = (id: string, value: string) => {
        const key = value.replace(/^[/_]/, '') || 'none';
        if (!(words.variants[id]?.[key] ?? words.variants.common![key] ?? (all.editor.color.dye as Record<string, string>)[key])) missing.push(`${id} ${value}`);
      };
      for (const id of CREATURES) {
        const rig = CREATURE_RIGS[id];
        const short = id.slice(10);
        for (const axis of rig.variants) if (axis.length > 1) axis.forEach((v) => option(short, v));
        expect(rig.axes?.length ?? 0, id).toBe(rig.variants.length - 1);
        rig.axes?.forEach((a) => need('axes', a));
        rig.poses?.forEach((p) => need('poses', p.key));
        for (const k of Object.keys(rig.flags ?? {})) need('flags', k);
        for (const [k, [options]] of Object.entries(rig.picks ?? {})) {
          need('picks', k);
          options.forEach((o) => option(short, o));
        }
        if (rig.gait) ['', 'Run'].forEach((s) => need('moves', rig.gait!.kind === 'walk' && s ? 'run' : rig.gait!.kind + s));
      }
      expect(missing, language).toEqual([]);
    }
    expect(creatureNames().filter((c) => !c.name || !c.nameZh)).toEqual([]);
    expect(new Set(creatureNames().map((c) => c.nameZh)).size).toBe(CREATURES.length);
  });
});
