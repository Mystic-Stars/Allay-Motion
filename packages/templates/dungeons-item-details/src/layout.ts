// D015 物品详情的纯函数：面板停靠（参考像素，docs/template-catalog-dungeons.md P-D3）、参数解析。不依赖 ctx，测试直接导入。
// 面板本身的版式在 _lib/src/dungeons/item-panel.ts（照商人界面截图 refs/dungeons/steam-5.jpg 右侧量的）。
import { refBlock, refBlockScale, type RefBlock } from '../../_lib/src/dungeons/layout';
import { PANEL, type PanelBar } from '../../_lib/src/dungeons/item-panel';

type StageSize = { width: number; height: number };

/** 面板四周的暗底多出的边、离屏幕右边的距离（截图里面板左沿 1300、右沿约 1870，离右边 50） */
export const PAD = 36;
export const MARGIN_RIGHT = 50;

/** 面板块：照游戏停在右边（竖直居中），或者在画面中间；放不下时整块缩小 */
export function panelBlock(stage: StageSize, position: string, scale = 1): RefBlock {
  const w = PANEL.w + 2 * PAD;
  const h = PANEL.h + 2 * PAD;
  const k = refBlockScale(stage, w + 2 * MARGIN_RIGHT, h + 40, scale);
  if (position === 'center') return refBlock(stage, w, h, { anchor: 'center', scale: k });
  // MARGIN_RIGHT 量的是面板（不含暗底）到屏幕右边，暗底多出的 PAD 要扣掉
  return refBlock(stage, w, h, { anchor: 'right', scale: k, offset: [-(MARGIN_RIGHT - PAD), 0] });
}

/** “名字,值,差”一行一条（值 0–1，差 −1…1，可省略）→ 属性条；最多 3 条 */
export function parseBars(text: string): PanelBar[] {
  const out: PanelBar[] = [];
  for (const raw of text.split('\n')) {
    if (!raw.trim()) continue;
    const p = raw.split(/[,，]/).map((s) => s.trim());
    const v = Number.parseFloat(p[1] ?? '');
    const d = Number.parseFloat(p[2] ?? '');
    out.push({ label: p[0] ?? '', value: Number.isFinite(v) ? Math.min(1, Math.max(0, v)) : 0, delta: Number.isFinite(d) ? Math.min(1, Math.max(-1, d)) : 0 });
    if (out.length >= 3) break;
  }
  return out;
}
