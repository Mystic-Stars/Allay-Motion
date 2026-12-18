// 048 铁砧改名的版式和打字节拍（界面像素、秒）。纯函数，验收测试直接导入。依据见 docs/templates/anvil-rename.md。
import { anchorTopLeft, type Anchor } from '../../_lib/src/gui';
import { CONTAINER_H, CONTAINER_W } from '../../_lib/src/ui-container';

export const PANEL_TEXTURE = 'minecraft:gui/container/anvil';
/** 两个输入格和产物格的物品左上角 */
export const INPUT1: readonly [number, number] = [27, 47];
export const INPUT2: readonly [number, number] = [76, 47];
export const OUTPUT: readonly [number, number] = [134, 47];
/** 标题“修复和命名”、“物品栏”的左上角；容器标签 #404040、不带阴影 */
export const TITLE_X = 60;
export const TITLE_Y = 6;
export const INVENTORY_LABEL_X = 8;
export const INVENTORY_LABEL_Y = 72;
export const LABEL_COLOR = '#404040';

/** 输入框：110 × 16 的精灵在 (59, 20)；有物品时 text_field，没有时 text_field_disabled */
export const FIELD = { x: 59, y: 20, w: 110, h: 16 } as const;
export const FIELD_SPRITE = 'minecraft:gui/sprites/container/anvil/text_field';
export const FIELD_DISABLED_SPRITE = 'minecraft:gui/sprites/container/anvil/text_field_disabled';
/** 1.20.1 的旧图集（面板贴图的下面）：输入框、不可用的输入框 */
export const FIELD_ATLAS: readonly number[] = [0, 166, 110, 16];
export const FIELD_DISABLED_ATLAS: readonly number[] = [0, 182, 110, 16];
/** 输入框里的文字：左上在 (62, 24)，可见宽度 103，白字带阴影，最长 50 字 */
export const TEXT_X = 62;
export const TEXT_Y = 24;
export const TEXT_W = 103;
export const MAX_NAME = 50;
/** 光标在末尾时是闪烁的“_”：每 300 毫秒亮灭一次 */
export const BLINK = 0.3;

/** 红叉（有输入但出不了东西时，在两个输入格之间的箭头上）：28 × 21 在 (99, 45) */
export const ERROR = { x: 99, y: 45, w: 28, h: 21 } as const;
export const ERROR_SPRITE = 'minecraft:gui/sprites/container/anvil/error';
export const ERROR_ATLAS: readonly number[] = [176, 0, 28, 21];

/** 花费文字：绿色 #80FF20，过于昂贵时红色 #FF6060，带阴影；右对齐，背后一块 0x4F000000 的底 */
export const COST_COLOR = '#80FF20';
export const EXPENSIVE_COLOR = '#FF6060';
export const COST_Y = 69;
export const COST_BACK_ALPHA = 0x4f / 255;
/** 花费文字的左边：176 − 8 − 宽 − 2 */
export const costX = (width: number): number => CONTAINER_W - 8 - width - 2;
/** 花费文字的底：从 (x − 2, 67) 到 (168, 79) */
export function costBack(width: number): [number, number, number, number] {
  const x = costX(width);
  return [x - 2, 67, CONTAINER_W - 8 - (x - 2), 12];
}

/** 把“附魔花费：%1$s”里的 %1$s（或 %s）换成花费 */
export const formatCost = (template: string, cost: number): string => template.replace(/%(1\$)?s/, String(cost));

/** 按字符（不是 UTF-16 单元）切开，最多 MAX_NAME 个 */
export const charsOf = (text: string): string[] => [...text.replace(/[\r\n]/g, '')].slice(0, MAX_NAME);

export interface FieldState {
  /** 从这一刻起 */
  at: number;
  /** 输入框里的字 */
  text: string;
  /** 这一步是打出来的一个字（放打字声） */
  typed: boolean;
}

export interface Plan {
  /** 第一个物品放进去（输入框变成可用、显示物品原来的名字）的时刻 */
  placeAt: number;
  /** 第二个物品放进去的时刻；不用时是 null */
  secondAt: number | null;
  /** 拿走产物的时刻；不拿时是 null */
  takeAt: number | null;
  /** 输入框里的字随时间的变化：第一项在 placeAt，是原来的名字；之后一个字一个字删掉，再一个字一个字打出新名字 */
  states: FieldState[];
}

/**
 * 停留阶段里的安排。进入完成后 0.25 秒（停留短时取 10%）放第一个物品，第二个再晚 0.3 秒（取 8%）；
 * 再过 0.4 秒（取 10%）开始删原来的名字（每秒 2 × typeSpeed 个字），停 0.2 秒（取 5%）再打新名字（每秒 typeSpeed 个字）。
 * 放不下时整体加快，让打完到拿走（或退出）之间至少留 0.6 秒（取 15%）。拿走在退出前 0.5 秒（取 15%）
 */
export function plan(inEnd: number, outStart: number, original: readonly string[], name: readonly string[], typeSpeed: number, opts: { second: boolean; take: boolean }): Plan {
  const hold = Math.max(0, outStart - inEnd);
  const placeAt = inEnd + Math.min(0.25, hold * 0.1);
  const secondAt = opts.second ? placeAt + Math.min(0.3, hold * 0.08) : null;
  const takeAt = opts.take ? outStart - Math.min(0.5, hold * 0.15) : null;
  const editStart = (secondAt ?? placeAt) + Math.min(0.4, hold * 0.1);
  const editEnd = (takeAt ?? outStart) - Math.min(0.6, hold * 0.15);
  const speed = Math.max(0.1, typeSpeed);
  const eraseStep = 1 / (2 * speed);
  const typeStep = 1 / speed;
  const gap = original.length > 0 && name.length > 0 ? Math.min(0.2, hold * 0.05) : 0;
  const need = original.length * eraseStep + gap + Math.max(0, name.length - 1) * typeStep;
  const f = need > 0 ? Math.min(1, Math.max(0, editEnd - editStart) / need) : 1;
  const states: FieldState[] = [{ at: placeAt, text: original.join(''), typed: false }];
  for (let i = 1; i <= original.length; i++) states.push({ at: editStart + i * eraseStep * f, text: original.slice(0, original.length - i).join(''), typed: false });
  const typeStart = editStart + (original.length * eraseStep + gap) * f;
  for (let i = 0; i < name.length; i++) states.push({ at: typeStart + i * typeStep * f, text: name.slice(0, i + 1).join(''), typed: true });
  return { placeAt, secondAt, takeAt, states };
}

/** t 时刻输入框的状态序号（plan.states 里的）；第一个物品放进去之前是 −1 */
export function stateIndex(states: readonly FieldState[], t: number): number {
  let k = -1;
  for (let i = 0; i < states.length; i++) if (t >= states[i]!.at) k = i;
  return k;
}

/** 光标亮吗：从上一次改动（或获得焦点）起每 0.3 秒亮灭一次，先亮 */
export const cursorOn = (t: number, since: number): boolean => t >= since && Math.floor((t - since) / BLINK) % 2 === 0;

/**
 * 输入框显示哪一段：光标在末尾时，显示能放进 103 宽的最长结尾。advances 是每个字的前进宽度（界面像素）。
 * 返回第一个显示的字的序号
 */
export function visibleStart(advances: readonly number[], width = TEXT_W): number {
  let sum = 0;
  for (let i = advances.length - 1; i >= 0; i--) {
    sum += advances[i]!;
    if (sum > width) return i + 1;
  }
  return 0;
}

export interface Placement {
  unit: number;
  x: number;
  y: number;
}

/** 放不下时整体缩小（面板四周至少留 margin，居中时留 4），再按停靠位置摆 */
export function placePanel(stage: { width: number; height: number }, guiScale: number, anchor: Anchor, margin: number): Placement {
  const m = anchor === 'center' ? 4 : Math.max(0, margin);
  const unit = Math.max(0.1, Math.min(guiScale, stage.width / (CONTAINER_W + 2 * m), stage.height / (CONTAINER_H + 2 * m)));
  const p = anchorTopLeft({ width: stage.width / unit, height: stage.height / unit }, anchor, CONTAINER_W, CONTAINER_H, m);
  return { unit, x: Math.round(p.x), y: Math.round(p.y) };
}

/** 弹跳缓动（同 easings 的 bounceOut），端点精确是 0 和 1 */
export function bounceOut(x: number): number {
  const n = 7.5625;
  const d = 2.75;
  if (x <= 0) return 0;
  if (x >= 1) return 1;
  const arc = (c: number, base: number) => n * (x - c / d) * (x - c / d) + base;
  if (x < 1 / d) return n * x * x;
  if (x < 2 / d) return arc(1.5, 0.75);
  if (x < 2.5 / d) return arc(2.25, 0.9375);
  return arc(2.625, 0.984375);
}

/** 进入（p）和退出（q）时面板的竖直偏移（界面像素，负的是往上）：从上面 16 落下来、落地弹两下（铁砧很重）；退出时往上提 10 */
export function panelOffset(p: number, q: number): number {
  return -16 * (1 - bounceOut(p)) - 10 * q * q;
}

/** 物品出现的小弹跳：0.12 秒里从 1.2 倍缩回 1 倍；出现前是 0 */
export function popScale(t: number, at: number): number {
  if (t < at) return 0;
  const k = Math.min(1, (t - at) / 0.12);
  return 1 + 0.2 * (1 - k) * (1 - k);
}
