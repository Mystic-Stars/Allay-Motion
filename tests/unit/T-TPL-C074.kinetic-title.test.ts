// 074 逐字标题 allay.builtin.kinetic-title 的验收测试（docs/template-catalog.md 第 2 节、docs/templates/kinetic-title.md）。
// 画面本身（首末帧透明、确定性、三种画幅）由 test:engine 的 T-TPL-3、4、5 检查；这里测 manifest 和纯函数。
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { overlayWindows } from '../../packages/templates/_lib/src/timing';
import { backOut, bounceOut, CHAR_MODES, charIn, charOut, charProgress, outOrder, REST, stagger, titleBlock } from '../../packages/templates/kinetic-title/src/layout';
import { applyPreset, defaultParams, localizePresetParams, parseManifest, sameValue, sanitizeParams } from '../../packages/template-sdk/src/index';

const manifest = (() => {
  const r = parseManifest(JSON.parse(readFileSync(join(import.meta.dirname, '../../packages/templates/kinetic-title/manifest.json'), 'utf8')));
  if (!r.ok) throw new Error(`manifest invalid: ${JSON.stringify(r)}`);
  return r.manifest;
})();
const defs = manifest.params ?? [];

describe('T-TPL-C074 逐字标题', () => {
  it('T-TPL-C074-1 manifest 合法，默认参数清洗后不变，进入、退出方式和代码一致', () => {
    expect(manifest.id).toBe('allay.builtin.kinetic-title');
    expect(manifest.category).toBe('title');
    expect(manifest.tags?.[0]).toBe('text');
    const d = defaultParams(defs, { locale: 'zh-CN' });
    expect(sanitizeParams(defs, d)).toEqual(d);
    expect(manifest.timeline?.segments.map((s) => s.param)).toEqual(['inDuration', 'hold', 'outDuration']);
    for (const key of ['charIn', 'charOut']) {
      const def = defs.find((p) => p.key === key);
      expect(def?.type === 'enum' && def.options.map((o) => o.value)).toEqual([...CHAR_MODES]);
    }
    expect(d.sound).toBe('minecraft:block.note_block.hat');
  });

  it('T-TPL-C074-2 每个自带预设都能载入，时长在 0.1–30 秒之间', () => {
    expect(manifest.presets?.length).toBeGreaterThanOrEqual(2);
    expect(manifest.presets?.some((p) => (p.params.titleFont as { family?: string } | undefined)?.family === 'embedded:uniform')).toBe(true);
    for (const [preset, locale] of (manifest.presets ?? []).flatMap((p) => (['zh-CN', 'en'] as const).map((l) => [p, l] as const))) {
      const applied = applyPreset(defs, preset, { locale });
      for (const [k, v] of Object.entries(localizePresetParams(defs, preset.params, locale))) {
        expect(sameValue(applied[k], v), `${preset.key}.${k} (${locale})`).toBe(true);
        if (locale === 'en' && typeof v === 'string') expect(v, `${preset.key}.${k}`).not.toMatch(/[㐀-鿿]/);
      }
      const total = (applied.inDuration as number) + (applied.hold as number) + (applied.outDuration as number);
      expect(total).toBeGreaterThanOrEqual(0.1);
      expect(total).toBeLessThanOrEqual(30);
    }
  });

  it('T-TPL-C074-3 缓动端点精确，回弹有过冲', () => {
    for (const f of [backOut, bounceOut]) {
      expect(f(0)).toBe(0);
      expect(f(1)).toBe(1);
      expect(f(-1)).toBe(0);
      expect(f(2)).toBe(1);
    }
    expect(Math.max(...Array.from({ length: 99 }, (_, i) => backOut((i + 1) / 100)))).toBeGreaterThan(1.05);
    // 落下的第一次着地在 1 / 2.75
    expect(bounceOut(1 / 2.75)).toBeCloseTo(1, 6);
  });

  it('T-TPL-C074-4 每种方式：进入前看不见、进入完精确静止；退出前精确静止、退出完看不见', () => {
    for (const m of CHAR_MODES) {
      expect(charIn(m, 0).alpha).toBe(0);
      expect(charIn(m, 1)).toEqual(REST);
      expect(charOut(m, 0, 0.7)).toEqual(REST);
      expect(charOut(m, 1, 0.7).alpha).toBe(0);
      for (let i = 1; i < 20; i++) {
        const a = charIn(m, i / 20);
        const b = charOut(m, i / 20, -1);
        for (const v of [a.alpha, b.alpha]) expect(v).toBeGreaterThanOrEqual(0);
        for (const v of [a.alpha, b.alpha]) expect(v).toBeLessThanOrEqual(1);
      }
    }
    // 落下从上方开始，掉落往下走
    expect(charIn('drop', 0.01).dy).toBeGreaterThan(2);
    expect(charOut('drop', 0.9, 0).dy).toBeLessThan(-4);
    // 翻转到一半时压扁
    expect(charOut('flip', 0.5).sy).toBeCloseTo(Math.cos(Math.PI / 4));
  });

  it('T-TPL-C074-5 逐字的时间：最后一个字正好在时间窗结束时落定，间隔最多占 70%', () => {
    const w = overlayWindows(60, 1.2, 2, 1);
    const st = stagger(10, w.in, 0.06);
    expect(st.starts[0]).toBe(w.in.start);
    expect(st.starts[9]! + st.length).toBeCloseTo(w.in.end, 9);
    expect(st.starts[1]! - st.starts[0]!).toBeCloseTo(0.06);
    // 字多时压缩
    const many = stagger(60, w.in, 0.3);
    expect(many.starts[59]! - many.starts[0]!).toBeCloseTo((w.in.end - w.in.start) * 0.7, 9);
    expect(many.starts[59]! + many.length).toBeCloseTo(w.in.end, 9);
    // 首帧（t ≤ pad）每个字的进度都是 0，最后一帧退出都完成
    const out = stagger(10, w.out, 0.06);
    for (let i = 0; i < 10; i++) {
      expect(charProgress(1 / 60, st, i)).toBe(0);
      expect(charProgress(w.duration - 1 / 60, out, i)).toBe(1);
      expect(charProgress(w.in.end, st, i)).toBe(1);
      expect(charProgress(w.out.start, out, i)).toBe(0);
    }
    expect(stagger(1, w.in, 0.06).length).toBeCloseTo(w.in.end - w.in.start, 9);
  });

  it('T-TPL-C074-6 退出顺序：退格从最后一个字往前', () => {
    expect(outOrder('type', 4)).toEqual([3, 2, 1, 0]);
    expect(outOrder('drop', 4)).toEqual([0, 1, 2, 3]);
  });

  it('T-TPL-C074-7 版式：两行之间空 3 个标题字体像素，放不下时整体缩小', () => {
    const stage = { width: 1920, height: 1080 };
    const b = titleBlock(stage, 14, 0.5, { width: 1000, height: 126 }, { width: 600, height: 63 }, 60);
    expect(b.subtitleSize).toBe(7);
    expect(b.gap).toBe(42);
    expect(b.height).toBe(126 + 63 + 42);
    expect(b.fit).toBe(1);
    const narrow = titleBlock({ width: 1080, height: 1920 }, 14, 0.5, { width: 2000, height: 126 }, null, 60);
    expect(narrow.gap).toBe(0);
    expect(narrow.fit).toBeCloseTo(960 / 2000);
  });
});
