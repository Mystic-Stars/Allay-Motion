// D001 任务选择地图的纯函数：节点列表的解析、镜头（从全图平移推近到目标节点、退出时扎进节点）、各层透明度、
// 节点弹出、信息面板滑入、默认羊皮纸地图的画法（docs/template-catalog-dungeons.md 2.1）。不依赖 ctx，测试直接导入。
//
// 任务选择地图没有找到截图，版式、动作全凭记忆：羊皮纸色的大地图铺满，地形是淡淡的色块和等高线，节点之间连着虚线小路；
// 节点是圆形徽记加任务名标签（已通关的带金色勾、新的发亮、锁定的发灰）；选中的节点弹一下，右侧滑进一块暗色信息面板
// （任务名、难度、威胁等级、推荐战力、可能掉落）。字的样子照一代关卡完成截图（refs/dungeons/steam-12.jpg）的任务名
// （白色粗像素字）和金色小字。默认地图不能取游戏的图（规划 2.8），这里按种子自己画，用户可以换成自己的图片。
import { refBlock, refBlockScale, type RefBlock } from '../../_lib/src/dungeons/layout';

type StageSize = { width: number; height: number };

/** 地图平面比舞台大多少（平移时不露边） */
export const MAP_OVERSCAN = 1.2;
/** 节点徽记的直径、标签离徽记的距离、标签字号（参考像素，跟着地图缩放） */
export const NODE_D = 76;
export const LABEL_GAP = 10;
export const LABEL_SIZE = 3.4;
/** 平移到目标节点用的时间（秒，从进入段结束算）；节点弹出、面板滑入相对平移结束的延迟和时长 */
export const PAN = 1.2;
export const POP_DELAY = 0;
export const POP = 0.35;
export const PANEL_DELAY = 0.15;
export const PANEL_IN = 0.35;
/** 推近到目标时节点停在屏幕上哪里（屏幕宽的比例，相对中心；负数在左边，给右侧面板让地方） */
export const FOCUS_X = -0.16;
/** 进入时地图从多小开始放大 */
export const INTRO_FROM = 0.82;

/** 信息面板：参考尺寸、离右边和上边 */
export const PANEL_W = 520;
export const PANEL_H = 500;
export const PANEL_RIGHT = 90;
export const PANEL_TOP = 0;
export const PANEL_PAD = 34;
export const PANEL_BORDER = 4;
/** 面板里各行的顶（块内参考像素）和字号 */
export const P_TITLE = { y: 32, size: 4 } as const;
export const P_DIFF = { y: 100, size: 2.5, pip: 18 } as const;
export const P_ROW = { y: 166, gap: 58, size: 2.5, valueSize: 2.8 } as const;
export const P_REWARD = { labelY: 306, slotY: 352, slot: 96, gap: 18, icon: 60, size: 2.5 } as const;
/** 面板滑入的距离（参考像素） */
export const PANEL_SLIDE = 80;

export type NodeStatus = 'cleared' | 'new' | 'locked';

export interface MapNode {
  /** 地图上的位置，0–1（左上角原点、y 向下） */
  x: number;
  y: number;
  name: string;
  status: NodeStatus;
}

const clamp01 = (v: number) => Math.min(1, Math.max(0, v));
export const smooth = (v: number) => {
  const c = clamp01(v);
  return c * c * (3 - 2 * c);
};
const easeOutCubic = (v: number) => 1 - Math.pow(1 - clamp01(v), 3);
const easeInCubic = (v: number) => Math.pow(clamp01(v), 3);

const STATUS_WORDS: Readonly<Record<string, NodeStatus>> = {
  cleared: 'cleared',
  done: 'cleared',
  已通关: 'cleared',
  通关: 'cleared',
  new: 'new',
  新: 'new',
  locked: 'locked',
  lock: 'locked',
  锁定: 'locked',
};

/**
 * 节点参数（一行一个：“x,y,任务名,状态”；x、y 是 0–100 的百分比，状态是 cleared / new / locked 或 已通关 / 新 / 锁定，
 * 省略时是 new）→ 节点。分隔符也认中文逗号；坐标不是数字的行跳过；最多 max 个
 */
export function parseNodes(text: string, max = 8): MapNode[] {
  const out: MapNode[] = [];
  for (const raw of text.split('\n')) {
    const parts = raw.split(/[,，]/).map((s) => s.trim());
    if (parts.length < 2) continue;
    const x = Number.parseFloat(parts[0]!);
    const y = Number.parseFloat(parts[1]!);
    if (!Number.isFinite(x) || !Number.isFinite(y)) continue;
    const name = parts[2] ?? '';
    const status = STATUS_WORDS[(parts[3] ?? '').toLowerCase()] ?? 'new';
    out.push({ x: clamp01(x / 100), y: clamp01(y / 100), name, status });
    if (out.length >= max) break;
  }
  return out;
}

/** 目标节点的下标（参数从 1 数；超出范围时取最后一个；没有节点时是 -1） */
export function targetIndex(target: number, n: number): number {
  if (n <= 0) return -1;
  const i = Math.round(Number.isFinite(target) ? target : 1) - 1;
  return Math.min(n - 1, Math.max(0, i));
}

/** 地图平面（舞台单位）：宽高 */
export function mapSize(stage: StageSize): { w: number; h: number } {
  // 地图按 16:9 画；铺满舞台再多出 overscan（竖屏时按高铺满，左右裁掉）
  const aspect = 16 / 9;
  const cover = Math.max(stage.width / aspect, stage.height);
  return { w: cover * aspect * MAP_OVERSCAN, h: cover * MAP_OVERSCAN };
}

/** 地图上一点（0–1）→ 地图平面里的坐标（原点在地图中心、y 向上） */
export function mapPoint(stage: StageSize, x: number, y: number): { x: number; y: number } {
  const m = mapSize(stage);
  return { x: (x - 0.5) * m.w, y: (0.5 - y) * m.h };
}

export interface Phases {
  inStart: number;
  inEnd: number;
  outStart: number;
  outEnd: number;
}

export interface Camera {
  /** 地图组的缩放和位置（舞台坐标） */
  zoom: number;
  x: number;
  y: number;
}

/**
 * 镜头：进入段地图从 INTRO_FROM 放大到 1（全图居中）；进入段结束后 PAN 秒平移推近到目标节点（缓入缓出），
 * 节点停在屏幕 FOCUS_X 处；退出段继续往节点里扎（节点移到屏幕中心、放大 dive 倍）。
 * 进入段结束之后地图四边始终盖满舞台（位置按地图大小夹住）。target 是目标节点在地图平面里的坐标
 */
export function cameraAt(t: number, p: Phases, stage: StageSize, target: { x: number; y: number } | null, zoom: number, dive = 3): Camera {
  const m = mapSize(stage);
  const z1 = Math.max(1, zoom);
  if (t <= p.inEnd) {
    const u = easeOutCubic((t - p.inStart) / Math.max(1e-6, p.inEnd - p.inStart));
    return { zoom: INTRO_FROM + (1 - INTRO_FROM) * u, x: 0, y: 0 };
  }
  const f = target ?? { x: 0, y: 0 };
  const pan = target ? smooth((t - p.inEnd) / PAN) : 0;
  const d = target ? easeInCubic((t - p.outStart) / Math.max(1e-6, p.outEnd - p.outStart)) : 0;
  const z = (1 + (z1 - 1) * pan) * (1 + (dive - 1) * d);
  const sx = FOCUS_X * stage.width * pan * (1 - d);
  let x = sx - f.x * z * pan;
  let y = -f.y * z * pan;
  // 盖满舞台：地图半宽 × 缩放 − 舞台半宽 是能挪的最大距离
  const lx = Math.max(0, (m.w * z - stage.width) / 2);
  const ly = Math.max(0, (m.h * z - stage.height) / 2);
  x = Math.min(lx, Math.max(-lx, x));
  y = Math.min(ly, Math.max(-ly, y));
  return { zoom: z, x, y };
}

/**
 * 各层透明度：地图进入段淡入；退出段前一半白闪盖上来（地图不变），到一半时白幕全不透明、地图撤掉，
 * 后一半白幕淡到透明（同 D002 的压黑，只是换成白）。面板在退出段的前 40% 淡出。
 */
export function layerAlpha(t: number, p: Phases): { map: number; white: number } {
  const a = smooth((t - p.inStart) / Math.max(1e-6, p.inEnd - p.inStart));
  const mid = (p.outStart + p.outEnd) / 2;
  const toWhite = smooth((t - p.outStart) / Math.max(1e-6, mid - p.outStart));
  const away = 1 - smooth((t - mid) / Math.max(1e-6, p.outEnd - mid));
  return { map: t < mid ? a : 0, white: toWhite * away };
}

/** 弹出：从 0 放大，冲过 1.18 再回到 1 */
export function popScale(u: number): number {
  const c = clamp01(u);
  if (c >= 1) return 1;
  if (c < 0.6) return 1.18 * easeOutCubic(c / 0.6);
  return 1.18 - 0.18 * easeOutCubic((c - 0.6) / 0.4);
}

/** 目标节点的选中：弹一下的缩放、外圈光的强度（弹完后慢慢呼吸） */
export function selectAt(t: number, p: Phases): { scale: number; ring: number } {
  const at = p.inEnd + PAN + POP_DELAY;
  if (t < at) return { scale: 1, ring: 0 };
  const u = (t - at) / POP;
  const s = u < 1 ? 1 + 0.35 * Math.sin(Math.PI * clamp01(u)) : 1;
  const breathe = 0.75 + 0.25 * Math.cos((t - at - POP) * Math.PI * 1.6);
  return { scale: s, ring: u < 1 ? clamp01(u) : breathe };
}

/** 信息面板：滑入的进度（0–1）和不透明度 */
export function panelAt(t: number, p: Phases): { slide: number; alpha: number } {
  const at = p.inEnd + PAN + PANEL_DELAY;
  const s = easeOutCubic((t - at) / PANEL_IN);
  const out = 1 - smooth((t - p.outStart) / Math.max(1e-6, (p.outEnd - p.outStart) * 0.4));
  return { slide: s, alpha: clamp01((t - at) / (PANEL_IN * 0.6)) * out };
}

/** 信息面板的块：默认停在右边、竖直居中，left 时停在左边（窄画幅放不下时整块缩小） */
export function panelBlock(stage: StageSize, scale = 1, left = false): RefBlock {
  const k = refBlockScale(stage, PANEL_W + 2 * PANEL_RIGHT, PANEL_H + 2 * 40, scale);
  return refBlock(stage, PANEL_W, PANEL_H, { anchor: left ? 'left' : 'right', scale: k, offset: [left ? PANEL_RIGHT : -PANEL_RIGHT, PANEL_TOP] });
}

/**
 * 面板放哪边：平移结束时目标节点在屏幕上的横坐标（地图夹边之后，节点在地图右边时到不了 FOCUS_X）
 * 偏右过了中线左边 5% 屏宽就把面板放到左边，不盖住节点
 */
export function panelOnLeft(stage: StageSize, cam: Camera, target: { x: number; y: number }): boolean {
  const sx = cam.x + target.x * cam.zoom;
  return sx > -0.05 * stage.width;
}

/** 难度：几个菱形点、颜色 */
export const DIFFICULTY = {
  default: { pips: 1, color: '#E8D9A8' },
  adventure: { pips: 2, color: '#F3CD4E' },
  apocalypse: { pips: 3, color: '#E0503A' },
} as const;
export type Difficulty = keyof typeof DIFFICULTY;

/** 线段 (ax, ay)–(bx, by) 到点 (px, py) 的距离 */
export function segmentDistance(px: number, py: number, ax: number, ay: number, bx: number, by: number): number {
  const dx = bx - ax;
  const dy = by - ay;
  const l2 = dx * dx + dy * dy;
  const u = l2 > 0 ? clamp01(((px - ax) * dx + (py - ay) * dy) / l2) : 0;
  return Math.hypot(px - (ax + dx * u), py - (ay + dy * u));
}

/** 勾号（size × size 的框里两笔）的有向距离，笔画半宽 w（里面为负） */
export function checkDistance(x: number, y: number, size: number, w = size * 0.09): number {
  const s = size;
  const d1 = segmentDistance(x, y, s * 0.22, s * 0.52, s * 0.42, s * 0.72);
  const d2 = segmentDistance(x, y, s * 0.42, s * 0.72, s * 0.8, s * 0.3);
  return Math.min(d1, d2) - w;
}

/** 有向距离 → 覆盖率（边缘 1 像素抗锯齿） */
export const coverage = (d: number): number => clamp01(0.5 - d);

const hex = (s: string): [number, number, number] => {
  const v = Number.parseInt(s.slice(1, 7), 16);
  return [(v >> 16) & 255, (v >> 8) & 255, v & 255];
};

/** 值噪声（格点上取确定性的伪随机，双线性平滑插值） */
function valueNoise(x: number, y: number, seed: number): number {
  const xi = Math.floor(x);
  const yi = Math.floor(y);
  const xf = x - xi;
  const yf = y - yi;
  const h = (a: number, b: number) => {
    const s = Math.sin(a * 127.1 + b * 311.7 + seed * 74.7) * 43758.5453;
    return s - Math.floor(s);
  };
  const u = xf * xf * (3 - 2 * xf);
  const v = yf * yf * (3 - 2 * yf);
  const a = h(xi, yi) + (h(xi + 1, yi) - h(xi, yi)) * u;
  const b = h(xi, yi + 1) + (h(xi + 1, yi + 1) - h(xi, yi + 1)) * u;
  return a + (b - a) * v;
}

function fbm(x: number, y: number, seed: number): number {
  let s = 0;
  let amp = 0.5;
  let f = 1;
  for (let i = 0; i < 4; i++) {
    s += amp * valueNoise(x * f, y * f, seed + i * 13);
    f *= 2;
    amp *= 0.5;
  }
  return s / 0.9375;
}

/** 羊皮纸地图的颜色 */
export const PAPER = { base: '#E3CD9C', dark: '#B8935A', ink: '#5A3B1E', water: '#8FB3A6', forest: '#8E9A5C', sand: '#E8C783' } as const;

/**
 * 默认地图：w × h 的 RGBA（行从上往下）。seed 决定地形；同一组参数得到逐字节相同的图。
 * 纸色底加纸纹，地形按噪声分出水、林、沙几种淡淡的色块并描等高线，四边压暗（旧纸的边），节点之间画虚线小路。
 * nodes 的坐标是 0–1
 */
export function paintParchment(w: number, h: number, seed: number, nodes: readonly MapNode[]): Uint8Array {
  const data = new Uint8Array(w * h * 4);
  const base = hex(PAPER.base);
  const dark = hex(PAPER.dark);
  const ink = hex(PAPER.ink);
  const water = hex(PAPER.water);
  const forest = hex(PAPER.forest);
  const sand = hex(PAPER.sand);
  const sc = 4 / w;
  const elev = new Float32Array(w * h);
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) elev[y * w + x] = fbm(x * sc, y * sc, seed);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const e = elev[y * w + x]!;
      const grain = fbm(x * 0.08, y * 0.08, seed + 100) - 0.5;
      let c: [number, number, number] = [base[0], base[1], base[2]];
      const mixIn = (col: [number, number, number], f: number) => {
        c = [c[0] + (col[0] - c[0]) * f, c[1] + (col[1] - c[1]) * f, c[2] + (col[2] - c[2]) * f];
      };
      if (e < 0.36) mixIn(water, 0.55 * smooth((0.36 - e) / 0.06));
      else if (e > 0.58) mixIn(forest, 0.45 * smooth((e - 0.58) / 0.06));
      else if (e > 0.42 && e < 0.5) mixIn(sand, 0.35);
      // 等高线：高度每 0.07 一条细线
      const band = (e / 0.07) % 1;
      const ex = x + 1 < w ? Math.abs(elev[y * w + x + 1]! - e) : 0;
      const ey = y + 1 < h ? Math.abs(elev[(y + 1) * w + x]! - e) : 0;
      const grad = Math.max(1e-4, Math.hypot(ex, ey) / 0.07);
      const line = clamp01(1 - Math.min(band, 1 - band) / (grad * 1.2));
      mixIn(ink, 0.22 * line);
      // 纸纹
      c = [c[0] + grain * 22, c[1] + grain * 20, c[2] + grain * 14];
      // 四边压暗
      const ux = x / (w - 1);
      const uy = y / (h - 1);
      const edge = Math.min(ux, 1 - ux, (uy * h) / w, ((1 - uy) * h) / w);
      mixIn(dark, 0.6 * (1 - smooth(edge / 0.08)));
      data.set([clamp255(c[0]), clamp255(c[1]), clamp255(c[2]), 255], (y * w + x) * 4);
    }
  }
  // 虚线小路：按顺序连相邻节点，一段一段的点
  const dot = Math.max(1.2, w / 520);
  for (let i = 0; i + 1 < nodes.length; i++) {
    const a = nodes[i]!;
    const b = nodes[i + 1]!;
    const ax = a.x * w;
    const ay = a.y * h;
    const bx = b.x * w;
    const by = b.y * h;
    const len = Math.hypot(bx - ax, by - ay);
    const spacing = dot * 5;
    const n = Math.floor(len / spacing);
    for (let j = 1; j < n; j++) {
      const u = j / n;
      // 稍微弯一点：沿法线方向按正弦偏
      const bend = Math.sin(u * Math.PI) * len * 0.08;
      const nx = -(by - ay) / Math.max(1e-6, len);
      const ny = (bx - ax) / Math.max(1e-6, len);
      const cx = ax + (bx - ax) * u + nx * bend;
      const cy = ay + (by - ay) * u + ny * bend;
      const r = dot;
      for (let yy = Math.floor(cy - r - 1); yy <= Math.ceil(cy + r + 1); yy++)
        for (let xx = Math.floor(cx - r - 1); xx <= Math.ceil(cx + r + 1); xx++) {
          if (xx < 0 || yy < 0 || xx >= w || yy >= h) continue;
          const cov = coverage(Math.hypot(xx + 0.5 - cx, yy + 0.5 - cy) - r);
          if (cov <= 0) continue;
          const o = (yy * w + xx) * 4;
          for (let k = 0; k < 3; k++) data[o + k] = Math.round(data[o + k]! + (ink[k]! - data[o + k]!) * cov * 0.85);
        }
    }
  }
  return data;
}

const clamp255 = (v: number) => Math.min(255, Math.max(0, Math.round(v)));
