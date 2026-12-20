import type { ParamValue, PlayerPose, PlayerSkin, SetupContext } from '@allay/template-sdk';
import { bool, str } from '../../_lib/src/gui-kit';
import { lerpKeys } from '../../_lib/src/ref-track';
import type { Drawing, Node } from './drawing';
import { phase, smooth } from './motion';

type Matrix = InstanceType<SetupContext['THREE']['Matrix4']>;
type Material = InstanceType<SetupContext['THREE']['Material']>;
const DEG = Math.PI / 180;

export function playerSkin(v: ParamValue | undefined): PlayerSkin {
  if (!v || typeof v !== 'object' || !('source' in v)) return null;
  const model = 'model' in v && v.model === 'slim' ? 'slim' : 'wide';
  if (v.source === 'user' && 'id' in v && typeof v.id === 'string') return { source: 'user', id: v.id, model };
  return model === 'slim' ? { source: 'default', model } : null;
}

// 远处人物姿势固定，按公开模型返回的材质合批。保留原模型网格、法线和 UV，不读贴图像素。
// 把关节的局部变换烘入新几何，近景人物仍由 PlayerHandle.setPose 逐帧驱动。
function crowd(d: Drawing, parent: Node, model: Node, poses: Matrix[]) {
  const { THREE } = d.ctx;
  const batches = new Map<Material, { pos: number[]; normals: number[]; uv: number[]; indices: number[] }>();
  const point = new THREE.Vector3(), normal = new THREE.Vector3(), zero = new THREE.Vector3();
  function collect(node: Node, base: Matrix) {
    if (!node.visible) return;
    if (node.matrixAutoUpdate) node.updateMatrix();
    const local = new THREE.Matrix4().copy(base).multiply(node.matrix);
    for (const child of node.children) collect(child, local);
    if (!(node instanceof THREE.Mesh) || Array.isArray(node.material)) return;
    const g = node.geometry;
    const position = g.getAttribute('position'), direction = g.getAttribute('normal'), uv = g.getAttribute('uv');
    if (!position || !direction || !uv) return;
    const index = g.getIndex();
    const batch = batches.get(node.material) ?? { pos: [], normals: [], uv: [], indices: [] };
    batches.set(node.material, batch);
    const matrix = new THREE.Matrix4();
    for (const pose of poses) {
      matrix.copy(pose).multiply(local);
      zero.set(0, 0, 0).applyMatrix4(matrix);
      const offset = batch.pos.length / 3;
      for (let i = 0; i < position.count; i++) {
        point.set(position.getX(i), position.getY(i), position.getZ(i)).applyMatrix4(matrix);
        normal.set(direction.getX(i), direction.getY(i), direction.getZ(i)).applyMatrix4(matrix).sub(zero).normalize();
        batch.pos.push(point.x, point.y, point.z);
        batch.normals.push(normal.x, normal.y, normal.z);
        batch.uv.push(uv.getX(i), uv.getY(i));
      }
      const count = index?.count ?? position.count;
      for (let i = 0; i < count; i++) batch.indices.push(offset + (index ? index.getX(i) : i));
    }
  }
  collect(model, new THREE.Matrix4());
  for (const [material, batch] of batches) {
    const mesh = d.keep(new THREE.BufferGeometry());
    mesh.setAttribute('position', new THREE.BufferAttribute(new Float32Array(batch.pos), 3));
    mesh.setAttribute('normal', new THREE.BufferAttribute(new Float32Array(batch.normals), 3));
    mesh.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(batch.uv), 2));
    mesh.setIndex(batch.indices);
    parent.add(new THREE.Mesh(mesh, material));
  }
}

export function flightAt(f: number) {
  return {
    spread: lerpKeys([[0, .16], [42, .23], [85, .12], [142, .17]], f),
    x: lerpKeys([[0, 366], [10, 399], [18, 421], [26, 432], [34, 429], [43, 415], [53, 399],
      [61, 381], [71, 365], [82, 348], [97, 320], [108, 301], [117, 285], [128, 281], [142, 300]], f),
    y: lerpKeys([[0, 194], [12, 180], [25, 160], [38, 155], [50, 162], [63, 179], [83, 186],
      [101, 181], [116, 177], [128, 183], [142, 181]], f),
    roll: lerpKeys([[0, 4], [11, 30], [23, 42], [36, 44], [46, 31], [59, 9], [73, -9],
      [90, -23], [118, -27], [142, -17]], f),
    pitch: lerpKeys([[0, 113], [21, 102], [42, 85], [57, 89], [82, 94], [114, 99], [142, 89]], f),
  };
}

const GLIDE: PlayerPose = {
  elytraSpread: .18, headPitch: -41,
  parts: { rightArm: { z: 53 }, leftArm: { z: -53 }, rightLeg: { x: 7 }, leftLeg: { x: -7 } },
};

export async function flight(d: Drawing, parent: Node) {
  const { ctx } = d;
  const { params, resources, THREE } = ctx;
  const layer = d.group(parent);
  const distant = d.group(layer, 0, 0, -130);
  const wings = bool(params.wings, true)
    ? await resources.texture('minecraft:entity/equipment/wings/elytra', { optional: true }) : null;
  const models = await Promise.all(['skin', 'wingSkin', 'thirdSkin', 'fourthSkin'].map(async (key, index) => {
    const player = await resources.player(playerSkin(params[key]), {
      optional: true, armor: wings ? { chest: 'elytra' } : undefined, pose: GLIDE,
    });
    const pivot = d.group(layer);
    if (player) {
      player.object.position.y = -1.64;
      pivot.add(player.object);
    }
    const name = d.label(layer, `player${index + 1}`, 0, 0, {
      width: [98, 49, 31, 41][index]!, height: [17.8, 9.4, 7.2, 8.2][index]!,
      color: '#ffefbd', shadow: true, fit: true,
    });
    name.holder.visible = Boolean(player);
    return { player, pivot, name };
  }));
  const far = models[1]!.player;
  if (far) {
    const rng = ctx.random('gliders');
    const marks = Array.from({ length: 77 }, () => {
      const pose = new THREE.Object3D();
      const x = rng.range(-334, 334);
      const y = rng.range(-187, 165);
      pose.rotation.set(rng.range(1.04, 2.18), rng.range(-1.3, 1.3), rng.range(-1.7, 1.7), 'ZYX');
      pose.scale.setScalar(rng.range(2.3, 5.1) * (1 + Math.abs(x) / 325));
      pose.position.set(x, -y, rng.range(-14, 14));
      pose.updateMatrix();
      return pose.matrix;
    });
    crowd(d, distant, far.object, marks);
  }
  function pilot(i: number, x: number, y: number, size: number, pitch: number, roll: number, yaw: number) {
    const { player, pivot, name } = models[i]!;
    if (!player) return;
    pivot.position.set(x, -y, i === 0 ? 117 : 0);
    pivot.rotation.set(pitch * DEG, yaw * DEG, roll * DEG, 'ZYX');
    pivot.scale.setScalar(size);
    name.holder.position.set(x, -y + size * (i === 0 ? .49 : .59), 221);
    name.holder.rotation.z = -0.08;
    name.holder.scale.setScalar(size / [106, 66, 33, 49][i]!);
  }
  return (f: number) => {
    layer.visible = f < 142;
    const main = flightAt(f);
    const t = phase(f, 0, 142);
    const spread = smooth(phase(f, 5, 47));
    distant.visible = f > 5;
    distant.position.set(321 - 15 * t, -156 - 18 * t, -130);
    distant.scale.setScalar(3.3 - 2.25 * spread - .16 * t);
    distant.rotation.z = .07 - .18 * t;
    models[0]!.player?.setPose({
      elytraSpread: main.spread, headPitch: -19 + 12 * Math.sin(f * .051),
      parts: { rightArm: { z: 58, x: 8 }, leftArm: { z: -58, x: -5 }, leftLeg: { x: -7 }, rightLeg: { x: 12 } },
    });
    pilot(0, main.x, main.y, 103 + 12 * t, main.pitch, main.roll, 7);
    pilot(1, lerpKeys([[0, 166], [33, 129], [60, 166], [86, 198], [142, 179]], f),
      lerpKeys([[0, 176], [36, 205], [62, 176], [88, 123], [115, 71], [142, 52]], f),
      19 + 49 * t, 74, -15 + 12 * t, -8);
    pilot(2, 197 + t * 197, lerpKeys([[0, -130], [38, 13], [80, 96], [142, 115]], f),
      31, 25 + 32 * t, -8 + 31 * t, 9);
    pilot(3, 316 + 196 * t, lerpKeys([[0, 404], [35, 253], [60, 239], [100, 226], [142, 214]], f),
      32 + 23 * t, 66, 21, -38);
  };
}

export function jumpAt(f: number) {
  const raise = smooth(phase(f, 300, 323));
  const jump = lerpKeys([[310, 0], [316, 4], [321, 19], [328, 36], [333, 40], [338, 31], [343, 11], [346, 0]], f);
  const tilt = lerpKeys([[296, 0], [309, 2], [317, -9], [324, -13], [332, -8], [340, -4], [348, 2]], f);
  const step = smooth(phase(f, 312, 325)) * (1 - smooth(phase(f, 334, 346)));
  const feet = 326 + 12 * (1 - phase(f, 235, 306)) + 19 * phase(f, 308, 346) - jump;
  const angle = lerpKeys([[286, 12], [301, -13], [307, -21], [313, 10], [318, 23], [325, -4], [335, -22], [347, 7]], f);
  const zoom = phase(f, 304, 346);
  return { x: 365 + 21 * phase(f, 303, 343), feet: feet + 9 * zoom, size: 102 + 37 * zoom, raise, step, tilt, angle };
}

export async function podiumActor(d: Drawing, parent: Node) {
  const { ctx } = d;
  const layer = d.group(parent);
  const pivot = d.group(layer);
  const hero = await ctx.resources.player(playerSkin(ctx.params.skin), { optional: true });
  const rng = ctx.random('spectators');
  if (hero) {
    const poses = Array.from({ length: 32 }, (_, i) => {
      const pose = new ctx.THREE.Object3D();
      pose.scale.setScalar(rng.range(6.5, 10.7));
      pose.rotation.y = rng.range(-.85, .85);
      pose.position.set(i * 21 + rng.range(-4, 4), -340 + rng.range(-3, 3), -91);
      pose.updateMatrix();
      return pose.matrix;
    });
    crowd(d, layer, hero.object, poses);
    pivot.add(hero.object);
  }
  const weaponId = str(ctx.params.weapon, '');
  const gear = hero && weaponId ? await ctx.resources.item(weaponId, { optional: true }) : null;
  const staff = d.group(layer);
  if (gear) {
    const model = gear.single({ view: 'model' });
    model.rotation.z = Math.PI / 4;
    model.scale.setScalar(gear.kind === 'block' ? 31 : 80);
    staff.add(model);
  }
  return (f: number) => {
    layer.visible = f >= 235;
    const pose = jumpAt(f);
    const roll = pose.tilt * DEG;
    pivot.scale.setScalar(pose.size);
    pivot.position.set(pose.x + Math.sin(roll) * 106, -pose.feet, 87);
    pivot.rotation.set(-.08, -.16, roll, 'ZYX');
    hero?.setPose({
      headPitch: pose.angle, headYaw: 6 - 16 * pose.step,
      parts: {
        rightArm: { x: -20 * pose.raise, z: 6 + 165 * pose.raise },
        leftArm: { x: -6 - 13 * pose.step, z: -11 - 4 * pose.step },
        rightLeg: { x: -48 * pose.step, z: 6 + 7 * pose.step },
        leftLeg: { x: 12 * pose.step, z: -4 },
      },
    });
    // 长柄从上方落入右手；用与抬臂相同的枢轴、转角和比例求握持点。
    staff.visible = Boolean(gear) && f >= 321;
    const catchUp = smooth(phase(f, 321, 333));
    const grip = staff.position.set(-.43, 1.76, .22);
    pivot.localToWorld(grip);
    // 上面得到的是合成坐标，转回直播窗的局部坐标。
    const factor = parent.scale.x;
    staff.position.set((grip.x - parent.position.x) / factor, (grip.y - parent.position.y) / factor + 162 * (1 - catchUp), 125);
    staff.scale.set(.78, 2.65, 1);
    staff.rotation.z = -.06 + .27 * (1 - catchUp) + .16 * Math.sin((f - 332) * .16);
  };
}
