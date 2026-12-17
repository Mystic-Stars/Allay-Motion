// D006 传送 allay.builtin.dungeons-portal-warp 的验收测试（docs/template-catalog-dungeons.md 2.1、6.3）。
// 画面本身（首末帧透明、同一时刻两次渲染一致、三种画幅）由 test:engine 的 T-TPL-3、4、5 检查；这里测 manifest 和纯函数。
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { FEATHER, holeRadius, RING_Y, swirlCenter, swirlRadius, warpAt } from '../../packages/templates/dungeons-portal-warp/src/layout';
import { transitionWindows } from '../../packages/templates/_lib/src/timing';
import { applyPreset, defaultParams, parseManifest, sanitizeParams } from '../../packages/template-sdk/src/index';

const manifest = (() => {
  const r = parseManifest(JSON.parse(readFileSync(join(import.meta.dirname, '../../packages/templates/dungeons-portal-warp/manifest.json'), 'utf8')));
  if (!r.ok) throw new Error(`manifest invalid: ${JSON.stringify(r)}`);
  return r.manifest;
})();
const defs = manifest.params ?? [];

const STAGES = [{ width: 1920, height: 1080 }, { width: 1080, height: 1920 }, { width: 1080, height: 1080 }];
const corners = (s: { width: number; height: number }) => [[-1, -1], [-1, 1], [1, -1], [1, 1]].map(([x, y]) => ({ x: (x! * s.width) / 2, y: (y! * s.height) / 2 }));

describe('T-TPL-D006 传送', () => {
  it('T-TPL-D006-1 manifest 合法：转场、第一个标签是 dungeons、默认参数清洗后不变、名字不带游戏名、预设能套上', () => {
    expect(manifest.id).toBe('allay.builtin.dungeons-portal-warp');
    expect(manifest.category).toBe('transition');
    expect(manifest.tags?.[0]).toBe('dungeons');
    for (const locale of ['zh-CN', 'en'] as const) {
      const d = defaultParams(defs, { locale });
      expect(sanitizeParams(defs, d)).toEqual(d);
    }
    expect(JSON.stringify(manifest.name)).not.toMatch(/地下城|Dungeons/);
    const presets = manifest.presets ?? [];
    expect(presets.length).toBeGreaterThanOrEqual(2);
    for (const p of presets) {
      const applied = applyPreset(defs, p, { locale: 'zh-CN' });
      expect(sanitizeParams(defs, applied)).toEqual(applied);
    }
  });

  it('T-TPL-D006-2 进度：开头什么都没有；进入段结束时铺满、中心到画面中间；退出段结束时全开', () => {
    const win = transitionWindows(60, 1.6, 0.3, 0.8);
    const p = { inStart: win.in.start, inEnd: win.in.end, outStart: win.out.start, outEnd: win.out.end };
    const first = warpAt(0, p);
    expect(first.charge).toBe(0);
    expect(first.fill).toBe(0);
    for (const t of [win.cutTime - 1 / 60, win.cutTime, win.cutTime + 1 / 60]) {
      const s = warpAt(t, p);
      expect(s.fill).toBe(1);
      expect(s.open).toBe(0);
      expect(s.rise).toBe(1);
    }
    expect(warpAt(win.duration, p).open).toBe(1);
  });

  it('T-TPL-D006-3 几何：铺满时旋涡盖过每个角（加软边）；没开洞时洞半径小于 0、全开时洞盖过每个角', () => {
    for (const s of STAGES) {
      for (const rise of [0, 0.5, 1]) {
        const c = swirlCenter(rise, s);
        const r = swirlRadius(1, s, c);
        for (const k of corners(s)) expect(Math.hypot(k.x - c.x, k.y - c.y)).toBeLessThanOrEqual(r - FEATHER * s.height);
      }
      expect(holeRadius(0, s)).toBeLessThan(0);
      const h = holeRadius(1, s);
      for (const k of corners(s)) expect(Math.hypot(k.x, k.y)).toBeLessThanOrEqual(h);
      expect(swirlCenter(0, s).y).toBeCloseTo(RING_Y * s.height);
      expect(Math.hypot(swirlCenter(1, s).x, swirlCenter(1, s).y)).toBe(0);
    }
  });
});
