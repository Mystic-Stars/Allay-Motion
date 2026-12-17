// 077 任务清单 allay.builtin.checklist 的验收测试（docs/template-catalog.md 第 2 节、docs/templates/checklist.md）。
// 画面本身（首末帧透明、确定性、三种画幅）由 test:engine 的 T-TPL-3、4、5 检查；这里测 manifest 和纯函数。
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { overlayWindows } from '../../packages/templates/_lib/src/timing';
import {
  BOX,
  CHECK_POP,
  CHECK_POP_TIME,
  CHECK_TAIL,
  checklistTimes,
  checkPop,
  contentSize,
  FIRST_CHECK,
  gradientSlice,
  LABEL_DY,
  LABEL_X,
  mixHex,
  PANEL_BORDER_BOTTOM,
  PANEL_BORDER_TOP,
  panelBackground,
  parseChecked,
  ROW_PITCH,
  ROW_TIME,
  rowTop,
  stepProgress,
} from '../../packages/templates/checklist/src/layout';
import { applyPreset, defaultParams, localizePresetParams, parseManifest, sameValue, sanitizeParams } from '../../packages/template-sdk/src/index';

const manifest = (() => {
  const r = parseManifest(JSON.parse(readFileSync(join(import.meta.dirname, '../../packages/templates/checklist/manifest.json'), 'utf8')));
  if (!r.ok) throw new Error(`manifest invalid: ${JSON.stringify(r)}`);
  return r.manifest;
})();
const defs = manifest.params ?? [];

describe('T-TPL-C077 任务清单', () => {
  it('T-TPL-C077-1 manifest 合法，默认参数能装载，时间线三段，音效是按钮的点击声', () => {
    expect(manifest.id).toBe('allay.builtin.checklist');
    expect(manifest.category).toBe('overlay');
    expect(manifest.tags?.[0]).toBe('text');
    const d = defaultParams(defs, { locale: 'zh-CN' });
    expect(sanitizeParams(defs, d)).toEqual(d);
    expect(manifest.timeline?.segments.map((s) => s.param)).toEqual(['inDuration', 'hold', 'outDuration']);
    expect(d.sound).toBe('minecraft:ui.button.click');
    for (const key of ['titleFont', 'itemFont']) expect(d[key]).toMatchObject({ family: 'embedded:default', shadow: true });
    const range = (key: string) => defs.find((p) => p.key === key) as { min: number; max: number };
    const keys = ['inDuration', 'hold', 'outDuration'];
    expect(keys.reduce((s, k) => s + range(k).max, 0)).toBeLessThanOrEqual(30);
    expect(keys.reduce((s, k) => s + range(k).min, 0)).toBeGreaterThanOrEqual(0.1);
  });

  it('T-TPL-C077-2 每个自带预设都能载入：值经过清洗后不变', () => {
    expect(manifest.presets?.length).toBeGreaterThanOrEqual(3);
    expect(manifest.presets?.some((p) => p.key === 'force-unicode')).toBe(true);
    for (const [preset, locale] of (manifest.presets ?? []).flatMap((p) => (['zh-CN', 'en'] as const).map((l) => [p, l] as const))) {
      const applied = applyPreset(defs, preset, { locale });
      for (const [k, v] of Object.entries(localizePresetParams(defs, preset.params, locale))) {
        expect(sameValue(applied[k], v), `${preset.key}.${k} (${locale})`).toBe(true);
        if (locale === 'en' && typeof v === 'string') expect(v, `${preset.key}.${k}`).not.toMatch(/[㐀-鿿]/);
      }
      // 预设里写的“哪几条打勾”都认得出来
      const items = String(applied.items).split('\n').filter((l) => l.trim() !== '').length;
      if (String(applied.checked).trim() !== '') expect(parseChecked(String(applied.checked), items).length, preset.key).toBeGreaterThan(0);
    }
  });

  it('T-TPL-C077-3 “哪几条打勾”的写法', () => {
    expect(parseChecked('1,3', 4)).toEqual([0, 2]);
    expect(parseChecked('3 1', 4)).toEqual([0, 2]);
    expect(parseChecked('1-3', 4)).toEqual([0, 1, 2]);
    expect(parseChecked('3-1', 4)).toEqual([0, 1, 2]);
    expect(parseChecked('2，4、4', 4)).toEqual([1, 3]);
    expect(parseChecked('全部', 3)).toEqual([0, 1, 2]);
    expect(parseChecked(' ALL ', 2)).toEqual([0, 1]);
    expect(parseChecked('*', 2)).toEqual([0, 1]);
    expect(parseChecked('', 4)).toEqual([]);
    // 超出条数、0、乱写的忽略
    expect(parseChecked('0,5,x,2', 4)).toEqual([1]);
    expect(parseChecked('2-9', 4)).toEqual([1, 2, 3]);
  });

  it('T-TPL-C077-4 版式：复选框 20、文字在 x + 24 和 y + 6；每条间距 22；标题下面空 3', () => {
    expect(LABEL_X).toBe(24);
    expect(LABEL_DY).toBe(6);
    expect(ROW_PITCH).toBe(BOX + 2);
    expect(rowTop(0, true)).toBe(12);
    expect(rowTop(2, true)).toBe(12 + 44);
    expect(rowTop(0, false)).toBe(0);
    // 四条带标题：高 12 + 3 × 22 + 20
    expect(contentSize(40, [30, 60, 20, 10], true)).toEqual({ width: 84, height: 98 });
    // 标题比条目宽时按标题
    expect(contentSize(120, [30], true).width).toBe(120);
    expect(contentSize(0, [], true)).toEqual({ width: 0, height: 8 });
    // 面板的底和提示框一样：外框四周各 4，四个角缺 1 像素
    const back = panelBackground(84, 98);
    expect(back[0]).toEqual([-3, -4, 90, 1]);
    expect(back[3]).toEqual([-4, -3, 1, 104]);
    // 边框渐变从上面的 #5000FF 到下面的 #28007F
    expect(mixHex(PANEL_BORDER_TOP, PANEL_BORDER_BOTTOM, 0)).toBe('#5000FF');
    expect(mixHex(PANEL_BORDER_TOP, PANEL_BORDER_BOTTOM, 1)).toBe('#28007F');
    expect(gradientSlice(0, 2)).toBe(mixHex(PANEL_BORDER_TOP, PANEL_BORDER_BOTTOM, 0.25));
  });

  it('T-TPL-C077-5 时间：面板先出现，各条依次出现到进入阶段结束；打勾在停留里按间隔，放不下时压缩', () => {
    const w = overlayWindows(60, 1.2, 4.5, 0.4);
    const times = checklistTimes(w.in.start, w.in.end, w.in.end, w.out.start, 4, 3, 0.8);
    expect(times.panelEnd).toBeCloseTo(w.in.start + 0.25);
    expect(times.rows[0]).toBeCloseTo(times.panelEnd);
    expect(times.rows[3]! + ROW_TIME).toBeCloseTo(w.in.end);
    expect(times.checks[0]).toBeCloseTo(1.2 + FIRST_CHECK);
    expect(times.checks[1]! - times.checks[0]!).toBeCloseTo(0.8);
    // 停留太短：间隔压缩，最后一个勾仍在退出前划完
    const tight = checklistTimes(0, 1, 1, 2, 5, 5, 0.8);
    expect(tight.checks[4]! + CHECK_TAIL).toBeLessThanOrEqual(2 + 1e-9);
    expect(tight.checks[1]! - tight.checks[0]!).toBeLessThan(0.8);
    for (let i = 1; i < 5; i++) expect(tight.checks[i]!).toBeGreaterThanOrEqual(tight.checks[i - 1]!);
    // 停留比余量还短：全部在停留开始时打，不跑到退出后面
    const tiny = checklistTimes(0, 1, 1, 1.2, 3, 3, 0.8);
    expect(tiny.checks.every((c) => c >= 1 && c <= 1.2)).toBe(true);
    // 只有一条
    expect(checklistTimes(0, 1, 1, 3, 1, 1, 0.8).rows).toHaveLength(1);
  });

  it('T-TPL-C077-6 动作的形状：进度的两端精确，复选框弹一下后回到原大小', () => {
    expect(stepProgress(0, 1, 0.5)).toBe(0);
    expect(stepProgress(1, 1, 0.5)).toBe(0);
    expect(stepProgress(1.25, 1, 0.5)).toBeCloseTo(0.5);
    expect(stepProgress(1.5, 1, 0.5)).toBe(1);
    expect(stepProgress(1, 1, 0)).toBe(1);
    expect(stepProgress(0.99, 1, 0)).toBe(0);
    expect(checkPop(1, 1)).toBe(1);
    expect(checkPop(1 + CHECK_POP_TIME / 2, 1)).toBeCloseTo(1 + CHECK_POP);
    expect(checkPop(1 + CHECK_POP_TIME + 1e-9, 1)).toBe(1);
  });
});
