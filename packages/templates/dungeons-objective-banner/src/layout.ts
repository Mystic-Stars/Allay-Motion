// D004 目标提示的纯函数：版式（参考像素，docs/template-catalog-dungeons.md P-D3）、每条目标的出现 / 完成 / 离开时刻和动作。
// 不依赖 ctx，测试直接导入。
//
// 版式在一代的两张截图上量：
// - 腐化大锅的 Boss 战截图（refs/dungeons/Minecraft-dungeons-boss-corrupted-cauldron-05.jpg，800 × 450，量出的数 × 2.4 换成 1080p）：
//   右上角白色粗像素字的目标“SMASH THE CAULDRON”，右沿 1867 列、字高 57.6–79.2 行（约 21.6 像素）；
//   下面一行金色的任务名“A PERILOUS POTION”，右沿同样 1867、96–112.8 行（约 17 像素）。
// - wiki 的局部截图（refs/dungeons/MCD_HUD_Objective_Arena_Battle.png，406 × 215；标题 21 像素高，和上面 21.6 一致，按 1:1 量）：
//   标题顶 24、任务名顶 62、事件面板 43–385 列 × 118–167 行（342 × 49，右沿比文字右沿多 4）；
//   面板里左边白色无衬线粗体“New Event”（从面板左沿 +21 起，大写约 13 像素高），右边灰字“Arena Battle”，
//   最右一个金色描边的六边形（29 × 33，离面板右沿约 10）。面板是半透明的暗底。
import { refBlock, refBlockScale, type RefBlock } from '../../_lib/src/dungeons/layout';

type StageSize = { width: number; height: number };

/** 块的参考尺寸：右沿就是文字的右沿 */
export const BLOCK_W = 640;
export const BLOCK_H = 175;
/** 游戏里文字右沿离屏幕右边（1920 − 1867）、标题顶离屏幕上边 */
export const GAME_RIGHT = 53;
export const GAME_TOP = 57.6;

/** 标题：顶在块的 0 行，字号（字体像素：游戏字体大写 7 个字体像素高，21.6 像素高约 3.1） */
export const TITLE_Y = 0;
export const TITLE_SIZE = 3.1;
/** 任务名：顶在 38.4 行，17 像素高 */
export const SUB_Y = 38.4;
export const SUB_SIZE = 2.4;
/** 事件面板（块内坐标；右沿比文字右沿多 4） */
export const PANEL = { x: BLOCK_W - 338, y: 94, w: 342, h: 49 } as const;
/** 面板里的左标签（左沿 +21）、右标签（右沿 −47）、六边形（29 × 33，右沿 −10）；无衬线字大写 13 像素高 */
export const PANEL_LABEL_X = 21;
export const PANEL_NAME_RIGHT = 47;
export const PANEL_TEXT_SIZE = 1.85;
export const HEX = { w: 29, h: 33, right: 10 } as const;

/** 进来时从右边滑进的距离、时长；完成时变金的时长；离开时往右滑出的时长 */
export const SLIDE = 60;
export const ENTER = 0.35;
export const SUB_DELAY = 0.1;
export const COMPLETE = 0.45;
export const LEAVE = 0.3;
/** 事件面板滑进、滑出的时长 */
export const PANEL_IN = 0.3;

export type Position = 'game' | 'top' | 'topLeft';

/** 块在舞台上的位置：game 照游戏贴右上，top 上方居中，topLeft 贴左上（文字仍按右对齐排在块里，块整体挪过去） */
export function bannerBlock(stage: StageSize, position: string, scale = 1): RefBlock {
  const anchor = position === 'top' ? 'top' : position === 'topLeft' ? 'topLeft' : 'topRight';
  // 放不下（连同游戏里的边距）时整块缩小；边距按块的缩放算（文字跟着缩放，离边的距离也跟着）
  const k = refBlockScale(stage, BLOCK_W + 2 * GAME_RIGHT, BLOCK_H + 2 * GAME_TOP, scale);
  const dx = anchor === 'topRight' ? -GAME_RIGHT : anchor === 'topLeft' ? GAME_RIGHT : 0;
  return refBlock(stage, BLOCK_W, BLOCK_H, { anchor, margin: 0, scale: k, offset: [dx, GAME_TOP] });
}

/** 文字怎么对齐、对到块里的哪一列、滑进来的方向（+1 从右边、−1 从左边）、事件面板的左沿 */
export function alignOf(position: string): { align: 'left' | 'center' | 'right'; x: number; dir: 1 | -1; panelX: number } {
  if (position === 'topLeft') return { align: 'left', x: 0, dir: -1, panelX: -4 };
  if (position === 'top') return { align: 'center', x: BLOCK_W / 2, dir: 1, panelX: (BLOCK_W - PANEL.w) / 2 };
  return { align: 'right', x: BLOCK_W, dir: 1, panelX: PANEL.x };
}

export interface Objective {
  /** 进来、开始完成、开始离开、完全离开的时刻；不完成的 complete 为 null，留到最后的 leave 为 null */
  enter: number;
  complete: number | null;
  leave: number | null;
}

/**
 * 每条目标的时刻：n 条均分 [start, end)；第 i 条在它那段开头进来。
 * 除最后一条外都在段末 COMPLETE + LEAVE 之前完成、段末之前离开；最后一条按 completeLast 决定完成与否，一直留到淡出。
 * 段太短（< ENTER + COMPLETE + LEAVE）时按比例压短各个动作。
 */
export function objectiveTimes(n: number, start: number, end: number, completeLast: boolean): { list: Objective[]; squeeze: number } {
  const count = Math.max(1, Math.round(n));
  const span = Math.max(0.01, end - start) / count;
  const need = ENTER + COMPLETE + LEAVE + 0.2;
  const squeeze = Math.min(1, span / need);
  const list: Objective[] = [];
  for (let i = 0; i < count; i++) {
    const enter = start + i * span;
    const last = i === count - 1;
    const segEnd = enter + span;
    if (!last) list.push({ enter, complete: segEnd - (COMPLETE + LEAVE) * squeeze, leave: segEnd - LEAVE * squeeze });
    else list.push({ enter, complete: completeLast ? Math.max(enter + ENTER * squeeze, end - COMPLETE - 0.1) : null, leave: null });
  }
  return { list, squeeze };
}

const clamp01 = (x: number) => Math.min(1, Math.max(0, x));
const easeOutCubic = (x: number) => 1 - Math.pow(1 - clamp01(x), 3);
const easeInCubic = (x: number) => Math.pow(clamp01(x), 3);

export interface LineState {
  /** 往右挪了多少参考像素（进来前、离开后是 SLIDE） */
  dx: number;
  alpha: number;
  /** 变金的程度 0–1（完成时） */
  gold: number;
  /** 完成那一下的白闪 0–1 */
  flash: number;
}

/** 一条目标某个时刻的样子；delay 是这一行比标题晚进来多少（任务名那一行 SUB_DELAY） */
export function lineAt(o: Objective, t: number, squeeze = 1, delay = 0): LineState {
  const enterDur = ENTER * squeeze;
  const p = (t - o.enter - delay) / enterDur;
  let dx = SLIDE * (1 - easeOutCubic(p));
  let alpha = clamp01(p * 1.6);
  if (o.leave !== null && t >= o.leave) {
    const q = (t - o.leave) / (LEAVE * squeeze);
    dx = SLIDE * easeInCubic(q);
    alpha = 1 - clamp01(q);
  }
  let gold = 0;
  let flash = 0;
  if (o.complete !== null && t >= o.complete) {
    const c = (t - o.complete) / (COMPLETE * squeeze);
    gold = clamp01(c / 0.4);
    flash = c < 0 ? 0 : Math.max(0, 1 - c / 0.5) * clamp01(c / 0.08);
  }
  return { dx, alpha, gold, flash };
}

/** 事件面板：at 时刻从右边滑进（PANEL_IN），一直留着；at 为 null 时不出现。返回挪动（参考像素）和不透明度 */
export function panelAt(at: number | null, t: number): { dx: number; alpha: number } {
  if (at === null) return { dx: SLIDE, alpha: 0 };
  const p = (t - at) / PANEL_IN;
  return { dx: SLIDE * (1 - easeOutCubic(p)), alpha: clamp01(p * 1.5) };
}

/** 两个 #RRGGBB 之间插值 */
export function mixHex(a: string, b: string, f: number): string {
  const pa = Number.parseInt(a.slice(1, 7), 16);
  const pb = Number.parseInt(b.slice(1, 7), 16);
  const ch = (s: number) => {
    const x = (pa >> s) & 255;
    const y = (pb >> s) & 255;
    return Math.round(x + (y - x) * clamp01(f));
  };
  return '#' + [16, 8, 0].map((s) => ch(s).toString(16).padStart(2, '0')).join('');
}

/** 六边形描边的覆盖率（尖顶朝上，w × h 的框里，描边宽 line，像素中心 (x, y)，0–1）：给模板在 setup 里画贴图用 */
export function hexOutline(x: number, y: number, w: number, h: number, line: number): number {
  const cx = w / 2;
  const cy = h / 2;
  // 尖顶六边形：两条竖边在 |dx| = hw，侧角在 |dy| = hh / 2，顶点在 |dy| = hh：|dx| ≤ hw 且 |dy| + |dx| × (hh / 2) / hw ≤ hh
  const hw = w / 2;
  const hh = h / 2;
  const t = hh / 2 / hw;
  const d = (px: number, py: number) => Math.max(Math.abs(px - cx) - hw, (Math.abs(py - cy) + Math.abs(px - cx) * t - hh) / Math.hypot(1, t));
  const dist = d(x, y);
  // 在 [−line, 0] 之间是描边，边缘 1 像素抗锯齿
  return clamp01(Math.min(dist + line + 0.5, 0.5 - dist));
}
