// P07 一行格子卡的共同 setup（C212、C213、C214、C215、C236）：参数读法、整行、音效都一样，各卡只给格框画法和默认内容。
// 参数：slots（1–8）、filled（可选，0–8）、slot1..slot8（物品或图标贴图）、scale、inDuration、hold、outDuration、sound、volume。
import type { SetupContext, TemplateInstance } from '@allay/template-sdk';
import { num, str } from './gui-kit';
import { createSlotRow, type SlotSpec } from './slot-row';
import { overlayWindows } from './timing';

export const SLOT_CARD_MAX = 8;
/** 默认时长（秒）：按参考片的三段（ROW_SEG），首末各留一帧 */
export const SLOT_CARD_DURATIONS = { inDuration: 1.242, hold: 0.5, outDuration: 1.317 } as const;

export interface SlotCardDef {
  /** 格框边长（格框像素）和一个格框像素多少像素 / 1080 */
  size: number;
  unit: number;
  /** 物品或图标的边长（格框像素） */
  itemSize: number;
  shadow: number;
  /** 各格默认的内容（物品 ID 或图标贴图 ID），按格号取，不够时循环 */
  defaults: readonly string[];
  /** 第 i 格的格框和内容；content 为空字符串时是空格 */
  slot(i: number, content: string): SlotSpec;
}

export async function slotCardSetup(ctx: SetupContext, def: SlotCardDef): Promise<TemplateInstance> {
  const { stage, params } = ctx;
  const d = SLOT_CARD_DURATIONS;
  const win = overlayWindows(stage.fps, num(params.inDuration, d.inDuration), num(params.hold, d.hold), num(params.outDuration, d.outDuration));
  const userScale = num(params.scale, 1);
  const k = (stage.height / 1080) * userScale;
  const count = Math.min(SLOT_CARD_MAX, Math.max(1, Math.round(num(params.slots, 5))));
  const filled = Math.min(count, Math.max(0, Math.round(num(params.filled, count))));
  const slots = Array.from({ length: count }, (_, i) => {
    const fallback = def.defaults[i % Math.max(1, def.defaults.length)] ?? '';
    return def.slot(i, i < filled ? str(params[`slot${i + 1}`], fallback) : '');
  });
  const row = await createSlotRow(ctx, {
    slots,
    size: def.size,
    unit: def.unit,
    itemSize: def.itemSize,
    shadow: def.shadow,
    k,
    designWidth: ((stage.width / stage.height) * 1080) / userScale,
  });
  // 真放了东西的格升起时轻响一下，空格不响
  if (typeof params.sound === 'string') {
    for (let i = 0; i < filled; i++) ctx.audio.cue(params.sound, row.enterAt(i, win), { gain: num(params.volume, 0.4) });
  }
  return {
    duration: win.duration,
    cutTime: null,
    update(t: number) {
      row.update(t, win);
    },
    dispose() {
      row.dispose();
    },
  };
}
