// 场景有自己的镜头，成就卡在场景外锁定画面。全片镜头、已有角色和已有的灯不参与改写。
import type { z } from 'zod';
import { round } from './edit';
import { duelTimes, eventEnd, eventTime, miningTimes, stepSpeed } from './event-cues';
import { contactLayout } from './event-contact';
import { duelMotion, EVENT_UNIT as U, eventTrack, HIT_POSES, minerMotion, MINER, ORE } from './event-motion';
import { hotbarLayers } from './event-inventory';
import type { DuelPlan, EventSequence, MiningPlan } from './event-plan';
import { LayerSchema, type CameraMotion, type Layer, type Perspective } from './schema';

type Fields<T> = T extends unknown ? Omit<T, 'id' | 'name' | 'parent'> : never;
type LayerFields = Fields<z.input<typeof LayerSchema>>;
type Player = Extract<Layer, { type: 'player' }>;
export type EventActor = Pick<Player, 'skin' | 'expression' | 'armor' | 'cape' | 'textures'>;
export type Place = (key: string, values: LayerFields, title?: string, parent?: string) => string;

/** 按实际横纵比算能同时容下两人的距离。横版至少留一点头顶、脚底的空间，竖版以两人的间距决定。 */
function sceneCamera({ plan, aspect }: EventSequence): Perspective {
  // 极窄的竖幅仍须满足镜头位移上限。视角变大时按同一公式重算距离，取景宽度不变。
  const fov = aspect < 0.05 ? 90 : 36;
  const lens = 0.5 / Math.tan(fov * Math.PI / 360);
  const base = 1080 / Math.min(1, aspect) * lens;
  const keys: CameraMotion['keys'] = [];
  const side = plan.kind === 'duel' && plan.pairing?.reverse ? -1 : 1;
  const shot = (time: number, span: number, x: number, arc: number, down: number, roll = 0, height = 3.6) => {
    const distance = Math.max(height, span / aspect) * U * lens;
    keys.push({
      t: eventTime(plan, time), x: round(side * x * U), y: round(distance * Math.tan(down * Math.PI / 180)), z: round(distance - base),
      pitch: -down, yaw: 0, roll, orbit: plan.camera === 'arc' ? arc : 0, fov,
    });
  };
  if (plan.kind === 'duel') {
    const t = duelTimes(plan);
    const layout = contactLayout(plan);
    const clearance = Math.max(0, 2 * layout.guard - 1.56);
    const full = plan.distance + 2.5;
    const wide = 4.8 + plan.knockback + clearance;
    if (plan.camera === 'steady') shot(0, Math.max(full, wide + plan.knockback), 0, 0, 7);
    else {
      shot(0, full, 0, -13, 9);
      shot(t.draw, full * 0.56 + 1.8, 0, -5, 7);
      shot(t.guard - 0.06, 4.35 + clearance, 0, 4, 4);
      shot(t.guard + 0.03, 4.1 + clearance, -0.03, 5, 3, -2);
      shot(t.guard + 0.29, wide, plan.knockback * 0.45, 9, 8);
      shot(t.roll + 0.14, wide, plan.knockback * 0.46, 13, 9);
      if (plan.ending !== 'roll') {
        shot(t.counter, 4.8, 0, 3, 4, 1.7);
        shot(t.counter + 0.32, 5.7 + plan.knockback * 0.5, -plan.knockback * 0.24, 0, 5);
      }
      shot(t.end, 7.5, 0, -8, 8);
    }
  } else {
    const t = miningTimes(plan);
    const punch = plan.quickZoom && plan.camera !== 'steady';
    shot(0, 5.8, 0, -16, 10, 0, punch ? 4.6 : 3.6);
    if (punch) {
      shot(t.fracture, 4.9, 0, 2, 8, -1, 4.1);
      shot(t.pickup, 4.7, -0.18, 10, 9, 0, 4.1);
      shot(t.reward, 4.7, -0.18, 11, 8, 0, 4.1);
      shot(t.reward + 0.23, 3.25, -0.53, 15, 4, 0, 3.05);
      shot(t.fly, 3.35, -0.56, 14, 4, 0, 3.12);
      shot(t.end, 5.7, -0.18, 6, 6, 0, 4.5);
    } else if (plan.camera !== 'steady') {
      shot(t.fracture, 3.9, 0.1, 5, 6, -1);
      shot(t.pickup, 4.6, -0.14, 14, 11);
      shot(t.reward + 0.32, 5.4, -0.18, 13, 7);
      shot(t.end, 5.7, -0.18, 6, 6);
    }
  }
  return { type: 'perspective', fov, motion: { keys, curve: 'hermite', shake: 0 } };
}

function combat(place: Place, plan: DuelPlan, lead: EventActor, rival: EventActor) {
  const t = duelTimes(plan);
  const layout = contactLayout(plan);
  place('lead', { type: 'player', ...lead, size: U, action: 'still', tagColor: 'blue', items: { mainHand: plan.weapon }, props: duelMotion(plan, false) });
  place('rival', {
    type: 'player', ...rival, size: U, action: 'still', tagColor: 'rose',
    items: { mainHand: plan.rivalWeapon, ...(plan.shield && { offHand: 'minecraft:shield' }) }, props: duelMotion(plan, true),
  });
  const contact = { x: layout.blockX(HIT_POSES[plan.target].x) * U, y: HIT_POSES[plan.target].y * U, z: !plan.shield && plan.pairing ? 0 : layout.side * U * 0.24 };
  const anchor = plan.pairing && place('contact', {
    type: 'null', tagColor: 'amber', from: eventTime(plan, t.guard), to: eventTime(plan, t.shove), props: contact,
  }, plan.shield ? 'shieldContact' : 'weaponContact');
  if (!plan.particles) return;
  const flash = (key: string, hit: number, where: typeof contact, color: string) => {
    const from = eventTime(plan, hit);
    const rate = stepSpeed(plan, key === 'guard-fx' ? 'guard' : 'counter');
    const follow = anchor && key === 'guard-fx' ? {
      links: { x: { source: anchor, prop: 'x' }, y: { source: anchor, prop: 'y' }, z: { source: anchor, prop: 'z' } },
    } as const : {};
    place(key, {
      type: 'fx', kind: 'crit', ...follow, from, to: eventTime(plan, hit + 0.58), count: 26, size: 29, color, seed: 23,
      speed: 490 * rate, gravity: 1050 * rate ** 2, life: 0.36 / rate, props: { ...where, emission: 1.75 },
    }, 'sparks');
    place(`${key}-light`, {
      type: 'light', kind: 'point', ...follow, from, to: eventTime(plan, hit + 0.2), color, range: 2.6 * U,
      props: { ...where, intensity: eventTrack(plan, [[hit, 4, 'quadOut'], [hit + 0.2, 0]]) },
    }, 'flash');
  };
  flash('guard-fx', t.guard, contact, '#FFCB67');
  if (plan.ending !== 'roll') flash('counter-fx', t.counter, { x: layout.counterX * U, y: contact.y, z: -layout.side * U * 0.24 }, '#9FE8FF');
}

function mining(place: Place, plan: MiningPlan, lead: EventActor) {
  const t = miningTimes(plan);
  const miner = place('lead', { type: 'player', ...lead, size: U, action: 'still', tagColor: 'blue', items: { mainHand: plan.tool }, props: minerMotion(plan) }, 'miner');
  const dt = (v: number) => eventTime(plan, v);
  const fracture = dt(t.fracture);
  const rate = stepSpeed(plan, 'fracture');
  const where = { x: ORE * U, y: -0.5 * U };
  // 引擎里同一层开启 shatter 后没有裂纹。前后两层在碎开的那一刻交接，只画一份。
  place('ore', {
    type: 'block', block: plan.block, size: U, from: dt(0), to: fracture, tagColor: 'amber',
    props: { ...where, crack: eventTrack(plan, [[0, 0], ...t.strikes.map((s, i): [number, number] => [s - plan.period * 0.08, (i + 1) / plan.swings])]) },
  });
  place('fragments', {
    type: 'block', block: plan.block, size: U, from: fracture, to: dt(t.fracture + 0.81), props: where,
    shatter: {
      at: 0, pieces: plan.pieces, speed: 365 * rate, lift: 290 * rate, spin: 500 * rate,
      gravity: 2100 * rate ** 2, ground: -U, bounce: 0.24, life: 0.79 / rate, seed: 47,
    },
  });
  if (plan.particles) {
    t.strikes.forEach((hit, i) => {
      const chipRate = i === t.strikes.length - 1 ? rate : stepSpeed(plan, 'tap');
      place(`chip-${i + 1}`, {
        type: 'fx', kind: 'debris', block: plan.block, from: dt(hit), to: dt(hit + 0.57), seed: 15 + i,
        count: 10, size: 12, radius: 37, life: 0.46 / chipRate, speed: 250 * chipRate, gravity: 1600 * chipRate ** 2,
        rest: 0.83 * U, props: { x: (ORE - 0.42) * U, y: -0.17 * U, z: 0.25 * U },
      }, 'chips');
    });
    const rewardRate = stepSpeed(plan, 'reward');
    place('stars', {
      type: 'fx', kind: 'happy', from: dt(t.reward), to: dt(t.reward + 0.9), color: '#CDFF8A',
      radius: 78, count: 18, emit: 0.22 / rewardRate, life: 0.5 / rewardRate,
      props: { x: MINER * U, y: 0.88 * U, emission: 1.4 },
    });
  }
  // 掉落物先弹起，再被吸入手中；举起后短暂停留，再收好。
  const a = t.fracture;
  const b = t.pickup;
  place('loot', {
    type: 'item', item: plan.loot, size: 0.39 * U, from: fracture, to: dt(b),
    props: {
      x: eventTrack(plan, [[a, ORE], [a + 0.56, 0.28, 'quadIn'], [b, 0]], U),
      y: eventTrack(plan, [[a, -0.36, 'quadOut'], [a + 0.21, 0.23, 'quadIn'], [a + 0.55, -0.78, 'quadOut'], [a + 0.68, -0.67, 'quadIn'], [b, -0.76]], U),
      z: 0.22 * U, rotY: eventTrack(plan, [[a, -45], [b, 310]]), emission: 0.35,
    },
  });
  place('held', {
    type: 'item', item: plan.loot, size: 0.4 * U, attach: 'rightHand', from: dt(b), to: dt(plan.hotbar ? t.fly : b + 0.96),
    props: plan.hotbar ? { emission: 0.43 } : { y: 0.09 * U, emission: 0.43, scale: eventTrack(plan, [[b, 1], [b + 0.74, 1, 'quadIn'], [b + 0.96, 0]]) },
  }, 'held', miner);
}

function achievement(place: Place, plan: MiningPlan, parent: string, aspect: number, name: (key: string) => string) {
  const { reward, end } = miningTimes(plan);
  const y = 540 / Math.min(1, aspect) - 121;
  const card = place('card', {
    type: 'group', pinned: true, from: eventTime(plan, reward), to: eventTime(plan, end), tagColor: 'green',
    props: {
      y: eventTrack(plan, [[reward, y + 214, 'cubicOut'], [reward + 0.23, y - 8, 'quadOut'], [reward + 0.34, y], [end - 0.27, y, 'cubicIn'], [end, y + 214]]),
      opacity: eventTrack(plan, [[reward, 0], [reward + 0.12, 1], [end - 0.19, 1], [end, 0]]),
    },
  }, 'card', parent);
  place('panel', { type: 'rect', width: 685, height: 150, radius: 12, color: '#12232E', stroke: { color: '#56747B', width: 6 } }, 'panel', card);
  place('icon', { type: 'item', item: plan.loot, size: 86, props: { x: -264 } }, 'icon', card);
  place('reward', { type: 'text', text: name('unlocked'), color: '#B8EE78', align: 'left', size: 3.6, props: { x: -188, y: 33 } }, 'reward', card);
  const chars = Array.from(plan.achievement).reduce((n, c) => n + (c.charCodeAt(0) < 128 ? 7 : 10), 0);
  place('title', { type: 'text', text: plan.achievement, color: '#FCF4DF', align: 'left', size: Math.min(5.1, 482 / chars), props: { x: -188, y: -26 } }, 'title', card);
}

export function eventLayers(id: string, settings: EventSequence, lead: EventActor, rival: EventActor, name: (key: string) => string): Layer[] {
  const { plan } = settings;
  const root = LayerSchema.parse({
    type: 'group', id, name: name(plan.kind), from: eventTime(plan, 0), to: eventEnd(plan),
    tagColor: plan.kind === 'duel' ? 'violet' : 'green', eventSequence: settings,
  });
  const layers = [root];
  const place: Place = (key, values, title = key, parent = id + '-scene') => {
    const layer = LayerSchema.parse({ id: id + '-' + key, name: name(title), parent, ...values });
    layers.push(layer);
    return layer.id;
  };
  const camera = sceneCamera(settings);
  place('scene', {
    type: 'group', composite: true, scene3d: true, camera, from: root.from, to: root.to,
    ...(plan.backdrop && {
      look: {
        sky: { top: '#1A3154', horizon: '#FFCFAD', ground: '#394657', sunGlow: 0.35, cloudColor: '#B398A6', curve: 0.42 },
        fog: { near: 1650, far: 7500, height: 720, base: -U }, bloom: { threshold: 1.2, radius: 0.6 }, ao: {},
      },
      props: { fog: 0.55, clouds: 0.4, ao: 1.25, bloom: 0.28, vignette: 0.13 },
    }),
  }, 'scene', id);
  if (plan.backdrop) {
    place('floor', {
      type: 'block', block: 'minecraft:polished_deepslate', size: U, props: { y: -1.5 * U, z: -4 * U },
      repeat: { mode: 'grid', cols: 23, rows: 1, layers: 15, spacing: { x: U, y: 0, z: U } },
    });
  }
  place('sky', { type: 'light', kind: 'ambient', color: '#B1C8FD', props: { intensity: 0.59 } });
  place('sun', { type: 'light', kind: 'directional', castShadow: plan.backdrop, color: '#FFDFB1', props: { intensity: 1.24, rotX: 49, rotY: -32 } });
  place('rim', { type: 'light', kind: 'directional', color: '#9DE6FD', props: { intensity: 0.78, rotX: -64, rotY: 24 } });
  if (plan.kind === 'duel') combat(place, plan, lead, rival);
  else {
    mining(place, plan, lead);
    achievement(place, plan, id, settings.aspect, name);
    if (plan.hotbar) hotbarLayers(place, plan, id, settings.aspect, camera);
  }
  return layers;
}
