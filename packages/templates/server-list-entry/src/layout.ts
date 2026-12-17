// 051 多人游戏的服务器条目的版式和节拍（界面像素、秒）。纯函数，验收测试直接导入。依据见 docs/templates/server-list-entry.md。
//
// 局部坐标：原点在条目内容的左上角（图标的左上角），也就是游戏里列表给这一行的 (left, top)。

/** 列表的行宽 305；每行 36 高，内容 32 高 */
export const ROW_W = 305;
export const ROW_H = 36;
export const CONTENT_H = 32;
/** 图标 32 × 32 在 (0, 0)；文字从 32 + 3 起 */
export const ICON = 32;
export const TEXT_X = ICON + 3;
/** 名字的上边 1；简介两行的上边 12、21 */
export const NAME_Y = 1;
export const MOTD_Y = [12, 21] as const;
/** 信号格 10 × 8 在 (行宽 − 15, 0)；人数右对齐到信号格左边再空 5，上边 1 */
export const STATUS_W = 10;
export const STATUS_H = 8;
export const STATUS_X = ROW_W - STATUS_W - 5;
export const COUNT_RIGHT = STATUS_X - 5;
export const COUNT_Y = 1;

/** 简介默认的颜色 0xFF808080；人数是灰色（§7）的数字、深灰（§8）的斜杠；连不上时简介是红色 */
export const MOTD_COLOR = '#808080';
export const CANT_CONNECT_COLOR = '#FF0000';
/** 悬停时图标上盖的 0xA0909090 */
export const HOVER_FILL = { color: '#909090', alpha: 0xa0 / 255 } as const;

/** 选中框：外面一圈 (−2, −2) 起 305 × 36，有焦点时白、没有时 #808080；里面 (−1, −1) 起 303 × 34 的黑底 */
export const SELECT_OUTER = [-2, -2, ROW_W, CONTENT_H + 4] as const;
export const SELECT_INNER = [-1, -1, ROW_W - 2, CONTENT_H + 2] as const;
export const SELECT_FOCUSED = '#FFFFFF';
export const SELECT_UNFOCUSED = '#808080';

/** 整个条目的外框（含选中框），放置和缩放按它算 */
export const BOX = { x: -2, y: -2, w: ROW_W, h: CONTENT_H + 4 } as const;

/** 信号格：未知 / 连不上是 0（unreachable），否则 5 格（< 150 毫秒）到 1 格（≥ 1000） */
export function pingLevel(ping: number): number {
  if (ping < 0) return 0;
  if (ping < 150) return 5;
  if (ping < 300) return 4;
  if (ping < 600) return 3;
  if (ping < 1000) return 2;
  return 1;
}

/**
 * 检测中的动画：每 100 毫秒一帧，(t / 0.1 + 行号 × 2) & 7，大于 4 时取 8 − i，所以是 1 2 3 4 5 4 3 2 来回（pinging_1–5）。
 * 返回 1–5
 */
export function pingingFrame(t: number, index = 0): number {
  let i = (Math.floor(Math.max(0, t) * 10) + index * 2) & 7;
  if (i > 4) i = 8 - i;
  return i + 1;
}

/** “人数/上限”：数字灰色、斜杠深灰（multiplayer.status.player_count “%s/%s”） */
export const playerCount = (online: number, max: number): string => `§7${Math.max(0, Math.round(online))}§8/§7${Math.max(0, Math.round(max))}`;

/** 两行简介：多出来的行丢掉 */
export function motdLines(text: string): string[] {
  return text.replace(/\s+$/, '').split('\n').slice(0, 2);
}

export interface Beats {
  /** 检测完成（简介、人数、信号格出现）的时刻 */
  loadAt: number;
  /** 鼠标移到条目上（图标变暗、出现加入箭头）的时刻；不悬停时是 null */
  hoverAt: number | null;
  /** 鼠标移到箭头上（箭头变亮）的时刻 */
  highlightAt: number | null;
  /** 点击（放声音）的时刻；之后进入退出 */
  clickAt: number | null;
}

/**
 * 停留阶段里的节拍：检测持续 pingTime（不超过停留的 40%）；检测完 0.7 秒后（不晚于停留的 60%）悬停；
 * 点击在退出开始前 0.15 秒，箭头在点击前 0.35 秒（不早于悬停）变亮
 */
export function beats(inEnd: number, outStart: number, pingTime: number, hover: boolean, click: boolean): Beats {
  const hold = Math.max(0, outStart - inEnd);
  const loadAt = inEnd + Math.min(Math.max(0, pingTime), hold * 0.4);
  if (!hover) return { loadAt, hoverAt: null, highlightAt: null, clickAt: null };
  const hoverAt = Math.max(loadAt, Math.min(loadAt + 0.7, inEnd + hold * 0.6));
  if (!click) return { loadAt, hoverAt, highlightAt: null, clickAt: null };
  const clickAt = Math.min(outStart, Math.max(hoverAt + 0.1, outStart - 0.15));
  const highlightAt = Math.max(hoverAt, clickAt - 0.35);
  return { loadAt, hoverAt, highlightAt, clickAt };
}
