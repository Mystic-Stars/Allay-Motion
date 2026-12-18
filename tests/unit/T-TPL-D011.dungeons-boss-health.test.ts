// D011 Boss 血条 allay.builtin.dungeons-boss-health 的验收测试（docs/template-catalog-dungeons.md 2.2、6.3）。
// 画面本身（首末帧透明、同一时刻两次渲染一致、三种画幅）由 test:engine 的 T-TPL-3、4、5 检查；这里测 manifest 和纯函数。
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { refBlock } from '../../packages/templates/_lib/src/dungeons/layout';
import { BAR_H, BAR_Y, BLOCK_H, BLOCK_W, expandAt, healthAt, phaseMarks, TOP_MARGIN, trailAt } from '../../packages/templates/dungeons-boss-health/src/layout';
import { applyPreset, defaultParams, parseManifest, sanitizeParams } from '../../packages/template-sdk/src/index';
import { packResourceIds } from '../../scripts/dungeons-pack/index';

const manifest = (() => {
  const r = parseManifest(JSON.parse(readFileSync(join(import.meta.dirname, '../../packages/templates/dungeons-boss-health/manifest.json'), 'utf8')));
  if (!r.ok) throw new Error(`manifest invalid: ${JSON.stringify(r)}`);
  return r.manifest;
})();
const defs = manifest.params ?? [];

describe('T-TPL-D011 Boss 血条', () => {
  it('T-TPL-D011-1 manifest 合法：叠加层、第一个标签是 dungeons、默认参数清洗后不变、两种语言的默认名字', () => {
    expect(manifest.id).toBe('allay.builtin.dungeons-boss-health');
    expect(manifest.category).toBe('overlay');
    expect(manifest.tags?.[0]).toBe('dungeons');
    for (const locale of ['zh-CN', 'en'] as const) {
      const d = defaultParams(defs, { locale });
      expect(sanitizeParams(defs, d)).toEqual(d);
      expect(d.name).toBe(locale === 'en' ? 'Corrupted Cauldron' : '腐化大锅');
    }
    // 模板名不带游戏名（规划 2.8）
    expect(JSON.stringify(manifest.name)).not.toMatch(/地下城|Dungeons/);
  });

  it('T-TPL-D011-2 每个预设都能套上，至少两个、有强制 Unicode 字体', () => {
    const presets = manifest.presets ?? [];
    expect(presets.length).toBeGreaterThanOrEqual(2);
    for (const p of presets) {
      const applied = applyPreset(defs, p, { locale: 'zh-CN' });
      expect(sanitizeParams(defs, applied)).toEqual(applied);
    }
    expect(presets.some((p) => JSON.stringify(p.params).includes('embedded:uniform'))).toBe(true);
  });

  it('T-TPL-D011-3 时间公式：挨打前满、挨打时血条立刻掉，残血先停 delay 再平滑追上', () => {
    expect(healthAt(0.5, 1, 0.6, 1)).toBe(1);
    expect(healthAt(1, 1, 0.6, 1)).toBeCloseTo(0.6);
    expect(trailAt(1.2, 1, 0.6, 1, 0.5, 0.6)).toBe(1);
    expect(trailAt(1.5, 1, 0.6, 1, 0.5, 0.6)).toBe(1);
    expect(trailAt(1.8, 1, 0.6, 1, 0.5, 0.6)).toBeLessThan(1);
    expect(trailAt(2.1, 1, 0.6, 1, 0.5, 0.6)).toBeCloseTo(0.6);
    expect(expandAt(0)).toBe(0);
    expect(expandAt(1)).toBe(1);
    expect(phaseMarks(1)).toEqual([]);
    expect(phaseMarks(3)).toEqual([1 / 3, 2 / 3]);
  });

  it('T-TPL-D011-4 版式：16:9 下条宽 727、上沿约 107 行；9:16、1:1 下整块缩小不出画', () => {
    const wide = refBlock({ width: 1920, height: 1080 }, BLOCK_W, BLOCK_H, { anchor: 'top', margin: TOP_MARGIN });
    expect(wide.k).toBe(1);
    const bar = wide.rect(0, BAR_Y, BLOCK_W, BAR_H);
    expect(bar.width).toBe(727);
    expect(540 - (bar.y + bar.height / 2)).toBeCloseTo(107);
    for (const stage of [{ width: 1080, height: 1920 }, { width: 1080, height: 1080 }]) {
      const b = refBlock(stage, BLOCK_W, BLOCK_H, { anchor: 'top', margin: TOP_MARGIN });
      const r = b.rect(0, 0, BLOCK_W, BLOCK_H);
      expect(r.x - r.width / 2).toBeGreaterThanOrEqual(-stage.width / 2 - 1e-9);
      expect(r.x + r.width / 2).toBeLessThanOrEqual(stage.width / 2 + 1e-9);
    }
  });

  it('T-TPL-D011-5 用到的自建贴图都在内置层里', () => {
    const provided = new Set(packResourceIds().textures);
    for (const id of ['bar_track', 'bar_trail', 'bar_fill', 'bar_tick']) expect(provided.has(`allay:dungeons/boss/${id}`), id).toBe(true);
  });
});
