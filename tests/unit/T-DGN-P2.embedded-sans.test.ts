// T-DGN-P2：模板能用的无衬线矢量字体族 embedded:sans（docs/template-catalog-dungeons.md P-D2）。
// 字体文件是应用界面带的 IBM Plex Sans、Noto Sans SC（@fontsource，OFL 1.1）。Node 里没有 FontFace，注册那一步用桩代替；
// 真的在 Worker 里栅格化要在 Electron 里跑（引擎测试，本次没跑，见 docs/templates/batch-D0.md）。
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { FontRegistry, fontFamiliesIn } from '../../packages/engine/src/fonts';
import { EMBEDDED_SANS_CSS, EngineResources } from '../../packages/engine/src/resources';
import {
  DEFAULT_FONT_ID,
  EMBEDDED_SANS_FONT_ID,
  isEmbeddedFontFamily,
  isFontFamily,
  ResourcePayloadSchema,
  sanitizeParams,
  VectorFontSetPayloadSchema,
  type ParamDef,
  type VectorFontSetPayload,
} from '../../packages/template-sdk/src/index';
import { EMBEDDED_SANS_READ_CONCURRENCY, loadEmbeddedSans, parseFontFaces } from '../../packages/ui/src/lib/embedded-sans';

const FONTSOURCE = join(__dirname, '../../packages/ui/node_modules/@fontsource');
const css = (pkg: string, weight: number) => readFileSync(join(FONTSOURCE, pkg, `${weight}.css`), 'utf8');

function payload(): VectorFontSetPayload {
  return {
    kind: 'vector-set',
    faces: [
      { group: 'latin', weight: 500, unicodeRange: 'U+0000-00FF', data: new Uint8Array([1, 2, 3]) },
      { group: 'latin', weight: 600, unicodeRange: 'U+0000-00FF', data: new Uint8Array([4]) },
      { group: 'cjk', weight: 500, unicodeRange: 'U+4E00-9FFF, U+3000-303F', data: new Uint8Array([5]) },
    ],
  };
}

describe('T-DGN-P2 embedded:sans', () => {
  const g = globalThis as Record<string, unknown>;
  afterEach(() => {
    delete g.FontFace;
    delete g.fonts;
    delete g.OffscreenCanvas;
  });

  it('T-DGN-P2-1 是合法的字体族、参数清洗保留它；不算内嵌 Unifont 的模式；setup 前会向宿主要它', () => {
    expect(isFontFamily(EMBEDDED_SANS_FONT_ID)).toBe(true);
    expect(isFontFamily('embedded:serif')).toBe(false);
    expect(isEmbeddedFontFamily(EMBEDDED_SANS_FONT_ID)).toBe(false);
    const defs = [{ key: 'font', type: 'font', label: { 'zh-CN': '字体', en: 'Font' }, default: { family: EMBEDDED_SANS_FONT_ID } }] as unknown as ParamDef[];
    expect((sanitizeParams(defs, {}).font as { family: string }).family).toBe(EMBEDDED_SANS_FONT_ID);
    expect(fontFamiliesIn(defs, {})).toContain(EMBEDDED_SANS_FONT_ID);
  });

  it('T-DGN-P2-2 载荷的校验：字重只有 500、600，码位范围是 CSS 的 unicode-range，至少一个文件', () => {
    expect(VectorFontSetPayloadSchema.safeParse(payload()).success).toBe(true);
    expect(ResourcePayloadSchema.safeParse(payload()).success).toBe(true);
    const bad = (patch: Partial<VectorFontSetPayload['faces'][number]>) => VectorFontSetPayloadSchema.safeParse({ kind: 'vector-set', faces: [{ ...payload().faces[0]!, ...patch }] }).success;
    expect(bad({ weight: 400 as 500 })).toBe(false);
    expect(bad({ unicodeRange: 'latin' })).toBe(false);
    expect(bad({ unicodeRange: 'U+0-7F; } body { color: red' })).toBe(false);
    expect(bad({ data: new Uint8Array(0) })).toBe(false);
    expect(VectorFontSetPayloadSchema.safeParse({ kind: 'vector-set', faces: [] }).success).toBe(false);
  });

  it('T-DGN-P2-3 从 @fontsource 的样式表取文件：每个 @font-face 一个，取 woff2 地址和 unicode-range；压缩成一行、带引号的也认', () => {
    const plex = parseFontFaces(css('ibm-plex-sans', 500), 'latin', 500);
    const noto = parseFontFaces(css('noto-sans-sc', 600), 'cjk', 600);
    expect(plex.length).toBe(6);
    expect(noto.length).toBe(101);
    expect(plex.find((f) => f.url.includes('-latin-500-normal.woff2'))?.unicodeRange).toMatch(/^U\+0000-00FF/);
    for (const f of [...plex, ...noto]) {
      expect(f.url).toMatch(/\.woff2$/);
      expect(f.unicodeRange).toMatch(/^U\+/);
    }
    // Vite 处理后的样子：一行、地址带引号、换成了产物地址
    const min = '@font-face{font-family:Noto Sans SC;font-weight:500;src:url("/assets/a-1.woff2") format("woff2"),url(/assets/a-1.woff) format("woff");unicode-range:U+4E00-4E10,U+4E20}@font-face{font-family:X;src:url(/x.woff) format("woff")}';
    expect(parseFontFaces(min, 'cjk', 500)).toEqual([{ group: 'cjk', weight: 500, unicodeRange: 'U+4E00-4E10,U+4E20', url: '/assets/a-1.woff2' }]);
  });

  it('T-DGN-P2-4 Worker 里按组注册成两个族（拉丁在前），500 当常规体、600 当粗体，带码位范围；整个 Worker 只注册一次', async () => {
    const made: { family: string; desc: FontFaceDescriptors; loaded: boolean }[] = [];
    const added: unknown[] = [];
    g.FontFace = class {
      loaded = false;
      constructor(
        public family: string,
        _src: ArrayBuffer,
        public desc: FontFaceDescriptors,
      ) {
        made.push(this as unknown as { family: string; desc: FontFaceDescriptors; loaded: boolean });
      }
      async load() {
        this.loaded = true;
        return this;
      }
    };
    g.fonts = { add: (f: unknown) => added.push(f) };
    let asked = 0;
    const res = new EngineResources(async (kind, id) => {
      if (kind === 'font' && id === EMBEDDED_SANS_FONT_ID) {
        asked++;
        return payload();
      }
      return null;
    }, () => undefined);
    const a = await res.font(EMBEDDED_SANS_FONT_ID);
    expect(a).toEqual({ kind: 'vector', css: `"${EMBEDDED_SANS_CSS[0]}", "${EMBEDDED_SANS_CSS[1]}"` });
    expect(made.map((f) => [f.family, f.desc.weight, f.desc.unicodeRange])).toEqual([
      [EMBEDDED_SANS_CSS[0], '400', 'U+0000-00FF'],
      [EMBEDDED_SANS_CSS[0], '700', 'U+0000-00FF'],
      [EMBEDDED_SANS_CSS[1], '400', 'U+4E00-9FFF, U+3000-303F'],
    ]);
    expect(made.every((f) => f.loaded)).toBe(true);
    expect(added).toHaveLength(3);
    // 换资源栈（stamp 变了）不重新要、不重新注册
    res.setStamp('other');
    await res.font(EMBEDDED_SANS_FONT_ID);
    expect(asked).toBe(1);
    expect(made).toHaveLength(3);
  });

  it('T-DGN-P2-5 宿主没有这套字体时退回默认字体并只警告一次', async () => {
    // 没有原版字形：退回后整段走系统字体的矢量画法；Node 里没有画布，给一个拿不到 2D 上下文的桩（只记“没有画布”）
    g.OffscreenCanvas = class {
      getContext() {
        return null;
      }
    };
    const res = new EngineResources(async () => null, () => undefined);
    const reg = await FontRegistry.load(res, [DEFAULT_FONT_ID, EMBEDDED_SANS_FONT_ID]);
    const warns: string[] = [];
    reg.rasterize({ text: 'A', size: 1, font: EMBEDDED_SANS_FONT_ID }, (m) => warns.push(m));
    reg.rasterize({ text: 'B', size: 1, font: EMBEDDED_SANS_FONT_ID }, (m) => warns.push(m));
    expect(warns.filter((w) => w.includes(EMBEDDED_SANS_FONT_ID))).toHaveLength(1);
  });
  it('T-GAL-11 读字体文件限并发：同时在读的不超过 EMBEDDED_SANS_READ_CONCURRENCY 个，载荷顺序同文件表', async () => {
    // 两百多个文件一次全发出去，主线程要在一个任务里连发两百多个 fetch（docs/decisions.md“冷滚动剩下的长任务”）
    // 真实的文件表（Node 里没有 Vite 的 ?inline，直接读 @fontsource 的样式表）
    const files = [...parseFontFaces(css('ibm-plex-sans', 500), 'latin', 500), ...parseFontFaces(css('noto-sans-sc', 500), 'cjk', 500), ...parseFontFaces(css('noto-sans-sc', 600), 'cjk', 600)];
    expect(files.length).toBeGreaterThan(EMBEDDED_SANS_READ_CONCURRENCY);
    let inFlight = 0;
    let peak = 0;
    const payload = await loadEmbeddedSans(async (url) => {
      inFlight++;
      peak = Math.max(peak, inFlight);
      await new Promise<void>((r) => setTimeout(r, 0));
      inFlight--;
      return new TextEncoder().encode(url);
    }, files);
    expect(peak).toBe(EMBEDDED_SANS_READ_CONCURRENCY);
    expect(payload.faces.map((f) => new TextDecoder().decode(f.data))).toEqual(files.map((f) => f.url));
    expect(payload.faces.map((f) => [f.group, f.weight, f.unicodeRange])).toEqual(files.map((f) => [f.group, f.weight, f.unicodeRange]));
  });
  it('T-GAL-11 读字体文件有一个失败：不再领新文件，等在读的都结束了才报失败', async () => {
    const files = parseFontFaces(css('noto-sans-sc', 500), 'cjk', 500);
    let inFlight = 0;
    let started = 0;
    let settledBeforeReject = true;
    const p = loadEmbeddedSans(async (url) => {
      started++;
      inFlight++;
      const fail = started === 2;
      await new Promise<void>((r) => setTimeout(r, fail ? 0 : 5));
      inFlight--;
      if (fail) throw new Error('boom');
      return new TextEncoder().encode(url);
    }, files);
    await expect(p.catch((e: unknown) => {
      if (inFlight !== 0) settledBeforeReject = false;
      throw e;
    })).rejects.toThrow('boom');
    expect(settledBeforeReject).toBe(true);
    expect(started).toBeLessThanOrEqual(EMBEDDED_SANS_READ_CONCURRENCY + 1);
  });
});
