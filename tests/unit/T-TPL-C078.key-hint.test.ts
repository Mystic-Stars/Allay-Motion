// 078 按键提示 allay.builtin.key-hint 的验收测试（docs/template-catalog.md 第 2 节、docs/templates/key-hint.md）。
// 画面本身（首末帧透明、确定性、三种画幅）由 test:engine 的 T-TPL-3、4、5 检查；这里测 manifest 和纯函数。
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  backOut,
  BAR_GAP,
  BAR_H,
  hintLayout,
  holdFill,
  KEY_DEPTH,
  KEY_GAP,
  KEY_H,
  keyboardLayout,
  keyWidth,
  LABEL_GAP,
  MAX_KEYS,
  parseKeys,
  POP_TIME,
  popStart,
  pressSchedule,
  ROW_PITCH,
  sinkAt,
} from '../../packages/templates/key-hint/src/layout';
import { applyPreset, defaultParams, localizePresetParams, parseManifest, sameValue, sanitizeParams } from '../../packages/template-sdk/src/index';

const manifest = (() => {
  const r = parseManifest(JSON.parse(readFileSync(join(import.meta.dirname, '../../packages/templates/key-hint/manifest.json'), 'utf8')));
  if (!r.ok) throw new Error(`manifest invalid: ${JSON.stringify(r)}`);
  return r.manifest;
})();
const defs = manifest.params ?? [];

describe('T-TPL-C078 按键提示', () => {
  it('T-TPL-C078-1 manifest 合法，默认参数能装载，按法是图案选择，音效是按钮的点击声', () => {
    expect(manifest.id).toBe('allay.builtin.key-hint');
    expect(manifest.category).toBe('overlay');
    expect(manifest.tags?.[0]).toBe('text');
    const d = defaultParams(defs, { locale: 'zh-CN' });
    expect(sanitizeParams(defs, d)).toEqual(d);
    expect(manifest.timeline?.segments.map((s) => s.param)).toEqual(['inDuration', 'hold', 'outDuration']);
    expect(d.sound).toBe('minecraft:ui.button.click');
    const pattern = defs.find((p) => p.key === 'pressPattern') as { ui?: string; options: { value: string; pattern?: number[] }[] };
    expect(pattern.ui).toBe('pattern');
    expect(pattern.options.map((o) => o.value)).toEqual(['sequence', 'together', 'hold']);
    for (const o of pattern.options) expect(o.pattern).toHaveLength(16);
    for (const key of ['keyFont', 'labelFont']) expect(d[key]).toMatchObject({ family: 'embedded:default', shadow: true });
    const range = (key: string) => defs.find((p) => p.key === key) as { min: number; max: number };
    const keys = ['inDuration', 'hold', 'outDuration'];
    expect(keys.reduce((s, k) => s + range(k).max, 0)).toBeLessThanOrEqual(30);
    expect(keys.reduce((s, k) => s + range(k).min, 0)).toBeGreaterThanOrEqual(0.1);
  });

  it('T-TPL-C078-2 每个自带预设都能载入：值经过清洗后不变', () => {
    expect(manifest.presets?.length).toBeGreaterThanOrEqual(3);
    expect(manifest.presets?.some((p) => p.key === 'force-unicode')).toBe(true);
    for (const [preset, locale] of (manifest.presets ?? []).flatMap((p) => (['zh-CN', 'en'] as const).map((l) => [p, l] as const))) {
      const applied = applyPreset(defs, preset, { locale });
      for (const [k, v] of Object.entries(localizePresetParams(defs, preset.params, locale))) {
        expect(sameValue(applied[k], v), `${preset.key}.${k} (${locale})`).toBe(true);
        if (locale === 'en' && typeof v === 'string') expect(v, `${preset.key}.${k}`).not.toMatch(/[㐀-鿿]/);
      }
      expect(parseKeys(String(applied.keys)).flat().length, preset.key).toBeGreaterThan(0);
    }
  });

  it('T-TPL-C078-3 键的写法：一行一排、空格分开、有上限', () => {
    expect(parseKeys('W\nA S D')).toEqual([['W'], ['A', 'S', 'D']]);
    expect(parseKeys('  Ctrl   Space \n\n')).toEqual([['Ctrl', 'Space']]);
    expect(parseKeys('')).toEqual([]);
    expect(parseKeys('1 2 3 4 5 6 7 8 9 0 Q W').flat()).toHaveLength(MAX_KEYS);
    expect(parseKeys('a\nb\nc\nd\ne')).toHaveLength(4);
    expect(parseKeys('VeryLongKeyNameHere')[0]![0]).toHaveLength(12);
  });

  it('T-TPL-C078-4 WASD 排成十字形：W 在 S 的正上方，A S D 在下面一排；键帽 20 高，键身露出 2', () => {
    // 原版字体里 W、A、S、D 的前进宽度都是 6：方键 20
    expect(keyWidth('W', 6)).toBe(20);
    expect(keyWidth('Shift', 25)).toBe(37);
    expect(keyWidth('空', 16)).toBe(24);
    const kb = keyboardLayout([[20], [20, 20, 20]]);
    const [w, a, s, d] = kb.keys;
    expect(kb.width).toBe(64);
    expect(kb.height).toBe(2 * ROW_PITCH - KEY_GAP);
    expect(ROW_PITCH).toBe(KEY_H + KEY_DEPTH + KEY_GAP);
    expect(w!.x).toBe(s!.x);
    expect(w!.y).toBe(0);
    expect([a!.y, s!.y, d!.y]).toEqual([ROW_PITCH, ROW_PITCH, ROW_PITCH]);
    expect([a!.x, s!.x, d!.x]).toEqual([0, 22, 44]);
    // 说明在右边、和键盘区竖直居中；长按时下面多一条进度条
    const l = hintLayout(kb, 30, 8, false);
    expect(l.labelX).toBe(64 + LABEL_GAP);
    expect(l.width).toBe(64 + LABEL_GAP + 30);
    expect(l.labelTop + 4).toBe(kb.height / 2);
    const h = hintLayout(kb, 30, 8, true);
    expect(h.height).toBe(kb.height + BAR_GAP + BAR_H);
    expect(h.barY).toBe(kb.height + BAR_GAP);
    // 只有说明、没有键
    expect(hintLayout({ width: 0, height: 0 }, 30, 8, false)).toMatchObject({ labelX: 0, width: 30 });
  });

  it('T-TPL-C078-5 按键的时间：依次轮流、同时一起、长按一直按住；都在停留阶段里', () => {
    const seq = pressSchedule('sequence', 4, 1, 4, 0.35);
    expect(seq.slice(0, 5).map((p) => p.key)).toEqual([0, 1, 2, 3, 0]);
    expect(seq[1]!.down - seq[0]!.down).toBeCloseTo(0.35);
    for (const p of seq) {
      expect(p.down).toBeGreaterThanOrEqual(1);
      expect(p.up).toBeLessThanOrEqual(4);
      expect(p.up).toBeGreaterThan(p.down);
    }
    const tog = pressSchedule('together', 4, 1, 4, 0.8);
    expect(tog.every((p) => p.key === -1)).toBe(true);
    expect(tog.length).toBeGreaterThanOrEqual(3);
    const hold = pressSchedule('hold', 1, 1, 4, 0.35);
    expect(hold).toEqual([{ key: -1, down: 1.15, up: 3.85 }]);
    // 停留很短也至少按一次
    expect(pressSchedule('sequence', 3, 1, 1.3, 0.35)).toHaveLength(1);
    expect(pressSchedule('sequence', 0, 1, 4, 0.35)).toEqual([]);
  });

  it('T-TPL-C078-6 沉下去、弹回来、进度条和弹出', () => {
    const presses = [{ key: 1, down: 1, up: 1.2 }];
    expect(sinkAt(0.99, 1, presses)).toBe(0);
    expect(sinkAt(1.1, 1, presses)).toBe(1);
    expect(sinkAt(1.1, 0, presses)).toBe(0);
    expect(sinkAt(1.5, 1, presses)).toBe(0);
    expect(sinkAt(1.1, 3, [{ key: -1, down: 1, up: 1.2 }])).toBe(1);
    expect(holdFill(1, presses)).toBe(0);
    expect(holdFill(1.1, presses)).toBeCloseTo(0.5);
    expect(holdFill(2, presses)).toBe(1);
    expect(backOut(0)).toBe(0);
    expect(backOut(1)).toBe(1);
    expect(Math.max(...Array.from({ length: 50 }, (_, i) => backOut(i / 50)))).toBeGreaterThan(1);
    expect(popStart(0, 4, 0, 1)).toBe(0);
    expect(popStart(3, 4, 0, 1) + POP_TIME).toBeCloseTo(1);
    expect(popStart(0, 1, 0.2, 1)).toBe(0.2);
  });
});
