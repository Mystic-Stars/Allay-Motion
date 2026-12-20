// C138 七位锁存屏 allay.builtin.seven-place-lock 的验收测试（docs/templates/seven-place-lock.md）。
// 画面本身（首末帧透明、同一时刻两次渲染一致、三种画幅）由 test:engine 的 T-TPL-3、4、5 检查；这里测 manifest 和纯函数。
// 节奏的期望值来自参考片逐帧量出的包围盒（docs/decisions.md“ccleaf-234 任务包的三张样板”）。
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { frameCount } from '../../packages/engine/src/frames';
import { overlayWindows } from '../../packages/templates/_lib/src/timing';
import { boxAt, charReveal, countWindow, formatValue, frameTime, ghostAt, ghostValue, liftAt, MAX_VALUE, opacityAt, refTime, screenLayout, valueAt } from '../../packages/templates/seven-place-lock/src/layout';
import { applyPreset, defaultParams, parseManifest, sanitizeParams, type ParamValue } from '../../packages/template-sdk/src/index';

const manifest = (() => {
  const r = parseManifest(JSON.parse(readFileSync(join(import.meta.dirname, '../../packages/templates/seven-place-lock/manifest.json'), 'utf8')));
  if (!r.ok) throw new Error(`manifest invalid: ${JSON.stringify(r)}`);
  return r.manifest;
})();
const defs = manifest.params ?? [];
const ALLOWED_SOUNDS = new Set<ParamValue>([null, 'minecraft:ui.button.click']);
const linear = (x: number) => x;
const timing = defaultParams(defs, { locale: 'en' });
const win = overlayWindows(60, Number(timing.inDuration), Number(timing.hold), Number(timing.outDuration));
const count = countWindow(win);

describe('T-TPL-C138 七位锁存屏', () => {
  it('manifest 合法：默认 670,000 → 1,000,000，约 2.5 s，线性计数', () => {
    expect(manifest.id).toBe('allay.builtin.seven-place-lock');
    for (const locale of ['zh-CN', 'en'] as const) {
      const d = defaultParams(defs, { locale });
      expect(sanitizeParams(defs, d)).toEqual(d);
    }
    const d = defaultParams(defs, { locale: 'zh-CN' });
    expect([d.start, d.end, d.separators, d.easing]).toEqual([670000, 1000000, true, 'linear']);
    expect(win.duration).toBeCloseTo(149 / 60, 12);
    expect(frameCount(win.duration, 60)).toBe(150);
    expect(ALLOWED_SOUNDS.has(d.sound!)).toBe(true);
  });

  it('T-TPL-C138-1 读数：千位逗号、不补前导零、最多七位；参考片第 17.25 帧起数、第 122 帧到终值', () => {
    expect(formatValue(999999, true)).toBe('999,999');
    expect(formatValue(1000000, true)).toBe('1,000,000');
    expect(formatValue(1000000, false)).toBe('1000000');
    expect(formatValue(5, true)).toBe('5');
    expect(formatValue(MAX_VALUE + 99, true)).toBe('9,999,999');
    expect(formatValue(-3, true)).toBe('0');
    expect(count.start * 60).toBeCloseTo(17.25, 1);
    expect(count.end * 60).toBeCloseTo(122, 0);
    // 保留原误差上界，并在第五项逐帧要求精确相等。
    expect(Math.abs(valueAt(18 / 60, count, 670000, 1000000, linear) - 672357)).toBeLessThan(1600);
    expect(Math.abs(valueAt(120 / 60, count, 670000, 1000000, linear) - 992929)).toBeLessThan(1600);
    expect(valueAt(count.end, count, 670000, 1000000, linear)).toBe(1000000);
    expect(valueAt(count.start, count, 670000, 1000000, linear)).toBe(670000);
  });

  it('T-TPL-C138-2 匀速计数：相同的时间间隔数出的差相同；一帧里的子帧取同一个读数', () => {
    const mid = (count.start + count.end) / 2;
    const d1 = valueAt(mid, count, 670000, 1000000, linear) - valueAt(mid - 0.2, count, 670000, 1000000, linear);
    const d2 = valueAt(mid + 0.2, count, 670000, 1000000, linear) - valueAt(mid, count, 670000, 1000000, linear);
    expect(Math.abs(d1 - d2)).toBeLessThanOrEqual(1);
    const f = 1 / 60;
    for (const off of [-0.49, -0.25, 0, 0.25, 0.49]) expect(frameTime(1 + off * f, 60)).toBeCloseTo(1, 9);
  });

  it('T-TPL-C138-3 两个预设：往下数实际传入 start = 1000000、end = 999000，读数单调往下', () => {
    const presets = manifest.presets ?? [];
    expect(presets.map((p) => p.key)).toEqual(['standard', 'count-down']);
    const down = applyPreset(defs, presets[1]!, { locale: 'en' });
    expect([down.start, down.end]).toEqual([1000000, 999000]);
    let prev = Infinity;
    for (let t = count.start; t <= count.end; t += 0.01) {
      const v = valueAt(t, count, 1000000, 999000, linear);
      expect(v).toBeLessThanOrEqual(prev);
      prev = v;
    }
  });

  it('T-TPL-C138-4 进场与退场：字符在原位依次冒出来（先小后大），框淡入并长到原宽；到达终值那一帧叠一层旧读数；首末帧全透明', () => {
    expect(charReveal(win.in.start, win, 0)).toBe(0);
    expect(charReveal(4 / 60, win, 0)).toBeGreaterThan(0);
    expect(charReveal(4 / 60, win, 0)).toBeLessThan(1);
    expect(charReveal(win.in.end, win, 6)).toBe(1);
    expect(charReveal(0.15, win, 0)).toBeGreaterThan(charReveal(0.15, win, 5));
    expect(boxAt(6 / 60, win).opacity).toBe(0);
    expect(boxAt(win.in.end, win)).toEqual({ opacity: 1, width: 1 });
    expect(boxAt(10 / 60, win).width).toBeLessThan(1);
    expect(ghostAt(Math.ceil(count.end * 60 - 1e-6) / 60, count, 60)).toBe(0.5);
    expect(ghostAt(1, count, 60)).toBe(0);
    expect(opacityAt(0, win)).toBe(0);
    expect(opacityAt(win.duration, win)).toBe(0);
    expect(opacityAt(1.5, win)).toBe(1);
    expect(opacityAt(145.5 / 60, win)).toBeCloseTo(0.5, 1);
  });

  it('T-TPL-C138-5 按 105 个帧间隔匀速计数，锁定和叠化同帧，回跳可复现', () => {
    const read = (f: number) => valueAt(frameTime(f / 60, 60), count, 670000, 1000000, linear);
    for (let f = 121; f >= 18; f--) {
      expect(read(f)).toBe(670000 + Math.round((4 * f - 69) * 5500 / 7));
    }
    expect([18, 54, 120, 121, 122, 123, 121].map(read)).toEqual([672357, 785500, 992929, 996071, 1000000, 1000000, 996071]);
    expect([121, 121.51, 122, 122.49, 123].map((f) => ghostAt(f / 60, count, 60))).toEqual([0, 0.5, 0.5, 0.5, 0]);
    expect(ghostValue(122 / 60, count, 670000, 1000000, linear, 60)).toBe(999214);
  });

  it('T-TPL-C138-6 去掉末尾字距，边框按数字墨迹高度布局，首尾快门无残影', () => {
    expect(screenLayout(925, 175)).toEqual({ width: 1137, height: 290.5, left: -461.3, top: 89 });
    expect(screenLayout(1125, 175).width).toBe(1337);
    expect([10, 18, 25, 39].map((f) => liftAt(f))).toEqual([30.7, 13.1, 5.4, 0]);
    for (const f of [1, 18, 122, 142, 149]) expect(refTime(f / 60, win) * 60).toBeCloseTo(f, 9);
    expect(opacityAt(148 / 60, win)).toBeCloseTo(0.12);
    expect(opacityAt(148.51 / 60, win)).toBe(0);
    expect(opacityAt(0.49 / 60, win)).toBe(0);
  });
});
