// 地下城的附魔槽和附魔图标（D015 物品详情、D016 背包、D017 附魔共用）。
// 附魔槽的样子照网络截图（只量形状和颜色，图标不照抄，按参数重画）：
// - 商人界面截图 refs/dungeons/steam-5.jpg（1920 × 1080）：空的附魔槽是一个大菱形，半对角约 65 像素（687–818 行），
//   外圈灰紫的框（#706573、亮边 #a4a3a8），里面一个灰色的小菱形（#4a484b），三个槽的中心相隔约 187 像素；
// - wiki 的 https://minecraft.wiki/images/Doubled_Up_Enchants.png（640 × 260，浏览器里看、没保存）：
//   有候选附魔的槽是四个小菱形拼成的大菱形——上面一个紫框的附魔点（螺旋），左、右、下三个是候选附魔的图标；槽下面紫色的“空槽”字。
// 附魔图标在游戏里每种都不同，这里用几种参数化的符号（螺旋、火焰、闪电、雪花、心、剑、盾、星）加底色近似，不还原具体的哪一种。
// 形状函数是纯函数（测试直接测）；建贴图的函数只在 setup 里用。
import type { SetupContext } from '@allay/template-sdk';

type Three = SetupContext['THREE'];
type Texture = InstanceType<Three['Texture']>;

const clamp01 = (x: number) => Math.min(1, Math.max(0, x));

/** 附魔槽的尺寸（参考像素）：大菱形半对角、四瓣里每个小菱形的半对角、三个槽的间距 */
export const ENCHANT_SLOT = { half: 65, petal: 31, pitch: 187 } as const;
/** 空槽和候选的颜色 */
export const ENCHANT_COLORS = { frame: '#706573', frameLight: '#a4a3a8', inner: '#4a484b', point: '#8e4bd6', pointBack: '#2a1838', label: '#a45ad8' } as const;

export const ENCHANT_SYMBOLS = ['spiral', 'flame', 'bolt', 'frost', 'heart', 'sword', 'shield', 'star'] as const;
export type EnchantSymbol = (typeof ENCHANT_SYMBOLS)[number];

/** 每种符号的默认底色、符号色 */
export const SYMBOL_COLORS: Readonly<Record<EnchantSymbol, { back: string; fore: string }>> = {
  spiral: { back: '#3a1450', fore: '#d68cff' },
  flame: { back: '#5a1208', fore: '#ffb02e' },
  bolt: { back: '#14245a', fore: '#8fd8ff' },
  frost: { back: '#103a52', fore: '#bff4ff' },
  heart: { back: '#4a0c1c', fore: '#ff5a7a' },
  sword: { back: '#2a2a32', fore: '#e8e8f0' },
  shield: { back: '#1c3a1c', fore: '#8be07a' },
  star: { back: '#4a3a08', fore: '#ffe680' },
};

export interface EnchantEntry {
  symbol: EnchantSymbol;
  /** 等级 0–3（0 表示只是候选，还没点） */
  level: number;
  /** 显示的名字（可空） */
  name: string;
}

/** “符号,等级,名字” → 附魔；符号不认识时按出现的顺序取一个 */
export function parseEnchant(line: string, fallbackIndex = 0): EnchantEntry {
  const parts = line.split(/[,，]/).map((s) => s.trim());
  const sym = (ENCHANT_SYMBOLS as readonly string[]).includes(parts[0] ?? '') ? (parts[0] as EnchantSymbol) : ENCHANT_SYMBOLS[Math.abs(fallbackIndex) % ENCHANT_SYMBOLS.length]!;
  const lv = Number.parseInt(parts[1] ?? '', 10);
  return { symbol: sym, level: Number.isFinite(lv) ? Math.min(3, Math.max(0, lv)) : 0, name: parts.slice(2).join(',') };
}

/** 菱形（正方形转 45°）的有向距离：中心 (cx, cy)、半对角 h（里面为负，单位像素） */
export function diamondSd(x: number, y: number, cx: number, cy: number, h: number): number {
  return (Math.abs(x - cx) + Math.abs(y - cy) - h) / Math.SQRT2;
}

const seg = (px: number, py: number, ax: number, ay: number, bx: number, by: number) => {
  const dx = bx - ax;
  const dy = by - ay;
  const l2 = dx * dx + dy * dy;
  const u = l2 > 0 ? clamp01(((px - ax) * dx + (py - ay) * dy) / l2) : 0;
  return Math.hypot(px - (ax + dx * u), py - (ay + dy * u));
};

/**
 * 符号的有向距离（u、v 是 −1…1 的归一化坐标，y 向下；里面为负，单位同 u）。
 * 都是几笔简单的几何，不照游戏的图标画
 */
export function symbolSd(symbol: EnchantSymbol, u: number, v: number): number {
  const w = 0.11;
  switch (symbol) {
    case 'spiral': {
      // 阿基米德螺线：到最近一圈的距离
      const r = Math.hypot(u, v);
      const a = Math.atan2(v, u);
      const pitch = 0.2;
      const t = (r - (a / (2 * Math.PI) + 0.5) * pitch) / pitch;
      const d = Math.abs(t - Math.round(t)) * pitch;
      return r > 0.72 ? r - 0.72 + w : d - w * 0.7;
    }
    case 'flame': {
      // 上尖下圆的水滴，里面挖一个小水滴
      const outer = Math.max(Math.hypot(u, v - 0.25) - 0.45, (Math.abs(u) * 1.6 + (v - 0.25) * -0.9) - 0.62);
      const inner = Math.max(Math.hypot(u, v - 0.38) - 0.2, (Math.abs(u) * 1.6 + (v - 0.38) * -0.9) - 0.3);
      return Math.max(outer, -inner);
    }
    case 'bolt':
      return Math.min(seg(u, v, 0.25, -0.75, -0.2, 0.05), seg(u, v, -0.2, 0.05, 0.2, 0.0), seg(u, v, 0.2, 0.0, -0.25, 0.75)) - w;
    case 'frost': {
      let d = 9;
      for (let i = 0; i < 3; i++) {
        const a = (i * Math.PI) / 3;
        d = Math.min(d, seg(u, v, -Math.cos(a) * 0.7, -Math.sin(a) * 0.7, Math.cos(a) * 0.7, Math.sin(a) * 0.7));
      }
      return d - w * 0.8;
    }
    case 'heart': {
      const x = Math.abs(u);
      const y = v + 0.1;
      const lobe = Math.hypot(x - 0.28, y + 0.12) - 0.3;
      const tip = (x + y * 0.85 - 0.55) / Math.hypot(1, 0.85);
      return Math.min(lobe, Math.max(tip, -y - 0.12));
    }
    case 'sword':
      return Math.min(seg(u, v, -0.5, 0.5, 0.6, -0.6) - w, seg(u, v, -0.55, 0.15, -0.15, 0.55) - w * 0.9);
    case 'shield': {
      const top = Math.max(Math.abs(u) - 0.55, -0.6 - v);
      const bottom = Math.hypot(u, v - 0.0) - 0.62;
      const body = v < 0 ? top : Math.max(bottom, Math.abs(u) - 0.55);
      return Math.max(body, -(Math.max(Math.abs(u) - 0.3, Math.abs(v + 0.05) - 0.3)));
    }
    case 'star': {
      const a = Math.atan2(v, u);
      const r = Math.hypot(u, v);
      const k = 0.35 + 0.4 * Math.pow(Math.abs(Math.cos(2 * a)), 6);
      return r - k;
    }
  }
}

/** 有向距离 → 覆盖率（aa 是一个像素在这个坐标里有多大） */
export const cover = (d: number, aa: number): number => clamp01(0.5 - d / Math.max(1e-6, aa));

const rgb = (hex: string): [number, number, number] => {
  const v = Number.parseInt(hex.slice(1, 7), 16);
  return [(v >> 16) & 255, (v >> 8) & 255, v & 255];
};

function dataTex(THREE: Three, data: Uint8Array, n: number): Texture {
  // DataTexture 的第一行在下面：翻过来
  const flipped = new Uint8Array(data.length);
  for (let y = 0; y < n; y++) flipped.set(data.subarray(y * n * 4, (y + 1) * n * 4), (n - 1 - y) * n * 4);
  const tex = new THREE.DataTexture(flipped, n, n, THREE.RGBAFormat, THREE.UnsignedByteType);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.magFilter = THREE.LinearFilter;
  tex.minFilter = THREE.LinearFilter;
  tex.generateMipmaps = false;
  tex.needsUpdate = true;
  return tex;
}

/**
 * 一个附魔图标贴图（n × n）：菱形的底（底色上亮下暗、细亮边），中间是符号。colors 不给时用 SYMBOL_COLORS
 */
export function enchantIconTexture(ctx: SetupContext, symbol: EnchantSymbol, n = 96, colors?: { back: string; fore: string }): Texture {
  const c = colors ?? SYMBOL_COLORS[symbol];
  const back = rgb(c.back);
  const fore = rgb(c.fore);
  const data = new Uint8Array(n * n * 4);
  const h = n / 2 - 1;
  for (let y = 0; y < n; y++)
    for (let x = 0; x < n; x++) {
      const px = x + 0.5;
      const py = y + 0.5;
      const dd = diamondSd(px, py, n / 2, n / 2, h);
      const a = cover(dd, 1);
      if (a <= 0) continue;
      // 底：越往下越暗，边上一圈亮
      const shade = 1.15 - 0.45 * (py / n);
      let r = back[0] * shade;
      let g = back[1] * shade;
      let b = back[2] * shade;
      const rim = cover(-dd - 3, 1);
      const edge = 1 - rim;
      r += (fore[0] - r) * edge * 0.55;
      g += (fore[1] - g) * edge * 0.55;
      b += (fore[2] - b) * edge * 0.55;
      const u = ((px / n) * 2 - 1) / 0.6;
      const v = ((py / n) * 2 - 1) / 0.6;
      const s = cover(symbolSd(symbol, u, v), (2 / n) / 0.6);
      r += (fore[0] - r) * s;
      g += (fore[1] - g) * s;
      b += (fore[2] - b) * s;
      data.set([Math.min(255, r), Math.min(255, g), Math.min(255, b), Math.round(a * 255)], (y * n + x) * 4);
    }
  return dataTex(ctx.THREE, data, n);
}

/** 空槽的贴图（n × n）：外圈灰紫的菱形框，里面一个灰色的小菱形，带一点立体的明暗 */
export function emptySlotTexture(ctx: SetupContext, n = 128): Texture {
  const frame = rgb(ENCHANT_COLORS.frame);
  const light = rgb(ENCHANT_COLORS.frameLight);
  const inner = rgb(ENCHANT_COLORS.inner);
  const data = new Uint8Array(n * n * 4);
  const c = n / 2;
  const h = n / 2 - 1;
  const s = n / 130;
  for (let y = 0; y < n; y++)
    for (let x = 0; x < n; x++) {
      const px = x + 0.5;
      const py = y + 0.5;
      const outer = diamondSd(px, py, c, c, h);
      if (outer > 0.5) continue;
      const ring = Math.max(outer, -(diamondSd(px, py, c, c, h - 9 * s)));
      const core = diamondSd(px, py, c, c, h * 0.42);
      let col: [number, number, number] = [0, 0, 0];
      let a = 0;
      const ringA = cover(ring, 1);
      const coreA = cover(core, 1);
      // 框：上半亮一些
      const up = py < c ? 1 : 0.75;
      if (ringA > 0) {
        col = [frame[0] * up, frame[1] * up, frame[2] * up];
        const hi = cover(Math.abs(outer + 1.2 * s) - 1.2 * s, 1);
        col = [col[0] + (light[0] - col[0]) * hi, col[1] + (light[1] - col[1]) * hi, col[2] + (light[2] - col[2]) * hi];
        a = ringA;
      }
      if (coreA > 0) {
        const sh = px + py < 2 * c ? 1.25 : 0.85;
        col = [inner[0] * sh, inner[1] * sh, inner[2] * sh];
        a = Math.max(a, coreA);
      }
      // 框和小菱形之间：很暗的半透明底
      if (a < 1 && outer < 0) {
        const fill = 0.55 * cover(outer, 1);
        if (a < fill) {
          col = a > 0 ? col : [24, 22, 28];
          a = Math.max(a, fill);
        }
      }
      data.set([Math.min(255, col[0]), Math.min(255, col[1]), Math.min(255, col[2]), Math.round(a * 255)], (y * n + x) * 4);
    }
  return dataTex(ctx.THREE, data, n);
}

/** 附魔点（螺旋）的小菱形：紫框、暗紫底、紫色螺旋 */
export function pointPetalTexture(ctx: SetupContext, n = 96): Texture {
  return enchantIconTexture(ctx, 'spiral', n, { back: ENCHANT_COLORS.pointBack, fore: '#b77cf0' });
}

/** 四瓣里每个小菱形的中心（相对大菱形中心，参考像素）：上（附魔点）、左、右、下 */
export function petalOffsets(petal = ENCHANT_SLOT.petal): Array<[number, number]> {
  const d = petal * 1.02;
  return [
    [0, -d],
    [-d, 0],
    [d, 0],
    [0, d],
  ];
}
