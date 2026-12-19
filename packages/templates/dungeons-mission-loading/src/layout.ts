// D002 关卡加载的纯函数：插画的推近、各段透明度、提示轮换、加载图标、默认插画的画法（docs/template-catalog-dungeons.md 2.1）。
// 不依赖 ctx，测试直接导入。
//
// 加载画面没有找到截图，版式、动作全凭记忆：插画铺满、下方一条由透明到近黑的渐变带，任务名、地区、提示左下对齐，
// 右下角一个转动的加载图标。字的样子照一代关卡完成截图（refs/dungeons/steam-12.jpg）的任务名（白色粗像素字）和金色小字。
// 默认插画不能取游戏的图（规划 2.8），这里按调色板画一张分层的方块山景（天空渐变、远近四层台阶状的山和树、太阳的光晕），
// 用户可以换成自己的图片。
import { refBlock, refBlockScale, type RefBlock } from '../../_lib/src/dungeons/layout';

type StageSize = { width: number; height: number };

/** 文字块（左下）：参考尺寸、离屏幕左边和下边 */
export const TEXT_W = 1100;
export const TEXT_H = 190;
export const TEXT_MARGIN_X = 96;
export const TEXT_MARGIN_Y = 70;
/** 块内：任务名顶、地区顶、提示顶；字号（游戏字体大写 7 个字体像素高；无衬线字号按大写约 7 个字体像素） */
export const MISSION_Y = 0;
export const MISSION_SIZE = 5;
export const REGION_Y = 52;
export const REGION_SIZE = 2.6;
export const TIP_Y = 120;
export const TIP_SIZE = 2.4;
/** 渐变带占屏幕高的比例、最深处的不透明度 */
export const BAND = 0.42;
export const BAND_ALPHA = 0.88;
/** 加载图标：中心离右下角、半径、方块边长、几块 */
export const SPIN_MARGIN = 110;
export const SPIN_R = 22;
export const SPIN_DOT = 9;
export const SPIN_DOTS = 8;

/** 文字块停在左下角（窄画幅放不下时整块缩小） */
export function textBlock(stage: StageSize, scale = 1): RefBlock {
  const k = refBlockScale(stage, TEXT_W + 2 * TEXT_MARGIN_X, TEXT_H + 2 * TEXT_MARGIN_Y, scale);
  return refBlock(stage, TEXT_W, TEXT_H, { anchor: 'bottomLeft', scale: k, offset: [TEXT_MARGIN_X, -TEXT_MARGIN_Y] });
}

const clamp01 = (x: number) => Math.min(1, Math.max(0, x));
const smooth = (x: number) => {
  const c = clamp01(x);
  return c * c * (3 - 2 * c);
};

export interface Phases {
  inStart: number;
  inEnd: number;
  outStart: number;
  outEnd: number;
  duration: number;
}

/**
 * 某个时刻插画和黑幕的不透明度：进入段插画淡入（黑幕不出现）；退出段前一半黑幕盖上来（插画不变），
 * 到一半时黑幕全不透明、插画撤掉，后一半只剩黑幕淡到透明（不然半透明的黑盖在半透明的插画上会发灰）。
 * 剪辑点在停留段里，那里插画全不透明
 */
export function layerAlpha(t: number, p: Phases): { art: number; black: number } {
  const a = smooth((t - p.inStart) / Math.max(1e-6, p.inEnd - p.inStart));
  const mid = (p.outStart + p.outEnd) / 2;
  const toBlack = smooth((t - p.outStart) / Math.max(1e-6, mid - p.outStart));
  const away = 1 - smooth((t - mid) / Math.max(1e-6, p.outEnd - mid));
  return { art: t < mid ? a : 0, black: toBlack * away };
}

/** 插画的推近（肯·伯恩斯）：从 1 慢慢放大到 1 + amount，同时横向挪 drift（屏幕宽的比例） */
export function kenBurns(t: number, duration: number, amount: number, drift: number): { scale: number; dx: number } {
  const u = clamp01(t / Math.max(1e-6, duration));
  return { scale: 1 + amount * u, dx: drift * (u - 0.5) };
}

/** 提示轮换：从 start 起每 interval 秒换一条，交叉淡 fade 秒；返回每条的不透明度 */
export function tipAlphas(t: number, n: number, start: number, interval: number, fade = 0.35): number[] {
  const count = Math.max(0, Math.round(n));
  if (count === 0) return [];
  if (count === 1) return [1];
  const iv = Math.max(0.2, interval);
  const f = Math.min(fade, iv / 2);
  const u = Math.max(0, t - start);
  const idx = Math.floor(u / iv);
  const into = u - idx * iv;
  const out = new Array<number>(count).fill(0);
  const cur = idx % count;
  const next = (idx + 1) % count;
  // 段末最后 f 秒：当前这条淡出、下一条淡入
  const x = clamp01((into - (iv - f)) / f);
  out[cur] = 1 - x;
  out[next] = Math.max(out[next]!, x);
  return out;
}

/** 加载图标：第 i 块的亮度（一圈里最亮的一块按每秒 turns 圈转，后面拖一条渐暗的尾巴） */
export function spinnerAlpha(i: number, t: number, turns = 1.2): number {
  const head = (t * turns * SPIN_DOTS) % SPIN_DOTS;
  const behind = (head - i + SPIN_DOTS) % SPIN_DOTS;
  return 0.25 + 0.75 * Math.max(0, 1 - behind / (SPIN_DOTS * 0.75));
}

export type Palette = 'forest' | 'desert' | 'nether' | 'snow' | 'night';

/** 调色板：天空顶、天空地平线、太阳、远到近四层 */
export const PALETTES: Readonly<Record<Palette, { top: string; horizon: string; sun: string; layers: readonly [string, string, string, string] }>> = {
  forest: { top: '#7FB0C9', horizon: '#F6C983', sun: '#FFF1C4', layers: ['#7C9E86', '#55806A', '#35604B', '#1C3A2C'] },
  desert: { top: '#E9A86A', horizon: '#FFDDA6', sun: '#FFF6D8', layers: ['#D6A06A', '#B97C48', '#8E5734', '#55331F'] },
  nether: { top: '#4A0F14', horizon: '#FF8A4A', sun: '#FFD08A', layers: ['#8A2B2B', '#64202A', '#45141A', '#240A0E'] },
  snow: { top: '#8FB4DA', horizon: '#EAF4FF', sun: '#FFFFFF', layers: ['#C4D8EA', '#97B3CC', '#6A8AA6', '#3E5670'] },
  night: { top: '#0E1530', horizon: '#3B4C80', sun: '#E6EEFF', layers: ['#2A3765', '#1E2850', '#151C3A', '#0A0F22'] },
};

const hex = (s: string): [number, number, number] => {
  const v = Number.parseInt(s.slice(1, 7), 16);
  return [(v >> 16) & 255, (v >> 8) & 255, v & 255];
};
const mix = (a: [number, number, number], b: [number, number, number], f: number): [number, number, number] => [
  a[0] + (b[0] - a[0]) * f,
  a[1] + (b[1] - a[1]) * f,
  a[2] + (b[2] - a[2]) * f,
];

/**
 * 默认插画：w × h 的 RGBA（行从上往下），按调色板画。rand 是 [0, 1) 的确定性随机数（模板里接 ctx.random），
 * 同一组随机数得到逐字节相同的图。山是“方块台阶”（每 step 像素一级），近处一层带方块树冠；远处的层往地平线色里雾化。
 */
export function paintLandscape(w: number, h: number, palette: Palette, rand: () => number): Uint8Array {
  const pal = PALETTES[palette] ?? PALETTES.forest;
  const top = hex(pal.top);
  const hor = hex(pal.horizon);
  const sun = hex(pal.sun);
  const data = new Uint8Array(w * h * 4);
  const horizonY = h * 0.55;
  const sunX = w * (0.25 + rand() * 0.5);
  const sunY = h * (0.3 + rand() * 0.15);
  const sunR = h * 0.08;
  // 天空
  for (let y = 0; y < h; y++) {
    const f = Math.min(1, Math.pow(y / horizonY, 1.4));
    for (let x = 0; x < w; x++) {
      const d = Math.hypot(x - sunX, y - sunY);
      const glow = Math.exp(-Math.pow(d / (sunR * 3.2), 2)) * 0.55 + (d < sunR ? 0.9 : 0);
      const c = mix(mix(top, hor, f), sun, Math.min(1, glow));
      data.set([c[0], c[1], c[2], 255], (y * w + x) * 4);
    }
  }
  // 四层山：每层一条按台阶取整的高度线（几个正弦叠加，相位随机），远的高、雾化多
  const step = Math.max(2, Math.round(h / 60));
  for (let layer = 0; layer < 4; layer++) {
    const base = hex(pal.layers[layer]!);
    const fog = [0.55, 0.32, 0.14, 0][layer]!;
    const col = mix(base, hor, fog);
    const baseY = h * [0.5, 0.6, 0.72, 0.84][layer]!;
    const amp = h * [0.12, 0.1, 0.08, 0.06][layer]!;
    const ph = [rand() * 6.28, rand() * 6.28, rand() * 6.28];
    const fr = [1.5 + rand(), 3 + rand() * 2, 7 + rand() * 4];
    const trees = layer === 3;
    for (let x = 0; x < w; x++) {
      const sx = Math.floor(x / step) * step;
      const u = sx / w;
      let top = baseY - amp * (0.5 * Math.sin(u * fr[0]! + ph[0]!) + 0.3 * Math.sin(u * fr[1]! * 2 + ph[1]!) + 0.2 * Math.sin(u * fr[2]! * 3 + ph[2]!));
      if (trees) {
        // 方块树冠：每隔几格一棵，比地面高一截
        const cell = Math.floor(sx / (step * 5));
        const r = Math.abs(Math.sin(cell * 12.9898 + ph[0]! * 78.233) * 43758.5453) % 1;
        if (r > 0.45) top -= step * (3 + Math.floor(r * 4));
      }
      top = Math.round(top / step) * step;
      for (let y = Math.max(0, top); y < h; y++) {
        // 每层自上往下稍微变暗一点
        const shade = 1 - 0.18 * Math.min(1, (y - top) / (h - top + 1));
        data.set([col[0] * shade, col[1] * shade, col[2] * shade, 255], (y * w + x) * 4);
      }
    }
  }
  return data;
}

/** 一个确定性的 [0, 1) 随机数发生器（测试和没有 ctx 的地方用；模板里用 ctx.random） */
export function mulberry(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let x = a;
    x = Math.imul(x ^ (x >>> 15), x | 1);
    x ^= x + Math.imul(x ^ (x >>> 7), x | 61);
    return ((x ^ (x >>> 14)) >>> 0) / 4294967296;
  };
}
