// D004 目标提示 allay.builtin.dungeons-objective-banner 的验收测试（docs/template-catalog-dungeons.md 2.1、6.3）。
// 画面本身（首末帧透明、同一时刻两次渲染一致、三种画幅）由 test:engine 的 T-TPL-3、4、5 检查；这里测 manifest 和纯函数。
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  alignOf,
  bannerBlock,
  BLOCK_H,
  BLOCK_W,
  COMPLETE,
  ENTER,
  hexOutline,
  LEAVE,
  lineAt,
  objectiveTimes,
  PANEL,
  panelAt,
  SLIDE,
} from '../../packages/templates/dungeons-objective-banner/src/layout';
import { applyPreset, defaultParams, parseManifest, sanitizeParams } from '../../packages/template-sdk/src/index';

const manifest = (() => {
  const r = parseManifest(JSON.parse(readFileSync(join(import.meta.dirname, '../../packages/templates/dungeons-objective-banner/manifest.json'), 'utf8')));
  if (!r.ok) throw new Error(`manifest invalid: ${JSON.stringify(r)}`);
  return r.manifest;
})();
const defs = manifest.params ?? [];

describe('T-TPL-D004 目标提示', () => {
  it('T-TPL-D004-1 manifest 合法：叠加层、第一个标签是 dungeons、默认参数清洗后不变、名字不带游戏名', () => {
    expect(manifest.id).toBe('allay.builtin.dungeons-objective-banner');
    expect(manifest.category).toBe('overlay');
    expect(manifest.tags?.[0]).toBe('dungeons');
    for (const locale of ['zh-CN', 'en'] as const) {
      const d = defaultParams(defs, { locale });
      expect(sanitizeParams(defs, d)).toEqual(d);
    }
    expect(JSON.stringify(manifest.name)).not.toMatch(/地下城|Dungeons/);
  });

  it('T-TPL-D004-2 每个预设都能套上，至少两个、有强制 Unicode 字体', () => {
    const presets = manifest.presets ?? [];
    expect(presets.length).toBeGreaterThanOrEqual(2);
    for (const p of presets) {
      const applied = applyPreset(defs, p, { locale: 'zh-CN' });
      expect(sanitizeParams(defs, applied)).toEqual(applied);
    }
    expect(presets.some((p) => JSON.stringify(p.params).includes('embedded:uniform'))).toBe(true);
  });

  it('T-TPL-D004-3 时刻：均分停留；前面几条在段末之前完成、离开；最后一条留到最后', () => {
    const { list, squeeze } = objectiveTimes(3, 0.35, 4.55, true);
    expect(squeeze).toBe(1);
    expect(list.map((o) => o.enter)).toEqual([0.35, 1.75, 3.15].map((x) => expect.closeTo(x, 9)));
    expect(list[0]!.leave).toBeCloseTo(1.75 - LEAVE);
    expect(list[0]!.complete).toBeCloseTo(1.75 - LEAVE - COMPLETE);
    expect(list[2]!.leave).toBeNull();
    expect(list[2]!.complete).not.toBeNull();
    expect(objectiveTimes(1, 0, 3, false).list[0]!.complete).toBeNull();
    // 段太短时按比例压短
    const tight = objectiveTimes(6, 0, 3, true);
    expect(tight.squeeze).toBeLessThan(1);
    for (const o of tight.list.slice(0, -1)) expect(o.leave! + LEAVE * tight.squeeze).toBeCloseTo(o.enter + 0.5);
  });

  it('T-TPL-D004-4 动作：进来前在右边透明，进来后就位；完成后变金；离开后透明', () => {
    const o = { enter: 1, complete: 2, leave: 2.5 };
    const before = lineAt(o, 0.9);
    expect(before.alpha).toBe(0);
    expect(before.dx).toBe(SLIDE);
    const inPlace = lineAt(o, 1 + ENTER);
    expect(inPlace.dx).toBeCloseTo(0);
    expect(inPlace.alpha).toBe(1);
    expect(inPlace.gold).toBe(0);
    expect(lineAt(o, 2.3).gold).toBe(1);
    expect(lineAt(o, 2.03).flash).toBeGreaterThan(0);
    expect(lineAt(o, 2.5 + LEAVE).alpha).toBeCloseTo(0);
    expect(panelAt(null, 5).alpha).toBe(0);
    expect(panelAt(1, 2).dx).toBeCloseTo(0);
  });

  it('T-TPL-D004-5 版式：16:9、大小 1 时文字右沿在 1867 列、标题顶在 57.6 行；三种画幅不出画', () => {
    const wide = bannerBlock({ width: 1920, height: 1080 }, 'game', 1);
    expect(wide.x(alignOf('game').x) + 960).toBeCloseTo(1867);
    expect(540 - wide.y(0)).toBeCloseTo(57.6);
    expect(alignOf('game').panelX + PANEL.w).toBe(BLOCK_W + 4);
    for (const stage of [{ width: 1920, height: 1080 }, { width: 1080, height: 1920 }, { width: 1080, height: 1080 }])
      for (const pos of ['game', 'top', 'topLeft'])
        for (const scale of [1, 1.6, 3]) {
          const b = bannerBlock(stage, pos, scale);
          expect(b.x(-4)).toBeGreaterThanOrEqual(-stage.width / 2 - 1e-6);
          expect(b.x(BLOCK_W + 4)).toBeLessThanOrEqual(stage.width / 2 + 1e-6);
          expect(b.y(BLOCK_H)).toBeGreaterThanOrEqual(-stage.height / 2);
        }
  });

  it('T-TPL-D004-6 六边形描边：中心空、边上有墨、左右上下对称', () => {
    expect(hexOutline(32, 32, 64, 64, 7)).toBe(0);
    expect(hexOutline(2, 32, 64, 64, 7)).toBeGreaterThan(0.9);
    expect(hexOutline(32, 2, 64, 64, 7)).toBeGreaterThan(0.5);
    expect(hexOutline(1, 1, 64, 64, 7)).toBe(0);
    for (const [x, y] of [[5.5, 20.5], [12.5, 8.5], [30.5, 3.5]] as const) {
      expect(hexOutline(x, y, 64, 64, 7)).toBeCloseTo(hexOutline(64 - x, y, 64, 64, 7));
      expect(hexOutline(x, y, 64, 64, 7)).toBeCloseTo(hexOutline(x, 64 - y, 64, 64, 7));
    }
  });
});
