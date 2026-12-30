// 手上物品和屏幕里的物品使用半开可见区间交接。九个格子及落点全是原生图层，随画幅调整。
import { cameraViewAt } from './camera-math';
import { basis, cameraPlane } from './camera-plane';
import { eventTime, miningTimes, stepSpeed } from './event-cues';
import { CATCH_POSE, EVENT_UNIT as U, eventTrack, MINER } from './event-motion';
import type { MiningPlan } from './event-plan';
import type { Place } from './event-scene';
import { limbAt } from './limbs';
import type { Perspective } from './schema';

const PITCH = 88;

/** 角色抬臂的末键已知，按人形标准手掌算出屏幕起点。工具缩小后玩家仍处于持物姿势。 */
function releasePoint(camera: Perspective, at: number, height: number) {
  const [x, y, z] = limbAt({
    type: 'player', id: 'miner', name: 'miner', skin: { source: 'default', model: 'wide' }, size: U, speed: 1,
    action: 'still', crouch: false, elytraSpread: 0,
    props: { ...CATCH_POSE, x: MINER * U, rotY: 90, rightArmX: CATCH_POSE.rightArmX - 18 },
  }, 'rightHand', 0, () => (x) => x);
  const view = cameraViewAt({ ...camera, motion: camera.motion! }, at, height, 0, 0, 0, {});
  const plane = cameraPlane(view, basis(undefined, { x, y, z }, 0, 0, 0, 1));
  return { ...plane.project(0, 0), size: U * 0.4 * view.focal / plane.depth };
}

export function hotbarLayers(place: Place, plan: MiningPlan, parent: string, aspect: number, camera: Perspective) {
  if (!plan.hotbar) return;
  const dt = (n: number) => eventTime(plan, n);
  const { fly, slot, reward, end } = miningTimes(plan);
  const height = 1080 / Math.min(1, aspect);
  const bottom = -height / 2 + 100;
  const x = (plan.hotbar.slot - 5) * PITCH;
  const hud = place('hotbar', { type: 'group', pinned: true, from: dt(reward), to: dt(end), tagColor: 'green',
    props: { opacity: eventTrack(plan, [[reward, 0], [reward + 0.19, 1], [end - 0.18, 1], [end, 0]]) },
  }, 'hotbar', parent);
  const bar = place('bar', { type: 'group', props: { y: eventTrack(plan, [
    [reward, bottom - 196, 'cubicOut'], [reward + 0.22, bottom + 5, 'quadOut'], [reward + 0.34, bottom],
    [end - 0.23, bottom, 'quadIn'], [end, bottom - 196],
  ]) } }, 'bar', hud);
  place('tray', { type: 'rect', width: PITCH * 9 + 14, height: 104, radius: 13, color: '#12232E' }, 'tray', bar);
  place('cells', {
    type: 'rect', width: 80, height: 80, radius: 6, color: '#283E4A', stroke: { color: '#56747B', width: 3 },
    repeat: { mode: 'grid', cols: 9, rows: 1, layers: 1, spacing: { x: PITCH, y: 0, z: 0 } },
  }, 'cells', bar);
  place('active', { type: 'rect', width: 86, height: 86, radius: 6, color: '#385355', stroke: { color: '#B8EE78', width: 6 }, props: {
    x, scale: eventTrack(plan, [[fly, 1], [slot, 1, 'quadOut'], [slot + 0.08, 1.14, 'quadInOut'], [slot + 0.23, 1]]),
  } }, 'active', bar);
  const point = releasePoint(camera, dt(fly), height);
  const arc = fly + (slot - fly) * 0.31;
  place('flight', {
    type: 'item', item: plan.loot, size: 64, from: dt(fly), to: dt(slot),
    props: {
      x: eventTrack(plan, [[fly, point.x, 'cubicInOut'], [slot, x]]),
      y: eventTrack(plan, [[fly, point.y, 'quadOut'], [arc, Math.min(height / 2 - 255, point.y + 97), 'quadIn'], [slot, bottom]]),
      scale: eventTrack(plan, [[fly, point.size / 64, 'quadOut'], [arc, 1.72, 'quadIn'], [slot, 1]]),
      rotZ: eventTrack(plan, [[fly, -17, 'quadOut'], [arc, 22, 'quadInOut'], [slot, 0]]),
    },
  }, 'fly', hud);
  place('stored', { type: 'item', item: plan.loot, size: 64, from: dt(slot),
    props: { x, scale: eventTrack(plan, [[slot, 1, 'quadOut'], [slot + 0.08, 1.22, 'quadInOut'], [slot + 0.23, 1]]) },
  }, 'slot', bar);
  const speed = stepSpeed(plan, 'slot');
  if (plan.particles) place('gleam', {
    type: 'fx', kind: 'happy', from: dt(slot), to: dt(slot + 0.36), count: 9, radius: 40, size: 15, seed: 93,
    emit: 0.06 / speed, life: 0.24 / speed, speed: 130 * speed, color: '#D6FFAB', props: { x, y: 28 },
  }, 'gleam', bar);
}
