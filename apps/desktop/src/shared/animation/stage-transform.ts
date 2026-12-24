// 预览里的移动、旋转、缩放（docs/animation-editor.md 6.25）：指针走了多少、锁了哪个方向、输入了什么数字 → 属性的新值。
// 方向和画面的关系由调用方量好（把 x、y、z 各挪一点，看图层中心在画面上走多远），所以正面、侧面、俯视、任何父级和镜头都用同一套算法。
import type { AnimProp } from './schema';

export type TransformKind = 'move' | 'rotate' | 'scale';
export type Axis = 'x' | 'y' | 'z';
export interface Vec {
  x: number;
  y: number;
}

/** 开始时量下的一个图层：各属性的值，和三个方向上挪 1 时中心在画面上走多远（舞台坐标，y 向上） */
export interface TransformStart {
  id: string;
  values: Record<Axis | 'rotX' | 'rotY' | 'rotZ' | 'scale' | 'scaleX' | 'scaleY' | 'scaleZ', number>;
  axes: Record<Axis, Vec>;
}

export interface TransformInput {
  kind: TransformKind;
  axis: Axis | null;
  /** 指针从起点走了多少（舞台坐标，已按“精细”缩小） */
  delta: Vec;
  /** 绕中心转了多少度（逆时针为正，已展开，可以超过一圈） */
  turn: number;
  /** 指针到中心的距离 ÷ 开始时的距离 */
  ratio: number;
  /** 键盘输入的数字；没输入时为 null */
  typed: number | null;
  /** 按固定的格子走：移动 10、旋转 15°、缩放 0.1 */
  snap: boolean;
}

/** 投影短到这个长度以下的方向正对着看的人，拖不动 */
const EDGE_ON = 0.05;
const AXES: readonly Axis[] = ['x', 'y', 'z'];
const length = (v: Vec) => Math.hypot(v.x, v.y);
const round = (v: number, digits: number) => Number(v.toFixed(digits));
const step = (v: number, size: number, on: boolean) => (on ? Math.round(v / size) * size : v);

/** 不锁方向时：用画面上看得最清楚的两个方向走到指针那里 */
export function freeMove(axes: Record<Axis, Vec>, s: Vec): Record<Axis, number> {
  const out = { x: 0, y: 0, z: 0 };
  const seen = AXES.filter((a) => length(axes[a]) >= EDGE_ON).sort((a, b) => length(axes[b]) - length(axes[a]));
  const [a, b] = seen;
  if (!a) return out;
  const [p, q] = [axes[a], b ? axes[b] : { x: 0, y: 0 }];
  const det = p.x * q.y - p.y * q.x;
  if (!b || Math.abs(det) < EDGE_ON * EDGE_ON) out[a] = (s.x * p.x + s.y * p.y) / (length(p) ** 2);
  else {
    out[a] = (s.x * q.y - s.y * q.x) / det;
    out[b] = (p.x * s.y - p.y * s.x) / det;
  }
  return out;
}

/** 锁一个方向时走多少；这个方向正对着看的人时改用指针的上下（往上是往远处） */
export function axisMove(axis: Vec, s: Vec): number {
  const l = length(axis);
  return l < EDGE_ON ? -s.y : (s.x * axis.x + s.y * axis.y) / (l * l);
}

/** 只返回要改的属性 */
export function transformValues(start: TransformStart, input: TransformInput): Partial<Record<AnimProp, number>> {
  const { kind, axis, typed, snap } = input;
  const v = start.values;
  if (kind === 'move') {
    // 没锁方向就输入数字：当作左右
    const only = axis ?? (typed !== null ? 'x' : null);
    if (only) return { [only]: round(v[only] + (typed ?? step(axisMove(start.axes[only], input.delta), 10, snap)), 2) };
    const d = freeMove(start.axes, input.delta);
    return Object.fromEntries(AXES.filter((a) => Math.abs(d[a]) > 1e-6).map((a) => [a, round(v[a] + step(d[a], 10, snap), 2)]));
  }
  if (kind === 'rotate') {
    if (axis === 'x' || axis === 'y') {
      const prop = axis === 'x' ? 'rotX' : 'rotY';
      // 往上拖抬头，往右拖向右转；两像素一度
      return { [prop]: round(v[prop] + (typed ?? step((axis === 'x' ? -input.delta.y : input.delta.x) / 2, 15, snap)), 2) };
    }
    // 从背面看、父级镜像过的，转的方向反过来，图层才跟着指针转
    const flipped = start.axes.x.x * start.axes.y.y - start.axes.x.y * start.axes.y.x < 0;
    return { rotZ: round(v.rotZ + (typed ?? step(flipped ? -input.turn : input.turn, 15, snap)), 2) };
  }
  const factor = typed ?? step(input.ratio, 0.1, snap);
  if (!axis) return { scale: round(Math.max(0.01, v.scale * factor), 3) };
  const prop = ({ x: 'scaleX', y: 'scaleY', z: 'scaleZ' } as const)[axis];
  return { [prop]: round(Math.max(0.01, v[prop] * factor), 3) };
}

/** 键盘输入的一串：数字、一个小数点、开头的负号（按 - 切换正负） */
export function typeDigit(text: string, key: string): string {
  if (key === 'Backspace') return text.slice(0, -1);
  if (key === '-') return text.startsWith('-') ? text.slice(1) : `-${text}`;
  if (key === '.') return text.includes('.') ? text : `${text}.`;
  return /^\d$/.test(key) && text.length < 10 ? text + key : text;
}

/** 还没输入完整（只有负号、小数点）时是 null */
export function typedNumber(text: string): number | null {
  if (!/\d/.test(text)) return null;
  const n = Number(text);
  return Number.isFinite(n) ? n : null;
}
