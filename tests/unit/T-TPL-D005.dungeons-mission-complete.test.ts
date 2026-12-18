// D005 关卡完成结算 allay.builtin.dungeons-mission-complete 的验收测试（docs/template-catalog-dungeons.md 2.1、6.3）。
// 画面本身（首末帧透明、同一时刻两次渲染一致、三种画幅）由 test:engine 的 T-TPL-3、4、5 检查；这里测 manifest 和纯函数。
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  barAt,
  BOXES,
  countUp,
  diamondDistance,
  formatCount,
  hexDistance,
  parseStat,
  popScale,
  screenBlock,
  slamScale,
} from '../../packages/templates/dungeons-mission-complete/src/layout';
import { applyPreset, defaultParams, parseManifest, sanitizeParams } from '../../packages/template-sdk/src/index';

const manifest = (() => {
  const r = parseManifest(JSON.parse(readFileSync(join(import.meta.dirname, '../../packages/templates/dungeons-mission-complete/manifest.json'), 'utf8')));
  if (!r.ok) throw new Error(`manifest invalid: ${JSON.stringify(r)}`);
  return r.manifest;
})();
const defs = manifest.params ?? [];

describe('T-TPL-D005 关卡完成结算', () => {
  it('T-TPL-D005-1 manifest 合法：标题类、第一个标签是 dungeons、默认参数清洗后不变、名字不带游戏名', () => {
    expect(manifest.id).toBe('allay.builtin.dungeons-mission-complete');
    expect(manifest.category).toBe('title');
    expect(manifest.tags?.[0]).toBe('dungeons');
    for (const locale of ['zh-CN', 'en'] as const) {
      const d = defaultParams(defs, { locale });
      expect(sanitizeParams(defs, d)).toEqual(d);
    }
    expect(JSON.stringify(manifest.name)).not.toMatch(/地下城|Dungeons/);
  });

  it('T-TPL-D005-2 每个预设都能套上，至少两个、有强制 Unicode 字体', () => {
    const presets = manifest.presets ?? [];
    expect(presets.length).toBeGreaterThanOrEqual(2);
    for (const p of presets) {
      const applied = applyPreset(defs, p, { locale: 'zh-CN' });
      expect(sanitizeParams(defs, applied)).toEqual(applied);
    }
    expect(presets.some((p) => JSON.stringify(p.params).includes('embedded:uniform'))).toBe(true);
  });

  it('T-TPL-D005-3 结果格子和数字：解析“说明=数值”、千位逗号、跳涨到终值', () => {
    expect(parseStat('造成的伤害=30866')).toEqual({ label: '造成的伤害', value: 30866, suffix: '', text: '30866' });
    expect(parseStat('Mobs defeated=87%')).toMatchObject({ value: 87, suffix: '%' });
    expect(parseStat('Rank=Gold')).toMatchObject({ value: null, text: 'Gold' });
    expect(parseStat('x=1,240')).toMatchObject({ value: 1240 });
    expect(formatCount(30866)).toBe('30,866');
    expect(countUp(0, 1, 500)).toBe(0);
    expect(countUp(5, 1, 500)).toBe(500);
  });

  it('T-TPL-D005-4 经验条：不跨升级时只涨；跨过时升级数对、填充从 0 再涨；砸下、弹出最后落在 1', () => {
    expect(barAt(0, 0.05, 0.62)).toEqual({ fill: 0.05, ups: 0 });
    expect(barAt(1, 0.05, 0.62).fill).toBeCloseTo(0.62);
    const up = barAt(1, 0.7, 1.35);
    expect(up.ups).toBe(1);
    expect(up.fill).toBeCloseTo(0.35);
    expect(barAt(1, 0.5, 2)).toEqual({ fill: 1, ups: 1 });
    expect(slamScale(0)).toBeCloseTo(1.35);
    expect(slamScale(1)).toBe(1);
    expect(popScale(0)).toBe(0);
    expect(popScale(0.65)).toBeCloseTo(1.12);
    expect(popScale(1)).toBe(1);
  });

  it('T-TPL-D005-5 版式：16:9 一比一；格子照截图的四个左沿、等宽不重叠；别的画幅整块放得下', () => {
    const wide = screenBlock({ width: 1920, height: 1080 }, 1);
    expect(wide.k).toBe(1);
    expect(wide.x(0)).toBe(-960);
    for (let i = 1; i < 4; i++) expect(BOXES.x[i]!).toBeGreaterThan(BOXES.x[i - 1]! + BOXES.w);
    for (const stage of [{ width: 1080, height: 1920 }, { width: 1080, height: 1080 }]) {
      const b = screenBlock(stage, 1);
      expect(b.x(0)).toBeGreaterThanOrEqual(-stage.width / 2 - 1e-6);
      expect(b.x(1920)).toBeLessThanOrEqual(stage.width / 2 + 1e-6);
    }
  });

  it('T-TPL-D005-6 形状：菱形、六边形的中心在里面、角在外面', () => {
    expect(diamondDistance(64, 64, 128)).toBeLessThan(0);
    expect(diamondDistance(2, 2, 128)).toBeGreaterThan(0);
    expect(hexDistance(38, 48, 77, 96)).toBeLessThan(0);
    expect(hexDistance(1, 1, 77, 96)).toBeGreaterThan(0);
  });
});
