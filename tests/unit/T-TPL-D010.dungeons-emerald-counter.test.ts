// D010 绿宝石计数 allay.builtin.dungeons-emerald-counter 的验收测试（docs/template-catalog-dungeons.md 2.2、6.3）。
// 画面本身（首末帧透明、同一时刻两次渲染一致、三种画幅）由 test:engine 的 T-TPL-3、4、5 检查；这里测 manifest 和纯函数。
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  BLOCK_W,
  bounceAt,
  counterBlock,
  countAt,
  FLY,
  formatCount,
  gemAt,
  ICON_CX,
  ICON_CY,
  POP,
  spawnTimes,
  TILE_H,
  TILE_W,
} from '../../packages/templates/dungeons-emerald-counter/src/layout';
import { sampleCues } from '../../packages/templates/_lib/src/cues';
import { applyPreset, defaultParams, parseManifest, sanitizeParams } from '../../packages/template-sdk/src/index';
import { packResourceIds } from '../../scripts/dungeons-pack/index';

const manifest = (() => {
  const r = parseManifest(JSON.parse(readFileSync(join(import.meta.dirname, '../../packages/templates/dungeons-emerald-counter/manifest.json'), 'utf8')));
  if (!r.ok) throw new Error(`manifest invalid: ${JSON.stringify(r)}`);
  return r.manifest;
})();
const defs = manifest.params ?? [];

describe('T-TPL-D010 绿宝石计数', () => {
  it('T-TPL-D010-1 manifest 合法：叠加层、第一个标签是 dungeons、默认参数清洗后不变、名字不带游戏名', () => {
    expect(manifest.id).toBe('allay.builtin.dungeons-emerald-counter');
    expect(manifest.category).toBe('overlay');
    expect(manifest.tags?.[0]).toBe('dungeons');
    for (const locale of ['zh-CN', 'en'] as const) {
      const d = defaultParams(defs, { locale });
      expect(sanitizeParams(defs, d)).toEqual(d);
    }
    expect(JSON.stringify(manifest.name)).not.toMatch(/地下城|Dungeons/);
  });

  it('T-TPL-D010-2 每个预设都能套上，至少两个、有强制 Unicode 字体', () => {
    const presets = manifest.presets ?? [];
    expect(presets.length).toBeGreaterThanOrEqual(2);
    for (const p of presets) {
      const applied = applyPreset(defs, p, { locale: 'zh-CN' });
      expect(sanitizeParams(defs, applied)).toEqual(applied);
    }
    expect(presets.some((p) => JSON.stringify(p.params).includes('embedded:uniform'))).toBe(true);
  });

  it('T-TPL-D010-3 数字：千位逗号；按到达的颗数均分，最后一颗正好是 to', () => {
    expect(formatCount(1637)).toBe('1,637');
    expect(formatCount(1234567)).toBe('1,234,567');
    expect(formatCount(999)).toBe('999');
    expect(countAt(0, 7, 1630, 1637)).toBe(1630);
    expect(countAt(3, 7, 1630, 1637)).toBe(1633);
    expect(countAt(7, 7, 1630, 1637)).toBe(1637);
    expect(countAt(20, 20, 245, 545)).toBe(545);
    // 每到一颗都不变小
    for (let i = 1; i <= 20; i++) expect(countAt(i, 20, 245, 545)).toBeGreaterThanOrEqual(countAt(i - 1, 20, 245, 545));
  });

  it('T-TPL-D010-4 时间：冒出时刻按间隔排，排不下时压短，最后一颗在停留结束前到达；cue 不超过 12 个', () => {
    expect(spawnTimes(3, 1, 0.2, 10)).toEqual([1, 1.2, 1.4]);
    const s = spawnTimes(40, 0.4, 0.5, 3.1);
    expect(s[s.length - 1]! + POP + FLY).toBeLessThanOrEqual(3.1 + 1e-9);
    expect(sampleCues(s.map((x) => x + POP + FLY)).length).toBe(12);
  });

  it('T-TPL-D010-5 轨迹：冒出前和到达后不画；到达那一刻正好在图标中心；弹跳回到 1', () => {
    const path = { ox: -500, oy: -400, dx: 100, dy: 40, hop: 100 };
    expect(gemAt(path, -0.01)).toBeNull();
    expect(gemAt(path, POP + FLY)).toBeNull();
    const start = gemAt(path, 0)!;
    expect(start.x).toBeCloseTo(-500);
    const end = gemAt(path, POP + FLY - 1e-6)!;
    expect(end.x).toBeCloseTo(ICON_CX, 2);
    expect(end.y).toBeCloseTo(ICON_CY, 2);
    expect(bounceAt(0)).toBe(1);
    expect(bounceAt(0.1)).toBeGreaterThan(1);
    expect(bounceAt(0.3)).toBe(1);
  });

  it('T-TPL-D010-6 版式：16:9、大小 1 时方块左沿在 1374 列、下沿在 1046 行；窄画幅不出画', () => {
    const wide = counterBlock({ width: 1920, height: 1080 }, 'game', 1);
    const tile = wide.rect(0, 0, TILE_W, TILE_H);
    expect(tile.x - tile.width / 2 + 960).toBeCloseTo(1374);
    expect(540 - (tile.y - tile.height / 2)).toBeCloseTo(1046);
    for (const stage of [{ width: 1080, height: 1920 }, { width: 1080, height: 1080 }])
      for (const pos of ['game', 'topLeft', 'topRight', 'bottomLeft', 'bottomRight'])
        for (const scale of [1, 1.5, 3]) {
          const b = counterBlock(stage, pos, scale);
          const r = b.rect(0, 0, BLOCK_W, TILE_H);
          expect(r.x - r.width / 2).toBeGreaterThanOrEqual(-stage.width / 2 - 1e-9);
          expect(r.x + r.width / 2).toBeLessThanOrEqual(stage.width / 2 + 1e-9);
          expect(r.y - r.height / 2).toBeGreaterThanOrEqual(-stage.height / 2 - 1e-9);
        }
  });

  it('T-TPL-D010-7 用到的自建贴图在内置层里', () => {
    expect(new Set(packResourceIds().textures).has('allay:dungeons/hud/counter_back')).toBe(true);
  });
});
