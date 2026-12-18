// D008 神器冷却的纯函数：版式（参考像素，docs/template-catalog-dungeons.md P-D3）和冷却的时间公式。不依赖 ctx，测试直接导入。
// 版式在一代单人关卡截图上量（steam-20.jpg，1920 × 1080 JPEG）：三个神器格左沿在 654、737、821 列，上沿 964 行，78 × 78
// （4 人截图里是 74 × 74，单人的界面大约大 5%）；键位“1”“2”“3”是粗的像素风白字带深色描边，右沿对齐格子右沿，底在 1044 行（比格子低 3 行），约 14 像素高。
// 手柄的键位小方块在 4 人截图上量：相对 74 的格子在 (53, 56)、23 × 23，这里按 78 / 74 放大。
// 冷却的样子在 wiki 的动图上逐帧看（batch-D0.md）：用掉后格子里变成灰的 #353535，一条白色横线从上往下扫，扫过的地方恢复；
// 好了以后整格白闪，按 80 毫秒一帧落下：#ffffff、#f9f9f9、#e5e5e5、#cecece、#bcbcbc、#9a9a9a、#818080、#3f3e41。
import { refBlock, type RefBlock } from '../../_lib/src/dungeons/layout';

type StageSize = { width: number; height: number };

export const SLOT = 78;
/** 三格的左沿（块内，块左上角是第一格的左上角） */
export const SLOT_X: readonly number[] = [0, 83, 167];
/** 格子的斜面宽（贴图 74 像素里 5 像素，按 78 换算），冷却的灰和白线画在斜面里面 */
export const INSET = 5.3;
/** 键位字的右沿、底（块内）和字号（字体像素：数字 7 个字体像素高） */
export const KEY_RIGHT = 0;
export const KEY_BOTTOM = 80;
export const KEY_SIZE = 2;
/** 手柄键位小方块（块内，相对格子左上） */
export const CAP_X = 56;
export const CAP_Y = 59;
export const CAP = 24;
/** 图标的边长 */
export const ICON = 46;
export const BLOCK_W = SLOT_X[2]! + SLOT;
export const BLOCK_H = CAP_Y + CAP;
/** 游戏里块左沿在 16:9 舞台上的 x（654 − 960）、下沿离屏幕底（1080 − 1047） */
export const GAME_LEFT = -306;
export const GAME_BOTTOM = 33;
export const CORNER_MARGIN = 40;

/** 神器格在舞台上的位置：game 照游戏（状态栏左边；窄画幅放不下时往里挪），其余贴角 */
export function slotsBlock(stage: StageSize, position: string, scale = 1): RefBlock {
  if (position !== 'game') {
    const anchor = (['bottom', 'bottomLeft', 'bottomRight', 'topLeft', 'topRight'] as const).find((a) => a === position) ?? 'bottom';
    return refBlock(stage, BLOCK_W, BLOCK_H, { anchor, margin: CORNER_MARGIN, scale });
  }
  const base = refBlock(stage, BLOCK_W, BLOCK_H, { anchor: 'bottom', margin: GAME_BOTTOM, scale });
  const k = base.k;
  const pad = 8 * k;
  const w = BLOCK_W * k;
  const left = Math.min(Math.max(GAME_LEFT * k, -stage.width / 2 + pad), stage.width / 2 - pad - w);
  return refBlock(stage, BLOCK_W, BLOCK_H, { anchor: 'bottom', margin: GAME_BOTTOM, scale, offset: [(left + w / 2) / k, 0] });
}

/** 按下时的一下白闪（0–1）：0.12 秒落下 */
export const PRESS = 0.12;
export function pressFlash(dt: number): number {
  if (!(dt >= 0) || dt >= PRESS) return 0;
  return 1 - dt / PRESS;
}

/**
 * 冷却进度：按下后 dt 秒，白线扫到格子里面的哪里（0 = 顶、1 = 底）；冷却前 null，冷却完也是 null。
 * 线性扫（游戏的动图里匀速）
 */
export function sweepAt(dt: number, cooldown: number): number | null {
  if (!(dt >= 0)) return null;
  const c = Math.max(0.05, cooldown);
  if (dt >= c) return null;
  return dt / c;
}

/** 好了以后的白闪：动图里每 80 毫秒一帧的格子颜色，换成白色盖上去的不透明度（底色约 #131316），帧间线性插值 */
const READY_LEVELS = [0xff, 0xf9, 0xe5, 0xce, 0xbc, 0x9a, 0x81, 0x3f, 0x13];
const READY_STEP = 0.08;
export const READY_DURATION = READY_STEP * (READY_LEVELS.length - 1);
export function readyFlash(dt: number): number {
  if (!(dt >= 0) || dt >= READY_DURATION) return 0;
  const f = dt / READY_STEP;
  const i = Math.floor(f);
  const v = READY_LEVELS[i]! + (READY_LEVELS[i + 1]! - READY_LEVELS[i]!) * (f - i);
  return Math.max(0, (v - 0x13) / (0xff - 0x13));
}

/** 物品参数（minecraft:firework_rocket）→ 物品贴图 ID（minecraft:item/firework_rocket）；不是带命名空间的 ID 时 null */
export function itemTextureId(item: string): string | null {
  const m = /^([a-z0-9_.-]+):([a-z0-9_./-]+)$/.exec(item.trim());
  return m ? `${m[1]}:item/${m[2]}` : null;
}
