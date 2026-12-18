// 023 展开地图 allay.builtin.map-unfold 的验收测试（docs/template-catalog.md 第 2 节、docs/templates/map-unfold.md）。
// 画面本身（首末帧透明、剪辑点不透明、确定性、三种画幅）由 test:engine 的 T-TPL-3、4、5 检查；这里测 manifest 和纯函数。
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { applyPreset, defaultParams, localizePresetParams, parseManifest, sameValue, sanitizeParams } from '../../packages/template-sdk/src/index';
import { MAP_FULL, MAP_INNER } from '../../packages/templates/_lib/src/item-map';
import { coverSize, HELD_SCALE, lowerPose, raisePose, startY } from '../../packages/templates/map-unfold/src/layout';

const manifest = (() => {
  const r = parseManifest(JSON.parse(readFileSync(join(import.meta.dirname, '../../packages/templates/map-unfold/manifest.json'), 'utf8')));
  if (!r.ok) throw new Error(`manifest invalid: ${JSON.stringify(r)}`);
  return r.manifest;
})();
const defs = manifest.params ?? [];
const STAGES: [number, number][] = [
  [1920, 1080],
  [1080, 1920],
  [1080, 1080],
];

describe('T-TPL-C023 展开地图', () => {
  it('T-TPL-C023-1 manifest 合法，默认参数清洗后不变；转场、分组 items、三段时间线；默认音效是制图台', () => {
    expect(manifest.id).toBe('allay.builtin.map-unfold');
    expect(manifest.category).toBe('transition');
    expect(manifest.tags?.[0]).toBe('items');
    const d = defaultParams(defs, { locale: 'zh-CN' });
    expect(sanitizeParams(defs, d)).toEqual(d);
    expect(manifest.timeline?.segments.map((s) => s.param)).toEqual(['inDuration', 'hold', 'outDuration']);
    expect(d.sound).toBe('minecraft:ui.cartography_table.take_result');
    expect((d.titleFont as { shadow: boolean }).shadow).toBe(false);
  });

  it('T-TPL-C023-2 每个自带预设都能载入，英文值里没有中文，时长在 0.1–30 秒之间', () => {
    expect((manifest.presets ?? []).map((p) => p.key)).toContain('force-unicode');
    for (const preset of manifest.presets ?? []) {
      for (const locale of ['zh-CN', 'en']) {
        const applied = applyPreset(defs, preset, { locale });
        for (const [k, v] of Object.entries(localizePresetParams(defs, preset.params, locale))) {
          expect(sameValue(applied[k], v), `${preset.key}.${k} ${locale}`).toBe(true);
          if (locale === 'en' && typeof v === 'string') expect(v).not.toMatch(/[㐀-鿿]/);
        }
        const total = (applied.inDuration as number) + (applied.hold as number) + (applied.outDuration as number);
        expect(total).toBeGreaterThanOrEqual(0.1);
        expect(total).toBeLessThanOrEqual(30);
      }
    }
  });

  it('T-TPL-C023-3 铺满时内容区盖住画面的长边；剪辑点正对镜头、在正中、缩放 1', () => {
    for (const [w, h] of STAGES) {
      const size = coverSize(w, h);
      expect((size * MAP_INNER) / MAP_FULL).toBeGreaterThanOrEqual(Math.max(w, h));
      expect(raisePose(1, h, size)).toEqual({ y: 0, pitch: 0, roll: 0, scale: 1 });
      expect(lowerPose(0, h, size)).toEqual({ y: 0, pitch: 0, roll: 0, scale: 1 });
    }
  });

  it('T-TPL-C023-4 起点和终点：缩小的纸整块在画面下边之外', () => {
    for (const [w, h] of STAGES) {
      const size = coverSize(w, h);
      for (const pose of [raisePose(0, h, size), lowerPose(1, h, size)]) {
        expect(pose.scale).toBe(HELD_SCALE);
        expect(pose.y).toBe(startY(h, size));
        // 纸的上边（不算俯仰，俯仰只会让上边更低更远）在画面下边以下
        expect(pose.y + (pose.scale * size) / 2).toBeLessThan(-h / 2);
      }
    }
  });
});
