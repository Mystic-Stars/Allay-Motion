// 031 获得物品的纯函数部分：稀有度颜色、版式（物品、放射光、名称的位置和大小）、各阶段的动作曲线。
// 不依赖 ctx，验收测试直接导入（tests/unit/T-TPL-C031.item-showcase.test.ts）。依据见 docs/templates/item-showcase.md。

export type Rarity = 'common' | 'uncommon' | 'rare' | 'epic';
export const RARITIES: readonly Rarity[] = ['common', 'uncommon', 'rare', 'epic'];

/** 物品名称的四种稀有度颜色：白、黄（§e）、青（§b）、品红（§d） */
export const RARITY_COLORS: Readonly<Record<Rarity, string>> = {
  common: '#FFFFFF',
  uncommon: '#FFFF55',
  rare: '#55FFFF',
  epic: '#FF55FF',
};

export const rarityOf = (v: unknown): Rarity => (RARITIES.includes(v as Rarity) ? (v as Rarity) : 'uncommon');

/** scale = 1 时物品的高：舞台短边的 32% */
export const ITEM_SHARE = 0.32;
/** 放射光的半径（相对物品的高） */
export const RAY_RADIUS = 0.95;
/** 名称一个字体像素的大小（相对物品的一个贴图像素 = 物品高 / 16） */
export const NAME_PIXEL = 0.5;
/** 名称上边离物品下边的距离（相对物品的高） */
export const NAME_GAP = 0.2;
/** 方块物品画成多大（相对平面物品的高）：立方体转起来对角线更长 */
export const BLOCK_SHARE = 0.62;

export interface ShowcaseBox {
  width: number;
  height: number;
  /** 物品中心离整组上边的距离 */
  itemY: number;
  /** 名称上边离整组上边的距离 */
  nameTop: number;
}

/**
 * 整组的外接框（设计单位）：上面到放射光的顶（没有放射光时到物品的顶，留出浮动的余量），下面到名称的底；
 * 宽度取放射光的直径和名称的宽里大的那个。
 */
export function showcaseBox(item: number, nameWidth: number, nameHeight: number, rays: boolean): ShowcaseBox {
  const top = rays ? RAY_RADIUS * item : 0.62 * item;
  const nameTop = top + item * (0.5 + NAME_GAP);
  return {
    width: Math.max(rays ? 2 * RAY_RADIUS * item : 1.1 * item, nameWidth),
    height: nameTop + nameHeight,
    itemY: top,
    nameTop,
  };
}

/** 放不下时整组缩小的比例（不放大） */
export function fitShrink(stageW: number, stageH: number, box: Pick<ShowcaseBox, 'width' | 'height'>, margin: number): number {
  return Math.max(0.05, Math.min(1, (stageW - 2 * margin) / box.width, (stageH - 2 * margin) / box.height));
}

const cubicOut = (p: number): number => 1 - (1 - p) ** 3;
const backOut = (p: number): number => {
  const c = 1.70158;
  return 1 + (c + 1) * (p - 1) ** 3 + c * (p - 1) ** 2;
};
const clamp01 = (x: number): number => (x <= 0 ? 0 : x >= 1 ? 1 : x);

/** 升起的那一段占进入阶段的比例；名称在进入阶段的最后这一段弹出 */
export const RISE_SHARE = 0.75;
export const NAME_SHARE = 0.35;

export interface ItemPose {
  /** 相对停留位置的竖直偏移（相对物品的高，+ 向上） */
  dy: number;
  /** 缩放（相对物品的高） */
  scale: number;
  /** 额外转的圈数（升起时多转一圈、慢下来） */
  extraTurns: number;
}

/** 进入阶段（p = 0–1）：从下方 0.9 个物品高处升上来、回弹着放大，多转一圈 */
export function enterPose(p: number): ItemPose {
  const q = clamp01(p / RISE_SHARE);
  if (q <= 0) return { dy: -0.9, scale: 0, extraTurns: 0 };
  if (q >= 1) return { dy: 0, scale: 1, extraTurns: 1 };
  return { dy: -0.9 * (1 - cubicOut(q)), scale: backOut(q), extraTurns: cubicOut(q) };
}

/** 退出阶段（p = 0–1）：往上升一点、缩没 */
export function exitPose(p: number): ItemPose {
  const q = clamp01(p);
  return { dy: 0.25 * q * q, scale: 1 - q * q * q, extraTurns: 1 + 0.5 * q * q };
}

/** 停留时的上下浮动（相对物品的高）：从 0 开始，0.4 Hz */
export function bob(sinceArrive: number): number {
  return sinceArrive <= 0 ? 0 : 0.03 * Math.sin(2 * Math.PI * 0.4 * sinceArrive);
}

/** 名称的弹出：进入阶段最后 NAME_SHARE 里从 0 回弹到 1；退出阶段的前 60% 里淡出 */
export function namePop(pIn: number, pOut: number): { scale: number; alpha: number } {
  const q = clamp01((pIn - (1 - NAME_SHARE)) / NAME_SHARE);
  const fade = 1 - clamp01(pOut / 0.6);
  return { scale: q <= 0 ? 0 : q >= 1 ? 1 : backOut(q), alpha: Math.min(clamp01(q * 2), fade) };
}

/** 放射光的大小和亮度：进入阶段的后 70% 里长出来，退出阶段里收回 */
export function rayEnvelope(pIn: number, pOut: number): number {
  return cubicOut(clamp01((pIn - 0.3) / 0.7)) * (1 - cubicOut(clamp01(pOut)));
}

/**
 * 附魔光效的贴图坐标（物品上 0–1 的 uv → 光效贴图的 uv）：光效贴图转 10°、一个物品覆盖贴图的 1/4，
 * 横向每 13.75 秒、纵向每 3.75 秒滚过一整张（游戏里按毫秒 × 8 对 110000、30000 取余）。
 */
export const GLINT_TILE = 0.25;
export const GLINT_PERIOD: readonly number[] = [13.75, 3.75];
export const GLINT_ANGLE = Math.PI / 18;
export function glintUv(u: number, v: number, t: number): [number, number] {
  const c = Math.cos(GLINT_ANGLE);
  const s = Math.sin(GLINT_ANGLE);
  const x = u * GLINT_TILE;
  const y = v * GLINT_TILE;
  return [c * x - s * y - t / GLINT_PERIOD[0]!, s * x + c * y + t / GLINT_PERIOD[1]!];
}

/** 物品贴图的路径：用来给附魔光效做遮罩（光效只在物品不透明的像素上）。先试 item/<名字>，再试几种常见的变体 */
export function maskTextureIds(itemId: string): string[] {
  const colon = itemId.indexOf(':');
  const ns = colon >= 0 ? itemId.slice(0, colon) : 'minecraft';
  const name = colon >= 0 ? itemId.slice(colon + 1) : itemId;
  const alias: Record<string, string> = { enchanted_golden_apple: 'golden_apple', crossbow: 'crossbow_standby' };
  const base = alias[name] ?? name;
  return [`${ns}:item/${base}`, `${ns}:item/${base}_00`, `${ns}:block/${base}`];
}
