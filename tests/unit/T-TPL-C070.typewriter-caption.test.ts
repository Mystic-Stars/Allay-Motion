// 070 打字机字幕 allay.builtin.typewriter-caption 的验收测试（docs/template-catalog.md 第 2 节、docs/templates/typewriter-caption.md）。
// 画面本身（首末帧透明、同一时刻两次渲染一致、三种画幅）由 test:engine 的 T-TPL-3、4、5 检查；这里测 manifest 和纯函数。
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { parseFormatted } from '../../packages/templates/_lib/src/gui-kit';
import {
  blockTop,
  charsOf,
  currentSentence,
  cursorOn,
  fitScale,
  keyTimes,
  MAX_CHARS,
  PLATE_TWEEN,
  plateOpen,
  plateWidth,
  prefixSegments,
  TICK,
  TYPE_FIT,
  typedCount,
  typePlan,
} from '../../packages/templates/typewriter-caption/src/layout';
import { applyPreset, defaultParams, localizePresetParams, parseManifest, sameValue, sanitizeParams } from '../../packages/template-sdk/src/index';

const manifest = (() => {
  const r = parseManifest(JSON.parse(readFileSync(join(import.meta.dirname, '../../packages/templates/typewriter-caption/manifest.json'), 'utf8')));
  if (!r.ok) throw new Error(`manifest invalid: ${JSON.stringify(r)}`);
  return r.manifest;
})();
const defs = manifest.params ?? [];
const range = (key: string): [number, number] => {
  const d = defs.find((p) => p.key === key) as { min: number; max: number };
  return [d.min, d.max];
};

describe('T-TPL-C070 打字机字幕', () => {
  it('T-TPL-C070-1 manifest 合法，默认参数清洗后不变，分组第一个是 text，默认有按键音效', () => {
    expect(manifest.id).toBe('allay.builtin.typewriter-caption');
    expect(manifest.category).toBe('overlay');
    expect(manifest.tags?.[0]).toBe('text');
    const d = defaultParams(defs, { locale: 'zh-CN' });
    expect(sanitizeParams(defs, d)).toEqual(d);
    expect(manifest.timeline?.segments.map((s) => s.param)).toEqual(['inDuration', 'hold', 'outDuration']);
    expect(d.keySound).toBe('minecraft:ui.button.click');
    expect((d.font as { family: string; shadow: boolean }).family).toBe('embedded:default');
    // 任意合法组合的总时长在 0.1–30 秒之间
    const [i0, i1] = range('inDuration');
    const [h0, h1] = range('hold');
    const [o0, o1] = range('outDuration');
    expect(i0 + h0 + o0).toBeGreaterThanOrEqual(0.1);
    expect(i1 + h1 + o1).toBeLessThanOrEqual(30);
  });

  it('T-TPL-C070-2 每个自带预设都能载入：值经过清洗后不变，英文下没有中文；有强制 Unicode 字体预设', () => {
    expect(manifest.presets?.length).toBeGreaterThanOrEqual(2);
    for (const [preset, locale] of (manifest.presets ?? []).flatMap((p) => (['zh-CN', 'en'] as const).map((l) => [p, l] as const))) {
      const applied = applyPreset(defs, preset, { locale });
      for (const [k, v] of Object.entries(localizePresetParams(defs, preset.params, locale))) {
        expect(sameValue(applied[k], v), `${preset.key}.${k} (${locale})`).toBe(true);
        if (locale === 'en' && typeof v === 'string') expect(v, `${preset.key}.${k}`).not.toMatch(/\p{Script=Han}/u);
      }
      const total = (applied.inDuration as number) + (applied.hold as number) + (applied.outDuration as number);
      expect(total).toBeGreaterThanOrEqual(0.1);
      expect(total).toBeLessThanOrEqual(30);
    }
    const fu = manifest.presets?.find((p) => p.key === 'force-unicode');
    expect((fu?.params.font as { family: string }).family).toBe('embedded:uniform');
  });

  it('T-TPL-C070-3 光标每 6 刻亮灭一次', () => {
    expect(cursorOn(0)).toBe(true);
    expect(cursorOn(5 * TICK)).toBe(true);
    expect(cursorOn(6 * TICK)).toBe(false);
    expect(cursorOn(11 * TICK)).toBe(false);
    expect(cursorOn(12 * TICK)).toBe(true);
  });

  it('T-TPL-C070-4 拆字：中文按字、英文按字母，最多 40 个；带格式码的前缀跨段截断', () => {
    expect(charsOf('你好 ab')).toEqual(['你', '好', ' ', 'a', 'b']);
    expect(charsOf('😀x')).toEqual(['😀', 'x']);
    expect(charsOf('a'.repeat(100))).toHaveLength(MAX_CHARS);
    const segs = parseFormatted('去下界找§6远古残骸', { color: '#FFFFFF', bold: false, italic: false, underline: false, strikethrough: false });
    expect(prefixSegments(segs, 3).map((s) => s.text)).toEqual(['去下界']);
    expect(prefixSegments(segs, 6).map((s) => [s.text, s.color])).toEqual([
      ['去下界找', '#FFFFFF'],
      ['远古', '#FFAA00'],
    ]);
    expect(prefixSegments(segs, 99)).toEqual(segs);
    expect(prefixSegments(segs, 0)).toEqual([]);
  });

  it('T-TPL-C070-5 时间：按速度依次打，剩下的平均分成每句后的停顿；打不完时加快到停留的八成', () => {
    const p = typePlan([10, 5], 0.3, 6, 10);
    expect(p.speed).toBe(10);
    expect(p.start[0]).toBeCloseTo(0.3);
    expect(p.typeEnd[0]).toBeCloseTo(1.3);
    // 打字合计 1.5 秒，剩 4.5 秒分成两段停顿
    expect(p.start[1]).toBeCloseTo(1.3 + 2.25);
    expect(p.typeEnd[1]).toBeCloseTo(3.55 + 0.5);
    expect(p.end[1]).toBeCloseTo(6.3);
    expect(p.end[0]).toBeCloseTo(p.start[1]!);
    // 40 个字、1 秒停留、每秒 10 字：要加快到 0.8 秒打完
    const fast = typePlan([40], 0, 1, 10);
    expect(fast.speed).toBeCloseTo(40 / TYPE_FIT);
    expect(fast.typeEnd[0]).toBeCloseTo(TYPE_FIT);
    // 当前句、打出的字数
    expect(currentSentence(0, p)).toBe(0);
    expect(currentSentence(3.6, p)).toBe(1);
    expect(typedCount(0.3, 0.3, 10, 10)).toBe(0);
    expect(typedCount(0.4, 0.3, 10, 10)).toBe(1);
    expect(typedCount(9, 0.3, 10, 10)).toBe(10);
    // 按键音效：空格不响，时刻和字出现的时刻一致
    const keys = keyTimes([['a', ' ', 'b']], typePlan([3], 0, 3, 10));
    expect(keys).toHaveLength(2);
    expect(keys[0]).toBeCloseTo(0.1);
    expect(keys[1]).toBeCloseTo(0.3);
  });

  it('T-TPL-C070-6 底板：进入展开、退出收回，首末为 0；换句时宽度过渡 0.15 秒', () => {
    expect(plateOpen(0, 0)).toBe(0);
    expect(plateOpen(1, 0)).toBe(1);
    expect(plateOpen(1, 1)).toBe(0);
    expect(plateOpen(0.5, 0)).toBeGreaterThan(0.5);
    expect(plateWidth(1, 1, 100, 60)).toBe(100);
    expect(plateWidth(1 + PLATE_TWEEN, 1, 100, 60)).toBe(60);
    expect(plateWidth(1 + PLATE_TWEEN / 2, 1, 100, 60)).toBeLessThan(80);
  });

  it('T-TPL-C070-7 版式：底部、顶部按边距，中间居中；放不下的句子缩小', () => {
    expect(blockTop('bottom', 180, 12, 20)).toBe(148);
    expect(blockTop('top', 180, 12, 20)).toBe(20);
    expect(blockTop('center', 180, 12, 20)).toBe(84);
    // 边距太大（缩放 10 时界面高只有 108）：夹在画面里
    expect(blockTop('bottom', 108, 57, 100)).toBe(0);
    expect(blockTop('top', 108, 57, 100)).toBe(51);
    expect(fitScale(100, 320)).toBe(1);
    // 9:16、缩放 6：界面宽 180，两侧各留 8 + 4，能放 156
    expect(fitScale(312, 180)).toBeCloseTo(0.5);
  });
});
