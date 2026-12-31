// “大片画风”：选画风、角色、场景和构图，直接生成一份灯光、镜头、姿势都配好的封面（docs/cover-maker.md）。
// 产物是普通图层，进封面工作区以后每样都能改。构图和场景都是自己设计的，材质从用户的资源栈取。
import type { SkinValue } from '@allay/template-sdk';
import { COVER_DURATION } from './cover';
import { studioSet } from './cover-materials';
import type { FrameSize } from './cover-framing';
import { coverSkin } from './cover-poses';
import { SetBuilder, type Part, type Point } from './cover-set';
import { lettering, type LetteringId } from './cover-type';
import { ANIMATION_FORMAT_VERSION, ANIMATION_KIND, AnimationDocSchema, type AnimationDoc, type AnimProp } from './schema';
import { stageSize } from './stage-geometry';

export const CINEMATIC_SCENES = {
  meadow: ['hill', 'lake', 'blossom'],
  cave: ['shaft', 'crystal', 'lava'],
  studio: ['sky', 'coral', 'lemon'],
} as const;
export const CINEMATIC_STYLES = ['meadow', 'cave', 'studio'] as const;
export type CinematicStyle = (typeof CINEMATIC_STYLES)[number];
export type CinematicScene = (typeof CINEMATIC_SCENES)[CinematicStyle][number];
export const MAX_CAST = 4;
export const SHOT_COUNT = 4;
export const POSE_SETS = 3;

export interface CinematicSpec {
  style: CinematicStyle;
  scene: CinematicScene;
  /** 0 – SHOT_COUNT − 1 */
  shot: number;
  /** 0 – POSE_SETS − 1 */
  pose: number;
  skins: readonly SkinValue[];
  title: string;
}

type Pose = Partial<Record<AnimProp, number>>;
type Label = (key: string) => string;
const rad = (d: number) => (d * Math.PI) / 180;
const UNIT = 100;
/** 人物高 1.875 格，图层原点在正中 */
const TALL = 1.875;

// 手都不举到脸前面：每个姿势、每个镜头方向都要露出完整的脸
const RUN: Pose = { headX: -6, rightArmX: 48, rightArmZ: 10, rightElbow: 50, leftArmX: -52, leftArmZ: -10, leftElbow: 46, rightLegX: -52, rightKnee: 38, leftLegX: 38, leftKnee: 46, rotX: 7 };
const STRIDE: Pose = { headX: -4, rightArmX: -28, rightArmZ: 9, rightElbow: 18, leftArmX: 28, leftArmZ: -9, leftElbow: 14, rightLegX: 26, rightKnee: 20, leftLegX: -28, leftKnee: 8 };
const RELAX: Pose = { headX: -3, headZ: 3, rightArmX: 5, rightArmZ: 9, leftArmX: -6, leftArmZ: -9, rightElbow: 10, leftElbow: 12, rightLegZ: 4, leftLegZ: -5, leftLegX: -7 };
const HIPS: Pose = { headX: -5, headZ: -4, rightArmX: 14, rightArmZ: 44, rightElbow: 84, rightArmY: 46, leftArmX: 5, leftArmZ: -10, leftElbow: 14, rightLegZ: 6, leftLegZ: -7 };
const HAIL: Pose = { headX: -7, headZ: 6, rightArmX: -8, rightArmZ: 138, rightElbow: 8, leftArmX: 8, leftArmZ: -14, leftElbow: 16, rightLegZ: 5, leftLegZ: -6 };
const LEAP: Pose = { headX: -10, rightArmX: -20, rightArmZ: 122, leftArmX: -14, leftArmZ: -112, rightLegX: -58, rightKnee: 66, leftLegX: 26, leftKnee: 40 };
const OPEN: Pose = { headX: -8, rightArmX: -14, rightArmZ: 58, rightElbow: 16, leftArmX: -12, leftArmZ: -54, leftElbow: 18, rightLegZ: 6, leftLegZ: -6, rightLegX: 8 };
const HOIST: Pose = { headX: -4, headZ: -3, rightArmX: -88, rightArmY: 66, leftArmX: 10, leftArmZ: -16, leftElbow: 18, rightLegX: -20, rightKnee: 18, leftLegX: 16 };
const CARRY: Pose = { headX: -2, headZ: 3, rightArmX: 16, rightArmZ: 20, leftArmX: -8, leftArmZ: -20, leftElbow: 30, rightLegZ: 5, leftLegZ: -6, rightLegX: -12, rightKnee: 14 };
const LOOK: Pose = { headX: -9, headY: -8, rightArmX: 12, rightArmZ: 11, leftArmX: -16, leftArmZ: -13, leftElbow: 28, rightLegX: 12, leftLegX: -14, leftKnee: 8 };

interface Shot {
  /** 镜头绕人物转多少、俯仰、倾斜（度）；短边的视角 */
  yaw: number;
  pitch: number;
  roll: number;
  fov: number;
  /** 人物（几个人时是整组）占画面高度的比例；有标题时让出标题那一条 */
  fill: number;
  /** 近景从脚往上多高处截断（格） */
  cut?: number;
  /** 人物在画面里偏左（负）偏右多少，画宽的比例；竖版居中 */
  shift: number;
  /** 三套姿势，每套按角色顺序取 */
  poses: readonly (readonly Pose[])[];
  /** 离地 */
  lift?: number;
  turn: number;
}

const SHOTS: Record<CinematicStyle, readonly Shot[]> = {
  meadow: [
    { yaw: -16, pitch: 5, roll: -7, fov: 40, fill: 0.66, shift: 0.1, turn: -10, poses: [[RUN, LEAP, STRIDE, RUN], [STRIDE, RUN, HAIL, STRIDE], [LEAP, RUN, LEAP, STRIDE]] },
    { yaw: 20, pitch: -5, roll: 0, fov: 34, fill: 0.6, shift: -0.2, turn: 12, poses: [[HAIL, RELAX, HIPS, OPEN], [OPEN, HAIL, RELAX, HIPS], [HIPS, OPEN, HAIL, RELAX]] },
    { yaw: 10, pitch: -2, roll: 3, fov: 30, fill: 0.8, cut: 0.62, shift: 0.14, turn: -8, poses: [[RELAX, HIPS, LOOK, OPEN], [HIPS, RELAX, OPEN, LOOK], [LOOK, OPEN, RELAX, HIPS]] },
    { yaw: -30, pitch: 11, roll: 5, fov: 44, fill: 0.62, shift: -0.12, lift: 0.55, turn: 14, poses: [[LEAP, LEAP, RUN, LEAP], [RUN, LEAP, LEAP, RUN], [OPEN, LEAP, OPEN, LEAP]] },
  ],
  cave: [
    { yaw: -14, pitch: 6, roll: -3, fov: 42, fill: 0.68, shift: 0.14, turn: -6, poses: [[HOIST, CARRY, LOOK, OPEN], [CARRY, HOIST, OPEN, LOOK], [LOOK, CARRY, HOIST, OPEN]] },
    { yaw: 16, pitch: -3, roll: 0, fov: 38, fill: 0.62, shift: -0.18, turn: 10, poses: [[LOOK, HOIST, CARRY, STRIDE], [STRIDE, LOOK, HOIST, CARRY], [OPEN, STRIDE, LOOK, HOIST]] },
    { yaw: 8, pitch: 1, roll: 2, fov: 30, fill: 0.82, cut: 0.6, shift: 0.14, turn: -10, poses: [[CARRY, LOOK, OPEN, CARRY], [HOIST, CARRY, LOOK, OPEN], [LOOK, CARRY, OPEN, LOOK]] },
    { yaw: -8, pitch: 10, roll: 5, fov: 48, fill: 0.66, shift: -0.1, turn: 8, poses: [[RUN, HOIST, STRIDE, LOOK], [STRIDE, RUN, HOIST, LOOK], [HOIST, RUN, LOOK, STRIDE]] },
  ],
  studio: [
    { yaw: 0, pitch: -3, roll: 0, fov: 22, fill: 0.72, shift: 0, turn: 0, poses: [[HIPS, RELAX, HAIL, STRIDE], [RELAX, HIPS, OPEN, HAIL], [HAIL, OPEN, RELAX, HIPS]] },
    { yaw: 0, pitch: 4, roll: -5, fov: 32, fill: 0.64, shift: 0.14, lift: 0.4, turn: -14, poses: [[LEAP, RUN, LEAP, RUN], [RUN, LEAP, RUN, LEAP], [OPEN, LEAP, RUN, LEAP]] },
    { yaw: 0, pitch: -1, roll: 0, fov: 22, fill: 0.8, cut: 0.75, shift: -0.2, turn: 12, poses: [[RELAX, HIPS, LOOK, OPEN], [HIPS, LOOK, RELAX, OPEN], [LOOK, RELAX, HIPS, OPEN]] },
    { yaw: 0, pitch: -14, roll: 0, fov: 28, fill: 0.72, shift: 0, turn: 0, poses: [[STRIDE, STRIDE, RELAX, STRIDE], [OPEN, HAIL, HIPS, RELAX], [HAIL, STRIDE, HAIL, STRIDE]] },
  ],
};

/** 一个角色连手带工具往画面左、右、上伸多远（格）。面朝镜头，自己的右手在画面左边 */
interface Reach { left: number; right: number; top: number }
const ARM = 0.7;
function reachOf(pose: Pose): Reach {
  const side = (z = 0) => Math.max(0.47, 0.35 + ARM * Math.abs(Math.sin(rad(z))) + 0.12 * Math.abs(Math.cos(rad(z))));
  const top = (z = 0) => (Math.abs(z) > 90 ? 1.42 + ARM * Math.abs(Math.cos(rad(z))) + 0.12 : 0);
  // 举着镐：手往侧前方伸，镐头再高出一截
  if (pose === HOIST) return { left: 1.3, right: side(pose.leftArmZ), top: 2.5 };
  return { left: side(pose.rightArmZ), right: side(pose.leftArmZ), top: Math.max(TALL, top(pose.rightArmZ), top(pose.leftArmZ)) };
}

/** 四个人横排时收一收手臂 */
function ease(pose: Pose): Pose {
  if (pose === HOIST) return CARRY;
  const arm = (z = 0) => Math.sign(z) * (Math.abs(z) > 90 ? 150 : Math.min(Math.abs(z), 24));
  return { ...pose, rightArmZ: arm(pose.rightArmZ), leftArmZ: arm(pose.leftArmZ) };
}
/** 竖版几个人并排时手臂贴身，人才能大；举起来会挤着脸，改成跑步的摆臂 */
function tuck(pose: Pose): Pose {
  if (pose === HOIST) return CARRY;
  if (pose === HIPS) return LOOK;
  const near = (z = 0) => Math.sign(z) * Math.min(Math.abs(z), 8);
  const { rightArmX, rightElbow, leftArmX, leftElbow } = RUN;
  return {
    ...pose, rightArmZ: near(pose.rightArmZ), leftArmZ: near(pose.leftArmZ),
    ...(Math.abs(pose.rightArmZ ?? 0) > 90 && { rightArmX, rightElbow, rightArmZ: 8 }),
    ...(Math.abs(pose.leftArmZ ?? 0) > 90 && { leftArmX, leftElbow, leftArmZ: -8 }),
  };
}

/** 站位：每排从左到右是第几个角色。竖版三四个人分两排，后排站高一级，脸从前排头顶露出来 */
const ROWS = {
  wide: [[[0]], [[0, 1]], [[1, 0, 2]], [[2, 0, 1, 3]]],
  tall: [[[0]], [[0, 1]], [[0], [1, 2]], [[0, 1], [2, 3]]],
} as const;
const DEPTH = [0.2, 0, -0.2, -0.25];
const BACK_ROW = { depth: -0.7, rise: [0, 0, 0.6, 1] } as const;
/** 相邻两人的空隙：横版、竖版、竖版三人的后排（中间要露出主角的头） */
const GAP = { wide: 0.1, tall: 0.02, split: 0.4 } as const;

export interface Box { left: number; right: number; bottom: number; top: number }
export interface CinematicFrame {
  camera: { x: number; y: number; z: number; pitch: number; yaw: number; roll: number; fov: number };
  /** 每个角色头中心的世界坐标（格） */
  heads: Point[];
  eye: Point;
  /** 每个角色脚下的世界坐标（格），和沿画面横向的位置 */
  feet: Point[];
  across: number[];
  poses: Pose[];
  /** 这个姿势拿着工具好不好看：手在身前时工具会盖住胸口和脸 */
  tools: boolean[];
  /** 后排脚下的台子有多高，没有是 0 */
  ledge: number;
  /** 每张脸、每个人（连手带工具）在画面上的框，画布坐标，原点在中心、y 朝上 */
  faces: Box[];
  bodies: Box[];
  /** 每个人从脚到头顶在画面上多高 */
  heights: number[];
  title: Title | null;
}
interface Title { text: string; size: number; x: number; y: number; width: number; box: Box }

type FrameSpec = Pick<CinematicSpec, 'style' | 'shot' | 'pose' | 'title'> & { cast: number };

/** 先给标题留出头顶一条，再按人物的外框定镜头：横版竖版走同一条算法，脸和身体都不会被标题压住 */
export function frameCinematic(spec: FrameSpec, output: FrameSize): CinematicFrame {
  const shot = SHOTS[spec.style][spec.shot]!;
  // 仰拍时镜头会碰到地面，放平一些再试
  let best: ReturnType<typeof aim> | null = null;
  // 竖版分两排时，仰拍后排会被前排挡住，俯拍太多人又显得小
  const deep = output.height > output.width && spec.cast > 2;
  const level = deep ? Math.max(spec.cast > 3 ? -2 : -6, Math.min(spec.cast > 3 ? 0 : 90, shot.pitch)) : shot.pitch;
  for (const flat of [1, 0.6, 0.3, 0]) {
    const next = aim(spec, shot, level * flat, output);
    if (!best || next.miss < best.miss - 1) best = next;
    if (best.miss < 4) break;
  }
  return best!.frame;
}

function aim(spec: FrameSpec, shot: Shot, pitch: number, output: FrameSize): { frame: CinematicFrame; miss: number } {
  const { width, height } = stageSize(output);
  const tall = height > width;
  const n = spec.cast;
  const crowd = tall && n > 1;
  const [yaw, roll] = tall ? [shot.yaw * (n > 2 ? 0.4 : 0.7), shot.roll * (crowd ? 0.3 : 0.5)] : [shot.yaw, shot.roll];
  const half = Math.tan(rad(shot.fov) / 2);
  // 短边的视角固定，长边跟着画幅变
  const vertical = tall ? Math.min(half * (height / width), Math.tan(rad(26))) : half;
  const focal = height / 2 / vertical;
  const [y, p, r] = [rad(yaw), rad(pitch), rad(roll)];
  const back: Point = [Math.sin(y) * Math.cos(p), -Math.sin(p), Math.cos(y) * Math.cos(p)];
  const right0: Point = [Math.cos(y), 0, -Math.sin(y)];
  const up0: Point = [Math.sin(y) * Math.sin(p), Math.cos(p), Math.cos(y) * Math.sin(p)];
  const spin = (a: number, b: number): Point => [0, 1, 2].map((i) => a * right0[i]! + b * up0[i]!) as Point;
  const right = spin(Math.cos(r), Math.sin(r)), up = spin(-Math.sin(r), Math.cos(r));

  const poses = Array.from({ length: n }, (_, i) => { const pose = shot.poses[spec.pose]![i]!; return crowd ? tuck(pose) : n > 3 ? ease(pose) : pose; });
  const tools = shot.poses[spec.pose]!.slice(0, n).map((pose) => pose === HOIST || pose === CARRY);
  const reaches = poses.map(reachOf);
  const feet: Point[] = [], across: number[] = [];
  const rows: readonly (readonly number[])[] = ROWS[tall ? 'tall' : 'wide'][n - 1]!;
  const rise = BACK_ROW.rise[n - 1]!;
  rows.forEach((row, line) => {
    // 按各自伸出去的手依次排开，再整排居中
    const gap = !tall ? GAP.wide : line && n === 3 ? GAP.split : GAP.tall;
    let at = 0;
    const spots = row.map((who, k) => {
      if (k > 0) at += reaches[row[k - 1]!]!.right + gap + reaches[who]!.left;
      return at;
    });
    const middle = (spots.at(-1)! + reaches[row.at(-1)!]!.right - reaches[row[0]!]!.left) / 2;
    row.forEach((who, k) => {
      const u = spots[k]! - middle, depth = line ? BACK_ROW.depth : n > 1 ? DEPTH[who]! : 0;
      across[who] = u;
      feet[who] = [u * right0[0] + depth * Math.sin(y), (shot.lift ?? 0) * (who && !line ? 0.8 : 1) + (line ? rise : 0), u * right0[2] + depth * Math.cos(y)];
    });
  });

  const dot = (a: Point, b: Point) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
  const see = (eye: Point, at: Point) => {
    const d: Point = [at[0] - eye[0], at[1] - eye[1], at[2] - eye[2]];
    const k = focal / Math.max(0.05, -dot(d, back));
    return { x: dot(d, right) * k, y: dot(d, up) * k, k };
  };
  const span = (points: readonly { x: number; y: number }[]): Box => ({
    left: Math.min(...points.map((q) => q.x)), right: Math.max(...points.map((q) => q.x)), bottom: Math.min(...points.map((q) => q.y)), top: Math.max(...points.map((q) => q.y)),
  });
  const body = (eye: Point, i: number, low: number) => {
    const [x, base, z] = feet[i]!, { left, right: out, top } = reaches[i]!;
    return span([-left, out].flatMap((u) => [low, top].map((h) => see(eye, [x + u * right0[0], base + h, z + u * right0[2]]))));
  };

  const title = setTitle(spec.title, output);
  const margin = Math.min(width, height) * 0.055;
  const ceiling = title ? title.box.bottom - margin * 0.4 : height / 2 - margin;
  const fit = (low: number) => {
    const floor = -height / 2 + (low ? 0 : height * (tall ? 0.07 : 0.05));
    const room = ceiling - floor;
    const [wide, high] = [width * (tall ? 0.99 : 0.9), Math.min(shot.fill * height, room)];
    let distance = 7, a = 0, b = 0, off = 0;
    let eye: Point = [0, 0, 0], box: Box = { left: 0, right: 0, bottom: 0, top: 0 };
    for (let i = 0; i < 40; i++) {
      const lift = 1 + back[1] * distance + right[1] * a + up[1] * b;
      if (lift < 0.3) b += (0.3 - lift) / up[1];
      eye = [0, 1, 2].map((k) => (k === 1 ? 1 : 0) + back[k]! * distance + right[k]! * a + up[k]! * b) as Point;
      box = span(poses.map((_, who) => body(eye, who, low)).flatMap((q) => [{ x: q.left, y: q.bottom }, { x: q.right, y: q.top }]));
      const [w, h] = [box.right - box.left, box.top - box.bottom];
      const edge = Math.max(0, width * 0.47 - w / 2);
      const goalX = tall ? 0 : Math.max(-edge, Math.min(edge, shot.shift * (n > 2 ? 0.3 : 1) * width));
      const goalY = floor + h / 2 + (low ? 0 : (room - h) * 0.42);
      off = (box.top + box.bottom) / 2 - goalY;
      const k = focal / distance;
      a += ((box.left + box.right) / 2 - goalX) / k;
      b += off / k;
      distance *= Math.max(w / wide, h / high);
    }
    return { eye, box, miss: Math.abs(off) };
  };
  // 近景人一多就宽得占满画面，剩下大片空着，改成全身
  let shown = fit(shot.cut ?? 0);
  if (shot.cut && shown.box.top - shown.box.bottom < Math.min(0.62 * height, ceiling + height / 2 - 1)) shown = fit(0);
  const { eye, miss } = shown;

  const heads = feet.map(([x, base, z]): Point => [x, base + 1.64, z]);
  const faces = heads.map((head) => {
    const { x, y: top, k } = see(eye, head), size = 0.32 * k;
    return { left: x - size, right: x + size, bottom: top - size, top: top + size };
  });
  return {
    miss,
    frame: {
      camera: { x: eye[0] * UNIT, y: eye[1] * UNIT, z: eye[2] * UNIT - focal, pitch, yaw, roll, fov: (Math.atan(vertical) * 360) / Math.PI },
      heads, eye, feet, across, poses, tools, ledge: rows.length > 1 && !shot.lift ? rise : 0, faces,
      bodies: feet.map((_, i) => body(eye, i, 0)),
      heights: feet.map(([x, base, z]) => see(eye, [x, base + TALL, z]).y - see(eye, [x, base, z]).y),
      title,
    },
  };
}

const units = (text: string) => [...text].reduce((n, c) => n + (/[\u2E80-\uFFEF]/.test(c) ? 1 : 0.56), 0);

/** 按画幅换行：有空格的在空格处断，中文按字数对半分 */
export function wrapTitle(title: string, limit: number): string[] {
  const text = title.trim().replace(/\s+/g, ' ');
  if (!text) return [];
  const count = Math.min(3, Math.max(1, Math.ceil(units(text) / limit)));
  const words = text.includes(' ') ? text.split(' ').map((w, i) => (i ? ' ' + w : w)) : [...text];
  const lines: string[] = [''];
  const goal = units(text) / count;
  for (const word of words) {
    const last = lines.length - 1;
    if (lines[last] && lines.length < count && units(lines[last]!) + units(word) / 2 > goal) lines.push(word);
    else lines[last] += word;
  }
  return lines.map((l) => l.trim());
}

/** 标题固定放在头顶那一条，太长就换行、缩小；取景时人物让开它 */
function setTitle(title: string, output: FrameSize): Title | null {
  const { width, height } = stageSize(output);
  const tall = height > width;
  const lines = wrapTitle(title, tall ? 6 : 13);
  if (!lines.length) return null;
  const longest = Math.max(...lines.map(units));
  const size = Math.min(tall ? 220 : 200, (width * 0.88) / longest, (height * (tall ? 0.2 : 0.25)) / (lines.length * 1.16));
  const [w, h] = [longest * size * 1.06, lines.length * size * 1.16];
  const y = height / 2 - Math.min(width, height) * 0.055 - h / 2;
  return { text: lines.join('\n'), size: Math.round(size / 1.08) / 10, x: 0, y: Math.round(y), width: Math.round(w), box: { left: -w / 2, right: w / 2, bottom: y - h / 2, top: y + h / 2 } };
}

function random(seed: number) {
  let s = seed;
  return () => { s = (Math.imul(s, 1664525) + 1013904223) >>> 0; return s / 2 ** 32; };
}

const GRASS = '#F4FF52';

/** 树冠：一块主体，外面错开着贴一圈大小不同的块，每块颜色差一两档 */
function crown(s: SetBuilder, leaf: string, [x, y, z]: Point, [w, h, d]: Point, colors: readonly string[], seed: number, bumps = 9) {
  const next = random(seed);
  const put = (p: Point, count: Point, size: number, color: string) => {
    s.grid(leaf, p, count, 'tree', { emission: 0.14 }, size).color = color;
  };
  put([x, y, z], [w, h, d], 1, colors[0]!);
  for (let i = 0; i < bumps; i++) {
    const k = [1, 2, 2, 1][i % 4]!;
    const p: Point = [x + (next() - 0.5) * w, y + (next() - 0.4) * h, z + (next() - 0.3) * d];
    if (i % 3 === 0) p[1] = y + h / 2 + k / 2 - 0.5;
    else if (i % 3 === 1) p[2] = z + d / 2 + k / 2 - 0.5;
    else p[0] = x + (next() < 0.5 ? -1 : 1) * (w / 2 + k / 2 - 0.5);
    put(p, [1, 1, 1], k * 1.001, colors[1 + (i % (colors.length - 1))]!);
  }
}

const LEAVES = ['#CFEA3C', '#E4FF52', '#B7D630', '#9CC02C'];
const AUTUMN = ['#FF9A3C', '#FFB04E', '#EE8430', '#E8B040'];
const PINK = ['#FFF4F8', '#FFFFFF', '#FBCFE1', '#EFB2CC'];

function tree(s: SetBuilder, at: Point, height: number, size: Point, seed: number, leaf = 'oak_leaves', log = 'oak_log', colors: readonly string[] = LEAVES) {
  s.grid(log, [at[0], at[1] + height / 2, at[2]], [1, height, 1], 'tree');
  crown(s, leaf, [at[0], at[1] + height + size[1] / 2 - 0.6, at[2]], size, colors, seed);
}

const turf = (s: SetBuilder, p: Point, count: Point, color = GRASS) => {
  const layer = s.grid('grass_block', p, count, 'floor');
  layer.color = color;
  // 略大于格距，相邻两块叠上一点，缝里不会露出被太阳照亮的侧面
  layer.size = (layer.size as number) * 1.002;
};
/** 土坡：上面一层草，下面是土 */
function terrace(s: SetBuilder, [x, top, z]: Point, [w, h, d]: Point) {
  if (h > 1) s.grid('dirt', [x, top - 1 - (h - 1) / 2, z], [w, h - 1, d], 'floor');
  turf(s, [x, top - 0.5, z], [w, 1, d]);
}
/** 深处透光的厅：高低前后错开的石柱，光从中间打在朝向镜头的面上 */
function hall(s: SetBuilder, blocks: readonly string[], seed: number) {
  const next = random(seed);
  for (let i = -5; i <= 5; i++) {
    const rise = 1 + Math.floor(next() * (Math.abs(i) < 2 ? 2 : 5)), drop = 1 + Math.floor(next() * (Math.abs(i) < 2 ? 2 : 4));
    s.grid(blocks[(i + 5) % blocks.length]!, [i * 2, rise / 2, -14.5 - next() * 3], [2, rise, 2]);
    s.grid(blocks[(i + 6) % blocks.length]!, [i * 2, 7 - drop / 2, -13.5 - next() * 3.4], [2, drop, 2]);
  }
  s.grid(blocks[0]!, [0, 3, -19.5], [24, 9, 1]);
}
function flower(s: SetBuilder, id: string, x: number, z: number, size = 0.7, y = 0) {
  s.grid(id, [x, y + size / 2, z], [1, 1, 1], 'garden', { rotY: 20 + x * 40 }, size);
}

function sunlight(s: SetBuilder, color: string, intensity: number, rotX: number, rotZ: number, castShadow = false) {
  s.layers.push({ id: s.next(), parent: s.id, name: s.label('anim.scene3d.kinds.directional'), type: 'light', kind: 'directional', color, castShadow,
    shadowDistance: 5200, props: { intensity, rotX, rotZ } });
}
function spot(s: SetBuilder, color: string, intensity: number, [x, y, z]: Point, rotX: number, rotZ: number, angle: number, range: number) {
  s.layers.push({ id: s.next(), parent: s.id, name: s.label('anim.scene3d.kinds.spot'), type: 'light', kind: 'spot', color, angle, softness: 0.7, range: range * UNIT,
    castShadow: true, props: { x: x * UNIT, y: y * UNIT, z: z * UNIT, rotX, rotZ, intensity } });
}

type Build = (s: SetBuilder) => void;

const meadowBase: Build = (s) => {
  turf(s, [0, -0.5, -4], [44, 1, 42]);
  // 相邻方块的接缝会透出天空，底下垫一整块绿的
  s.grid('lime_concrete', [0, -0.506, -4], [1, 1, 1], 'floor', { scaleX: 44, scaleZ: 42 }).color = '#D8D070';
  // 四周一圈坡和远树，镜头从哪一侧看都有东西
  terrace(s, [-11, 1, -11], [10, 1, 9]);
  terrace(s, [-14, 2, -14], [9, 2, 9]);
  terrace(s, [12, 1, -12], [12, 1, 9]);
  terrace(s, [15, 2, -16], [12, 2, 8]);
  terrace(s, [0, 1, -20], [20, 1, 7]);
  for (const [x, z, seed] of [[-19, -25, 41], [-8, -27, 43], [4, -28, 47], [15, -26, 53], [24, -22, 59]] as const)
    crown(s, 'oak_leaves', [x, 3.4, z], [6, 5, 4], LEAVES, seed, 11);
  sunlight(s, '#FFE28E', 4.2, -36, -50, true);
  sunlight(s, '#FFF0DA', 1.35, 76, 24);
  s.ambient('#EFF0E6', 0.72);
};
const bee = (s: SetBuilder, at: Point, rotY: number, size = 0.7) => s.layers.push({ id: s.next(), parent: s.root, name: s.label('anim.layerTypes.entity') + ' ' + s.layers.length,
  type: 'entity', entity: 'minecraft:bee', action: 'still', size: size * UNIT, props: { ...s.pos(at), rotY } });

const crystalRock = ['smooth_basalt', 'calcite', 'amethyst_block'] as const;
const SCENES: Record<CinematicScene, Build> = {
  hill: (s) => {
    meadowBase(s);
    tree(s, [-6.4, 0, -7], 3, [4, 2, 3], 5);
    tree(s, [7.2, 0, -8.5], 3, [3, 2, 3], 9, 'birch_leaves', 'birch_log', ['#FFFF6A', '#FFFF86', '#EDF060', '#D6E04C']);
    tree(s, [-11.5, 1, -11], 4, [4, 3, 3], 21, 'oak_leaves', 'oak_log', AUTUMN);
    tree(s, [2.8, 1, -18], 3, [4, 2, 3], 33);
    for (const [id, x, z] of [['dandelion', 1.9, 0.5], ['poppy', -1.9, -0.8], ['cornflower', 2.8, -1.4], ['oxeye_daisy', -2.7, 0.3], ['dandelion', -3.4, -2.2], ['poppy', 3.6, 0.1], ['allium', -1.7, 1.1], ['poppy', 1.6, -3], ['oxeye_daisy', 0.7, -4], ['cornflower', -0.9, -3.4]] as const) flower(s, id, x, z);
    bee(s, [-2.6, 2.4, -1.8], 40);
    bee(s, [3, 2.9, -2.6], -40);
    bee(s, [1.2, 3.7, -6], 20);
  },
  lake: (s) => {
    meadowBase(s);
    s.grid('sand', [3, 0.03, -6], [13, 1, 8], 'floor', { scaleY: 0.08 });
    // 一整块压扁的水：按格铺会透出每一格的侧面
    s.grid('water', [3.4, 0.09, -6.2], [1, 1, 1], 'floor', { scaleX: 11, scaleY: 0.09, scaleZ: 6 });
    s.grid('oak_planks', [0.2, 0.22, -4.8], [1, 1, 4], 'floor', { scaleY: 0.16 });
    for (const x of [-0.3, 0.7]) s.grid('oak_fence', [x, 0.45, -6.4], [1, 1, 1], 'prop');
    for (const [x, z, h] of [[8.7, -5, 3], [9.1, -6.2, 2], [-2.6, -8.7, 2], [-1.8, -9.2, 3]] as const) s.grid('sugar_cane', [x, h / 2, z], [1, h, 1], 'garden');
    tree(s, [-6, 0, -5.8], 4, [3, 2, 3], 11, 'birch_leaves', 'birch_log', ['#FFFF6A', '#FFFF86', '#EDF060', '#D6E04C']);
    tree(s, [10.8, 0, -8], 3, [4, 2, 3], 17);
    tree(s, [-9.6, 0, -8], 3, [3, 3, 3], 23);
    for (const [id, x, z] of [['blue_orchid', -2, -0.9], ['oxeye_daisy', 2.3, 0.4], ['blue_orchid', -2.9, 0.4], ['dandelion', 3.2, -1], ['cornflower', -1.6, 1.1]] as const) flower(s, id, x, z);
  },
  blossom: (s) => {
    meadowBase(s);
    const cherry = (at: Point, h: number, size: Point, seed: number) => tree(s, at, h, size, seed, 'cherry_leaves', 'cherry_log', PINK);
    cherry([-5.6, 0, -5.6], 3, [4, 2, 3], 7);
    cherry([6.4, 0, -6.4], 4, [4, 2, 4], 13);
    cherry([1.4, 0, -12.6], 4, [5, 3, 4], 19);
    cherry([-11, 1, -11.4], 4, [4, 3, 4], 29);
    cherry([12.4, 1, -13], 4, [4, 3, 4], 31);
    s.grid('dirt_path', [0.4, 0.02, -5.5], [2, 1, 9], 'floor', { scaleY: 0.06 });
    for (const [x, z] of [[-1.7, -4], [2.5, -6.5]] as const) {
      s.grid('oak_fence', [x, 0.5, z], [1, 1, 1], 'prop');
      s.grid('lantern', [x, 1.45, z], [1, 1, 1], 'prop', { emission: 1.2 });
    }
    for (const [x, z] of [[-2.6, -1], [2.7, 0.2], [-3.4, 0.7], [3.5, -1.8], [-1.7, 1.2], [1.8, -2.6]] as const) s.grid('pink_petals', [x, 0.5, z], [1, 1, 1], 'garden', {}, 1, { flower_amount: '4', facing: 'north' });
  },
  shaft: (s) => {
    s.grid('andesite', [0, -0.5, 0], [16, 1, 36], 'floor');
    s.grid('oak_planks', [-0.2, 0.04, 0], [3, 1, 32], 'floor', { scaleY: 0.1 });
    s.grid('rail', [-0.2, 0.6, -7], [1, 1, 13], 'floor', {}, 1, { shape: 'north_south' });
    // 两边的岩壁一层层退开，顶上错开
    for (const [x, y, z, w, h, d] of [[-7, 2, -2, 4, 5, 8], [-6, 1.5, -9, 3, 4, 7], [-6.6, 4.8, -6, 5, 2, 14], [7.2, 2, -2, 4, 5, 8], [6.2, 1.5, -9.5, 3, 4, 7], [6.8, 4.8, -6, 5, 2, 14], [0, 6.6, -6, 18, 2, 17], [-3, 5.4, -10, 4, 1, 5], [3.4, 5.4, -7, 3, 1, 5]] as const) s.grid('stone', [x, y, z], [w, h, d]);
    s.grid('granite', [-4.4, 0.5, -4], [1, 1, 3]);
    s.grid('granite', [4.4, 0.5, -8], [2, 1, 2]);
    for (const z of [-4.5, -9.5]) {
      s.grid('oak_log', [-3.4, 2, z], [1, 4, 1], 'prop');
      s.grid('oak_log', [3.6, 2, z], [1, 4, 1], 'prop');
      s.grid('oak_planks', [0.1, 4.5, z], [8, 1, 1], 'prop');
    }
    for (const [id, x, y, z] of [['gold_ore', -4.98, 1.5, -5.5], ['gold_ore', -4.98, 2.5, -5.5], ['diamond_ore', 5.2, 1.5, -4.2], ['redstone_ore', -5, 1.5, -1.6], ['lapis_ore', 5.2, 2.5, -2.2], ['diamond_ore', 4.7, 1.5, -9], ['iron_ore', -4.5, 2.5, -8.2], ['gold_ore', 5.2, 3.5, -5.2]] as const) s.grid(id, [x, y, z], [1, 1, 1], 'ore', { emission: 0.12 });
    s.grid('chest', [-3.5, 0.5, -2.6], [1, 1, 1], 'prop', {}, 1, { facing: 'east' });
    s.grid('chest', [3.9, 1.5, -8], [1, 1, 1], 'prop', {}, 1, { facing: 'west' });
    s.grid('lantern', [1.7, 3.5, -4.5], [1, 1, 1], 'prop', { emission: 1.4 }, 1, { hanging: 'true' });
    hall(s, ['stone', 'andesite', 'stone', 'granite'], 37);
    s.lamp('#FFC987', 1.5, [0.4, 3.6, -11.6], 13);
    s.lamp('#FFD08A', 1.2, [1.7, 3, -4.4], 5);
  },
  crystal: (s) => {
    s.grid('smooth_basalt', [0, -0.5, 0], [18, 1, 36], 'floor');
    const next = random(71);
    for (const side of [-1, 1]) for (let i = 0; i < 9; i++) {
      const h = 2 + Math.floor(next() * 4);
      s.grid(crystalRock[i % 3]!, [side * (4.6 + next() * 2.6), h / 2, 0.5 - i * 1.7], [2, h, 2]);
    }
    for (let i = 0; i < 8; i++) s.grid(crystalRock[(i + 1) % 3]!, [(next() - 0.5) * 13, 6.6 - next() * 1.2, -2.6 - i * 1.6], [4, 2, 2]);
    s.grid('smooth_basalt', [0, 7.8, -6], [20, 1, 18]);
    for (const [x, y, z, size, turn] of [[-3.2, 0, -2.4, 1.2, 0], [3.4, 0, -2.8, 1.5, 30], [2.5, 0, -6.4, 1.3, 60], [-2.2, 0, -7, 1.7, 15], [4, 0, -0.9, 0.9, 45], [-3.8, 0, -0.6, 0.9, 70]] as const)
      s.grid('amethyst_cluster', [x, y + size / 2, z], [1, 1, 1], 'ore', { rotY: turn, emission: 0.7 }, size, { facing: 'up' });
    hall(s, ['calcite', 'amethyst_block', 'smooth_basalt'], 83);
    s.lamp('#D49CFF', 1.6, [0.6, 3.6, -11.4], 13);
    s.lamp('#B070FF', 2.4, [-3.4, 1.6, -4], 5);
    s.lamp('#8FB4FF', 1.8, [3.7, 1.8, -5], 5);
  },
  lava: (s) => {
    s.grid('blackstone', [0, -0.5, 7.5], [14, 1, 20], 'floor');
    s.grid('lava', [0, -0.62, -10.5], [26, 1, 16], 'lava', { emission: 0 }).color = '#A8863A';
    const next = random(97);
    for (const side of [-1, 1]) for (let i = 0; i < 8; i++) {
      const h = 2 + Math.floor(next() * 5);
      s.grid(i % 2 ? 'blackstone' : 'basalt', [side * (5.4 + next() * 3), h / 2 - 0.5, 1 - i * 2.2], [2, h, 2]);
    }
    for (const [x, z, w, d] of [[-2.4, -8, 3, 2], [3, -10, 2, 3], [0.2, -13, 4, 2]] as const) s.grid('magma_block', [x, -0.3, z], [w, 1, d], 'lava', { emission: 0.1 });
    for (const [x, z] of [[-5.4, -14], [5.8, -13]] as const) s.grid('lava', [x, 2.5, z], [1, 7, 1], 'lava', { emission: 0.2 }).color = '#C8A044';
    for (let i = 0; i < 7; i++) s.grid(i % 2 ? 'basalt' : 'blackstone', [(next() - 0.5) * 14, 6.4 + next(), -2 - i * 2], [4, 2, 3]);
    s.grid('blackstone', [0, 8, -7], [24, 1, 20]);
    s.grid('blackstone', [0, 3, -19], [26, 11, 1]);
    for (const [x, y, z] of [[-4.6, 1.5, -2.2], [4.9, 0.5, -3.2], [-4.9, 0.5, 0.2]] as const) s.grid('gilded_blackstone', [x, y, z], [1, 1, 1], 'ore', { emission: 0.2 });
    s.lamp('#FFBE6A', 7, [0, 1.6, -9], 12);
    s.lamp('#FF9A48', 3, [-4.4, 1.4, -5], 6);
    s.lamp('#FF9A48', 3, [4.6, 1.4, -5], 6);
  },
  sky: () => undefined,
  coral: () => undefined,
  lemon: () => undefined,
};

type Look = NonNullable<Extract<Part, { type: 'group' }>['look']>;
const CAVE_LIGHT = {
  shaft: { fog: '#14151A', ambient: '#8E9CB4', key: '#FFEAC8', rim: '#FFD79A', beam: [[1.9, 5.5, -8.3], -16, -34], air: 1, power: 30 },
  crystal: { fog: '#1B1230', ambient: '#9C92D8', key: '#FFEFFA', rim: '#E6A8FF', beam: [[2.4, 5.5, -6.6], -14, -34], air: 0.9, power: 27 },
  lava: { fog: '#260B06', ambient: '#9A7890', key: '#FFE6D2', rim: '#FF9446', beam: [[4.2, 5.5, -6.4], -36, -36], air: 0.42, power: 9 },
} as const;
/** 背景色、地面色 */
const BACKDROP = { sky: ['#A6E4F8', '#7AD6FA'], coral: ['#FFB9A3', '#FF947C'], lemon: ['#FFE58C', '#FFCB4A'] } as const;

/** 画风定下的天空、雾、净面和主光；distance 是镜头到人物的距离，雾从人物后面才开始 */
function dress(s: SetBuilder, spec: CinematicSpec, distance: number): { look: Look; props: Pose } {
  const d = distance * UNIT;
  if (spec.style === 'meadow') return {
    look: { clean: {}, ao: { radius: 50 }, bevel: { width: 2 }, bloom: { threshold: 1.1, radius: 0.5 },
      sky: { top: '#2F8FE6', horizon: '#A9DDE8', ground: '#BFE6DC', sunSize: 0, sunGlow: 0.6, glowColor: '#FFD860', glowSize: 0.62, curve: 0.35 },
      // 越远越青：近处几乎没有，中景的树泛青绿，最远一圈只剩剪影
      fog: { color: '#9AD2D6', near: d + 500, far: d + 3600, scatter: 0.2, layers: {
        near: { color: '#9CCF9A', distance: 700, amount: 0.1 }, mid: { color: '#86CDB8', distance: 1700, amount: 0.5 }, far: { color: '#A8E0DC', amount: 0.88 } } } },
    props: { clouds: 0, fog: 1, ao: 0.7, bevel: 0.6, bloom: 0.2, exposure: 0.36 },
  };
  if (spec.style === 'cave') {
    const c = CAVE_LIGHT[spec.scene as keyof typeof CAVE_LIGHT];
    s.ambient(c.ambient, 0.2);
    // 人多时灯退高一点、照得宽一点，边上的人也要亮
    if (spec.skins.length > 2) spot(s, c.key, 3.2, [-1.4, 5.2, 6.4], 47, 11, 84, 14);
    else spot(s, c.key, 2.6, [-1.8, 4.6, 5.2], 48, 20, 54, 12);
    // 从后上方斜着打下来的一束，灯藏在洞顶的缺口里：空气里看得见的那道光柱
    const [at, rotX, rotZ] = c.beam;
    spot(s, c.rim, c.power, [...at], rotX, rotZ, 30, 16);
    return {
      look: { clean: {}, ao: { radius: 70 }, edge: { width: 2 }, bloom: { threshold: 1, radius: 0.5 },
        sky: { top: c.fog, horizon: c.fog, ground: c.fog, sunSize: 0, sunGlow: 0 }, fog: { color: c.fog, near: d + 500, far: d + 3600, scatter: 0.2 }, bevel: { width: 1.6 }, shafts: { distance: 1600, forward: 0.5 } },
      props: { clouds: 0, fog: 0.35, ao: 1, edge: 0.6, bevel: 0.6, shafts: c.air, bloom: 0.3, exposure: 0.18 },
    };
  }
  // 影棚：地面、背墙和雾同色，看不出地平线；头顶一盏大面光投贴着鞋底的软影
  const [wall, floor] = BACKDROP[spec.scene as keyof typeof BACKDROP];
  s.grid('white_concrete', [0, -20, -2], [1, 1, 1], 'floor', {}, 40).color = floor;
  s.grid('white_concrete', [0, 0, -41], [1, 1, 1], 'floor', {}, 40).color = floor;
  // 环境光压低、不带暖色：地面不过曝，影子才显得出来，颜色也干净。人物的暖色只由不照地的主光给
  s.ambient('#F6F8FF', 0.56);
  sunlight(s, '#FFE2C4', 1.5, 84, -22);
  s.layers.push({ id: s.next(), parent: s.id, name: s.label('anim.scene3d.kinds.area'), type: 'light', kind: 'area', color: '#FFFFFF', width: 800, height: 700, range: 9000,
    castShadow: true, props: { x: -350, y: 1600, z: -260, rotX: 8, intensity: 24 } });
  return {
    look: { clean: {}, ao: { radius: 55 }, bevel: { width: 1.6 }, sky: { top: wall, horizon: wall, ground: wall, sunSize: 0, sunGlow: 0, curve: 1 }, fog: { color: wall, near: d + 60, far: d + 900, scatter: 0 } },
    props: { clouds: 0, fog: 1, ao: 1.4, bevel: 0.14 },
  };
}

/** 竖版后排脚下的台子 */
const LEDGE: Record<CinematicScene, readonly [string, string?]> = {
  hill: ['grass_block', GRASS], lake: ['grass_block', GRASS], blossom: ['grass_block', GRASS],
  shaft: ['andesite'], crystal: ['smooth_basalt'], lava: ['blackstone'],
  sky: ['white_concrete', BACKDROP.sky[1]], coral: ['white_concrete', BACKDROP.coral[1]], lemon: ['white_concrete', BACKDROP.lemon[1]],
};
const TITLE_STYLE: Record<CinematicStyle, LetteringId> = { meadow: 'snow', cave: 'treasure', studio: 'quartz' };
const CAVE_TOOLS = ['minecraft:diamond_pickaxe', 'minecraft:iron_pickaxe', 'minecraft:golden_pickaxe', 'minecraft:iron_shovel'] as const;

/** 没有游戏素材时，原版皮肤换成随包自制的几款 */
function wearable(skin: SkinValue, index: number, vanilla: boolean): SkinValue {
  if (vanilla || skin.source === 'user' || (skin.source === 'preset' && !skin.texture.startsWith('minecraft:'))) return skin;
  return coverSkin((['steve', 'scout', 'fern', 'dusk'] as const)[index]!);
}

/** 镜头到人物中心的水平距离（格） */
const away = (eye: Point) => Math.hypot(eye[0], eye[2]);

export function cinematicDoc(spec: CinematicSpec, name: string, output: FrameSize, label: Label, { vanilla }: { vanilla: boolean }): AnimationDoc {
  const cast = Math.min(MAX_CAST, Math.max(1, spec.skins.length));
  const shot = SHOTS[spec.style][spec.shot]!;
  const frame = frameCinematic({ style: spec.style, shot: spec.shot, pose: spec.pose, title: spec.title, cast }, output);
  const { width, height } = stageSize(output);
  const s = new SetBuilder({ width, height }, label, { fov: frame.camera.fov, unit: UNIT });
  SCENES[spec.scene](s);
  if (frame.ledge) {
    const [block, color] = LEDGE[spec.scene];
    const step = s.grid(block, [0, frame.ledge - 0.5, BACK_ROW.depth - 0.45], [4, 1, 2], 'floor');
    if (color) step.color = color;
  }
  const { look, props } = dress(s, spec, away(frame.eye));
  s.layers[0] = { ...s.layers[0], look, props, camera: { type: 'perspective', fov: frame.camera.fov, motion: { keys: [{ t: 0, orbit: 0, ...frame.camera }] } } } as Part;
  const placed = frame.title;
  // 高处的蜜蜂会从标题后面露出半截，有标题时不放
  const layers = placed ? s.layers.filter((l) => l.type !== 'entity' || Number(l.props?.y) < 2.6 * UNIT) : s.layers;
  const scenery = vanilla ? layers : studioSet(layers);
  const { yaw } = frame.camera;
  const people = frame.feet.map(([x, y, z], i): Part => {
    const pose = frame.poses[i]!;
    // 往镜头那边转，越靠边转得越多，脸始终朝着镜头
    const turn = yaw + shot.turn * (i % 2 ? -0.8 : 1) - frame.across[i]! * 5;
    const headY = (pose.headY ?? 0) - (turn - yaw) * 0.55;
    return {
      id: i ? 'rival-' + i : 'hero', name: i ? label('cover.library.layers.rival') + ' ' + i : label('cover.library.layers.hero'), parent: s.id, type: 'player', action: 'still',
      skin: wearable(spec.skins[i] ?? { source: 'default', model: 'wide' }, i, vanilla), size: UNIT,
      ...(vanilla && spec.style === 'cave' && frame.tools[i] && { items: { mainHand: CAVE_TOOLS[i]! } }),
      props: { x: x * UNIT, y: Math.round((y + TALL / 2) * UNIT), z: z * UNIT, rotY: turn, ...pose, headY },
    };
  });
  const title: Part[] = placed ? [{ id: 'title', type: 'text', name: label('cover.layers.title'), text: placed.text, size: placed.size,
    ...lettering(TITLE_STYLE[spec.style], placed.width), props: { x: placed.x, y: placed.y } }] : [];
  return AnimationDocSchema.parse({
    kind: ANIMATION_KIND, formatVersion: ANIMATION_FORMAT_VERSION, name, category: 'overlay', duration: COVER_DURATION,
    cutTime: null, camera: { type: 'ortho' }, cover: { t: 0 }, sounds: [], layers: [...scenery, ...people, ...title],
  });
}

/** 换画风时场景换成那个画风的同一格，别的选择都留着 */
export function withStyle(spec: CinematicSpec, style: CinematicStyle): CinematicSpec {
  const from: readonly CinematicScene[] = CINEMATIC_SCENES[spec.style];
  return { ...spec, style, scene: CINEMATIC_SCENES[style][Math.max(0, from.indexOf(spec.scene))]! };
}

export const DEFAULT_CINEMATIC: CinematicSpec = { style: 'meadow', scene: 'hill', shot: 0, pose: 0, skins: [{ source: 'default', model: 'wide' }], title: '' };
