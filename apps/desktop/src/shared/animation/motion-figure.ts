// 动作预览里的小人和四足动物（docs/animation-editor.md 6.22.1）：几个长方体，按片段的关键帧摆姿势，投影成二维的面。
// 只在面板里画，不进引擎，也不进导出。部件的枢轴、转动次序、弯曲方向和真正的角色模型一致（packages/engine/src/player-model.ts）。
import { sampleTrack, type EaseEval } from './edit';
import type { ClipContent } from './clips';

type V3 = readonly [number, number, number];
/** 旋转矩阵的三行 */
type M3 = readonly [V3, V3, V3];
interface Part {
  joint: string;
  /** 枢轴，和长方体的两个角（相对枢轴）。游戏模型的坐标：16 个一格，y 朝下，脸朝 −z，24 是地面 */
  pivot: V3;
  from: V3;
  size: V3;
  /** 从哪一条横切面起能弯，朝哪边 */
  bend?: { track: string; at: number; sign: 1 | -1 };
}
export type FigureKind = 'human' | 'animal';

const limb = (joint: string, pivot: V3, from: V3, size: V3, track?: string): Part => ({ joint, pivot, from, size, ...(track && { bend: { track, at: from[1] + size[1] / 2, sign: track.endsWith('Knee') ? 1 : -1 } }) });
const FIGURES: Record<FigureKind, { parts: readonly Part[]; height: number; centre: number }> = {
  human: {
    height: 32, centre: 16,
    parts: [
      limb('body', [0, 0, 0], [-4, 0, -2], [8, 12, 4]),
      limb('head', [0, 0, 0], [-4, -8, -4], [8, 8, 8]),
      limb('rightArm', [-5, 2, 0], [-3, -2, -2], [4, 12, 4], 'rightElbow'),
      limb('leftArm', [5, 2, 0], [-1, -2, -2], [4, 12, 4], 'leftElbow'),
      limb('rightLeg', [-1.9, 12, 0], [-2, 0, -2], [4, 12, 4], 'rightKnee'),
      limb('leftLeg', [1.9, 12, 0], [-2, 0, -2], [4, 12, 4], 'leftKnee'),
    ],
  },
  animal: {
    height: 20, centre: 10,
    parts: [
      limb('body', [0, 12, 0], [-3.5, -4, -7], [7, 7, 14]),
      limb('head', [0, 10, -7], [-3, -4, -5], [6, 6, 6]),
      limb('rightArm', [-2, 15, -5], [-1.25, 0, -1.25], [2.5, 9, 2.5]),
      limb('leftArm', [2, 15, -5], [-1.25, 0, -1.25], [2.5, 9, 2.5]),
      limb('rightLeg', [-2, 15, 5], [-1.25, 0, -1.25], [2.5, 9, 2.5]),
      limb('leftLeg', [2, 15, 5], [-1.25, 0, -1.25], [2.5, 9, 2.5]),
      limb('tail', [0, 9.5, 7], [-1, 0, -1], [2, 8, 2]),
    ],
  },
};
/** 尾巴平时斜着垂下 */
const REST: Partial<Record<string, V3>> = { tail: [45, 0, 0] };

const turn = (axis: 0 | 1 | 2, degrees: number): M3 => {
  const [c, s] = [Math.cos((degrees * Math.PI) / 180), Math.sin((degrees * Math.PI) / 180)];
  return axis === 0 ? [[1, 0, 0], [0, c, -s], [0, s, c]] : axis === 1 ? [[c, 0, s], [0, 1, 0], [-s, 0, c]] : [[c, -s, 0], [s, c, 0], [0, 0, 1]];
};
const apply = (m: M3, v: V3): V3 => [m[0][0] * v[0] + m[0][1] * v[1] + m[0][2] * v[2], m[1][0] * v[0] + m[1][1] * v[1] + m[1][2] * v[2], m[2][0] * v[0] + m[2][1] * v[1] + m[2][2] * v[2]];
const times = (a: M3, b: M3): M3 => {
  const col = (i: 0 | 1 | 2): V3 => apply(a, [b[0][i], b[1][i], b[2][i]]);
  const [x, y, z] = [col(0), col(1), col(2)];
  return [[x[0], y[0], z[0]], [x[1], y[1], z[1]], [x[2], y[2], z[2]]];
};
const plus = (a: V3, b: V3): V3 => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];

/** 长方体的六个面，顶点下标：第 0、1、2 位是 x、y、z 取大的一头 */
const FACES = [[0, 2, 6, 4], [1, 5, 7, 3], [0, 4, 5, 1], [2, 3, 7, 6], [0, 1, 3, 2], [4, 6, 7, 5]] as const;

export interface FigureFace {
  /** 部件：上色用 */
  part: string;
  /** 四个角，单位是格，原点在脚下，y 朝上，z 是角色的前方，x 是角色的左边 */
  points: readonly [V3, V3, V3, V3];
}

/** 片段在 t 秒的样子。x、y、z 是整个角色走到了哪里 */
export function figureAt(clip: ClipContent, kind: FigureKind, t: number, solve: EaseEval): { faces: FigureFace[]; at: V3 } {
  const { parts, height, centre } = FIGURES[kind];
  const tracks = clip.tracks as Partial<Record<string, { t: number; v: number }[]>>;
  const v = (name: string) => (tracks[name] ? sampleTrack({ keys: tracks[name] }, 0, t, solve) : 0);
  const unit = kind === 'human' ? 1 : height / 16;
  const at: V3 = [v('x') * unit, v('y') * unit, v('z') * unit];
  const root = times(times(turn(1, v('rotY')), turn(0, v('rotX'))), turn(2, v('rotZ')));
  const faces: FigureFace[] = [];
  for (const p of parts) {
    const rest = REST[p.joint] ?? [0, 0, 0];
    const spin = times(times(turn(2, v(`${p.joint}Z`) + rest[2]), turn(1, v(`${p.joint}Y`) + rest[1])), turn(0, v(`${p.joint}X`) + rest[0]));
    // 模型坐标 → 格：y 翻上来、z 翻到前面，绕身体中心转，再挪到走到的地方
    const world = (q: V3): V3 => {
      const m = plus(apply(spin, q), p.pivot);
      return plus(apply(root, [m[0] / 16, (24 - m[1] - centre) / 16, -m[2] / 16]), [at[0], at[1] + centre / 16, at[2]]);
    };
    const angle = p.bend ? p.bend.sign * Math.min(150, Math.max(0, v(p.bend.track))) : 0;
    const spans: { y0: number; y1: number; low: boolean }[] = p.bend
      ? [{ y0: p.from[1], y1: p.bend.at, low: false }, { y0: p.bend.at, y1: p.from[1] + p.size[1], low: true }]
      : [{ y0: p.from[1], y1: p.from[1] + p.size[1], low: false }];
    for (const s of spans) {
      const corner = (i: number): V3 => {
        const q: V3 = [p.from[0] + (i & 1 ? p.size[0] : 0), i & 2 ? s.y1 : s.y0, p.from[2] + (i & 4 ? p.size[2] : 0)];
        const cut = p.bend && angle !== 0 && q[1] === p.bend.at;
        if (!p.bend || angle === 0) return world(q);
        // 切口上的点在两截夹角的平分面上，弯的时候不裂开
        if (cut) {
          const half = (angle * Math.PI) / 360;
          const k = Math.min(Math.SQRT2, 1 / Math.cos(half));
          return world([q[0], q[1] - q[2] * Math.sin(half) * k, q[2] * Math.cos(half) * k]);
        }
        if (!s.low) return world(q);
        const r = apply(turn(0, angle), [q[0], q[1] - p.bend.at, q[2]]);
        return world([r[0], r[1] + p.bend.at, r[2]]);
      };
      const c = Array.from({ length: 8 }, (_, i) => corner(i));
      for (const f of FACES) faces.push({ part: p.joint, points: [c[f[0]]!, c[f[1]]!, c[f[2]]!, c[f[3]]!] });
    }
  }
  return { faces, at };
}

export interface FlatFace {
  part: string;
  /** 画面里的四个角：往右、往下，单位是格 */
  points: readonly (readonly [number, number])[];
  /** 0–1，有多亮 */
  light: number;
}

const LIGHT: V3 = [0.35, 0.8, 0.49];
/** 镜头：从角色的右前方、稍微往下看 */
const CAMERA = times(turn(0, 12), turn(1, 35));
const seen = (p: V3, centre: V3) => apply(CAMERA, [p[0] - centre[0], p[1] - centre[1], p[2] - centre[2]]);
/** 一个点在画面里的位置：往右、往下，单位是格 */
export const project = (p: V3, centre: V3): readonly [number, number] => {
  const q = seen(p, centre);
  return [q[0], -q[1]];
};

/** 去掉背面、按远近排好：依次画上去，近的盖住远的 */
export function flatten(faces: readonly FigureFace[], centre: V3): FlatFace[] {
  const out: (FlatFace & { depth: number })[] = [];
  for (const f of faces) {
    const q = f.points.map((p) => seen(p, centre));
    const [a, b, , d] = q as [V3, V3, V3, V3];
    const n: V3 = [(b[1] - a[1]) * (d[2] - a[2]) - (b[2] - a[2]) * (d[1] - a[1]), (b[2] - a[2]) * (d[0] - a[0]) - (b[0] - a[0]) * (d[2] - a[2]), (b[0] - a[0]) * (d[1] - a[1]) - (b[1] - a[1]) * (d[0] - a[0])];
    if (n[2] <= 0) continue;
    const size = Math.hypot(...n) || 1;
    out.push({ part: f.part, points: q.map((p) => [p[0], -p[1]] as const), light: 0.62 + 0.38 * Math.max(0, (n[0] * LIGHT[0] + n[1] * LIGHT[1] + n[2] * LIGHT[2]) / size), depth: q.reduce((s, p) => s + p[2], 0) });
  }
  return out.sort((a, b) => a.depth - b.depth).map(({ depth: _depth, ...f }) => f);
}
