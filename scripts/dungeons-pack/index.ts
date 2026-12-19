// 地下城内置素材包的组装（docs/template-catalog-dungeons.md 3.1、3.4、P-D0）：
// 贴图、.mcmeta（九宫格、动画）、音效、sounds.json，以及给人看画质的联络图（H-DART）。返回“仓库相对路径 → 字节”。
// 联络图里占位的件（status: 'placeholder'，还没照参考画）四周画一圈红白斜纹，文件名也带 placeholder；
// 只照参考取了布局和颜色的件（colorOnly）画橙白斜纹。
import { Canvas, encodePng, hex, mix } from './raster';
import type { AssetStatus, TextureSpec } from './spec';
import { soundsJson, SOUNDS, synthSound } from './sounds';
import { renderTexture, textureMeta, TEXTURES } from './textures';
import { encodeWav } from './wav';
import { packItemFiles } from './items';

export const PACK_ROOT = 'resources/builtin-pack';
export const ASSETS_ROOT = `${PACK_ROOT}/assets/allay`;
/** 联络图：有一件还是占位，文件名就带 placeholder */
export const CONTACT_SHEET = TEXTURES.some((t) => t.status === 'placeholder') ? 'docs/review/dungeons/d0-contact-sheet-placeholder.png' : 'docs/review/dungeons/d0-contact-sheet.png';

/** 贴图的资源 ID（allay:dungeons/...） */
export const textureId = (def: TextureSpec): string => `allay:${def.path}`;
/** 音效事件 ID */
export const soundEventId = (name: string): string => `allay:dungeons.${name}`;

/** 内置层提供的全部资源 ID（覆盖率检查用） */
export function packResourceIds(): { textures: string[]; sounds: string[] } {
  return { textures: TEXTURES.map(textureId), sounds: SOUNDS.map((s) => soundEventId(s.name)) };
}

/** 等比缩小进 size × size（盒式滤波，预乘 alpha 上算），放大不做 */
function fitInto(src: Canvas, size: number): Canvas {
  const k = Math.min(1, size / Math.max(src.width, src.height));
  if (k === 1) return src;
  const w = Math.max(1, Math.round(src.width * k));
  const h = Math.max(1, Math.round(src.height * k));
  const out = new Canvas(w, h);
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      const x0 = Math.floor((x * src.width) / w);
      const x1 = Math.max(x0 + 1, Math.floor(((x + 1) * src.width) / w));
      const y0 = Math.floor((y * src.height) / h);
      const y1 = Math.max(y0 + 1, Math.floor(((y + 1) * src.height) / h));
      const n = (x1 - x0) * (y1 - y0);
      for (let c = 0; c < 4; c++) {
        let s = 0;
        for (let yy = y0; yy < y1; yy++) for (let xx = x0; xx < x1; xx++) s += src.data[(yy * src.width + xx) * 4 + c]!;
        out.data[(y * w + x) * 4 + c] = s / n;
      }
    }
  return out;
}

/**
 * 联络图：每张贴图一格，按 TEXTURES 的顺序从左到右、从上到下；格子是左半暗、右半浅的底（看透明边缘），
 * 大图等比缩进格子，小图原大居中。顺序和用途见 docs/templates/batch-D0.md
 */
export function contactSheet(textures: readonly Canvas[], status: readonly AssetStatus[] = []): Canvas {
  const CELL = 104;
  const INNER = 96;
  const COLS = 6;
  const rows = Math.ceil(textures.length / COLS);
  const sheet = new Canvas(COLS * CELL, rows * CELL);
  const dark = hex('#1c1d22');
  const light = hex('#9a9ca3');
  sheet.paint((x, y) => {
    const cx = x % CELL;
    const checker = (Math.floor(x / 8) + Math.floor(y / 8)) % 2 === 0 ? 0 : 0.06;
    const base = cx < CELL / 2 ? dark : light;
    return { color: mix(base, hex('#ffffff'), checker), cover: 1 };
  });
  textures.forEach((tex, i) => {
    const t = fitInto(tex, INNER);
    const ox = (i % COLS) * CELL + Math.floor((CELL - t.width) / 2);
    const oy = Math.floor(i / COLS) * CELL + Math.floor((CELL - t.height) / 2);
    sheet.draw(t, ox, oy);
    if (status[i] === 'placeholder' || status[i] === 'colorOnly') {
      // 占位：格子四周 4 像素宽的红白斜纹；只取了颜色的：橙白
      const x0 = (i % COLS) * CELL;
      const y0 = Math.floor(i / COLS) * CELL;
      sheet.paint((x, y) => {
        const lx = x - x0;
        const ly = y - y0;
        if (lx < 0 || ly < 0 || lx >= CELL || ly >= CELL) return null;
        if (lx >= 4 && ly >= 4 && lx < CELL - 4 && ly < CELL - 4) return null;
        return { color: Math.floor((lx + ly) / 6) % 2 === 0 ? hex(status[i] === 'colorOnly' ? '#f09020' : '#e03030') : hex('#ffffff'), cover: 1 };
      });
    }
  });
  return sheet;
}

/** 生成全部产物：仓库相对路径 → 字节（排好序，便于比对） */
export function buildDungeonsPack(): Map<string, Uint8Array> {
  const files = new Map<string, Uint8Array>();
  const enc = new TextEncoder();
  const rendered: Canvas[] = [];
  for (const def of TEXTURES) {
    const c = renderTexture(def);
    rendered.push(c);
    files.set(`${ASSETS_ROOT}/textures/${def.path}.png`, encodePng(c.toRgba8()));
    const meta = textureMeta(def);
    if (meta) files.set(`${ASSETS_ROOT}/textures/${def.path}.png.mcmeta`, enc.encode(meta));
  }
  for (const s of SOUNDS) files.set(`${ASSETS_ROOT}/sounds/dungeons/${s.name}.wav`, encodeWav(synthSound(s)));
  files.set(`${ASSETS_ROOT}/sounds.json`, enc.encode(soundsJson()));
  // 默认包的物品、模型、语言文件和 pack.mcmeta（选择器的“默认资源包”一栏，docs/03-assets.md 3.7.2）
  for (const [rel, text] of packItemFiles()) files.set(`${PACK_ROOT}/${rel}`, enc.encode(text));
  files.set(CONTACT_SHEET, encodePng(contactSheet(rendered, TEXTURES.map((t) => t.status)).toRgba8()));
  return new Map([...files.entries()].sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0)));
}
