import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { EngineResources } from '../../packages/engine/src/resources';
import { COVER_FONT_FAMILIES, EMBEDDED_COVER_CJK_RESOURCE_ID, FontDefaultSchema, isCoverFontFamily, isEmbeddedFontFamily, isFontFamily, VectorFontSetPayloadSchema } from '../../packages/template-sdk/src/index';
import { loadEmbeddedSans, parseFontFaces } from '../../packages/ui/src/lib/embedded-sans';

const root = join(import.meta.dirname, '../..');
const read = (file: string) => readFileSync(join(root, file), 'utf8');

describe('T-COVER-17 标题字体', () => {
  afterEach(() => { vi.unstubAllGlobals(); });

  it('只允许四个公开字体族，中文分片不能作为独立字体选择', () => {
    expect(COVER_FONT_FAMILIES).toEqual(['embedded:anton', 'embedded:barlow', 'embedded:russo', 'embedded:bangers']);
    for (const family of COVER_FONT_FAMILIES) {
      expect(FontDefaultSchema.parse({ family })).toEqual({ family });
      expect(isEmbeddedFontFamily(family)).toBe(false);
    }
    expect(isFontFamily(EMBEDDED_COVER_CJK_RESOURCE_ID)).toBe(false);
    expect(isFontFamily('embedded:anton/other')).toBe(false);
    const wrong = { group: 'latin', weight: 900, data: new Uint8Array([1]), unicodeRange: 'U+0000-00FF' };
    expect(VectorFontSetPayloadSchema.safeParse({ kind: 'vector-set', faces: [wrong] }).success).toBe(false);
  });

  it('Google Fonts 原始 TTF 的哈希与来源登记一致，随包附各自的 OFL 全文', () => {
    const assets = JSON.parse(read('ASSETS_PROVENANCE.json')) as { path: string; note: string; license: string; source: string }[];
    const notices = JSON.parse(read('apps/desktop/src/renderer/features/settings/third-party-licenses.json')) as { entries: { seeFile: string | null; text: string; license: string }[] };
    for (const file of ['anton/Anton-Regular.ttf', 'barlowcondensed/BarlowCondensed-Black.ttf', 'russoone/RussoOne-Regular.ttf', 'bangers/Bangers-Regular.ttf']) {
      const path = `resources/fonts/${file}`;
      const bytes = readFileSync(join(root, path));
      expect(bytes.readUInt32BE(0)).toBe(0x00010000);
      const asset = assets.find((a) => a.path === path);
      expect(asset?.license).toBe('OFL-1.1');
      expect(asset?.source).toContain(`google/fonts/blob/main/ofl/${file}`);
      expect(asset?.note).toContain(createHash('sha256').update(bytes).digest('hex'));
      const license = `${file.split('/')[0]}/OFL.txt`;
      const seeFile = `resources/fonts/${license}`;
      const text = read(seeFile).replace(/\r\n?/g, '\n').trim();
      expect(text).toContain('SIL OPEN FONT LICENSE Version 1.1');
      expect(notices.entries.find((e) => e.seeFile === seeFile)).toMatchObject({ text, license: 'OFL-1.1' });
      expect(read('apps/desktop/electron-builder.yml')).toContain(`- ${license}`);
    }
  });

  it('四款标题字体各自注册，共用同一份 Noto Sans SC 900，换资源栈无需重读', async () => {
    const files = parseFontFaces(read('packages/ui/node_modules/@fontsource/noto-sans-sc/900.css'), 'cjk', 900);
    expect(files.length).toBeGreaterThan(1);
    const added = vi.fn();
    vi.stubGlobal('fonts', { add: added });
    vi.stubGlobal('FontFace', class {
      constructor(readonly family: string, readonly data: ArrayBuffer, readonly descriptors: FontFaceDescriptors) {}
      async load() { return this; }
    });
    const requests: string[] = [];
    const resources = new EngineResources(async (kind, id) => {
      if (kind !== 'font') return null;
      requests.push(id);
      if (isCoverFontFamily(id)) return { kind: 'vector', data: new Uint8Array([1]) };
      if (id === EMBEDDED_COVER_CJK_RESOURCE_ID) return loadEmbeddedSans(async () => new Uint8Array([2]), files);
      return null;
    }, () => undefined);
    const fonts = await Promise.all(COVER_FONT_FAMILIES.map((id) => resources.font(id)));
    expect(fonts).toEqual(COVER_FONT_FAMILIES.map((id) => ({ kind: 'vector', css: `"allay-cover-${id.slice('embedded:'.length)}", "allay-cover-cjk"` })));
    resources.setStamp('other');
    await Promise.all(COVER_FONT_FAMILIES.map((id) => resources.font(id)));
    expect(requests.sort()).toEqual([...COVER_FONT_FAMILIES, EMBEDDED_COVER_CJK_RESOURCE_ID].sort());
    expect(added).toHaveBeenCalledTimes(COVER_FONT_FAMILIES.length + files.length);
  });
});
