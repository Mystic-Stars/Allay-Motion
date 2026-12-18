// 告示牌的贴图区域、文字版式、颜色和动作公式（纯函数，T-TPL-C069 直接测）。依据见 docs/templates/sign-post.md。
// 单位：贴图像素（告示牌贴图 64 × 32，一个贴图像素 = 模型里的一个像素）。

export type Region = readonly [x: number, y: number, w: number, h: number];

/** 贴图大小 */
export const SIGN_TEX_W = 64;
export const SIGN_TEX_H = 32;

/** 立式告示牌：牌面 24 × 12 × 2 的长方体、木棍 2 × 14 × 2（箱体展开在 (0, 0) 和 (0, 14)），这里只取正面 */
export const STANDING = {
  board: [2, 2, 24, 12] as Region,
  stick: [2, 16, 2, 14] as Region,
  /** 一个贴图像素里有几个字体像素（文字缩放 2/3 × 1/64 格、模型缩放 2/3） */
  fontPerTexel: 4,
  lineHeight: 10,
  maxLineWidth: 90,
} as const;

/** 悬挂式告示牌：牌面 14 × 10 × 2 的长方体（展开在 (0, 12)），两根链子是 3 × 6 的面（(0, 6) 一块） */
export const HANGING = {
  board: [2, 14, 14, 10] as Region,
  chain: [0, 6, 3, 6] as Region,
  /** 两根链子的中心离牌面中线的距离（贴图像素） */
  chainX: 5,
  /** 文字缩放 0.9 × 1/64 格、模型缩放 1：(1/16) ÷ (0.9/64) */
  fontPerTexel: 64 / 16 / 0.9,
  lineHeight: 9,
  maxLineWidth: 60,
} as const;

export const LINES = 4;

/**
 * 第 i 行文字（0–3）上边离牌面中心的距离，单位是字体像素（向下为正）：
 * 游戏里四行按 i × 行高 − 4 × 行高 / 2 摆，整块在牌面中心上下对称。
 */
export function lineTop(i: number, lineHeight: number): number {
  return i * lineHeight - (LINES * lineHeight) / 2;
}

/** 染料的文字颜色（DyeColor 的 textColor） */
export const DYE_TEXT: Readonly<Record<string, string>> = {
  white: '#FFFFFF',
  orange: '#FF681F',
  magenta: '#FF00FF',
  light_blue: '#9AC0CD',
  yellow: '#FFFF00',
  lime: '#BFFF00',
  pink: '#FF69B4',
  gray: '#808080',
  light_gray: '#D3D3D3',
  cyan: '#00FFFF',
  purple: '#A020F0',
  blue: '#0000FF',
  brown: '#8B4513',
  green: '#00FF00',
  red: '#FF0000',
  black: '#000000',
};

const hex = (n: number) => `#${n.toString(16).padStart(6, '0').toUpperCase()}`;

/**
 * 告示牌上文字实际画出来的颜色。不发光：染料色的每个通道 × 0.4（取整）；
 * 发光：染料色本身，描边是 × 0.4 的暗色，黑色染料发光时描边是 #F0EBCC。
 */
export function signColors(dye: string, glowing: boolean): { text: string; outline: string | null } {
  const base = Number.parseInt((DYE_TEXT[dye] ?? DYE_TEXT.black!).slice(1), 16);
  const dark = hex((Math.floor(((base >> 16) & 255) * 0.4) << 16) | (Math.floor(((base >> 8) & 255) * 0.4) << 8) | Math.floor((base & 255) * 0.4));
  if (!glowing) return { text: dark, outline: null };
  return { text: hex(base), outline: dye === 'black' ? '#F0EBCC' : dark };
}

/** 没有原版贴图时牌面和木棍的纯色（各木种木板的大致颜色） */
export const WOOD_COLORS: Readonly<Record<string, readonly [board: string, stick: string]>> = {
  oak: ['#B8945F', '#6B5133'],
  spruce: ['#7A5A34', '#3D2A16'],
  birch: ['#D7C185', '#D8D7D2'],
  jungle: ['#B88764', '#554419'],
  acacia: ['#A85A32', '#676157'],
  dark_oak: ['#4F3218', '#3B2912'],
  mangrove: ['#773934', '#5B4A31'],
  cherry: ['#E3B3AD', '#3A1E25'],
  pale_oak: ['#E6DCD8', '#5C5755'],
  bamboo: ['#C9B556', '#7C8A31'],
  crimson: ['#6A344B', '#5C1A1F'],
  warped: ['#2B6963', '#583A50'],
};
export const WOODS = Object.keys(WOOD_COLORS);

/** 三次缓出 */
export const cubicOut = (p: number): number => (p <= 0 ? 0 : p >= 1 ? 1 : 1 - (1 - p) ** 3);
/** 三次缓入 */
export const cubicIn = (p: number): number => (p <= 0 ? 0 : p >= 1 ? 1 : p ** 3);

/**
 * 落定后的晃动（弧度）：阻尼正弦，τ 是落定后经过的秒数。立式的是插进地里后往一边歪一下再回正，
 * 悬挂式的是挂上后像钟摆一样来回摆。τ ≤ 0 时为 0。
 */
export function wobble(tau: number, amplitude: number, freq: number, damping: number): number {
  if (tau <= 0) return 0;
  return amplitude * Math.exp(-damping * tau) * Math.sin(2 * Math.PI * freq * tau);
}

/** 进入的位移占进入阶段的比例：前 70% 移到位，后 30% 和停留阶段里晃 */
export const MOVE_SHARE = 0.7;

/** 逐字打出：每行的字依次打，开始于 start，每秒 cps 个字；返回第 i 行此刻打出了几个字 */
export function typedCounts(t: number, start: number, cps: number, lengths: readonly number[]): number[] {
  let left = t <= start ? 0 : Math.floor((t - start) * cps + 1e-9);
  return lengths.map((n) => {
    const k = Math.min(n, left);
    left -= k;
    return k;
  });
}

/** 打字速度：默认每秒 cps 个字；全部打完会超过 deadline 时加快，正好在 deadline 打完 */
export function typingSpeed(totalChars: number, start: number, deadline: number, cps: number): number {
  const room = deadline - start;
  if (totalChars <= 0 || room <= 0) return Math.max(1, cps);
  return Math.max(cps, totalChars / room);
}

/**
 * 整块告示牌的缩放：宽（贴图像素）× scale 超过舞台宽减两侧边距、或高超过舞台高的 90% 时缩小。
 */
export function fitTexel(stage: { width: number; height: number }, scale: number, signW: number, signH: number, margin: number): number {
  return Math.max(0.5, Math.min(scale, (stage.width - 2 * margin) / signW, (stage.height * 0.9) / signH));
}
