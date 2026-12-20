import type { ParamValue, PartRotation, PlayerSkin, SetupContext } from '@allay/template-sdk';
import { str } from '../../_lib/src/gui-kit';
import { materialCopies } from '../../_lib/src/material-copies';
import { rise } from '../../_lib/src/p20-player-card';
import { lerpKeys, type Keys } from '../../_lib/src/ref-track';
import { EVENTS, RAD, type Shot } from './motion';

type Node = InstanceType<SetupContext['THREE']['Object3D']>;

// 一格 16 个皮肤像素，玩家的站立比例为 15/16。只在这一层换算单位。
const MODEL_SCALE = 16 / .9375;
const NECK = 1.501 * 16;
const GRIP = 9.7;

function readSkin(value: ParamValue | undefined): PlayerSkin {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null;
  const model = value.model === 'slim' ? 'slim' : 'wide';
  if (value.source === 'user' && typeof value.id === 'string') return { source: 'user', model, id: value.id };
  return model === 'wide' ? null : { source: 'default', model };
}

async function actor(ctx: SetupContext, root: Node, skinKey: string, itemKey: string) {
  const { THREE, resources, params } = ctx;
  const skin = readSkin(params[skinKey]);
  const player = await resources.player(skin, { optional: true });
  let copies: ReturnType<typeof materialCopies> | undefined;
  const pivot = new THREE.Group();
  const hand = new THREE.Group();
  root.add(pivot, hand);
  const pose = {
    parts: {
      head: { x: 0, y: 0, z: 0 },
      leftArm: { x: 0, y: 0, z: 0 }, rightArm: { x: 0, y: 0, z: 0 },
      leftLeg: { x: 0, y: 0, z: 0 }, rightLeg: { x: 0, y: 0, z: 0 },
    },
  };
  const inset = typeof skin === 'object' && skin?.model === 'slim' ? .5 : 1;
  if (player) {
    player.object.scale.setScalar(MODEL_SCALE);
    player.object.position.y = -NECK;
    pivot.add(player.object);
    const id = str(params[itemKey], '').trim();
    const item = id ? await resources.item(id, { optional: true }) : null;
    if (item) {
      // 模型以中心定位，先将对角线上的握把移到手掌，再让剑身沿手部局部 +x 伸出。
      const grip = new THREE.Group();
      const model = item.single({ view: 'model', glint: false });
      // 保留真实几何的深度测试。挤出薄片不写入用于舞台染光的深度层，避免戟尖被红光覆盖。
      if (item.kind === 'item') {
        copies = materialCopies(THREE, model, material => {
          if (!(material instanceof THREE.MeshBasicMaterial)) return;
          material.depthWrite = false;
          material.color.r *= 2.1;
          material.color.g *= 2.1;
          material.color.b *= 2.1;
        });
      }
      const offset = item.kind === 'block' ? 0 : .3125;
      model.position.set(offset, offset, 0);
      grip.rotation.z = -Math.PI / 4;
      grip.add(model);
      hand.add(grip);
    }
  }
  return { pivot, hand, player, pose, inset, dispose: () => copies?.dispose() };
}
type Actor = Awaited<ReturnType<typeof actor>>;

// r1 前景的肩线比原片高 30–40 像素。拉远时减小仰角，同时让上臂向镜头转出侧面。
const pitch: Keys = [[5, 12], [8, 6], [12, 4], [24, 3], [42, 3.4], [67, 5.5], [80, 7], [108, 9], [118, 10.7], [121, 11]];
const reach: Keys = [[5, 1], [8, 1.08], [12, 1.105], [24, 1.085], [42, 1.078], [80, 1.065], [118, 1.075]];
const armTwist: Keys = [[5, 0], [12, 16], [24, 19], [42, 24], [67, 23], [80, 21], [108, 16], [118, 14]];
// 用双臂外沿与 y=358 的两个交点反解张角与左右偏量。负值表示手臂向胸前合拢。
const spread: Keys = [
  [5, 36.3], [6, 37], [8, 36.5], [9, 34.8], [10, 34.1], [12, 31.4], [14, 30], [16, 30.3],
  [20, 27.4], [24, 23.8], [28, 21.4], [32, 19.4], [36, 18], [44, 13.7], [52, 11.4],
  [60, 8.4], [67, 6.9], [80, 3.1], [90, -1.1], [98, -3.4], [108, -6.9], [114, -8.8], [118, -11.7],
];
const bias: Keys = [[5, .9], [6, 1.4], [8, 1.6], [16, 1.1], [24, 1.4], [36, 2.2],
  [60, 2.6], [72, 3.2], [90, 2.7], [108, 2.8], [114, 2.3], [118, 2.6]];

function foreground(ctx: SetupContext, root: Node, front: Actor) {
  const { THREE } = ctx;
  const shoulder = new THREE.Group();
  // 前景绕额头前上沿取景，使拉远、仰角和抬手互不改变名牌的定位。
  const frame = new THREE.Group();
  root.add(frame);
  frame.add(front.pivot);
  front.pivot.add(shoulder);
  shoulder.add(front.hand);
  if (front.player) front.player.object.position.set(0, -NECK - 8, -4);
  shoulder.position.set(-5, -10, -4);
  front.hand.position.set(-front.inset, -GRIP, 0);
  front.hand.scale.setScalar(12);
  const guard = ctx.params.guard === true;
  return (shot: Shot, focal: number, distance: number) => {
    const { front: face, frame: f, h } = shot;
    const angle = lerpKeys(pitch, f) * RAD;
    const head = face.width * distance / focal;
    // 解出下颌后沿的透视除数。画幅变高时仍用同一对投影边界，保留原片的仰视缩短。
    const depth = 1 + face.width * (Math.cos(angle) - Math.sin(angle)) / focal;
    const height = (face.chin - h / 2) * depth - (face.top - h / 2);
    const vertical = height / (face.width * (Math.sin(angle) + Math.cos(angle)));
    frame.scale.set(head / 8, head / 8 * vertical * lerpKeys(reach, f), head / 8);
    front.pivot.rotation.x = -angle;
    const lift = guard ? rise(f, 48, 76) : 0;
    const swing = lerpKeys(spread, f);
    const offset = lerpKeys(bias, f);
    const { leftArm, rightArm } = front.pose.parts;
    const twist = lerpKeys(armTwist, f);
    leftArm.y = -twist;
    rightArm.y = twist * (1 - lift);
    leftArm.x = -4;
    leftArm.z = offset - swing;
    rightArm.x = -4 - 81 * lift;
    rightArm.z = offset + swing + 9 * lift;
    front.player?.setPose(front.pose);
    shoulder.rotation.set(rightArm.x * RAD, -rightArm.y * RAD, -rightArm.z * RAD, 'ZYX');
    // 抵消手臂俯仰，举起后刃尖从肩外掠入，垂下时整件武器在下画框之外。
    front.hand.rotation.set(-rightArm.x * RAD, 0, (-108 + 168 * lift) * RAD, 'XYZ');
  };
}

// 后排玩家向镜头俯冲。头和四肢的目标方向都在相机坐标里，先去掉躯干的转动，
// 再换成公开的玩家姿势（ZYX，模型局部的 y、z 与舞台相反）。
function rival(ctx: SetupContext, actor: Actor, sign: number, shot: Shot, focal: number) {
  const { THREE } = ctx;
  const { pivot, pose, hand: mount } = actor;
  const { head, leftArm, rightArm, leftLeg, rightLeg } = pose.parts;
  const sword = sign > 0;
  const flank = sword ? shot.left : shot.right;
  const inverse = new THREE.Quaternion();
  const target = new THREE.Quaternion();
  const relative = new THREE.Quaternion();
  const angles = new THREE.Euler();
  const shoulder = new THREE.Vector3();
  const neck = new THREE.Vector3();

  function orient(part: PartRotation, x: number, y: number, z: number) {
    target.setFromEuler(angles.set(x, y, z, 'ZYX'));
    relative.copy(inverse).multiply(target);
    const { x: i, y: j, z: k, w } = relative;
    part.x = Math.atan2(2 * (j * k + w * i), 1 - 2 * (i * i + j * j)) / RAD;
    part.y = -Math.asin(Math.min(1, Math.max(-1, 2 * (w * j - i * k)))) / RAD;
    part.z = -Math.atan2(2 * (i * j + w * k), 1 - 2 * (j * j + k * k)) / RAD;
  }

  // 视线与肩掌球相交，取靠近镜头的一侧。超出臂展时保持臂长，按实际掌心重新求刃尖方向。
  function aim(camera: typeof shoulder, scale: number) {
    const { hand, tip } = flank;
    shoulder.set(5 * sign, -2, 0).applyQuaternion(pivot.quaternion).multiplyScalar(scale).add(pivot.position);
    const vx = (shot.w / 2 - hand.x) / focal;
    const vy = (hand.y - shot.h / 2) / focal;
    const depth = camera.z - shoulder.z;
    const x = (camera.x - vx * depth - shoulder.x) / scale;
    const y = (camera.y - vy * depth - shoulder.y) / scale;
    const a = 1 + vx * vx + vy * vy;
    const b = x * vx + y * vy;
    const c = x * x + y * y - GRIP * GRIP - actor.inset * actor.inset;
    const z = Math.max(0, Math.min(GRIP, (Math.sqrt(Math.max(0, b * b - a * c)) - b) / a));
    const bend = Math.asin(z / GRIP);
    const armX = sword ? -Math.PI + bend : -bend;
    const palmX = sign * actor.inset;
    const palmY = -GRIP * Math.cos(armX);
    const rotation = Math.atan2(y + vy * z, x + vx * z) - Math.atan2(palmY, palmX);
    orient(sword ? leftArm : rightArm, armX, 0, rotation);
    mount.position.set(
      palmX * Math.cos(rotation) - palmY * Math.sin(rotation),
      palmX * Math.sin(rotation) + palmY * Math.cos(rotation), z,
    ).multiplyScalar(scale).add(shoulder);

    const projected = (camera.z - mount.position.z) / focal;
    const dx = tip.x - shot.w / 2 - (mount.position.x - camera.x) / projected;
    const dy = shot.h / 2 - tip.y - (mount.position.y - camera.y) / projected;
    const turn = sword ? 1.29 - .22 * rise(shot.frame, 42, 85) : 1.05 + .11 * rise(shot.frame, 95, 120);
    mount.rotation.set(turn, 0, Math.atan2(dy, dx), 'ZYX');
    mount.scale.setScalar(Math.hypot(dx, dy) * projected / (Math.SQRT2 * .78));
  }

  return (camera: typeof shoulder, distance: number) => {
    const f = shot.frame;
    pivot.visible = mount.visible = f >= (sword ? EVENTS.left : EVENTS.right) - .5;
    const close = rise(f, 44, 99);
    const strike = rise(f, 105, 121);
    const windup = rise(f, 53, 104) * (1 - strike);
    const lean = (sword ? -40 - 8 * windup + 4 * strike : -42 + 8 * strike) * RAD;
    const yaw = (sword ? -32 - 11 * windup + 40 * strike : 44 - 12 * strike) * RAD;
    const roll = (-flank.roll + (sword ? 8 : -10)) * RAD;
    pivot.rotation.set(lean, yaw, roll, 'ZXY');
    inverse.setFromEuler(angles.set(-lean, -yaw, -roll, 'YXZ'));
    const look = sword ? 14 - 5 * strike : -8 - 6 * close + 10 * strike;
    orient(head, (4 - 7 * strike) * RAD, look * RAD, -flank.roll * RAD);
    // 取颈部作枢轴，转头后头部中心仍在量出的轨迹上。
    const scale = flank.unit * distance / focal;
    neck.set(0, -4, 0).applyQuaternion(target).multiplyScalar(scale);
    pivot.position.set(
      camera.x + (flank.head.x - shot.w / 2) * distance / focal,
      camera.y + (shot.h / 2 - flank.head.y) * distance / focal,
      camera.z - distance,
    ).add(neck);
    pivot.scale.setScalar(scale);
    aim(camera, scale);
    // 近腿先朝向镜头，收势时放下；另条腿向后蹬。空手的收势早于持械手。
    if (sword) {
      orient(rightArm, (8 + 22 * close - 16 * strike) * RAD, .2, (-54 + 20 * strike) * RAD);
      orient(leftLeg, (-86 + 5 * close + 26 * strike) * RAD, .32, -.15);
      orient(rightLeg, (18 + 17 * strike) * RAD, .08, (-23 - 12 * strike) * RAD);
    } else {
      orient(leftArm, (-47 - 30 * close + 19 * strike) * RAD, -.04, (52 - 20 * close) * RAD);
      orient(rightLeg, (-90 + 5 * close + 49 * strike) * RAD, -.32 + .19 * strike, .13 - .14 * strike);
      orient(leftLeg, (21 + 12 * strike) * RAD, -.09 - .1 * strike, (26 + 13 * strike) * RAD);
    }
    actor.player?.setPose(pose);
  };
}

export async function cast(ctx: SetupContext, root: Node, shot: Shot) {
  const front = await actor(ctx, root, 'skin', 'weapon');
  const left = await actor(ctx, root, 'leftSkin', 'leftWeapon');
  const right = await actor(ctx, root, 'rightSkin', 'rightWeapon');
  const fitFront = foreground(ctx, root, front);
  const { w, h, unit } = shot;
  const focal = 840 + (h - 360) * .7;
  const camera = ctx.createStageCamera({ fov: 2 * Math.atan(h / (2 * focal)) / RAD });
  ctx.setCamera(camera);
  const position = new ctx.THREE.Vector3();
  const rearGap = focal * .85;
  const depthSplit = { value: 0 };

  const placeLeft = rival(ctx, left, 1, shot, focal);
  const placeRight = rival(ctx, right, -1, shot, focal);

  function update() {
    const { front: face } = shot;
    // 镜头沿光轴后撤，同时上摇。前景的额头固定在世界原点，远处两人独立飞入。
    const distance = focal * 144 / face.width;
    position.set((w / 2 - face.x) * distance / focal, (face.top - h / 2) * distance / focal, distance);
    camera.position.copy(position).multiplyScalar(unit);
    const split = (distance + rearGap / 2) * unit;
    depthSplit.value = camera.far * (1 - camera.near / split) / (camera.far - camera.near);
    fitFront(shot, focal, distance);
    placeLeft(position, distance + rearGap);
    placeRight(position, distance + rearGap);
  }

  function dispose() {
    front.dispose();
    left.dispose();
    right.dispose();
  }
  return { update, dispose, focal, position, depthSplit, hasFront: !!front.player, hasLeft: !!left.player, hasRight: !!right.player };
}
