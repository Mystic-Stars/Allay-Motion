// 事件场面的动作都写成可编辑的姿势键。编排用格数和本段的秒数，到写键时才换设计单位和主轴时刻。
import { gait, lowestPoint, type Row } from './clip-build';
import { BUILTIN_CLIPS } from './clip-library';
import { mirrorTracks } from './clips';
import { round } from './edit';
import { contactLayout } from './event-contact';
import { duelTimes, eventTime, miningTimes } from './event-cues';
import type { DuelPlan, EventPlan, MiningPlan } from './event-plan';
import type { AnimEasing, AnimProp, ClipKey, ClipTracks, Layer } from './schema';

export const EVENT_UNIT = 180;
// 持物时引擎还会把手臂抬高 18°。格挡用标准人形握点校准，刀尖距握点的长度由用户的物品模型决定。
export const HIT_POSES = {
  high: {
    y: 0.54, x: 0.22, strike: { rightArmX: -106, rightArmY: -11, rightElbow: 6, mainHandRotX: 108 },
    block: { leftArmX: -100, leftArmY: 3, leftElbow: 12 },
  },
  middle: {
    y: 0.08, x: 0.17, strike: { rightArmX: -54, rightArmY: -12, rightElbow: 16, mainHandRotX: 66 },
    block: { leftArmX: -42, leftArmY: 9, leftElbow: 32 },
  },
  low: {
    y: -0.28, x: 0.3, strike: { rightArmX: -26, rightArmY: -13, rightElbow: 6, mainHandRotX: 28 },
    block: { leftArmX: -21, leftArmY: 14, leftElbow: 12 },
  },
};
export const MINER = -0.82;
export const ORE = 0.68;
/** 掉落物离手前的定姿，投影到物品栏用同一个姿势。 */
export const CATCH_POSE = { rightArmX: -43, rightArmZ: 0, rightArmY: -8, rightElbow: 66, rotX: 0, rotZ: 0 };

type Tracks = Partial<Record<AnimProp, Row[]>>;
type Pose = Partial<Record<AnimProp, number>>;
const isPosition = (key: AnimProp) => key === 'x' || key === 'y' || key === 'z';
export const eventTrack = (plan: EventPlan, rows: readonly Row[], scale = 1) => ({
  keys: rows.map(([dt, v, ease]): ClipKey => ({ t: eventTime(plan, dt), v: round(v * scale), ...(ease && { ease }) })),
});

/** 脚步按接近的距离解算，左右两人相差半个步子。 */
function charge(distance: number) {
  const cycles = Math.max(1, Math.round(distance / 2.45));
  const stride = distance / cycles;
  const lift = Math.min(1, stride / 2.4);
  const wave = (t: number) => Math.cos(t * 2 * Math.PI);
  return {
    cycles,
    tracks: gait({
      length: 1, stride: stride * 16, drop: 0.7 + lift, bob: -0.72 * lift, lift: 6.5 * lift,
      stance: 0.3, ahead: 0.45, sway: 0.2, lean: () => 14 * lift, tilt: (t) => 1.5 * wave(t),
    }, {
      rightArmX: (t) => 4 - 52 * wave(t) * lift, leftArmX: (t) => 4 + 52 * wave(t) * lift,
      leftElbow: (t) => 65 - 10 * wave(t), rightElbow: (t) => 65 + 10 * wave(t),
      bodyY: (t) => -6 * wave(t), headX: () => -10 * lift,
    }).tracks,
  };
}

class Actor {
  private readonly rows: Tracks = {};

  key(prop: AnimProp, dt: number, value: number, ease: AnimEasing = 'quadInOut') {
    (this.rows[prop] ??= []).push([dt, value, ease]);
  }

  // 自带动作的 Z 代表前进，在侧面的镜头里映射到世界 X。靠编排走位的角色另写 X。
  clip(tracks: ClipTracks, start: number, scale: number, direction: number, from?: number) {
    for (const [name, keys] of Object.entries(tracks) as [keyof ClipTracks, ClipKey[]][]) {
      if (name === 'x' || (name === 'z' && from === undefined)) continue;
      for (const k of keys) this.key(name === 'z' ? 'x' : name, start + k.t * scale, name === 'z' ? from! + direction * k.v : k.v, k.ease ?? 'linear');
    }
  }

  // 关键姿势的落脚高度按模型最低点计算；离地的位移（击飞、落地回弹）另外加上去。
  pose(dt: number, values: Pose, ease: AnimEasing = 'quadInOut', air = 0) {
    const at = Object.fromEntries(Object.entries(values).map(([prop, v]) => [prop, () => v]));
    this.key('y', dt, -lowestPoint(at, 0) / 16 + air, ease);
    for (const [prop, v] of Object.entries(values) as [AnimProp, number][]) this.key(prop, dt, v, ease);
  }

  props(plan: EventPlan, yaw: number): Layer['props'] {
    const side = plan.kind === 'duel' && plan.pairing?.reverse ? -1 : 1;
    const out: Layer['props'] = { rotY: yaw * side };
    for (const [prop, list] of Object.entries(this.rows) as [AnimProp, Row[]][]) {
      // 两段共用边界时刻时以后写的姿势为准。速度很快时也不产生重复时刻。
      const rows = [...new Map(list.map((r) => [eventTime(plan, r[0]), r])).values()].sort((a, b) => a[0] - b[0]);
      out[prop] = eventTrack(plan, rows, isPosition(prop) ? EVENT_UNIT * (prop === 'y' ? 1 : side) : 1);
    }
    return out;
  }
}

const ready = {
  rotX: 8, rotZ: 0, headX: -5, headY: 0, bodyY: -8,
  rightLegX: -12, leftLegX: -51, rightKnee: 42, leftKnee: 53,
  rightArmX: -46, rightArmY: 8, rightArmZ: 12, rightElbow: 42, mainHandRotX: 34,
  leftArmX: -56, leftArmY: 12, leftArmZ: -8, leftElbow: 44,
};
const brace = {
  ...ready, rotX: 13, headX: -1, bodyY: 9, rightKnee: 59, leftKnee: 71, leftLegX: -64,
  leftArmX: -84, leftArmY: 27, leftElbow: 69, rightArmX: -70, rightArmY: -34, rightElbow: 72, mainHandRotX: 63,
};
const recoil = {
  ...ready, rotX: -22, headX: 29, headY: 10, bodyY: 16,
  rightLegX: -42, leftLegX: -22, rightKnee: 36, leftKnee: 23,
  leftArmX: -46, leftArmZ: -34, leftElbow: 75, rightArmX: -82, rightArmZ: 41, rightElbow: 60,
};

/** 先扭腰蓄力，挥臂过中线，握柄前转使刀尖跟住手腕。高、中、低三档同时改变进攻和架盾姿势。 */
function strikePose(actor: Actor, start: number, hit: number, contact: typeof HIT_POSES[DuelPlan['target']], attack: 'thrust' | 'sweep' | 'chop') {
  const windup = attack === 'thrust'
    ? { rightArmX: -22, rightArmY: -8, rightArmZ: 6, rightElbow: 98, mainHandRotX: 110, bodyY: 21, rotX: -4 }
    : attack === 'chop'
      ? { rightArmX: -159, rightArmY: -3, rightArmZ: 12, rightElbow: 36, mainHandRotX: 46, bodyY: 7, rotX: -9 }
      : {};
  actor.pose(start, {
    ...ready, rotX: 4, bodyY: 32, headY: -12, rightArmX: -100, rightArmY: 49, rightArmZ: 26,
    rightElbow: 57, mainHandRotX: 67, leftArmX: -74, leftElbow: 45, leftKnee: 62, ...windup,
  }, 'cubicIn');
  actor.pose(hit, {
    ...ready, rotX: 15, bodyY: -24, headY: 9, headX: -contact.y * 20,
    ...contact.strike, rightArmZ: 4,
    leftArmX: 24, leftArmZ: -18, leftLegX: -73, leftKnee: 73, rightLegX: 5, rightKnee: 24,
  }, 'quadOut');
  actor.pose(hit + 0.13, {
    ...ready, bodyY: -36, headY: 11, rightArmX: -67, rightArmY: -61, rightArmZ: -3,
    rightElbow: 32, mainHandRotX: 49, leftArmX: 16, leftLegX: -61, leftKnee: 62,
    ...(attack === 'thrust' && { bodyY: -16, rightArmX: -39, rightArmY: -8, rightElbow: 44, mainHandRotX: 79 }),
    ...(attack === 'chop' && { bodyY: -8, rightArmX: -27, rightArmY: -17, rightElbow: 13, mainHandRotX: 51, rotX: 24 }),
  });
  actor.pose(hit + 0.5, ready);
}

function flash(actor: Actor, hit: number, strength: number) {
  if (!strength) return;
  actor.key('hurt', hit - 0.01, 0, 'hold');
  actor.key('hurt', hit, strength, 'quadOut');
  actor.key('hurt', hit + 0.31, 0);
}

export function duelMotion(plan: DuelPlan, rival: boolean) {
  const t = duelTimes(plan);
  const actor = new Actor();
  const contactPlan = contactLayout(plan);
  const { guard, counter, approach, attack } = contactPlan;
  const dir = rival ? -1 : 1;
  const start = -dir * plan.distance / 2;
  const run = charge(plan.distance / 2 - approach);
  const stride = rival ? mirrorTracks(run.tracks) : run.tracks;
  const duration = t.guard * 0.65;
  for (let i = 0; i < run.cycles; i++) actor.clip(stride, duration * i / run.cycles, duration / run.cycles, dir);
  for (const prop of ['headY', 'rightArmY', 'leftArmY', 'rightArmZ', 'leftArmZ'] as const) actor.key(prop, duration, 0);
  actor.key('x', 0, start, 'linear');
  if (stepChanged(plan)) actor.key('x', t.draw, start + (-dir * approach - start) * t.draw / duration, 'linear');
  actor.key('x', duration, -dir * approach);
  actor.key('x', t.guard, -dir * guard, 'quadOut');
  actor.key('mainHandScale', 0, 0.001, 'hold');
  actor.key('mainHandScale', t.draw, 0.001, 'quadOut');
  actor.key('mainHandScale', duration, 1);
  const contact = HIT_POSES[plan.target];
  if (!rival) {
    strikePose(actor, t.slash, t.guard, contact, attack);
    actor.key('x', t.roll, -guard - 0.14);
    if (plan.ending !== 'roll') {
      actor.pose(t.counter - 0.24, ready);
      actor.pose(t.counter, brace, 'quadOut');
      actor.pose(t.counter + 0.16, recoil, 'quadIn', 0.22);
      actor.pose(t.counter + 0.36, { ...ready, rotX: 24, headX: 18, leftKnee: 94, rightKnee: 84, leftLegX: -80, rightLegX: -50 }, 'quadOut');
      actor.pose(t.end, ready);
      actor.key('x', t.counter, -counter, 'quadOut');
      actor.key('x', t.counter + 0.45, -counter - plan.knockback * 0.55);
      flash(actor, t.counter, plan.hurt);
    }
  } else {
    const pushed = guard + plan.knockback;
    if (plan.pairing && !plan.shield) {
      // 没有盾时用主手横架，剑柄和前臂一起升降。
      const parry = { ...brace, rightArmX: contact.block.leftArmX, rightArmY: -24, rightElbow: contact.block.leftElbow,
        rightArmZ: 8, mainHandRotX: -contact.block.leftArmX + contact.block.leftElbow - 25, mainHandRotY: -31, leftArmX: -20, leftElbow: 42 };
      actor.pose(t.slash, { ...parry, rightArmX: parry.rightArmX + 8, mainHandRotY: -15 });
      actor.pose(t.guard, parry, 'quadOut');
      actor.key('mainHandRotY', duration, 0);
      actor.key('mainHandRotY', t.guard + 0.18, 0);
    } else {
      actor.pose(t.slash, { ...brace, ...contact.block, leftArmX: contact.block.leftArmX + 5 });
      actor.pose(t.guard, { ...brace, ...contact.block, rightArmX: -70 - contact.y * 35 }, 'quadOut');
    }
    actor.pose(t.shove, { ...recoil, rotX: -8, leftElbow: 112 }, 'quadOut', 0.1);
    actor.pose(t.guard + 0.22, recoil, 'quadIn', Math.min(0.55, plan.knockback * 0.17));
    actor.pose(t.guard + 0.43, { ...ready, rotX: 16, leftLegX: -74, rightLegX: -39, leftKnee: 88, rightKnee: 78 }, 'quadOut');
    actor.key('x', t.shove, guard + 0.12, 'quadOut');
    actor.key('x', t.roll, pushed, 'quadIn');
    flash(actor, t.shove, plan.hurt);
    if (plan.ending !== 'counter') {
      const roll = BUILTIN_CLIPS.roll;
      actor.clip(roll.tracks, t.roll, 0.93 / roll.length, dir);
      // 翻滚时收起武器，避免刀尖和盾穿地。
      for (const hand of ['mainHandScale', 'offHandScale'] as const) {
        if (hand === 'offHandScale' && !plan.shield) continue;
        actor.key(hand, t.roll - 0.1, 1);
        actor.key(hand, t.roll + 0.05, 0.001);
        actor.key(hand, t.roll + 0.58, 0.001);
        actor.key(hand, t.roll + 0.86, 1);
      }
      actor.key('x', t.roll + 0.28, pushed * 0.74, 'quadOut');
      actor.key('x', t.roll + 0.88, plan.ending === 'roll' ? guard + plan.knockback * 0.43 : counter + 0.32);
      actor.pose(t.roll + 1.05, ready);
    } else {
      actor.pose(t.roll, ready);
      actor.key('x', t.counter - 0.21, counter + 0.47);
    }
    if (plan.ending !== 'roll') {
      strikePose(actor, t.counter - 0.22, t.counter, contact, attack);
      actor.key('x', t.counter, counter, 'quadOut');
      actor.key('x', t.end, counter + 0.22);
    }
  }
  return actor.props(plan, dir * 90);
}

/** 变速分界处插一个位移键，让脚步和路程同时变速。 */
const stepChanged = (plan: DuelPlan) => (plan.stepSpeeds?.dash ?? 1) !== (plan.stepSpeeds?.draw ?? 1);

export function minerMotion(plan: MiningPlan) {
  const actor = new Actor();
  const t = miningTimes(plan);
  actor.key('x', 0, MINER, 'hold');
  for (const hit of t.strikes) {
    const start = hit - plan.period * 0.68;
    actor.pose(Math.max(0, start), { ...ready, bodyY: 0, rightArmX: -48, headX: 17, leftArmX: -12 });
    actor.pose(hit - plan.period * 0.31, {
      ...ready, rotX: 2, headX: 13, rightArmX: -138, rightArmZ: 8, rightElbow: 57, bodyY: 16, mainHandRotX: 15,
    }, 'quadIn');
    actor.pose(hit, {
      ...ready, rotX: 18, headX: 9, bodyY: -12, rightArmX: -47, rightArmY: -12,
      rightArmZ: -6, rightElbow: 9, mainHandRotX: 60, leftArmX: 22, leftKnee: 68, leftLegX: -68,
    }, 'quadOut');
  }
  actor.pose(t.fracture + 0.13, { ...ready, headX: 18 });
  actor.key('mainHandScale', t.fracture + 0.14, 1);
  actor.key('mainHandScale', t.fracture + 0.34, 0.001);
  const pickup = BUILTIN_CLIPS.pickup;
  const pickupScale = (t.pickup - t.fracture - 0.25) / 0.68;
  // 必须等右手放下且物品入栏后才能亮出工具。无物品栏的旧工程保留原来的收放键。
  const restore = Math.max(t.slot, t.fracture + 0.25 + pickup.length * pickupScale);
  actor.key('mainHandScale', plan.hotbar ? restore : t.reward + 0.64, 0.001);
  actor.key('mainHandScale', plan.hotbar ? restore + 0.17 : t.reward + 0.92, 1);
  actor.clip(pickup.tracks, t.fracture + 0.25, pickupScale, 1, MINER);
  if (plan.hotbar) {
    actor.key('x', t.fly, MINER);
    actor.key('y', t.fly, 0);
    for (const [prop, value] of Object.entries(CATCH_POSE) as [AnimProp, number][]) actor.key(prop, t.fly, value);
  }
  actor.pose(t.end, { ...ready, headX: -14, headY: -22 });
  return actor.props(plan, 90);
}
