// 089 速通计时 allay.builtin.speedrun-timer 的验收测试（docs/template-catalog.md 第 2 节、docs/templates/speedrun-timer.md）。
// 画面本身（首末帧透明、同一时刻两次渲染一致、三种画幅）由 test:engine 的 T-TPL-3、4、5 检查；这里测 manifest 和纯函数。
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  donePop,
  doneFlash,
  doneTime,
  fitPanel,
  formatOf,
  formatTime,
  MAX_TIME,
  parseTime,
  POP_TIME,
  slideOut,
  slotChars,
  slotsFor,
  timerValue,
} from '../../packages/templates/speedrun-timer/src/layout';
import { applyPreset, defaultParams, localizePresetParams, parseManifest, sameValue, sanitizeParams } from '../../packages/template-sdk/src/index';

const manifest = (() => {
  const r = parseManifest(JSON.parse(readFileSync(join(import.meta.dirname, '../../packages/templates/speedrun-timer/manifest.json'), 'utf8')));
  if (!r.ok) throw new Error(`manifest invalid: ${JSON.stringify(r)}`);
  return r.manifest;
})();
const defs = manifest.params ?? [];
const range = (key: string): [number, number] => {
  const d = defs.find((p) => p.key === key) as { min: number; max: number };
  return [d.min, d.max];
};

describe('T-TPL-C089 速通计时', () => {
  it('T-TPL-C089-1 manifest 合法，默认参数清洗后不变，分组第一个是 text，总时长不超过 30 秒', () => {
    expect(manifest.id).toBe('allay.builtin.speedrun-timer');
    expect(manifest.category).toBe('overlay');
    expect(manifest.tags?.[0]).toBe('text');
    const d = defaultParams(defs, { locale: 'zh-CN' });
    expect(sanitizeParams(defs, d)).toEqual(d);
    expect(manifest.timeline?.segments.map((s) => s.param)).toEqual(['inDuration', 'hold', 'outDuration']);
    expect(d.doneSound).toBe('minecraft:entity.player.levelup');
    // 默认的格式能解析，格式的选项和代码里的一致
    expect(parseTime(d.startAt as string)).not.toBeNull();
    expect(parseTime(d.stopAt as string)).not.toBeNull();
    const fmt = defs.find((p) => p.key === 'format') as { options: { value: string }[] };
    for (const o of fmt.options) expect(formatOf(o.value)).toBe(o.value);
    const [i0, i1] = range('inDuration');
    const [h0, h1] = range('hold');
    const [o0, o1] = range('outDuration');
    expect(i0 + h0 + o0).toBeGreaterThanOrEqual(0.1);
    expect(i1 + h1 + o1).toBeLessThanOrEqual(30);
  });

  it('T-TPL-C089-2 每个自带预设都能载入：值经过清洗后不变，英文下没有中文；时间都能解析；有强制 Unicode 字体预设', () => {
    expect(manifest.presets?.length).toBeGreaterThanOrEqual(2);
    for (const [preset, locale] of (manifest.presets ?? []).flatMap((p) => (['zh-CN', 'en'] as const).map((l) => [p, l] as const))) {
      const applied = applyPreset(defs, preset, { locale });
      for (const [k, v] of Object.entries(localizePresetParams(defs, preset.params, locale))) {
        expect(sameValue(applied[k], v), `${preset.key}.${k} (${locale})`).toBe(true);
        if (locale === 'en' && typeof v === 'string') expect(v, `${preset.key}.${k}`).not.toMatch(/\p{Script=Han}/u);
      }
      expect(parseTime(applied.startAt as string), preset.key).not.toBeNull();
      expect(parseTime(applied.stopAt as string), preset.key).not.toBeNull();
    }
    const fu = manifest.presets?.find((p) => p.key === 'force-unicode');
    expect((fu?.params.font as { family: string }).family).toBe('embedded:uniform');
    expect((fu?.params.splitFont as { family: string }).family).toBe('embedded:uniform');
  });

  it('T-TPL-C089-3 解析时间：时:分:秒.小数的各种写法，不合法的返回 null', () => {
    expect(parseTime('1:02:03.456')).toBeCloseTo(3723.456);
    expect(parseTime('12:34.5')).toBeCloseTo(754.5);
    expect(parseTime('75')).toBe(75);
    expect(parseTime(' 0 ')).toBe(0);
    expect(parseTime('')).toBeNull();
    expect(parseTime('1:2:3:4')).toBeNull();
    expect(parseTime('1.5:00')).toBeNull();
    expect(parseTime('abc')).toBeNull();
    expect(parseTime('-5')).toBeNull();
    expect(parseTime('999:00:00')).toBe(MAX_TIME);
  });

  it('T-TPL-C089-4 写出时间：最高一段不补零，小数截断不四舍五入', () => {
    expect(formatTime(754.567, 'm:ss.mmm')).toBe('12:34.567');
    expect(formatTime(754.5679, 'm:ss.cc')).toBe('12:34.56');
    expect(formatTime(5, 'm:ss')).toBe('0:05');
    expect(formatTime(4500, 'm:ss')).toBe('75:00');
    expect(formatTime(3723.4, 'h:mm:ss.cc')).toBe('1:02:03.40');
    expect(formatTime(59.9999, 'h:mm:ss')).toBe('0:00:59');
    // 0.1 + 0.2 这类浮点误差不会少一个单位
    expect(formatTime(0.1 + 0.2, 'm:ss.mmm')).toBe('0:00.300');
  });

  it('T-TPL-C089-5 等宽格子：按最大值定格子数，较小的值右对齐、前面空着', () => {
    const slots = slotsFor(754.567, 'm:ss.mmm');
    expect(slots.map((s) => s.kind)).toEqual(['digit', 'digit', 'colon', 'digit', 'digit', 'dot', 'digit', 'digit', 'digit']);
    expect(slots.map((s) => s.small)).toEqual([false, false, false, false, false, true, true, true, true]);
    expect(slotChars(599.5, 'm:ss.mmm', slots.length)).toEqual(['', '9', ':', '5', '9', '.', '5', '0', '0']);
    expect(slotChars(600, 'm:ss.mmm', slots.length)).toEqual(['1', '0', ':', '0', '0', '.', '0', '0', '0']);
    // 格子数在整段里不变（字的位置不随数值变化）
    for (const v of [0, 9.99, 59.5, 600, 754.567]) expect(slotChars(v, 'm:ss.mmm', slots.length)).toHaveLength(slots.length);
  });

  it('T-TPL-C089-6 计时：在停住时刻正好走到终点，之前按真实时间走、最早停在起始时间；一直走的不停', () => {
    const doneAt = doneTime(0.4, 8, 2.5);
    expect(doneAt).toBeCloseTo(5.9);
    const v = (t: number) => timerValue(t, 'finish', 750, 754.567, doneAt, 0.4);
    expect(v(doneAt)).toBeCloseTo(754.567);
    expect(v(doneAt + 1)).toBeCloseTo(754.567);
    expect(v(doneAt - 1)).toBeCloseTo(753.567);
    // 走一秒，计时器也走一秒
    expect(v(3) - v(2)).toBeCloseTo(1);
    // 停留比全程长：先停在起始时间
    expect(v(0.5)).toBe(750);
    // 终点比起点小时按起点算
    expect(timerValue(3, 'finish', 100, 50, 5, 0)).toBe(100);
    // 停住后停留比停留长：一出现就是停住的
    expect(doneTime(0.4, 2, 5)).toBeCloseTo(0.4);
    // 一直走
    expect(timerValue(0, 'running', 5000, 0, 0, 0.4)).toBe(5000);
    expect(timerValue(2.4, 'running', 5000, 0, 0, 0.4)).toBeCloseTo(5002);
  });

  it('T-TPL-C089-7 停住时弹一下、闪一下，然后归零；滑入滑出首末完全在画外', () => {
    expect(donePop(-0.1)).toBe(0);
    expect(donePop(0)).toBe(0);
    expect(donePop(POP_TIME / 2)).toBeGreaterThan(0.1);
    expect(donePop(POP_TIME)).toBe(0);
    expect(doneFlash(0)).toBeGreaterThan(0);
    expect(doneFlash(1)).toBe(0);
    expect(slideOut(0, 0)).toBe(1);
    expect(slideOut(1, 0)).toBe(0);
    expect(slideOut(1, 1)).toBe(1);
  });

  it('T-TPL-C089-8 面板放不下时先收边距再整体缩小，缩小后不出画', () => {
    expect(fitPanel(480, 270, 138, 40, 8)).toEqual({ k: 1, margin: 8 });
    // 9:16、缩放 8：界面宽 135，放不下 200 宽的面板
    const f = fitPanel(135, 240, 200, 40, 60);
    expect(f.margin).toBe(0);
    expect(f.k).toBeCloseTo(135 / 200);
    expect(f.k * (200 + 2 * f.margin)).toBeLessThanOrEqual(135 + 1e-9);
    // 边距太大：收到放得下
    const g = fitPanel(240, 135, 138, 40, 60);
    expect(g.k).toBe(1);
    expect(g.margin).toBeCloseTo(47.5);
  });
});
