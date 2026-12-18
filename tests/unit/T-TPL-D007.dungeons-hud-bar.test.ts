// D007 状态栏 allay.builtin.dungeons-hud-bar 的验收测试（docs/template-catalog-dungeons.md 2.2、6.3）。
// 画面本身（首末帧透明、同一时刻两次渲染一致、三种画幅）由 test:engine 的 T-TPL-3、4、5 检查；这里测 manifest 和纯函数。
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  ARTIFACT_X,
  barBlock,
  BLOCK_H,
  BLOCK_W,
  HEART_W,
  HEART_X,
  healthAt,
  hurtFlash,
  LEVEL_EASE,
  LIQUID_BOTTOM,
  LIQUID_TOP,
  NUMBER_ROOM,
  liquidY,
  lowHealthPulse,
  ORIGIN_X,
  ORIGIN_Y,
  PANEL,
  POTION_X,
  SLOT_Y,
  SOUL_BAR,
  surfaceBand,
} from '../../packages/templates/dungeons-hud-bar/src/layout';
import { applyPreset, defaultParams, parseManifest, sanitizeParams } from '../../packages/template-sdk/src/index';
import { packResourceIds } from '../../scripts/dungeons-pack/index';

const manifest = (() => {
  const r = parseManifest(JSON.parse(readFileSync(join(import.meta.dirname, '../../packages/templates/dungeons-hud-bar/manifest.json'), 'utf8')));
  if (!r.ok) throw new Error(`manifest invalid: ${JSON.stringify(r)}`);
  return r.manifest;
})();
const defs = manifest.params ?? [];

describe('T-TPL-D007 状态栏', () => {
  it('T-TPL-D007-1 manifest 合法：叠加层、第一个标签是 dungeons、默认参数清洗后不变、名字不带游戏名', () => {
    expect(manifest.id).toBe('allay.builtin.dungeons-hud-bar');
    expect(manifest.category).toBe('overlay');
    expect(manifest.tags?.[0]).toBe('dungeons');
    for (const locale of ['zh-CN', 'en'] as const) {
      const d = defaultParams(defs, { locale });
      expect(sanitizeParams(defs, d)).toEqual(d);
    }
    expect(JSON.stringify(manifest.name)).not.toMatch(/地下城|Dungeons/);
  });

  it('T-TPL-D007-2 每个预设都能套上，至少两个、有强制 Unicode 字体', () => {
    const presets = manifest.presets ?? [];
    expect(presets.length).toBeGreaterThanOrEqual(2);
    for (const p of presets) {
      const applied = applyPreset(defs, p, { locale: 'zh-CN' });
      expect(sanitizeParams(defs, applied)).toEqual(applied);
    }
    expect(presets.some((p) => JSON.stringify(p.params).includes('embedded:uniform'))).toBe(true);
  });

  it('T-TPL-D007-3 血量：变化前是起始值，LEVEL_EASE 秒平滑到新值；液面满在上沿、空在下尖', () => {
    expect(healthAt(0.5, 1, 0.35, 1)).toBe(1);
    expect(healthAt(1 + LEVEL_EASE / 2, 1, 0.35, 1)).toBeCloseTo(0.675);
    expect(healthAt(2, 1, 0.35, 1)).toBeCloseTo(0.35);
    expect(liquidY(1)).toBeCloseTo(LIQUID_TOP);
    expect(liquidY(0)).toBeCloseTo(LIQUID_BOTTOM);
    expect(liquidY(0.5)).toBeGreaterThan(liquidY(0.6));
  });

  it('T-TPL-D007-4 红：掉血闪一下就落；30% 以上不脉动，以下按 0.9 秒一下、越低越浓', () => {
    expect(hurtFlash(-0.1)).toBe(0);
    expect(hurtFlash(0.05)).toBeCloseTo(1);
    expect(hurtFlash(1)).toBe(0);
    expect(lowHealthPulse(1, 0.5)).toBe(0);
    expect(lowHealthPulse(0, 0.1)).toBeGreaterThan(lowHealthPulse(0.5, 0.1));
    expect(lowHealthPulse(0.9, 0.1)).toBeCloseTo(lowHealthPulse(0, 0.1));
    expect(lowHealthPulse(0, 0.05)).toBeGreaterThan(lowHealthPulse(0, 0.25));
    // 亮带按粉色的比例换算，参考的红主色下第 3 行最亮
    const band = surfaceBand('#bd3849');
    expect(band).toHaveLength(5);
    expect(band[2]! > band[0]!).toBe(true);
  });

  it('T-TPL-D007-5 版式：16:9、大小 1 时底板在 505 列、1006 行到屏幕底；格子、心形、灵魂条的位置；窄画幅缩小不出画', () => {
    const wide = barBlock({ width: 1920, height: 1080 }, 1);
    expect(wide.k).toBe(1);
    const screenX = (bx: number) => wide.x(bx) + 960;
    const screenY = (by: number) => 540 - wide.y(by);
    expect(screenX(PANEL.x)).toBeCloseTo(ORIGIN_X);
    expect(screenY(PANEL.y)).toBeCloseTo(1006);
    expect(screenY(PANEL.y + PANEL.h)).toBeCloseTo(1080);
    expect(ARTIFACT_X.map((x) => screenX(x))).toEqual([654, 737, 821]);
    expect(screenX(POTION_X)).toBeCloseTo(1021);
    expect(screenY(SLOT_Y)).toBeCloseTo(964);
    expect(screenX(HEART_X + 2 * 1.08)).toBeCloseTo(893, 0);
    expect(screenX(HEART_X + HEART_W - 2 * 1.08)).toBeCloseTo(1027, 0);
    expect(screenX(SOUL_BAR.x)).toBeCloseTo(675);
    expect(screenY(0)).toBeCloseTo(ORIGIN_Y);
    for (const stage of [{ width: 1080, height: 1920 }, { width: 1080, height: 1080 }])
      for (const scale of [1, 2]) {
        const b = barBlock(stage, scale);
        const r = b.rect(0, 0, BLOCK_W, BLOCK_H);
        expect(r.x - r.width / 2).toBeGreaterThanOrEqual(-stage.width / 2 - 1e-9);
        // 右边伸出去的绿宝石数字也不出画
        expect(b.x(BLOCK_W + NUMBER_ROOM)).toBeLessThanOrEqual(stage.width / 2 + 1e-9);
      }
  });

  it('T-TPL-D007-6 用到的自建贴图在内置层里', () => {
    const ids = new Set(packResourceIds().textures);
    for (const id of ['hud/bar_panel', 'hud/artifact_slot', 'hud/health_frame', 'hud/health_mask', 'hud/low_health_vignette', 'hud/soul_gauge_frame', 'hud/soul_gauge_fill', 'icons/soul_lit', 'icons/enchant_point'])
      expect(ids.has(`allay:dungeons/${id}`), id).toBe(true);
  });
});
