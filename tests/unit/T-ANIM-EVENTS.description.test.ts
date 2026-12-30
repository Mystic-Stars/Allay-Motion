// T-ANIM-EVENTS：本地事件描述、逐步调速、武器接触和采矿入栏。
import { describe, expect, it } from 'vitest';
import { easeEval } from '../../apps/desktop/src/renderer/features/animation/easeEval';
import { contactLayout, readDuelPair, weaponReach } from '../../apps/desktop/src/shared/animation/event-contact';
import { eventCues, eventEnd, eventTime, miningTimes } from '../../apps/desktop/src/shared/animation/event-cues';
import { describeEvent } from '../../apps/desktop/src/shared/animation/event-description';
import { defaultDuel, defaultMining, EventInputSchema, EventPlanSchema, type EventPlan } from '../../apps/desktop/src/shared/animation/event-plan';
import { linkedFrame } from '../../apps/desktop/src/shared/animation/property-links';
import { resolveDoc } from '../../apps/desktop/src/shared/animation/resolve';
import { arrangeEvent, canReviseEvent } from '../../apps/desktop/src/shared/animation/event-sequence';
import { AnimationDocSchema, isKeyed, newAnimationDoc, type AnimationDoc, type AnimProp } from '../../apps/desktop/src/shared/animation/schema';

const label = (s: string) => s;
const read = (raw: string) => describeEvent(raw, 0.25, label);
const base = () => newAnimationDoc('Events', undefined, { blank: true, duration: 10 });
const lead = { source: 'default', model: 'wide' } as const;
const rival = { source: 'default', model: 'slim' } as const;
const build = (plan: EventPlan, width = 1920, height = 1080) => {
  const result = arrangeEvent(base(), { plan, lead, ...(plan.kind === 'duel' && { rival }) }, { width, height }, 'en', label);
  if ('error' in result) throw new Error(result.error);
  return AnimationDocSchema.parse(result.doc);
};
const layer = (doc: AnimationDoc, key: string) => doc.layers.find((x) => x.id === 'event-1-' + key)!;
function keys(doc: AnimationDoc, id: string, prop: AnimProp) {
  const track = layer(doc, id).props[prop];
  if (!isKeyed(track)) throw new Error(id + prop);
  return track.keys;
}

describe('T-ANIM-EVENTS 描述入口', () => {
  it('按原句识别物品、成就、相机和快捷栏，使用当前起点', () => {
    const r = read('玩家挖到钻石，获得成就，镜头快速拉近，钻石飞到物品栏。');
    expect(r).toMatchObject({ ok: true, plan: {
      kind: 'mine', at: 0.25, block: 'minecraft:diamond_ore', loot: 'minecraft:diamond', achievement: 'diamond',
      camera: 'push', quickZoom: true, hotbar: { slot: 5 },
    } });
    expect(read('开采绿宝石矿，敲四次，拾取，获得成就，放入物品栏第八格，关闭音效')).toMatchObject({
      ok: true, plan: { swings: 4, block: 'minecraft:emerald_ore', loot: 'minecraft:emerald', sound: false, hotbar: { slot: 8 } },
    });
    expect(read('Mine a block of gold ore, pick up the loot, zoom in and fly to hotbar slot 1.')).toMatchObject({
      ok: true, plan: { loot: 'minecraft:raw_gold', hotbar: { slot: 1 } },
    });
  });

  it('中英文双人动作词序、距离、命中时刻与收尾', () => {
    const duel = read('冲刺 → 拔剑 → 横斩 → 格挡 → 击退 → 翻滚 → 反击');
    expect(duel).toMatchObject({ ok: true, matched: ['冲刺', '拔剑', '横斩', '格挡', '击退', '翻滚', '反击'], plan: { kind: 'duel', ending: 'rollCounter' } });
    expect(read('双人战斗，相距8格，拔剑后直刺，1.25 秒格挡，击退后反击，1.5倍速')).toMatchObject({
      ok: true, plan: { distance: 8, impact: 1.25, speed: 1.5, ending: 'counter', pairing: { attack: 'thrust' } },
    });
    expect(read('Duel 7 blocks apart, draw → chop → parry → recoil → roll')).toMatchObject({
      ok: true, plan: { distance: 7, shield: false, ending: 'roll', pairing: { attack: 'chop' } },
    });
    expect(read('挖钻石 → 方块碎裂 → 掉落物生成 → 拾取 → 获得成就 → 快捷栏')).toMatchObject({ ok: true, plan: { kind: 'mine' } });
    expect(read('挖矿，不要音效，不要粒子，不入栏')).toMatchObject({ ok: true, plan: { sound: false, particles: false, hotbar: undefined } });
  });

  it.each([
    ['下雨后开船', 'unknown'], ['This is mine.', 'unknown'], ['冲刺 → 招架 → 横斩', 'order'], ['战斗，挖到钻石', 'mixed'], ['挖到钻石和绿宝石', 'mixed'],
    ['挖矿，放入物品栏第12格', 'range'], ['冲刺 → 跳舞 → 反击', 'unsupported'], ['开采红石', 'unsupported'],
    ['冲刺 → 拔剑 → 横斩 → 横斩', 'order'], ['战斗 50倍速', 'range'], ['挖矿'.repeat(150), 'unknown'],
  ])('拒绝含糊或不支持的描述 %s', (text, error) => {
    expect(read(text!)).toEqual({ ok: false, error });
  });
});

describe('T-ANIM-EVENTS 配对与逐步变速', () => {
  it('从两名玩家的三维站位算距离，计入父级和缩放，自动带入装备，保留源图层', () => {
    const doc = AnimationDocSchema.parse({ ...base(), layers: [
      { type: 'group', id: 'g', name: 'G', props: { scale: 1.5, x: -100 } },
      { type: 'player', id: 'a', name: 'A', parent: 'g', size: 180, items: { mainHand: 'iron_axe' }, props: { x: { keys: [{ t: 0, v: 0 }, { t: 1, v: 540 }] }, z: 720 } },
      { type: 'player', id: 'b', name: 'B', parent: 'g', size: 180, items: { mainHand: { id: 'minecraft:trident' }, offHand: 'minecraft:shield' } },
    ] });
    const before = JSON.stringify(doc);
    const pair = readDuelPair(doc, defaultDuel(1), 'a', 'b', easeEval);
    expect(pair).toMatchObject({ spacing: 5, plan: { distance: 5, weapon: 'minecraft:iron_axe', rivalWeapon: 'minecraft:trident', shield: true, pairing: { reverse: true } } });
    const result = build(pair!.plan);
    expect(keys(result, 'lead', 'x')[0]!.v).toBe(450);
    expect(layer(result, 'lead').props.rotY).toBe(-90);
    expect(JSON.stringify(doc)).toEqual(before);
    expect(readDuelPair(doc, defaultDuel(1), 'a', 'a', easeEval)).toBeNull();
    expect(EventInputSchema.safeParse({ plan: defaultDuel(1), lead: { layer: 'a' }, rival: { layer: 'a' } }).success).toBe(false);
  });

  it('按场景偏移采样地面路径，区分实测间距和有效范围；不把不同合成或挂点的位置混算', () => {
    const group = { type: 'group', id: 'g', name: 'Scene', composite: true, scene3d: true, offset: 2 };
    const a = { type: 'player', id: 'a', name: 'A', parent: 'g', size: 200,
      path: { points: [{ x: 0, y: 0 }, { x: 0, y: 3000 }], flat: true },
      props: { progress: { keys: [{ t: 0, v: 0 }, { t: 2, v: 1 }] } } };
    const b = { type: 'player', id: 'b', name: 'B', parent: 'g', size: 200 };
    const sample = (at: number, second: object = b, space: object = group) =>
      readDuelPair(AnimationDocSchema.parse({ ...base(), layers: [space, a, second] }), defaultDuel(at), 'a', 'b', easeEval);
    expect(sample(2)).toMatchObject({ spacing: 0, plan: { distance: 3 } });
    expect(sample(3)).toMatchObject({ spacing: 7.5, plan: { distance: 7.5 } });
    expect(sample(4)).toMatchObject({ spacing: 15, plan: { distance: 12 } });
    expect(sample(3, { ...b, parent: undefined })).toBeNull();
    expect(sample(3, { ...b, parent: 'a', attach: 'rightHand' })).toBeNull();
    expect(sample(3, b, { ...group, offset: undefined, remap: { keys: [{ t: 0, v: 1 }] } })).toBeNull();
  });

  it('可调双方有效长度，接触时刻、武器碰撞标记、火花、发声和双方站位保持一致', () => {
    const plan = { ...defaultDuel(1), shield: false, stepSpeeds: { slash: 0.5, roll: 1.5 }, pairing: { attack: 'thrust' as const, reach: 1.1, rivalReach: 1.19 } };
    const doc = build(plan);
    const cue = eventCues(plan).find((c) => c.label === 'guard')!;
    expect(cue.at).toBe(2.44);
    expect(doc.markers?.find((m) => m.id === 'event-1-guard')).toMatchObject({ t: cue.at, label: 'weaponContact', tagColor: 'amber' });
    expect(doc.sounds.find((s) => s.id === 'event-1-guard')!.at).toBe(cue.at);
    expect(layer(doc, 'contact')).toMatchObject({ type: 'null', from: cue.at });
    expect(layer(doc, 'guard-fx').from).toBe(cue.at);
    expect(layer(doc, 'guard-fx').props.x).toBe(layer(doc, 'contact').props.x);
    const x = (id: string) => Number(keys(doc, id, 'x').find((k) => k.t === cue.at)!.v);
    expect((x('rival') - x('lead')) / 180).toBeCloseTo(contactLayout(plan).guard * 2, 5);
    expect(contactLayout(plan).guard).toBeGreaterThan(contactLayout({ ...plan, pairing: { attack: 'sweep' } }).guard);
    expect(weaponReach('minecraft:trident')).toBeGreaterThan(weaponReach('minecraft:stone_axe'));
    expect(canReviseEvent(doc, 'event-1', label)).toBe(true);
    layer(doc, 'contact').props.x = 77;
    const frame = linkedFrame(resolveDoc(doc), cue.at, easeEval);
    for (const suffix of ['guard-fx', 'guard-fx-light']) {
      expect(frame.layers.find((l) => l.id === 'event-1-' + suffix)?.props.x).toBe(77);
    }
    expect(canReviseEvent(doc, 'event-1', label)).toBe(false);
  });

  it('分步调速后，拔剑所在位置与冲刺的相位不发生滑移', () => {
    const plan = { ...defaultDuel(0), stepSpeeds: { dash: 0.65, draw: 1.2 } };
    const doc = build(plan);
    const at = eventCues(plan).find((c) => c.key === 'draw')!.at;
    const x = Number(keys(doc, 'lead', 'x').find((k) => k.t === at)!.v);
    expect(x / 180).toBeCloseTo(-plan.distance / 2 + (plan.distance / 2 - contactLayout(plan).approach) * 0.48 / 0.65, 5);
  });

  it('三种打法的预备姿势不同，关闭粒子仍可定位接触', () => {
    const poses = ['sweep', 'chop', 'thrust'] as const;
    const values = poses.map((attack) => {
      const plan = { ...defaultDuel(0), pairing: { attack }, particles: false };
      const doc = build(plan);
      expect(doc.markers).toContainEqual(expect.objectContaining({ label: 'shieldContact' }));
      expect(layer(doc, 'contact').type).toBe('null');
      expect(layer(doc, 'guard-fx')).toBeUndefined();
      const start = eventCues(plan).find((c) => c.label === 'slash')!.at;
      return keys(doc, 'lead', 'rightArmX').find((k) => k.t === start)!.v;
    });
    expect(new Set(values).size).toBe(3);
  });

  it('旧编排保留原来的层数、命中名称和时长，不会自行生成新功能', () => {
    const legacy = { ...defaultDuel(0), pairing: undefined };
    const old = build(legacy);
    expect(layer(old, 'contact')).toBeUndefined();
    expect(old.markers).toContainEqual(expect.objectContaining({ label: 'guard' }));
    expect(canReviseEvent(old, 'event-1', label)).toBe(true);
    const mine = { ...defaultMining(0, 'Title'), hotbar: undefined, quickZoom: undefined };
    const doc = build(mine);
    expect(eventEnd(mine)).toBe(4.1932);
    expect(keys(doc, 'lead', 'mainHandScale').slice(-2).map((k) => k.t)).toEqual([3.1332, 3.4132]);
    expect(layer(doc, 'hotbar')).toBeUndefined();
    expect(canReviseEvent(doc, 'event-1', label)).toBe(true);
  });
});

describe('T-ANIM-EVENTS 钻石飞入物品栏', () => {
  it('最短飞行时间下也等右手完全落下后才亮出工具，原有拾取、成就和入栏时刻不变', () => {
    const plan = { ...defaultMining(0, 'Gem'), hotbar: { slot: 8, travel: 0.35 } };
    const doc = build(plan);
    expect(eventCues(plan).slice(-4).map((c) => c.at)).toEqual([2.3032, 2.4932, 3.0332, 3.3832]);
    const armDown = keys(doc, 'lead', 'rightArmX').at(-2)!;
    expect(armDown.v).toBe(0);
    const restore = keys(doc, 'lead', 'mainHandScale').at(-2)!;
    expect(restore.t).toBeGreaterThanOrEqual(armDown.t);
    expect(restore.t).toBeGreaterThanOrEqual(layer(doc, 'stored').from!);
    expect(eventEnd(plan)).toBe(3.9232);
  });

  it.each([1, 5, 9])('掉落物→拾取→成就→飞入第 %i 格，切换一帧不重影', (slot) => {
    const plan = { ...defaultMining(0.2, 'Diamond'), hotbar: { slot, travel: 0.58 }, stepSpeeds: { pickup: 0.8, fly: 0.5, slot: 1.5 } };
    const doc = build(plan, 1080, 1920);
    const times = miningTimes(plan);
    const held = layer(doc, 'held'), fly = layer(doc, 'flight'), stored = layer(doc, 'stored');
    expect(held.to).toBe(fly.from);
    expect(fly.to).toBe(stored.from);
    expect(fly.from).toBe(eventTime(plan, times.fly));
    expect(fly.to! - fly.from!).toBeCloseTo(1.16, 4);
    // 物品仍在画面上飞行时不要重新亮出工具，否则镐头会遮住高举的右手和头部。
    const tool = keys(doc, 'lead', 'mainHandScale');
    expect(tool.at(-2)!.t).toBeGreaterThanOrEqual(fly.to!);
    expect(tool.at(-2)!.v).toBe(0.001);
    expect(tool.at(-1)!.t).toBeLessThanOrEqual(eventEnd(plan));
    expect(tool.at(-1)!.v).toBe(1);
    expect(stored.from).toBe(doc.markers!.find((m) => m.id === 'event-1-slot')!.t);
    expect(stored.from).toBe(doc.sounds.find((s) => s.id === 'event-1-slot')!.at);
    expect(layer(doc, 'hotbar').pinned).toBe(true);
    expect(layer(doc, 'cells').repeat?.cols).toBe(9);
    expect(keys(doc, 'flight', 'x').at(-1)!.v).toBe((slot - 5) * 88);
    expect(stored.props.x).toBe(layer(doc, 'active').props.x);
    expect(stored.props.x).toBe(keys(doc, 'flight', 'x').at(-1)!.v);
    const camera = layer(doc, 'scene');
    if (camera.type !== 'group' || !camera.camera?.motion) throw new Error('missing shot');
    const lens = camera.camera.motion.keys;
    const z = (elapsed: number) => lens.find((k) => k.t === eventTime(plan, elapsed))!.z;
    expect(z(times.reward + 0.23)).toBeLessThan(z(times.reward));
    expect(canReviseEvent(doc, 'event-1', label)).toBe(true);
  });

  it('逐步变速、武器长度和格位在读取边界校验，最高速度下仍能保存', () => {
    const plan = defaultMining(0, 'Diamond');
    expect(EventPlanSchema.safeParse({ ...plan, stepSpeeds: { fly: 0 } }).success).toBe(false);
    expect(EventPlanSchema.safeParse({ ...plan, hotbar: { slot: 10, travel: 0.5 } }).success).toBe(false);
    expect(EventPlanSchema.safeParse({ ...defaultDuel(0), pairing: { attack: 'sweep', reach: Infinity } }).success).toBe(false);
    const fast = { ...plan, speed: 2, stepSpeeds: { fracture: 1.5, slot: 1.5 } };
    expect(build(fast).layers.length).toBeGreaterThan(10);
  });
});
