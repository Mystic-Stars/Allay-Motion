// 结构里告示牌的文字（游戏的 AbstractSignRenderer.submitSignText）：每行用游戏字体排一遍（只取第一行，超出行宽的截掉），
// 一个结构的所有行拼进一张贴图，按游戏的文字变换摆成四边形，挂在那一格的烘焙结果上（和板一起进网格、逐方块变换）。
// 颜色和描边照游戏：普通文字是染料文字色 × 0.4；发光的用染料文字色、全亮，黑色发光字（和近处的发光字）加描边。
import { DyeColorSchema, type BakedBlock, type BakedQuad, type BlockEntityData, type DyeColor, type Face } from '@allay/assets';
import * as THREE from 'three';
import { signPlacement } from './block-entities';
import { packAtlas } from './structure-mesh';
import { generatedTexture, type EngineResources } from './resources';
import { createGlyphSource, embeddedGlyphSource, layoutText, paintText, SUB, textRuns, type GlyphSource } from './text';

type SignData = Extract<BlockEntityData, { kind: 'sign' }>;
type SignSide = SignData['front'];

/** 游戏的 DyeColor.textColor */
export const SIGN_TEXT_COLORS: Readonly<Record<DyeColor, number>> = {
  white: 0xffffff,
  orange: 0xff681f,
  magenta: 0xff00ff,
  light_blue: 0x9ac0cd,
  yellow: 0xffff00,
  lime: 0xbfff00,
  pink: 0xff69b4,
  gray: 0x808080,
  light_gray: 0xd3d3d3,
  cyan: 0x00ffff,
  purple: 0xa020f0,
  blue: 0x0000ff,
  brown: 0x8b4513,
  green: 0x00ff00,
  red: 0xff0000,
  black: 0x000000,
};
/** 黑色发光字的描边色（游戏的 BLACK_TEXT_OUTLINE_COLOR = -988212） */
const BLACK_GLOW_OUTLINE = 0xf0ebcc;

const hex = (n: number) => `#${n.toString(16).padStart(6, '0')}`;
/** ARGB.scaleRGB(color, 0.4)：各通道乘 0.4 取整 */
const scale04 = (n: number) => (Math.trunc(((n >> 16) & 255) * 0.4) << 16) | (Math.trunc(((n >> 8) & 255) * 0.4) << 8) | Math.trunc((n & 255) * 0.4);

/** 一面字的颜色：正文、描边（null 不描边）、是否全亮 */
export function signTextStyle(side: Pick<SignSide, 'color' | 'glowing'>): { color: string; outline: string | null; fullBright: boolean } {
  const c = SIGN_TEXT_COLORS[DyeColorSchema.parse(side.color)];
  const dark = side.glowing && c === 0 ? BLACK_GLOW_OUTLINE : scale04(c);
  // 发光字：游戏在 16 格以内（或用望远镜时）都加描边，黑色的总加。结构是近处看的，一律加
  if (side.glowing) return { color: hex(c), outline: hex(dark), fullBright: true };
  return { color: hex(dark), outline: null, fullBright: false };
}

const M = () => new THREE.Matrix4();
const T = (x: number, y: number, z: number) => M().makeTranslation(x, y, z);
const S = (x: number, y: number, z: number) => M().makeScale(x, y, z);
const RY = (deg: number) => M().makeRotationY((deg * Math.PI) / 180);
const mul = (...ms: THREE.Matrix4[]) => ms.reduce((a, b) => a.multiply(b), M());

/**
 * 字体坐标（字体像素，x 向右、y 向下）→ 方块内坐标的变换（StandingSignRenderer / HangingSignRenderer.textTransformation），
 * 以及这种告示牌的行高、行宽（SignBlockEntity 10 / 90，HangingSignBlockEntity 9 / 60）
 */
export function signTextFrame(p: { hanging: boolean; wall: boolean; angle: number }, front: boolean): { matrix: THREE.Matrix4; lineHeight: number; maxWidth: number } {
  const back = front ? M() : RY(180);
  if (p.hanging) {
    const s = 0.0140625;
    return { matrix: mul(T(0.5, 0.9375, 0.5), RY(-p.angle), T(0, -0.3125, 0), back, T(0, -0.32, 0.073), S(s, -s, s)), lineHeight: 9, maxWidth: 60 };
  }
  const s = 1 / 96;
  return { matrix: mul(T(0.5, 0.5, 0.5), RY(-p.angle), p.wall ? T(0, -0.3125, -0.4375) : M(), back, T(0, 1 / 3, 0.046666667), S(s, -s, s)), lineHeight: 10, maxWidth: 90 };
}

/** 排好的一行：贴图里的像素（RGBA，第一行是顶部）和在字体坐标里的位置 */
interface LineRaster {
  key: string;
  pixels: Uint8Array;
  /** 子像素 */
  w: number;
  h: number;
  /** 贴图左上角在字体坐标里的位置（字体像素，相对这一行的左上角 x1, y） */
  dx: number;
  dy: number;
  /** 正文宽度（字体像素），居中用 */
  width: number;
}

function rasterLine(text: string, source: GlyphSource, maxWidth: number, color: string, outline: string | null): LineRaster | null {
  const style = { bold: false, italic: false, underline: false, strikethrough: false, shadow: false, outline };
  const runs = textRuns(text, style, color);
  const laid = layoutText(runs, source, maxWidth, 'left', () => undefined, false);
  const first = laid.lines[0];
  const band = laid.layout[0];
  if (!first || !band || first.width <= 0) return null;
  const full = paintText(laid, runs, style);
  // 只要第一行（游戏 font.split 后取第一段）：裁出它的行带，上下左右留着 pad（描边在外面）
  const W = laid.width + 2 * laid.pad;
  const h = band.bottom - band.top + 2 * laid.pad;
  const pixels = new Uint8Array(W * h * 4);
  for (let y = 0; y < h; y++) pixels.set(full.subarray((band.top + y) * W * 4, (band.top + y + 1) * W * 4), y * W * 4);
  let ink = false;
  for (let i = 3; i < pixels.length; i += 4) if (pixels[i]! > 0) ink = true;
  if (!ink) return null;
  // 基线：游戏的字形格子顶在行的 y 处、基线在 y + 7
  const dy = 7 - (band.baseline - band.top) / SUB - laid.pad / SUB;
  return { key: '', pixels, w: W, h, dx: -laid.pad / SUB, dy, width: first.width / SUB };
}

function dirOf(n: THREE.Vector3): Face {
  const ax = Math.abs(n.x);
  const ay = Math.abs(n.y);
  const az = Math.abs(n.z);
  if (ay >= ax && ay >= az) return n.y >= 0 ? 'up' : 'down';
  if (ax >= az) return n.x >= 0 ? 'east' : 'west';
  return n.z >= 0 ? 'south' : 'north';
}

export interface SignTextLayer {
  /** 带文字的格子：板加上文字的面 */
  cells: Map<number, BakedBlock>;
  /** 拼好的文字贴图（RGBA，第一行是顶部）；没有文字时为 null */
  texture: { id: string; pixels: Uint8Array; size: number } | null;
  /** 拼不下而没画的行数 */
  dropped: number;
}

/** 文字贴图的边长：先试 512，放不下再试 1024、2048 */
const SIZES = [512, 1024, 2048] as const;

/**
 * 结构里所有告示牌的文字。cellsIn 是已有的格子覆盖（旗帜图案等），告示牌不在里面；
 * textureId 是这张文字贴图的 ID（调用方保证每个结构不同）
 */
export function signTextLayer(
  grid: { blocks: ArrayLike<number> },
  baked: readonly (BakedBlock | null)[],
  entries: readonly { index: number; data: BlockEntityData }[],
  source: GlyphSource,
  textureId: string,
): SignTextLayer {
  type Line = { index: number; front: boolean; row: number; raster: LineRaster; fullBright: boolean };
  const lines: Line[] = [];
  const rasters = new Map<string, LineRaster | null>();
  const signs = new Map<number, { block: BakedBlock; place: { hanging: boolean; wall: boolean; angle: number } }>();
  for (const { index, data } of entries) {
    if (data.kind !== 'sign') continue;
    const block = baked[grid.blocks[index] ?? 0];
    if (!block || block.fallback !== 'entity') continue;
    const place = signPlacement(block.state);
    if (!place) continue;
    signs.set(index, { block, place });
    for (const front of [true, false]) {
      const side = front ? data.front : data.back;
      const style = signTextStyle(side);
      const { maxWidth } = signTextFrame(place, front);
      side.messages.forEach((text, row) => {
        if (text.trim() === '') return;
        const key = `${maxWidth}|${style.color}|${style.outline ?? ''}|${text}`;
        let raster = rasters.get(key);
        if (raster === undefined) {
          raster = rasterLine(text, source, maxWidth, style.color, style.outline);
          if (raster) raster.key = `l${rasters.size}`;
          rasters.set(key, raster);
        }
        if (raster) lines.push({ index, front, row, raster, fullBright: style.fullBright });
      });
    }
  }
  const unique = [...new Set(lines.map((l) => l.raster))];
  if (unique.length === 0) return { cells: new Map(), texture: null, dropped: 0 };
  // 拼图：每块四周留 1 像素（packAtlas 自己留），缩小时不串色
  let size: number = SIZES[0];
  let slots = packAtlas(unique.map((r) => ({ id: r.key, w: r.w, h: r.h })), size);
  for (const s of SIZES.slice(1)) {
    if (slots.size === unique.length) break;
    size = s;
    slots = packAtlas(unique.map((r) => ({ id: r.key, w: r.w, h: r.h })), size);
  }
  const pixels = new Uint8Array(size * size * 4);
  for (const r of unique) {
    const s = slots.get(r.key);
    if (!s) continue;
    for (let y = 0; y < r.h; y++) pixels.set(r.pixels.subarray(y * r.w * 4, (y + 1) * r.w * 4), ((s.y + y) * size + s.x) * 4);
  }
  // 四边形：字体坐标里这一行的左上角是 (x1, y)，x1 = −宽 / 2（游戏按整数除），y = 行号 × 行高 − 2 × 行高
  const byCell = new Map<number, BakedQuad[]>();
  const v = new THREE.Vector3();
  const n = new THREE.Vector3();
  let dropped = 0;
  for (const l of lines) {
    const s = slots.get(l.raster.key);
    if (!s) {
      dropped++;
      continue;
    }
    const { place } = signs.get(l.index)!;
    const frame = signTextFrame(place, l.front);
    const x1 = Math.trunc(-l.raster.width / 2);
    const y = l.row * frame.lineHeight - 2 * frame.lineHeight;
    const left = x1 + l.raster.dx;
    const top = y + l.raster.dy;
    const right = left + l.raster.w / SUB;
    const bottom = top + l.raster.h / SUB;
    // 左下、右下、右上、左上（字体坐标 y 向下）；文字朝向 +z（字体坐标里），变换后朝外
    const corners = [
      [left, bottom],
      [right, bottom],
      [right, top],
      [left, top],
    ].map(([cx, cy]) => v.set(cx!, cy!, 0).applyMatrix4(frame.matrix).toArray());
    const u0 = s.x / size;
    const u1 = (s.x + s.w) / size;
    const vTop = 1 - s.y / size;
    const vBottom = 1 - (s.y + s.h) / size;
    n.set(0, 0, 1).transformDirection(frame.matrix);
    // 字体坐标 y 向下、缩放里 y 取负：上面的点序在方块坐标里是逆时针朝 n 的话保持，否则倒过来
    const e1 = new THREE.Vector3(...corners[1]!).sub(new THREE.Vector3(...corners[0]!));
    const e2 = new THREE.Vector3(...corners[2]!).sub(new THREE.Vector3(...corners[0]!));
    let uv = [u0, vBottom, u1, vBottom, u1, vTop, u0, vTop];
    let pos = corners.flat();
    if (e1.cross(e2).dot(n) < 0) {
      pos = [...corners].reverse().flat();
      uv = [u0, vTop, u1, vTop, u1, vBottom, u0, vBottom];
    }
    const quads = byCell.get(l.index) ?? [];
    quads.push({ pos, uv, texture: textureId, cull: null, dir: dirOf(n), tint: null, shade: !l.fullBright });
    byCell.set(l.index, quads);
  }
  const cells = new Map<number, BakedBlock>();
  for (const [index, quads] of byCell) {
    const { block } = signs.get(index)!;
    cells.set(index, { ...block, parts: [...block.parts, { choices: [{ weight: 1, quads }] }] });
  }
  return { cells, texture: { id: textureId, pixels, size }, dropped };
}

/** 告示牌用的字形：资源栈的原版字体在前，缺的字（中日韩等）取内嵌的 Unifont（和游戏一样）；没有 Unifont 时退到系统字体 */
export async function signGlyphSource(resources: EngineResources): Promise<GlyphSource> {
  const [vanilla, unifont] = await Promise.all([resources.defaultFont().catch(() => null), resources.embeddedUnifont().catch(() => null)]);
  return unifont ? embeddedGlyphSource(vanilla, unifont, false) : createGlyphSource(vanilla);
}

/**
 * 结构有告示牌文字时：排字、拼贴图（放进资源的贴图缓存），返回带文字的格子（在 cells 上加）和贴图 ID；
 * 没有文字时原样返回 cells。key 区分不同的结构（贴图 ID 用它）
 */
export async function withSignText(
  resources: EngineResources,
  key: string,
  grid: { blocks: ArrayLike<number> },
  baked: readonly (BakedBlock | null)[],
  entries: readonly { index: number; data: BlockEntityData }[] | undefined,
  cells: ReadonlyMap<number, BakedBlock>,
  warn: (m: string) => void,
  own?: (texture: THREE.Texture) => void,
): Promise<{ cells: Map<number, BakedBlock>; texture: THREE.Texture | null }> {
  const merged = new Map(cells);
  if (!entries?.some((e) => e.data.kind === 'sign')) return { cells: merged, texture: null };
  const id = `allay:generated/sign-text/${key}`;
  const layer = signTextLayer(grid, baked, entries, await signGlyphSource(resources), id);
  if (layer.dropped > 0) warn(`${layer.dropped} sign text lines do not fit in the text texture and are not drawn`);
  for (const [index, b] of layer.cells) merged.set(index, b);
  if (!layer.texture) return { cells: merged, texture: null };
  const { pixels, size } = layer.texture;
  const texture = own ? generatedTexture(id, pixels, size, size) : resources.adoptTexture(id, pixels, size, size);
  own?.(texture);
  return { cells: merged, texture };
}
