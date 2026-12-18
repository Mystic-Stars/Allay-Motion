// 界面元素的贴图来源和画法（第 2 批加入，docs/templates/batch-2.md）：一个元素先试 1.20.2 起的单张精灵，
// 没有再试旧图集里的那一块，都没有时画同样大小的纯色块（批次规则：缺贴图不画像素图案、不记警告）。
// 画法是 gui-kit 的成批矩形：一个元素一个批次，可以画多份、各自裁切（进度条）、染色、隐藏。
import type { SetupContext } from '@allay/template-sdk';
import type { Gui, Quads } from './gui-kit';

type Texture = InstanceType<SetupContext['THREE']['Texture']>;

export interface PieceDef {
  /** 1.20.2 起的单张精灵，例如 minecraft:gui/sprites/hud/hotbar；没有新路径的元素写 null */
  sprite: string | null;
  /** 旧图集里的一块：图集 ID、区域 [x, y, w, h]（图集像素）、图集的逻辑边长（默认 256） */
  atlas?: { id: string; region: readonly number[]; size?: number };
  /** 两种贴图都没有时的纯色 #RRGGBB 和不透明度 */
  plain: string;
  plainAlpha?: number;
}

export interface Piece {
  /** 用了哪种来源 */
  kind: 'sprite' | 'atlas' | 'plain';
  texture: Texture | null;
  /** 这个元素在贴图里的 uv：u0、v0、u1、v1（0–1，v 从上往下） */
  uv: readonly [number, number, number, number];
  plain: string;
  plainAlpha: number;
}

/** 按“新精灵 → 旧图集 → 纯色”取一个元素。都用可选贴图试，缺的不记警告 */
export async function loadPiece(ctx: SetupContext, def: PieceDef): Promise<Piece> {
  const plain = { plain: def.plain, plainAlpha: def.plainAlpha ?? 1 };
  if (def.sprite) {
    const texture = await ctx.resources.texture(def.sprite, { optional: true });
    if (texture) return { kind: 'sprite', texture, uv: [0, 0, 1, 1], ...plain };
  }
  if (def.atlas) {
    const texture = await ctx.resources.texture(def.atlas.id, { optional: true });
    if (texture) {
      const s = def.atlas.size ?? 256;
      const [x = 0, y = 0, w = 0, h = 0] = def.atlas.region;
      return { kind: 'atlas', texture, uv: [x / s, y / s, (x + w) / s, (y + h) / s], ...plain };
    }
  }
  return { kind: 'plain', texture: null, uv: [0, 0, 1, 1], ...plain };
}

export interface PieceBatch {
  object: Quads['object'];
  /**
   * 第 i 份：左上角 (gx, gy)、宽高 (gw, gh)，界面像素。crop 是取这个元素的哪一部分（0–1，左上为原点，
   * 默认整块）：进度条裁切时只取左边一截，画的矩形也相应变窄（调用方给的 gw、gh 就是裁切后的大小）。
   * 参数写成 readonly number[]：打包后的 JS 没有类型标注，数组字面量在 checkJs 下推不成四元组
   */
  draw(i: number, gx: number, gy: number, gw: number, gh: number, crop?: readonly number[]): void;
  hide(i: number): void;
  /** 染色（与贴图相乘；纯色时就是这个颜色）和不透明度 */
  tint(i: number, hex: string, alpha?: number): void;
  commit(): void;
  setOpacity(a: number): void;
  dispose(): void;
}

/** 一个元素的批次，最多画 capacity 份；纯色元素按 plain 着色 */
export function pieceBatch(gui: Gui, piece: Piece, capacity: number, z = 0): PieceBatch {
  const n = Math.max(1, capacity);
  const quads = gui.quads(n, piece.texture, z);
  const [u0, v0, u1, v1] = piece.uv;
  for (let i = 0; i < n; i++) {
    quads.hide(i);
    if (piece.kind === 'plain') quads.color(i, piece.plain, piece.plainAlpha);
  }
  return {
    object: quads.object,
    draw(i, gx, gy, gw, gh, crop) {
      if (gw <= 0 || gh <= 0) {
        quads.hide(i);
        return;
      }
      quads.rect(i, gx, gy, gw, gh);
      const [c0 = 0, c1 = 0, c2 = 1, c3 = 1] = crop ?? [0, 0, 1, 1];
      quads.uv(i, u0 + (u1 - u0) * c0, v0 + (v1 - v0) * c1, u0 + (u1 - u0) * c2, v0 + (v1 - v0) * c3);
    },
    hide: (i) => quads.hide(i),
    tint(i, hex, alpha = 1) {
      quads.color(i, hex, piece.kind === 'plain' ? alpha * piece.plainAlpha : alpha);
    },
    commit: () => quads.commit(),
    setOpacity: (a) => quads.setOpacity(a),
    dispose: () => quads.dispose(),
  };
}
