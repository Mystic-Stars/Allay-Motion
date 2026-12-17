// pnpm dungeons:extract：从游戏截图里逐像素取界面框的颜色，写成像素表 scripts/dungeons-pack/frames/<名字>.json。
// 这是用户 2026-12-01 批准的例外（docs/decisions.md“地下城界面框逐像素还原例外”），只用于界面框（框、槽、角标、面板、条的外框和底）；
// 图标、角色、物品、文字、特效不在例外里，照旧按参数画。
//
// 截图本身不进仓库：放在 ALLAY_DUNGEONS_REFS 指的目录（主控工作区的 refs/dungeons/，来源登记在那里的 SOURCES.md）。
// JPEG 先在本机转成 PNG（derived-*.png，同样登记），这里只读 PNG。每张截图记 SHA-256，可以核对用的是哪一张。
// 形状（哪些格子属于这件素材）照旧由参数画法定（textures.ts），这里只取颜色；参考里被挡住的格子按每件写的规则补，
// 补不了的写“------”，生成时保留参数画法的颜色。
// 平时生成不需要截图：pnpm dungeons:gen 只读提交了的像素表。
import { createHash } from 'node:crypto';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { inflateSync } from 'node:zlib';
import { decodePng } from '../../packages/assets/src/png-decode';
import { renderArt, TEXTURES, type FrameTable } from './textures';

interface Shot {
  file: string;
  width: number;
  height: number;
  data: Uint8Array;
  sha256: string;
}

const dir = process.env.ALLAY_DUNGEONS_REFS;
if (!dir) throw new Error('set ALLAY_DUNGEONS_REFS to the folder with the reference screenshots (see refs/dungeons/SOURCES.md)');

async function shot(file: string): Promise<Shot> {
  const bytes = new Uint8Array(readFileSync(`${dir}/${file}`));
  const img = await decodePng(bytes, async (b) => new Uint8Array(inflateSync(b)));
  return { file, width: img.width, height: img.height, data: img.data, sha256: createHash('sha256').update(bytes).digest('hex') };
}

const at = (s: Shot, x: number, y: number): [number, number, number] => {
  const i = (y * s.width + x) * 4;
  return [s.data[i]!, s.data[i + 1]!, s.data[i + 2]!];
};
const hex = ([r, g, b]: readonly number[]) => [r, g, b].map((v) => Math.round(v!).toString(16).padStart(2, '0')).join('');
/** 每个通道分别取中值 */
function median(cs: readonly (readonly [number, number, number])[]): [number, number, number] {
  const m = (k: number) => {
    const v = cs.map((c) => c[k]!).sort((a, b) => a - b);
    return v[Math.floor(v.length / 2)]!;
  };
  return [m(0), m(1), m(2)];
}

/** 美术像素的画布里哪些格子属于这件素材（参数画法画出来不透明的） */
function assetMask(path: string): { w: number; h: number; inside: (x: number, y: number) => boolean } {
  const spec = TEXTURES.find((t) => t.path === path)!;
  const c = renderArt({ ...spec, copy: undefined });
  return { w: c.width, h: c.height, inside: (x, y) => c.data[(y * c.width + x) * 4 + 3]! > 0.5 };
}

function write(name: string, path: string, w: number, h: number, sources: FrameTable['sources'], method: string, color: (x: number, y: number) => string | null): void {
  const mask = assetMask(path);
  if (mask.w !== w || mask.h !== h) throw new Error(`${name}: canvas ${mask.w}x${mask.h} != ${w}x${h}`);
  const rows: string[] = [];
  for (let y = 0; y < h; y++) {
    let row = '';
    for (let x = 0; x < w; x++) row += mask.inside(x, y) ? (color(x, y) ?? '------') : '------';
    rows.push(row);
  }
  const table: FrameTable = { texture: path, width: w, height: h, sources, method, rows };
  mkdirSync(new URL('./frames/', import.meta.url), { recursive: true });
  writeFileSync(new URL(`./frames/${name}.json`, import.meta.url), `${JSON.stringify(table, null, 1)}\n`);
  const copied = rows.join('').length / 6 - rows.join('').split('------').length + 1;
  console.log(`${name}: ${copied} cells copied`);
}

const p4 = await shot('MCD_4_Player_HUD.png');
const s20 = await shot('derived-steam-20.png');
const src = (s: Shot, role: string) => ({ file: s.file, sha256: s.sha256, role });

// ---- 心形容器的框：合作模式左上 P3，原点 (21, 14)；液面（粉）和它的抗锯齿边被挡住，保留参数画法 ----
{
  // 液面的粉（含液面上沿 5 行的亮带，最亮的 #ff8ceb 绿通道也高）：红、蓝都明显高过绿；框身是灰的，三个通道差不多
  const isLiquid = ([r, g, b]: readonly number[]) => (r! > 120 && b! > 90 && g! < 130) || (r! > 100 && b! > 80 && g! < 70) || (r! - g! > 40 && b! - g! > 30);
  write('health_frame', 'dungeons/hud/health_frame', 128, 110, [src(p4, '合作模式左上 P3 的心形容器，原点 (21, 14)')],
    '逐像素照抄；参考里是液面（粉色）的格子不抄，保留参数画法（空心、暗缝）', (x, y) => {
      const c = at(p4, 21 + x, 14 + y);
      return isLiquid(c) ? null : hex(c);
    });
}

// ---- 神器格（空格）：P3 第二格，原点 (225, 29)；右下被键位小方块挡住（相对 52 列、55 行起），用左下按左右镜像补 ----
write('artifact_slot', 'dungeons/hud/artifact_slot', 74, 74, [src(p4, '合作模式左上 P3 的第二格（空的神器格），原点 (225, 29)')],
  '逐像素照抄；右下被键位小方块挡住的部分（x ≥ 52 且 y ≥ 55）取左右镜像位置（73 - x）的颜色', (x, y) => hex(at(p4, 225 + (x >= 52 && y >= 55 ? 73 - x : x), 29 + y)));

// ---- 键位小方块：P3 第二格的 X 键，原点 (278, 85)；中间的字母（7–15 列、5–17 行）用同一行没被挡住的帽面格子的中值补 ----
{
  const face = (y: number) => median([...Array(23).keys()].filter((x) => x >= 4 && x <= 18 && (x < 7 || x > 15)).map((x) => at(p4, 278 + x, 85 + y)));
  write('key_cap', 'dungeons/hud/key_cap', 23, 23, [src(p4, '合作模式左上 P3 第二格右下的键位小方块（手柄 X），原点 (278, 85)')],
    '逐像素照抄；中间的字母（7–15 列、5–17 行）取同一行帽面上没被挡住的格子（4–6、16–18 列）的中值', (x, y) =>
      x >= 7 && x <= 15 && y >= 5 && y <= 17 ? hex(face(y)) : hex(at(p4, 278 + x, 85 + y)));
}

// ---- 状态栏的底：steam-20（JPEG 转的 PNG），屏幕 505–1373 列、1006 行起；JPEG 有压缩噪声，框身和黑条按行取中值 ----
// 每一行在没被挡住的列（636–650：物品格之间的空隙，上面没有经验条和字）取中值；台阶、切角、黑缝的形状由参数画法定
{
  const rowColor = (y: number) => median([...Array(15).keys()].map((i) => at(s20, 636 + i, 1006 + y)));
  const black = median([...Array(10).keys()].flatMap((i) => [at(s20, 1370 + (i % 4), 1020 + i * 4)]));
  write('bar_panel', 'dungeons/hud/bar_panel', 82, 74, [src(s20, '单人状态栏，屏幕 505–1373 列、1006 行起（steam-20.jpg 转的 PNG）')],
    'JPEG 有压缩噪声，不逐像素抄：框身每一行取 636–650 列（物品格之间没被挡住的空隙）的中值；黑条、黑缝取右头黑缝（1370–1373 列）的中值', (x, y) => {
      const isBlack = y >= 62 || (x >= 78 && y >= 3) || (y >= 41 && ((y < 49 && x < 34) || (y >= 49 && x < 43)));
      return hex(isBlack ? black : rowColor(y));
    });
}

// ---- 绿宝石的方块：steam-20，原点 (1374, 1006)；最左一列是暗边，其余按行取方块里没被图标挡住的列的中值 ----
{
  const rowColor = (y: number) => median([2, 3, 4, 5, 6, 7, 35, 36, 37, 38, 39].map((x) => at(s20, 1374 + x, 1006 + y)));
  const edge = median([...Array(36).keys()].map((i) => at(s20, 1374, 1008 + i)));
  write('counter_back', 'dungeons/hud/counter_back', 41, 40, [src(s20, '单人状态栏右头的绿宝石方块，原点 (1374, 1006)（steam-20.jpg 转的 PNG）')],
    'JPEG 有压缩噪声，不逐像素抄：方块每一行取 2–7、35–39 列（没被绿宝石图标挡住）的中值；最左一列暗边取整列的中值', (x, y) => hex(x === 0 ? edge : rowColor(y)));
}

// ---- 灵魂条（4 人截图是 PNG）：空槽取 P4 没填满的那段（1542–1690 列，991–994 行），填充取 P1 填满的（242–454 列，991–995 行）；
// 条横着是一样的，每一行取中值 ----
{
  const rowOf = (x0: number, x1: number, y: number) => median([...Array(x1 - x0 + 1).keys()].map((i) => at(p4, x0 + i, y)));
  write('soul_gauge_frame', 'dungeons/hud/soul_gauge_frame', 8, 4, [src(p4, '合作模式右下 P4 的灵魂条空槽（1542–1690 列，991–994 行）')],
    '条横着一样，每一行取 1542–1690 列的中值', (_x, y) => hex(rowOf(1542, 1690, 991 + y)));
  write('soul_gauge_fill', 'dungeons/hud/soul_gauge_fill', 8, 5, [src(p4, '合作模式左下 P1 的灵魂条，填满（242–454 列，991–995 行）')],
    '条横着一样，每一行取 242–454 列的中值', (_x, y) => hex(rowOf(242, 454, 991 + y)));
}
