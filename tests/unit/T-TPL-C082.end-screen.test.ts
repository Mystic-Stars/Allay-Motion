// 082 片尾画面 allay.builtin.end-screen 的验收测试（docs/template-catalog.md 第 2 节、docs/templates/end-screen.md）。
// 画面本身（首末帧透明、确定性、三种画幅）由 test:engine 的 T-TPL-3、4、5 检查；这里测 manifest 和纯函数。
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { blockIn, blockLanding, blockOut, chooseCanvas, dimTint, endLayout, frameCenters, IN, SLOT_COLS, SLOT_LAYOUTS, SLOT_ROWS, toSlotLayout } from '../../packages/templates/end-screen/src/layout';
import { ringCells } from '../../packages/templates/_lib/src/channel-blocks';
import { applyPreset, defaultParams, localizePresetParams, parseManifest, sameValue, sanitizeParams } from '../../packages/template-sdk/src/index';

const manifest = (() => {
  const r = parseManifest(JSON.parse(readFileSync(join(import.meta.dirname, '../../packages/templates/end-screen/manifest.json'), 'utf8')));
  if (!r.ok) throw new Error(`manifest invalid: ${JSON.stringify(r)}`);
  return r.manifest;
})();
const defs = manifest.params ?? [];

describe('T-TPL-C082 片尾画面', () => {
  it('T-TPL-C082-1 manifest 合法，默认参数清洗后不变；属于频道包装组；名字和标签里没有视频平台的名字', () => {
    expect(manifest.id).toBe('allay.builtin.end-screen');
    expect(manifest.category).toBe('title');
    expect(manifest.tags?.[0]).toBe('channel');
    const d = defaultParams(defs, { locale: 'zh-CN' });
    expect(sanitizeParams(defs, d)).toEqual(d);
    expect(manifest.timeline?.segments.map((s) => s.param)).toEqual(['inDuration', 'hold', 'outDuration']);
    expect(JSON.stringify(manifest)).not.toMatch(/youtube|bilibili|twitch|tiktok|油管|哔哩/i);
  });

  it('T-TPL-C082-2 每个自带预设都能载入，时长在 0.1–30 秒之间', () => {
    const keys = (manifest.presets ?? []).map((p) => p.key);
    expect(keys).toEqual(expect.arrayContaining(['stone-gallery', 'panorama-feature', 'force-unicode']));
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
    // 参数范围的最大组合也不超过 30 秒
    const max = (k: string) => (defs.find((p) => p.key === k) as { max: number }).max;
    expect(max('inDuration') + max('hold') + max('outDuration')).toBeLessThanOrEqual(30);
  });

  it('T-TPL-C082-3 视频位是 16:9，框的开口正好 16 × 9 块；三种画幅、三种排法都在画面里、互不重叠', () => {
    expect(chooseCanvas(16 / 9)).toBe('landscape');
    expect(chooseCanvas(1)).toBe('square');
    expect(chooseCanvas(9 / 16)).toBe('portrait');
    expect(toSlotLayout('x')).toBe('pair');
    for (const [W, H] of [[1920, 1080], [1080, 1080], [1080, 1920], [2560, 1080]] as const) {
      for (const layout of SLOT_LAYOUTS) {
        const L = endLayout(layout, W, H);
        const boxes: [number, number, number, number][] = [];
        for (const s of L.slots) {
          expect(s.w / s.h).toBeCloseTo(16 / 9);
          expect(s.w / s.block).toBeCloseTo(SLOT_COLS);
          expect(s.h / s.block).toBeCloseTo(SLOT_ROWS);
          // 框的外沿
          const box: [number, number, number, number] = [s.x - s.block, s.y - s.block, s.x + s.w + s.block, s.y + s.h + s.block];
          expect(box[0], `${layout} ${W}x${H}`).toBeGreaterThanOrEqual(0);
          expect(box[1]).toBeGreaterThanOrEqual(0);
          expect(box[2]).toBeLessThanOrEqual(W + 1e-6);
          expect(box[3]).toBeLessThanOrEqual(H + 1e-6);
          boxes.push(box);
        }
        const a = L.avatar;
        boxes.push([a.cx - a.r * 1.08, a.cy - a.r * 1.08, a.cx + a.r * 1.08, a.cy + a.r * 1.08]);
        for (const b of boxes) expect(b[3]).toBeLessThanOrEqual(H + 1e-6);
        for (let i = 0; i < boxes.length; i++) {
          for (let j = i + 1; j < boxes.length; j++) {
            const [p, q] = [boxes[i]!, boxes[j]!];
            const overlap = p[0] < q[2] && q[0] < p[2] && p[1] < q[3] && q[1] < p[3];
            expect(overlap, `${layout} ${W}x${H} ${i}/${j}`).toBe(false);
          }
        }
        // 标题在第一个框上面（竖屏的 stack 头像在上，标题在头像下面、框上面）
        if (layout !== 'stack') expect(L.title.y).toBeLessThan(Math.min(...L.slots.map((s) => s.y - s.block)));
      }
    }
  });

  it('T-TPL-C082-4 框：每个视频位一圈 18 × 11 块，方块中心贴着开口外沿', () => {
    const L = endLayout('pair', 1920, 1080);
    const cells = ringCells(SLOT_COLS + 2, SLOT_ROWS + 2);
    expect(cells.length).toBe(2 * (18 + 11) - 4);
    const s = L.slots[0]!;
    const c = frameCenters(s, cells);
    expect(c[0]![0]).toBeCloseTo(s.x - s.block / 2);
    expect(c[0]![1]).toBeCloseTo(s.y - s.block / 2);
    expect(Math.max(...c.map((p) => p[0]))).toBeCloseTo(s.x + s.w + s.block / 2);
  });

  it('T-TPL-C082-5 分段：进入前没有方块，进入完全部落定，退出完全部拆掉；先搭的先落', () => {
    const r = IN.frames[0];
    expect(blockIn(0, 0, r)).toBe(0);
    expect(blockIn(1, 1, r)).toBe(1);
    expect(blockIn(r[1], 1, r)).toBe(1);
    expect(blockLanding(1, r)).toBeCloseTo(r[1]);
    expect(blockIn(0.3, 0, r)).toBeGreaterThan(blockIn(0.3, 1, r));
    expect(blockOut(0, 0.5)).toBe(1);
    expect(blockOut(1, 0)).toBe(0);
    expect(blockOut(1, 1)).toBe(0);
    expect(dimTint(0.75)).toBe('#404040');
    expect(dimTint(0)).toBe('#FFFFFF');
  });
});
