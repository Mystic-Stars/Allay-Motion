// D003 关卡开场标题 allay.builtin.dungeons-mission-title 的验收测试（docs/template-catalog-dungeons.md 2.1、6.3）。
// 画面本身（首末帧透明、同一时刻两次渲染一致、三种画幅）由 test:engine 的 T-TPL-3、4、5 检查；这里测 manifest 和纯函数。
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  BLOCK_H,
  BLOCK_W,
  CENTER_X,
  diamondCoverage,
  ornamentAt,
  TITLE_Y,
  titleAt,
  titleBlock,
} from '../../packages/templates/dungeons-mission-title/src/layout';
import { applyPreset, defaultParams, parseManifest, sanitizeParams } from '../../packages/template-sdk/src/index';

const manifest = (() => {
  const r = parseManifest(JSON.parse(readFileSync(join(import.meta.dirname, '../../packages/templates/dungeons-mission-title/manifest.json'), 'utf8')));
  if (!r.ok) throw new Error(`manifest invalid: ${JSON.stringify(r)}`);
  return r.manifest;
})();
const defs = manifest.params ?? [];

describe('T-TPL-D003 关卡开场标题', () => {
  it('T-TPL-D003-1 manifest 合法：标题类、第一个标签是 dungeons、默认参数清洗后不变、名字不带游戏名', () => {
    expect(manifest.id).toBe('allay.builtin.dungeons-mission-title');
    expect(manifest.category).toBe('title');
    expect(manifest.tags?.[0]).toBe('dungeons');
    for (const locale of ['zh-CN', 'en'] as const) {
      const d = defaultParams(defs, { locale });
      expect(sanitizeParams(defs, d)).toEqual(d);
    }
    expect(JSON.stringify(manifest.name)).not.toMatch(/地下城|Dungeons/);
  });

  it('T-TPL-D003-2 每个预设都能套上，至少两个、有强制 Unicode 字体', () => {
    const presets = manifest.presets ?? [];
    expect(presets.length).toBeGreaterThanOrEqual(2);
    for (const p of presets) {
      const applied = applyPreset(defs, p, { locale: 'zh-CN' });
      expect(sanitizeParams(defs, applied)).toEqual(applied);
    }
    expect(presets.some((p) => JSON.stringify(p.params).includes('embedded:uniform'))).toBe(true);
  });

  it('T-TPL-D003-3 动作：进入前透明、放大；进入后原大不透明；退出时上浮、最后透明', () => {
    const w = { inStart: 0, inEnd: 0.6, outStart: 3.2, outEnd: 3.8 };
    expect(titleAt(0, w, 1.12, 40).alpha).toBe(0);
    expect(titleAt(0, w, 1.12, 40).scale).toBeCloseTo(1.12);
    const mid = titleAt(2, w, 1.12, 40);
    expect(mid).toEqual({ alpha: 1, scale: 1, rise: 0 });
    const end = titleAt(3.8, w, 1.12, 40);
    expect(end.alpha).toBe(0);
    expect(end.rise).toBeCloseTo(40);
    // 副标题晚进来
    expect(titleAt(0.3, w, 1, 40, 0.15).alpha).toBeLessThan(titleAt(0.3, w, 1, 40).alpha);
    expect(ornamentAt(0.2, 0, 0.6)).toBe(0);
    expect(ornamentAt(0.6, 0, 0.6)).toBeCloseTo(1);
  });

  it('T-TPL-D003-4 版式：16:9、大小 1 时标题居中、顶在 95 行；三种画幅整块不出画', () => {
    const wide = titleBlock({ width: 1920, height: 1080 }, 'top', 1);
    expect(wide.x(CENTER_X)).toBeCloseTo(0);
    expect(540 - wide.y(TITLE_Y)).toBeCloseTo(95);
    for (const stage of [{ width: 1920, height: 1080 }, { width: 1080, height: 1920 }, { width: 1080, height: 1080 }])
      for (const pos of ['top', 'center'])
        for (const scale of [0.5, 1, 2]) {
          const b = titleBlock(stage, pos, scale);
          expect(b.x(0)).toBeGreaterThanOrEqual(-stage.width / 2 - 1e-6);
          expect(b.x(BLOCK_W)).toBeLessThanOrEqual(stage.width / 2 + 1e-6);
          expect(b.y(0)).toBeLessThanOrEqual(stage.height / 2 + 1e-6);
          expect(b.y(BLOCK_H)).toBeGreaterThanOrEqual(-stage.height / 2 - 1e-6);
        }
  });

  it('T-TPL-D003-5 菱形：中心满、角上空、对称', () => {
    expect(diamondCoverage(16, 16, 32)).toBe(1);
    expect(diamondCoverage(1, 1, 32)).toBe(0);
    expect(diamondCoverage(5.5, 12.5, 32)).toBeCloseTo(diamondCoverage(26.5, 19.5, 32));
  });
});
