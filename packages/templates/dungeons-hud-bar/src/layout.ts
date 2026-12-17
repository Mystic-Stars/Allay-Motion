// D007 状态栏的纯函数：版式（参考像素，docs/template-catalog-dungeons.md P-D3）、血量和液面、受伤和低血量的红。不依赖 ctx，测试直接导入。
// 版式在一代单人关卡截图上量（steam-20.jpg，1920 × 1080 JPEG），块的左上角是屏幕上的 (505, 945)：
// 底板 bar_panel 505–1373 列、1006 行到屏幕底（869 × 74）；附魔点图标 (516, 1016)；神器格 654、737、821 列，药水格 1021 列，都是上沿 964 行、78 × 78；
// 心形外沿 893–1027 列（比 4 人截图的 124 像素宽大 8%），上沿约 945 行；灵魂条（D009）675–897 列、1055 行；等级和经验条（D012）976–1246 列；
// 箭袋六边形 1297–1366 列，箭数“425”从 1289 列起、约 980–995 行；底板右头外面是绿宝石方块（D010）1374–1414 列、1006–1045 行，数字在它右边。
// 底板加绿宝石方块是 505–1414 列，正好以屏幕中线（960）左右对称，所以整块宽 910、居中。
import { refBlock, refBlockScale, type RefBlock } from '../../_lib/src/dungeons/layout';

type StageSize = { width: number; height: number };

export const ORIGIN_X = 505;
export const ORIGIN_Y = 945;
export const BLOCK_W = 910;
export const BLOCK_H = 135;
/** 底板（块内） */
export const PANEL = { x: 0, y: 61, w: 869, h: 74 } as const;
/** 底板贴图：82 × 74 个美术像素（按两倍画成 164 × 148），九宫格左 44、右 22 */
export const PANEL_ART = { w: 82, left: 44, right: 22 } as const;
/** 格子（块内左上角），78 × 78 */
export const SLOT = 78;
export const ARTIFACT_X: readonly number[] = [149, 232, 316];
export const POTION_X = 516;
export const SLOT_Y = 19;
/** 心形：贴图 128 × 110（4 人截图的屏幕像素），单人时放大 1.08 */
export const HEART_SCALE = 1.08;
export const HEART_X = 385.8;
export const HEART_Y = 0;
export const HEART_W = 128 * HEART_SCALE;
export const HEART_H = 110 * HEART_SCALE;
/** 液面在心形贴图里的上下沿（贴图像素，110 高）：开口上沿 19.1、下尖 98.3，各往里收 3 */
export const LIQUID_TOP = 22.1;
export const LIQUID_BOTTOM = 95.3;
/** 附魔点图标（17 × 18）和数字 */
export const POINT = { x: 11, y: 71, w: 17, h: 18 } as const;
/** 灵魂条（同 D009）：图标、条 */
export const SOUL_ICON = { x: 153, y: 107, w: 8, h: 11 } as const;
export const SOUL_BAR = { x: 170, y: 110, w: 223 } as const;
/** 等级和经验条（同 D012） */
export const LEVEL = { labelX: 471, labelY: 109.5, numX: 486, numY: 108.5, barX: 518, barY: 111, barW: 224 } as const;
/** 箭：图标在六边形中心，数字在左上 */
export const ARROW = { cx: 826, cy: 65, size: 40, numX: 784, numY: 43 } as const;
/** 绿宝石方块（41 × 40）、方块里的图标、数字（同 D010） */
export const EMERALD = { x: 869, y: 61, w: 41, h: 40, iconCx: 890, iconCy: 80, icon: 26, numX: 913, numY: 82 } as const;
/** 键位字（右沿对齐格子右沿，底比格子低 3） */
export const KEY_BOTTOM = SLOT_Y + SLOT + 3;

/** 绿宝石数字伸出块右边的余量（七位数带逗号约 100）；缩放时两边各留这么多，数字才不出画 */
export const NUMBER_ROOM = 100;

/** 整条贴屏幕底边居中（游戏里也是）；窄画幅放不下时整条缩小（连同右边伸出去的绿宝石数字） */
export function barBlock(stage: StageSize, scale = 1): RefBlock {
  const k = refBlockScale(stage, BLOCK_W + 2 * NUMBER_ROOM, BLOCK_H, scale);
  return refBlock(stage, BLOCK_W, BLOCK_H, { anchor: 'bottom', margin: 0, scale: k });
}

const clamp01 = (x: number) => (x < 0 ? 0 : x > 1 ? 1 : Number.isFinite(x) ? x : 0);
const smooth = (x: number) => {
  const c = clamp01(x);
  return c * c * (3 - 2 * c);
};

/** 液面变化用时（秒） */
export const LEVEL_EASE = 0.35;

/** t 时的血量（0–1）：change 时刻起用 LEVEL_EASE 秒平滑地从 from 到 to */
export function healthAt(t: number, from: number, to: number, change: number): number {
  return clamp01(from + (clamp01(to) - clamp01(from)) * smooth((t - change) / LEVEL_EASE));
}

/** 血量 → 液面在心形贴图里的 y（贴图像素，110 高；满时在上沿，空时在下尖） */
export function liquidY(health: number): number {
  return LIQUID_BOTTOM - (LIQUID_BOTTOM - LIQUID_TOP) * clamp01(health);
}

/** 掉血那一下的红闪（0–1）：0.05 秒亮起，0.5 秒落下 */
export function hurtFlash(dt: number): number {
  if (!(dt >= 0)) return 0;
  if (dt < 0.05) return dt / 0.05;
  return Math.max(0, 1 - (dt - 0.05) / 0.5);
}

/** 低血量（< threshold）时四周红色暗角的脉动（0–1）：每 0.9 秒一次，像心跳；血量越低越浓 */
export function lowHealthPulse(t: number, health: number, threshold = 0.3): number {
  if (!(health < threshold)) return 0;
  const depth = 0.55 + 0.45 * (1 - health / threshold);
  const phase = ((t % 0.9) + 0.9) % 0.9;
  const beat = Math.exp(-phase * 5);
  return depth * (0.45 + 0.55 * beat);
}

/**
 * 液面最上面 5 行亮带的颜色：参考里只量到合作模式 P3 的粉色液面（主色 #e056b6、亮带 5 行），
 * 单人的红色按同样的比例（逐通道相乘）算出来
 */
const PINK_MAIN = [0xe0, 0x56, 0xb6] as const;
const PINK_SURFACE = ['#f143c1', '#f868d6', '#ff9bf5', '#f280dc', '#e457b9'] as const;
const hex = (v: number) => Math.max(0, Math.min(255, Math.round(v))).toString(16).padStart(2, '0');
export function surfaceBand(main: string): string[] {
  const m = /^#?([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})/i.exec(main);
  const rgb = m ? [1, 2, 3].map((i) => Number.parseInt(m[i]!, 16)) : [0xbd, 0x38, 0x49];
  return PINK_SURFACE.map((s) => {
    const p = [1, 3, 5].map((i) => Number.parseInt(s.slice(i, i + 2), 16));
    return `#${p.map((v, i) => hex((rgb[i]! * v) / PINK_MAIN[i]!)).join('')}`;
  });
}
