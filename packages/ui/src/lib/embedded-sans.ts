// 模板字体族 embedded:sans 的字体文件（docs/template-catalog-dungeons.md P-D2，docs/04-templates.md 4.4“字体”）：
// 拉丁字母、数字用 IBM Plex Sans，汉字用 Noto Sans SC，都是 OFL 1.1、应用界面本来就带的那两套（docs/09-compliance.md 9.7）。
// 字体文件就是界面用的那一份：经 Vite 处理过的 @fontsource 样式表（?inline）里的地址和界面样式表指向同一批产物，
// 不另外打包第二份。取 500 和 600 两档：500 当常规体，600 当粗体（矢量文字的 bold）。
// 宿主在渲染进程里把这些文件读成字节交给引擎 Worker（resolveResource('font', 'embedded:sans')），Worker 用 FontFace 注册。
import plex500 from '@fontsource/ibm-plex-sans/500.css?inline';
import plex600 from '@fontsource/ibm-plex-sans/600.css?inline';
import noto500 from '@fontsource/noto-sans-sc/500.css?inline';
import noto600 from '@fontsource/noto-sans-sc/600.css?inline';
import type { VectorFontSetPayload } from '@allay/template-sdk';

export type EmbeddedSansGroup = 'latin' | 'cjk';

/** 一个字体文件：哪一组、哪一档字重、管哪些码位（CSS 的 unicode-range）、地址 */
export interface EmbeddedSansFile {
  group: EmbeddedSansGroup;
  weight: 500 | 600;
  unicodeRange: string;
  url: string;
}

/**
 * 从 @font-face 样式表里取出每个字体文件（只取 woff2）。样式表可能被压缩成一行、地址可能带引号；
 * 认不出的块跳过
 */
export function parseFontFaces(css: string, group: EmbeddedSansGroup, weight: 500 | 600): EmbeddedSansFile[] {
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

/** 全部字体文件：拉丁组（IBM Plex Sans）在前，汉字组（Noto Sans SC）在后 */
export function embeddedSansFiles(): EmbeddedSansFile[] {
  return [...parseFontFaces(plex500, 'latin', 500), ...parseFontFaces(plex600, 'latin', 600), ...parseFontFaces(noto500, 'cjk', 500), ...parseFontFaces(noto600, 'cjk', 600)];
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

/** 读出全部字体文件，拼成交给引擎的载荷。任何一个读不到就整体失败（引擎退回默认字体并报一次警告） */
export async function loadEmbeddedSans(read: (url: string) => Promise<Uint8Array> = readUrl): Promise<VectorFontSetPayload> {
  const files = embeddedSansFiles();
  if (files.length === 0) throw new Error('no embedded sans font files');
  const faces = await Promise.all(files.map(async (f) => ({ group: f.group, weight: f.weight, unicodeRange: f.unicodeRange, data: await read(f.url) })));
  return { kind: 'vector-set', faces };
}
