// D008 神器冷却 allay.builtin.dungeons-artifact-cooldown 的验收测试（docs/template-catalog-dungeons.md 2.2、6.3）。
// 画面本身（首末帧透明、同一时刻两次渲染一致、三种画幅）由 test:engine 的 T-TPL-3、4、5 检查；这里测 manifest 和纯函数。
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  BLOCK_H,
  BLOCK_W,
  itemTextureId,
  pressFlash,
  READY_DURATION,
  readyFlash,
  SLOT,
  SLOT_X,
  slotsBlock,
  sweepAt,
} from '../../packages/templates/dungeons-artifact-cooldown/src/layout';
import { applyPreset, defaultParams, parseManifest, sanitizeParams } from '../../packages/template-sdk/src/index';
import { packResourceIds } from '../../scripts/dungeons-pack/index';

const manifest = (() => {
  const r = parseManifest(JSON.parse(readFileSync(join(import.meta.dirname, '../../packages/templates/dungeons-artifact-cooldown/manifest.json'), 'utf8')));
  if (!r.ok) throw new Error(`manifest invalid: ${JSON.stringify(r)}`);
  return r.manifest;
})();
const defs = manifest.params ?? [];

describe('T-TPL-D008 神器冷却', () => {
  it('T-TPL-D008-1 manifest 合法：叠加层、第一个标签是 dungeons、默认参数清洗后不变、名字不带游戏名', () => {
    expect(manifest.id).toBe('allay.builtin.dungeons-artifact-cooldown');
    expect(manifest.category).toBe('overlay');
    expect(manifest.tags?.[0]).toBe('dungeons');
    for (const locale of ['zh-CN', 'en'] as const) {
      const d = defaultParams(defs, { locale });
      expect(sanitizeParams(defs, d)).toEqual(d);
    }
    expect(JSON.stringify(manifest.name)).not.toMatch(/地下城|Dungeons/);
  });

  it('T-TPL-D008-2 每个预设都能套上，至少两个、有强制 Unicode 字体', () => {
    const presets = manifest.presets ?? [];
    expect(presets.length).toBeGreaterThanOrEqual(2);
    for (const p of presets) {
      const applied = applyPreset(defs, p, { locale: 'zh-CN' });
      expect(sanitizeParams(defs, applied)).toEqual(applied);
    }
    expect(presets.some((p) => JSON.stringify(p.params).includes('embedded:uniform'))).toBe(true);
  });

  it('T-TPL-D008-3 时间：按下白闪 0.12 秒；白线从顶匀速扫到底；好了以后按动图的 8 帧白闪落下', () => {
    expect(pressFlash(-0.01)).toBe(0);
    expect(pressFlash(0)).toBe(1);
    expect(pressFlash(0.2)).toBe(0);
    expect(sweepAt(-0.1, 2)).toBeNull();
    expect(sweepAt(0, 2)).toBe(0);
    expect(sweepAt(1, 2)).toBeCloseTo(0.5);
    expect(sweepAt(2, 2)).toBeNull();
    expect(readyFlash(0)).toBe(1);
    expect(readyFlash(0.08)).toBeCloseTo((0xf9 - 0x13) / (0xff - 0x13));
    expect(readyFlash(READY_DURATION)).toBe(0);
    let prev = 1;
    for (let t = 0; t < READY_DURATION; t += 0.01) {
      const v = readyFlash(t);
      expect(v).toBeLessThanOrEqual(prev + 1e-12);
      prev = v;
    }
  });

  it('T-TPL-D008-4 版式：16:9、大小 1 时三格左沿在 654、737、821 列，上沿 964 行；各画幅、大小下不出画', () => {
    const wide = slotsBlock({ width: 1920, height: 1080 }, 'game', 1);
    SLOT_X.forEach((x, i) => {
      const r = wide.rect(x, 0, SLOT, SLOT);
      expect(r.x - r.width / 2 + 960).toBeCloseTo([654, 737, 821][i]!);
      expect(540 - (r.y + r.height / 2)).toBeCloseTo(964);
    });
    for (const stage of [{ width: 1920, height: 1080 }, { width: 1080, height: 1920 }, { width: 1080, height: 1080 }])
      for (const pos of ['game', 'bottom', 'bottomLeft', 'bottomRight', 'topLeft', 'topRight'])
        for (const scale of [1, 1.5, 4]) {
          const r = slotsBlock(stage, pos, scale).rect(0, 0, BLOCK_W, BLOCK_H);
          expect(r.x - r.width / 2).toBeGreaterThanOrEqual(-stage.width / 2 - 1e-9);
          expect(r.x + r.width / 2).toBeLessThanOrEqual(stage.width / 2 + 1e-9);
          expect(r.y - r.height / 2).toBeGreaterThanOrEqual(-stage.height / 2 - 1e-9);
        }
  });

  it('T-TPL-D008-5 物品参数换成物品贴图 ID', () => {
    expect(itemTextureId('minecraft:firework_rocket')).toBe('minecraft:item/firework_rocket');
    expect(itemTextureId('')).toBeNull();
    expect(itemTextureId('no namespace')).toBeNull();
  });

  it('T-TPL-D008-6 用到的自建贴图和音效在内置层里', () => {
    const ids = packResourceIds();
    for (const id of ['hud/artifact_slot', 'hud/key_cap']) expect(new Set(ids.textures).has(`allay:dungeons/${id}`), id).toBe(true);
    expect(ids.sounds).toContain('allay:dungeons.artifact_ready');
  });
});
