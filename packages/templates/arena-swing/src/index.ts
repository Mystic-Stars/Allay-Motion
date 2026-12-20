import type { SetupContext, TemplateModule } from '@allay/template-sdk';
import { num, rgbOf, str } from '../../_lib/src/gui-kit';
import { showcase } from '../../_lib/src/showcase';
import { CUES, inspect, SEG, swing } from './layout';
import { FIELD, FINISH } from './lighting';
import { lettering } from './word';

type Point = ReturnType<typeof inspect>['front'];
type Stage = ReturnType<typeof showcase>;
const rad = Math.PI / 180;

async function actor(ctx: SetupContext, s: Stage, key: string) {
  const skin = ctx.params[key];
  const source = skin && typeof skin === 'object' && !Array.isArray(skin) ? skin : null;
  const model = source?.model === 'slim' ? 'slim' : 'wide';
  const player = await ctx.resources.player(
    source?.source === 'user' && typeof source.id === 'string' ? { source: 'user', id: source.id, model }
      : model === 'slim' ? { source: 'default', model } : null,
    { optional: true },
  );
  const pivot = s.group(0, 0);
  const feet = s.group(0, 28, 0, pivot);
  if (player) {
    player.object.scale.setScalar(16 / .9375);
    feet.add(player.object);
  }
  function place(point: Point, z: number, roll: number, pitch: number) {
    pivot.position.set(point.x - 320, 180 - point.y, z);
    pivot.scale.setScalar(point.unit);
    pivot.rotation.set(pitch, 0, roll, 'ZXY');
  }
  return { pivot, feet, player, place, lighting: source?.source === 'user' ? 0 : 1 };
}

// 只用公开骨架的尺寸和姿势。把握点投回舞台后，沿剑脊或叉柄对齐量得的尖端。
async function weapon(ctx: SetupContext, s: Stage, key: string, owner: Awaited<ReturnType<typeof actor>>, side: number) {
  const { feet, pivot } = owner;
  const shoulder = s.group(5 * side, -22, 0, feet);
  const hand = s.group(side, 9, 1, shoulder);
  const grip = s.group(0, 0);
  const position = new ctx.THREE.Vector3();
  const id = str(ctx.params[key], '').trim();
  const item = id ? await ctx.resources.item(id, { optional: true }) : null;
  if (item) {
    const model = item.single({ view: 'model', glint: false });
    model.rotation.z = -Math.PI / 4;
    model.position.x = .46;
    grip.add(model);
  }
  return (visible: boolean, x: number, y: number, z: number, tip: Point, turn = 0) => {
    grip.visible = visible;
    shoulder.rotation.set(x * rad, -y * rad, -z * rad, 'ZYX');
    // 掌心到肩、脚底、人物枢轴依次变换，结果已在舞台坐标内。
    position.copy(hand.position).applyQuaternion(shoulder.quaternion).add(shoulder.position);
    position.add(feet.position).multiplyScalar(pivot.scale.x).applyQuaternion(pivot.quaternion).add(pivot.position);
    grip.position.copy(position);
    const dx = tip.x - 320 - position.x;
    const dy = 180 - tip.y - position.y;
    const size = Math.max(1, Math.hypot(dx, dy) / 1.075);
    grip.scale.set(size, size * (key === 'lance' ? .43 : .74), size);
    grip.rotation.z = Math.atan2(dy, dx) + turn * rad;
  };
}

const template: TemplateModule = {
  async setup(ctx) {
    const { params, stage, THREE } = ctx;
    const s = showcase(ctx, SEG);
    CUES.forEach((at, i) => s.cue(at, i ? `sound${i + 1}` : 'sound'));
    const front = await actor(ctx, s, 'skin');
    const left = await actor(ctx, s, 'leftSkin');
    const right = await actor(ctx, s, 'rightSkin');
    const sword = await weapon(ctx, s, 'prop', left, 1);
    const lance = await weapon(ctx, s, 'lance', right, -1);
    const title = lettering(ctx, s);
    const head = { value: new THREE.Vector2() };
    const flankL = { value: new THREE.Vector2() }, flankR = { value: new THREE.Vector2() };
    const zoom = { value: 1 }, leftUnit = { value: 1 }, rightUnit = { value: 1 };
    const visor = { value: -1 };
    const wipe = { value: 0 }, bottom = { value: 0 }, streak = { value: 0 };
    const rise = { value: 0 }, expandBy = { value: 0 }, shine = { value: 0 };
    s.plane(s.root, 640, 360, -350, FIELD, {
      head, zoom, rise, expandBy, shine,
      base: { value: new THREE.Color('#09070A') },
      rim: { value: new THREE.Color(rgbOf(params.rim, '#F69EF8')) },
    }).renderOrder = -100;
    const finish = ctx.post(FINISH, {
      span: { value: new THREE.Vector2(stage.width / s.fit, stage.height / s.fit) },
      head, zoom, visor, wipe, bottom, streak, flankL, flankR, leftUnit, rightUnit, lit: shine,
      solid: { value: Number(params.solidBackdrop === true) },
      solidColor: { value: new THREE.Color(rgbOf(params.backdropColor, '#09070A')) },
      costume: { value: new THREE.Vector3(front.lighting, left.lighting, right.lighting) },
    });
    const sweep = num(params.sweep, 72), freeze = num(params.freeze, .18), hold = num(params.hold, .75);
    return {
      duration: s.duration,
      cutTime: null,
      update(t) {
        const { f, visible } = s.sample(t);
        const p = inspect(f);
        const arm = swing(f, sweep, freeze, hold);
        s.root.visible = visible;
        finish.enabled = visible;
        head.value.set(p.front.x, p.front.y);
        flankL.value.set(p.left.x, p.left.y);
        flankR.value.set(p.right.x, p.right.y);
        zoom.value = p.front.unit;
        leftUnit.value = p.left.unit;
        rightUnit.value = p.right.unit;
        visor.value = p.visor;
        wipe.value = p.wipe;
        bottom.value = p.exit;
        streak.value = p.streak;
        rise.value = p.rise;
        expandBy.value = p.expand;
        shine.value = p.title;
        title(p);
        front.place(p.front, 215, p.yaw * .012, -.14 + Math.min(1, f / 92) * .13);
        front.player?.setPose({ bodyYaw: p.yaw, headPitch: 3, parts: {
          leftArm: { z: -p.spread }, rightArm: { z: p.spread + 3 },
          leftLeg: { z: -3 }, rightLeg: { z: 3 },
        } });
        left.pivot.visible = f >= 23;
        right.pivot.visible = f >= 25;
        left.place(p.left, 0, -.34, -.22);
        right.place(p.right, 0, .46, -.11);
        left.player?.setPose({ headYaw: 9, headPitch: 16, parts: {
          leftArm: { x: -arm.lift, z: arm.roll }, rightArm: { x: 12, z: 15 },
          rightLeg: { x: 11, z: 7 }, leftLeg: { x: -56, z: -12 },
        } });
        right.player?.setPose({ headYaw: -9, headPitch: 8, parts: {
          rightArm: { x: -110, y: -61 }, leftArm: { x: -66, z: -24 },
          leftLeg: { x: 16, z: -9 }, rightLeg: { x: -66, z: 10 },
        } });
        sword(!!left.player && left.pivot.visible, -arm.lift, 0, arm.roll, p.sword, (sweep - 72) * arm.progress);
        lance(!!right.player && right.pivot.visible, -110, -61, 0, p.fork);
      },
      dispose: s.dispose,
    };
  },
};

export default template;
