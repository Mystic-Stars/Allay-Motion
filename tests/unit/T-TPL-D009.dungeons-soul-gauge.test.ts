// D009 灵魂条 allay.builtin.dungeons-soul-gauge 的验收测试（docs/template-catalog-dungeons.md 2.2、6.3）。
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
  fillAt,
  flashAt,
  FLY,
  fullAt,
  gaugeBlock,
  launchTimes,
  orbAt,
  RISE,
  type SoulPlan,
  soulsAfter,
} from '../../packages/templates/dungeons-soul-gauge/src/layout';
import { applyPreset, defaultParams, parseManifest, sanitizeParams } from '../../packages/template-sdk/src/index';
import { packResourceIds } from '../../scripts/dungeons-pack/index';

const manifest = (() => {
  const r = parseManifest(JSON.parse(readFileSync(join(import.meta.dirname, '../../packages/templates/dungeons-soul-gauge/manifest.json'), 'utf8')));
  if (!r.ok) throw new Error(`manifest invalid: ${JSON.stringify(r)}`);
  return r.manifest;
})();
const defs = manifest.params ?? [];

describe('T-TPL-D009 灵魂条', () => {
  it('T-TPL-D009-1 manifest 合法：叠加层、第一个标签是 dungeons、默认参数清洗后不变、名字不带游戏名', () => {
    expect(manifest.id).toBe('allay.builtin.dungeons-soul-gauge');
    expect(manifest.category).toBe('overlay');
    expect(manifest.tags?.[0]).toBe('dungeons');
    for (const locale of ['zh-CN', 'en'] as const) {
      const d = defaultParams(defs, { locale });
      expect(sanitizeParams(defs, d)).toEqual(d);
    }
    expect(JSON.stringify(manifest.name)).not.toMatch(/地下城|Dungeons/);
    // 没有文字，不需要字体参数
    expect(defs.some((p) => p.type === 'font')).toBe(false);
  });

  it('T-TPL-D009-2 每个预设都能套上，至少两个', () => {
    const presets = manifest.presets ?? [];
    expect(presets.length).toBeGreaterThanOrEqual(2);
    for (const p of presets) {
      const applied = applyPreset(defs, p, { locale: 'zh-CN' });
      expect(sanitizeParams(defs, applied)).toEqual(applied);
    }
  });

  const plan: SoulPlan = { from: 20, to: 100, max: 100, arrivals: [1, 1.2, 1.4, 1.6], consumeAt: null };

  it('T-TPL-D009-3 灵魂数：按光点均分；每到一个平滑涨一段，到满的时刻；消耗时掉空', () => {
    expect(soulsAfter(plan, 0)).toBe(20);
    expect(soulsAfter(plan, 2)).toBe(60);
    expect(soulsAfter(plan, 4)).toBe(100);
    expect(fillAt(plan, 0.5)).toBeCloseTo(0.2);
    expect(fillAt(plan, 1 + RISE)).toBeCloseTo(0.4);
    expect(fillAt(plan, 1 + RISE / 2)).toBeGreaterThan(0.2);
    expect(fillAt(plan, 1 + RISE / 2)).toBeLessThan(0.4);
    expect(fillAt(plan, 3)).toBeCloseTo(1);
    expect(fullAt(plan)).toBeCloseTo(1.6 + RISE);
    expect(fullAt({ ...plan, to: 80 })).toBeNull();
    const spend = { ...plan, consumeAt: 2.5 };
    expect(fillAt(spend, 2.4)).toBeCloseTo(1);
    expect(fillAt(spend, 3)).toBe(0);
    // 每一帧都不比前一帧小（消耗之前）
    let prev = 0;
    for (let t = 0; t < 2.4; t += 1 / 60) {
      const f = fillAt(spend, t);
      expect(f).toBeGreaterThanOrEqual(prev - 1e-12);
      prev = f;
    }
    expect(flashAt(-0.1)).toBe(0);
    expect(flashAt(0.08)).toBeCloseTo(1);
    expect(flashAt(1)).toBe(0);
  });

  it('T-TPL-D009-4 时间：飞出时刻按间隔排，排不下时压短，最后一个在 end 之前到达', () => {
    expect(launchTimes(3, 1, 0.2, 10)).toEqual([1, 1.2, 1.4]);
    const s = launchTimes(40, 0.4, 0.5, 3);
    expect(s[s.length - 1]! + FLY).toBeLessThanOrEqual(3 + 1e-9);
  });

  it('T-TPL-D009-5 光点：飞出前和到达后不画，快到达时在终点附近', () => {
    const p = { x0: 0, y0: -300, cx: 100, cy: -500, x1: 200, y1: 5 };
    expect(orbAt(p, -0.01)).toBeNull();
    expect(orbAt(p, FLY)).toBeNull();
    expect(orbAt(p, 0)!.x).toBeCloseTo(0);
    const end = orbAt(p, FLY - 1e-6)!;
    expect(end.x).toBeCloseTo(200, 1);
    expect(end.y).toBeCloseTo(5, 1);
  });

  it('T-TPL-D009-6 版式：16:9、大小 1 时条从 675 列到 897 列、上沿 1055 行；各画幅、大小下不出画', () => {
    const wide = gaugeBlock({ width: 1920, height: 1080 }, 'game', 1);
    const bar = wide.rect(BAR_X, BAR_Y, BAR_W, 5);
    expect(bar.x - bar.width / 2 + 960).toBeCloseTo(675);
    expect(bar.x + bar.width / 2 + 960).toBeCloseTo(898);
    expect(540 - (bar.y + bar.height / 2)).toBeCloseTo(1055);
    for (const stage of [{ width: 1920, height: 1080 }, { width: 1080, height: 1920 }, { width: 1080, height: 1080 }])
      for (const pos of ['game', 'topLeft', 'topRight', 'bottomLeft', 'bottomRight'])
        for (const scale of [1, 2, 4]) {
          const r = gaugeBlock(stage, pos, scale).rect(0, 0, BLOCK_W, BLOCK_H);
          expect(r.x - r.width / 2).toBeGreaterThanOrEqual(-stage.width / 2 - 1e-9);
          expect(r.x + r.width / 2).toBeLessThanOrEqual(stage.width / 2 + 1e-9);
        }
  });

  it('T-TPL-D009-7 用到的自建贴图和音效在内置层里', () => {
    const ids = packResourceIds();
    for (const id of ['hud/soul_gauge_frame', 'hud/soul_gauge_fill', 'icons/soul', 'icons/soul_lit']) expect(new Set(ids.textures).has(`allay:dungeons/${id}`), id).toBe(true);
    expect(ids.sounds).toContain('allay:dungeons.souls_full');
  });
});
