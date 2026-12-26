// 模板字体族 embedded:sans 的字体文件（docs/template-catalog-dungeons.md P-D2，docs/04-templates.md 4.4“字体”）：
// 拉丁字母、数字用 IBM Plex Sans，汉字用 Noto Sans SC，都是 OFL 1.1、应用界面本来就带的那两套（docs/09-compliance.md 9.7）。
// 字体文件就是界面用的那一份：经 Vite 处理过的 @fontsource 样式表（?inline）里的地址和界面样式表指向同一批产物，
// 不另外打包第二份。取 500 和 600 两档：500 当常规体，600 当粗体（矢量文字的 bold）。
// 宿主在渲染进程里把这些文件读成字节交给引擎 Worker（resolveResource('font', 'embedded:sans')），Worker 用 FontFace 注册。
import plex500 from '@fontsource/ibm-plex-sans/500.css?inline';
import plex600 from '@fontsource/ibm-plex-sans/600.css?inline';
import noto500 from '@fontsource/noto-sans-sc/500.css?inline';
import noto600 from '@fontsource/noto-sans-sc/600.css?inline';
import type { CoverFontFamily, VectorFontPayload, VectorFontSetPayload } from '@allay/template-sdk';

export type EmbeddedSansGroup = 'latin' | 'cjk';

/** 一个字体文件：哪一组、哪一档字重、管哪些码位（CSS 的 unicode-range）、地址 */
export interface EmbeddedSansFile {
  group: EmbeddedSansGroup;
  weight: VectorFontSetPayload['faces'][number]['weight'];
  unicodeRange: string;
  url: string;
}

/**
 * 从 @font-face 样式表里取出每个字体文件（只取 woff2）。样式表可能被压缩成一行、地址可能带引号；
 * 认不出的块跳过
 */
export function parseFontFaces(css: string, group: EmbeddedSansGroup, weight: EmbeddedSansFile['weight']): EmbeddedSansFile[] {
  const out: EmbeddedSansFile[] = [];
  for (const m of css.matchAll(/@font-face\s*\{([^}]*)\}/g)) {
    const body = m[1]!;
    const urls = [...body.matchAll(/url\(\s*(['"]?)([^'")]+)\1\s*\)\s*format\(\s*['"]?woff2['"]?\s*\)/g)].map((u) => u[2]!);
    const range = /unicode-range\s*:\s*([^;}]+)/.exec(body)?.[1]?.trim();
    if (urls.length === 0 || !range) continue;
    out.push({ group, weight, unicodeRange: range, url: urls[0]! });
  }
  return out;
}

/**
 * parseFontFaces 的结果按样式表内容缓存（T-PERF-2）：四张样式表加起来几百个 @font-face，每次重跑正则要四十来毫秒主线程。
 * 键是样式表全文加组和字重，内容一变（开发时热更新、换了字体包）自然不命中；只留最近用过的几份，不会越积越多
 */
const parsedFaces = new Map<string, readonly EmbeddedSansFile[]>();
const PARSED_FACES_LIMIT = 8;

export function parseFontFacesCached(css: string, group: EmbeddedSansGroup, weight: EmbeddedSansFile['weight']): readonly EmbeddedSansFile[] {
  const key = `${group}|${weight}|${css}`;
  let hit = parsedFaces.get(key);
  if (hit) {
    parsedFaces.delete(key);
  } else {
    hit = Object.freeze(parseFontFaces(css, group, weight).map((f) => Object.freeze(f)));
    if (parsedFaces.size >= PARSED_FACES_LIMIT) parsedFaces.delete(parsedFaces.keys().next().value!);
  }
  parsedFaces.set(key, hit);
  return hit;
}

/** 四张 @font-face 样式表：拉丁组（IBM Plex Sans）在前，汉字组（Noto Sans SC）在后 */
export function embeddedSansStylesheets(): readonly { css: string; group: EmbeddedSansGroup; weight: 500 | 600 }[] {
  return [
    { css: plex500, group: 'latin', weight: 500 },
    { css: plex600, group: 'latin', weight: 600 },
    { css: noto500, group: 'cjk', weight: 500 },
    { css: noto600, group: 'cjk', weight: 600 },
  ];
}

/** 全部字体文件，顺序同 embeddedSansStylesheets */
export function embeddedSansFiles(): EmbeddedSansFile[] {
  return embeddedSansStylesheets().flatMap((s) => parseFontFacesCached(s.css, s.group, s.weight));
}

/** data: 地址（小文件被 Vite 内联了）直接解码；其余用 fetch 读同源的产物 */
async function readUrl(url: string): Promise<Uint8Array> {
  const data = /^data:[^,]*;base64,(.*)$/s.exec(url);
  if (data) {
    const bin = atob(data[1]!);
    const out = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
    return out;
  }
  const res = await fetch(url);
  if (!res.ok) throw new Error(`font file ${res.status}`);
  return new Uint8Array(await res.arrayBuffer());
}

/**
 * 同时在读的字体文件最多这么多个。文件有两百多个（Noto Sans SC 每档字重一百来个分片）：一次全发出去，主线程要在
 * 同一个任务里连着发两百多个 fetch，量下来要 50–60 ms 的 CPU，在慢机器上就是一个长任务（T-GAL-11 冷滚动时第一张
 * 用到这套字体的封面，docs/decisions.md“冷滚动剩下的长任务”）。限住并发以后每个任务只发几个
 */
export const EMBEDDED_SANS_READ_CONCURRENCY = 6;

/** 读出全部字体文件，拼成交给引擎的载荷（顺序同 embeddedSansFiles）。任何一个读不到就整体失败（引擎退回默认字体并报一次警告） */
export async function loadEmbeddedSans(read: (url: string) => Promise<Uint8Array> = readUrl, files: readonly EmbeddedSansFile[] = embeddedSansFiles()): Promise<VectorFontSetPayload> {
  if (files.length === 0) throw new Error('no embedded sans font files');
  const data: Uint8Array[] = new Array<Uint8Array>(files.length);
  let next = 0;
  // 有一个读失败就不再领新文件，并且等在读的都结束了才报失败：调用方失败后会清掉缓存、下次重来，
  // 不能让上一轮还在读的和新一轮叠在一起超过并发上限
  let failure: { error: unknown } | null = null;
  const worker = async (): Promise<void> => {
    while (!failure && next < files.length) {
      const i = next++;
      try {
        data[i] = await read(files[i]!.url);
      } catch (error) {
        failure ??= { error };
      }
    }
  };
  await Promise.all(Array.from({ length: Math.min(EMBEDDED_SANS_READ_CONCURRENCY, files.length) }, worker));
  if (failure) throw (failure as { error: unknown }).error;
  return { kind: 'vector-set', faces: files.map((f, i) => ({ group: f.group, weight: f.weight, unicodeRange: f.unicodeRange, data: data[i]! })) };
}

/** 标题字体由 Vite 原样打包。只能取这四个本地文件，工程里的字符串不参与路径拼接。 */
const titleFonts: Record<CoverFontFamily, URL> = {
  'embedded:anton': new URL('../../../../resources/fonts/anton/Anton-Regular.ttf', import.meta.url),
  'embedded:barlow': new URL('../../../../resources/fonts/barlowcondensed/BarlowCondensed-Black.ttf', import.meta.url),
  'embedded:russo': new URL('../../../../resources/fonts/russoone/RussoOne-Regular.ttf', import.meta.url),
  'embedded:bangers': new URL('../../../../resources/fonts/bangers/Bangers-Regular.ttf', import.meta.url),
};

export async function loadCoverFont(family: CoverFontFamily): Promise<VectorFontPayload> {
  return { kind: 'vector', data: await readUrl(titleFonts[family].href) };
}

/** 所有标题字体共用 Noto Sans SC 900。样式表和分片都等用到标题字体才加载。 */
export async function loadCoverCjk(): Promise<VectorFontSetPayload> {
  const { default: css } = await import('@fontsource/noto-sans-sc/900.css?inline');
  return loadEmbeddedSans(readUrl, parseFontFacesCached(css, 'cjk', 900));
}
