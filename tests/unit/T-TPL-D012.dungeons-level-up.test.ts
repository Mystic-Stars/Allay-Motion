// D012 升级 allay.builtin.dungeons-level-up 的验收测试（docs/template-catalog-dungeons.md 2.2、6.3）。
// 画面本身（首末帧透明、同一时刻两次渲染一致、三种画幅）由 test:engine 的 T-TPL-3、4、5 检查；这里测 manifest 和纯函数。
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  BAR_W,
  BAR_X,
  BAR_Y,
  BLOCK_H,
  BLOCK_W,
  FILL,
  floatAt,
  type LevelPlan,
  levelBlock,
  levelsAt,
  levelUpTimes,
  PAUSE,
  planEnd,
  popScale,
  ringAt,
  xpAt,
} from '../../packages/templates/dungeons-level-up/src/layout';
import { applyPreset, defaultParams, parseManifest, sanitizeParams } from '../../packages/template-sdk/src/index';
import { packResourceIds } from '../../scripts/dungeons-pack/index';

const manifest = (() => {
  const r = parseManifest(JSON.parse(readFileSync(join(import.meta.dirname, '../../packages/templates/dungeons-level-up/manifest.json'), 'utf8')));
  if (!r.ok) throw new Error(`manifest invalid: ${JSON.stringify(r)}`);
  return r.manifest;
})();
const defs = manifest.params ?? [];

describe('T-TPL-D012 升级', () => {
  it('T-TPL-D012-1 manifest 合法：叠加层、第一个标签是 dungeons、默认参数清洗后不变、名字不带游戏名', () => {
    expect(manifest.id).toBe('allay.builtin.dungeons-level-up');
    expect(manifest.category).toBe('overlay');
    expect(manifest.tags?.[0]).toBe('dungeons');
    for (const locale of ['zh-CN', 'en'] as const) {
      const d = defaultParams(defs, { locale });
      expect(sanitizeParams(defs, d)).toEqual(d);
    }
    expect(JSON.stringify(manifest.name)).not.toMatch(/地下城|Dungeons/);
  });

  it('T-TPL-D012-2 每个预设都能套上，至少两个、有强制 Unicode 字体；默认停留放得下整段', () => {
    const presets = manifest.presets ?? [];
    expect(presets.length).toBeGreaterThanOrEqual(2);
    for (const p of presets) {
      const applied = applyPreset(defs, p, { locale: 'zh-CN' });
      expect(sanitizeParams(defs, applied)).toEqual(applied);
      // 整段（含最后一个附魔点飘完）在停留里
      const plan: LevelPlan = { start: 0.15, levels: Number(applied.levels), xpFrom: 0, xpTo: 0 };
      const ups = levelUpTimes(plan);
      expect(Math.max(planEnd(plan), ups[ups.length - 1]! + 0.15 + 1.1)).toBeLessThanOrEqual(Number(applied.hold));
    }
    expect(presets.some((p) => JSON.stringify(p.params).includes('embedded:uniform'))).toBe(true);
  });

  const plan: LevelPlan = { start: 1, levels: 2, xpFrom: 0.5, xpTo: 0.2 };

  it('T-TPL-D012-3 时间：经验条从起始涨满就升级，清零停一下再涨，最后涨到剩余经验', () => {
    const ups = levelUpTimes(plan);
    expect(ups).toEqual([1 + FILL, 1 + 2 * FILL + PAUSE]);
    expect(xpAt(plan, 0.5)).toBeCloseTo(0.5);
    expect(xpAt(plan, ups[0]! - 1e-6)).toBeCloseTo(1, 3);
    expect(xpAt(plan, ups[0]! + 0.1)).toBe(0);
    expect(xpAt(plan, ups[1]! - 1e-6)).toBeCloseTo(1, 3);
    expect(xpAt(plan, planEnd(plan) + 1)).toBeCloseTo(0.2);
    expect(levelsAt(plan, ups[0]! - 0.01)).toBe(0);
    expect(levelsAt(plan, ups[1]!)).toBe(2);
    expect(popScale(-1)).toBe(1);
    expect(popScale(0.12)).toBeGreaterThan(1.2);
    expect(popScale(0.35)).toBe(1);
    expect(ringAt(0)!.a).toBe(1);
    expect(ringAt(0.6)).toBeNull();
    expect(floatAt(0.5)!.dy).toBeLessThan(0);
    expect(floatAt(1.1)).toBeNull();
  });

  it('T-TPL-D012-4 版式：16:9、大小 1 时经验条在 1023–1246 列、1056 行；各画幅、大小下不出画', () => {
    const wide = levelBlock({ width: 1920, height: 1080 }, 'game', 1);
    const bar = wide.rect(BAR_X, BAR_Y, BAR_W, 4);
    expect(bar.x - bar.width / 2 + 960).toBeCloseTo(1023);
    expect(bar.x + bar.width / 2 + 960).toBeCloseTo(1247);
    expect(540 - (bar.y + bar.height / 2)).toBeCloseTo(1056);
    for (const stage of [{ width: 1920, height: 1080 }, { width: 1080, height: 1920 }, { width: 1080, height: 1080 }])
      for (const pos of ['game', 'center', 'bottom', 'bottomLeft', 'bottomRight', 'topLeft', 'topRight'])
        for (const scale of [1, 2, 5]) {
          const r = levelBlock(stage, pos, scale).rect(0, 0, BLOCK_W, BLOCK_H);
          expect(r.x - r.width / 2).toBeGreaterThanOrEqual(-stage.width / 2 - 1e-9);
          expect(r.x + r.width / 2).toBeLessThanOrEqual(stage.width / 2 + 1e-9);
        }
  });

  it('T-TPL-D012-5 用到的自建贴图和音效在内置层里', () => {
    const ids = packResourceIds();
    for (const id of ['fx/level_ring', 'icons/enchant_point']) expect(new Set(ids.textures).has(`allay:dungeons/${id}`), id).toBe(true);
    expect(ids.sounds).toContain('allay:dungeons.enchant_point');
  });
});
