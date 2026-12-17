// 名牌的版式和分段时间（纯函数，T-TPL-C071 直接测）。单位是界面像素（一个界面像素 = guiScale 个设计单位），y 向下。
// 依据见 docs/templates/nameplate.md。

/** 实体名称标签的底色：25% 不透明的黑（0x40000000） */
export const PLATE_ALPHA = 0x40 / 255;

/** 皮肤里脸和帽子层正面的区域（64 × 64 或旧的 64 × 32 皮肤，单位是皮肤像素，按 64 宽换算） */
export const FACE = [8, 8, 8, 8] as const;
export const HAT = [40, 8, 8, 8] as const;

export const PAD = 3;
export const AVATAR = 24;
/** 强调条的宽度 */
export const BAR = 2;
/** 名字是界面像素的 2 倍大，说明 1 倍；字体行高 9（含阴影位），字高 8 */
export const NAME_SCALE = 2;

export interface PlateLayout {
  width: number;
  height: number;
  /** 头像左上角（相对名牌左上角；强调条在名牌外侧，不占名牌的宽度） */
  avatarX: number;
  avatarY: number;
  textX: number;
  nameTop: number;
  roleTop: number;
}

/**
 * 名牌的版式：左边头像（24 × 24，四周空 3），右边名字（2 倍）和一行说明（1 倍），说明在名字下面空 3。
 * 没有说明时名字在头像旁边竖直居中。宽度 = 头像 + 文字最宽的一行 + 两边的空白。
 * nameW、roleW 是文字的宽（界面像素，已含倍数）。
 */
export function plateLayout(nameW: number, roleW: number, hasRole: boolean): PlateLayout {
  const height = AVATAR + 2 * PAD;
  const textX = PAD + AVATAR + 5;
  const nameH = 8 * NAME_SCALE;
  const block = hasRole ? nameH + 3 + 8 : nameH;
  const nameTop = Math.round((height - block) / 2);
  return {
    width: textX + Math.max(nameW, roleW, 16) + 6,
    height,
    avatarX: PAD,
    avatarY: PAD,
    textX,
    nameTop,
    roleTop: nameTop + nameH + 3,
  };
}

/** 皮肤贴图里一块区域的 UV（0–1，v 向下）：按贴图的实际宽高换算（64 × 32 的旧皮肤、高清皮肤都对） */
export function skinUv(region: readonly number[], texW: number, texH: number): [number, number, number, number] {
  const k = texW / 64;
  const [x = 0, y = 0, w = 0, h = 0] = region;
  return [(x * k) / texW, (y * k) / texH, ((x + w) * k) / texW, ((y + h) * k) / texH];
}

/** 进入的三段（占进入阶段的比例）：强调条长出来、名牌从强调条后面展开、头像和文字进来 */
export const IN_BAR = [0, 0.3] as const;
export const IN_PLATE = [0.2, 0.75] as const;
export const IN_CONTENT = [0.5, 1] as const;
/** 退出：内容先走、名牌收回强调条、强调条缩没 */
export const OUT_CONTENT = [0, 0.4] as const;
export const OUT_PLATE = [0.2, 0.75] as const;
export const OUT_BAR = [0.65, 1] as const;

/** p 在 [a, b] 里的进度，两端精确 */
export function sub(p: number, range: readonly [number, number]): number {
  const [a, b] = range;
  if (p <= a) return 0;
  if (p >= b) return 1;
  return (p - a) / (b - a);
}

export const cubicOut = (p: number): number => (p <= 0 ? 0 : p >= 1 ? 1 : 1 - (1 - p) ** 3);
export const cubicIn = (p: number): number => (p <= 0 ? 0 : p >= 1 ? 1 : p ** 3);
/** 回弹（过冲约 10%） */
export function backOut(p: number): number {
  if (p <= 0) return 0;
  if (p >= 1) return 1;
  const c = 1.70158;
  const q = p - 1;
  return 1 + (c + 1) * q * q * q + c * q * q;
}

export interface PlateState {
  /** 强调条的高度比例（0–1，从竖直中线向上下长） */
  bar: number;
  /** 名牌展开的宽度比例（0–1） */
  plate: number;
  /** 头像的缩放、文字的不透明度和横向偏移（界面像素） */
  avatar: number;
  text: number;
  textShift: number;
}

/** pin、pout 是进入、退出阶段的进度（0–1）。pin = 0 或 pout = 1 时什么都没有 */
export function plateState(pin: number, pout: number): PlateState {
  const bar = cubicOut(sub(pin, IN_BAR)) * (1 - cubicIn(sub(pout, OUT_BAR)));
  const plate = cubicOut(sub(pin, IN_PLATE)) * (1 - cubicIn(sub(pout, OUT_PLATE)));
  const cin = sub(pin, IN_CONTENT);
  const cout = sub(pout, OUT_CONTENT);
  return {
    bar,
    plate,
    avatar: backOut(cin) * (1 - cubicIn(cout)),
    text: Math.min(1, cin * 1.5) * (1 - cout),
    // + 0：把 −0 变成 0
    textShift: -8 * (1 - cubicOut(cin)) - 8 * cubicIn(cout) + 0,
  };
}

export const ANCHOR_SIDES = ['left', 'right'] as const;
