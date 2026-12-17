// 097 蛋糕庆祝 allay.builtin.cake-celebrate 的验收测试（docs/template-catalog.md 第 2 节、docs/templates/cake-celebrate.md）。
// 画面本身（首末帧透明、确定性、三种画幅）由 test:engine 的 T-TPL-3、4、5 检查；这里测 manifest 和纯函数。
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  ABOVE, BELOW, bounceOut, cakeLayout, cakeSpan, candleDrop, candles, candleTexture, evenTimes, exitScale, faceUv, HALF_W, lightAt, worldPoint,
} from '../../packages/templates/cake-celebrate/src/layout';
import { applyPreset, defaultParams, localizePresetParams, parseManifest, sameValue, sanitizeParams } from '../../packages/template-sdk/src/index';

const manifest = (() => {
  const r = parseManifest(JSON.parse(readFileSync(join(import.meta.dirname, '../../packages/templates/cake-celebrate/manifest.json'), 'utf8')));
  if (!r.ok) throw new Error(`manifest invalid: ${JSON.stringify(r)}`);
  return r.manifest;
})();
const defs = manifest.params ?? [];

describe('T-TPL-C097 蛋糕庆祝', () => {
  it('T-TPL-C097-1 manifest 合法，默认参数清洗后不变，默认点 3 根蜡烛、开箱有声音', () => {
    expect(manifest.id).toBe('allay.builtin.cake-celebrate');
    expect(manifest.category).toBe('overlay');
    expect(manifest.tags?.[0]).toBe('channel');
    const d = defaultParams(defs, { locale: 'zh-CN' });
    expect(sanitizeParams(defs, d)).toEqual(d);
    expect(manifest.timeline?.segments.map((s) => s.param)).toEqual(['inDuration', 'hold', 'outDuration']);
    expect(d.mode).toBe('candles');
    expect(d.candles).toBe(3);
    expect(d.placeSound).toBe('minecraft:block.cake.add_candle');
    expect(d.eatSound).toBe('minecraft:entity.generic.eat');
  });

  it('T-TPL-C097-2 每个自带预设都能载入，时长在 0.1–30 秒之间', () => {
    const keys = (manifest.presets ?? []).map((p) => p.key);
    expect(keys).toEqual(expect.arrayContaining(['eaten', 'force-unicode']));
    for (const [preset, locale] of (manifest.presets ?? []).flatMap((p) => (['zh-CN', 'en'] as const).map((l) => [p, l] as const))) {
      const applied = applyPreset(defs, preset, { locale });
      for (const [k, v] of Object.entries(localizePresetParams(defs, preset.params, locale))) {
        expect(sameValue(applied[k], v), `${preset.key}.${k} (${locale})`).toBe(true);
        if (locale === 'en' && typeof v === 'string') expect(v, `${preset.key}.${k}`).not.toMatch(/[㐀-鿿]/);
      }
      const total = (applied.inDuration as number) + (applied.hold as number) + (applied.outDuration as number);
      expect(total).toBeGreaterThanOrEqual(0.1);
      expect(total).toBeLessThanOrEqual(30);
    }
  });

  it('T-TPL-C097-3 蛋糕：14 × 8 × 14，每口从西边吃掉 2 像素，第 7 口吃完；贴图坐标照方块模型', () => {
    expect(cakeSpan(0)).toEqual([1, 15]);
    expect(cakeSpan(1)).toEqual([3, 15]);
    expect(cakeSpan(6)).toEqual([13, 15]);
    expect(cakeSpan(7)).toBeNull();
    expect(faceUv('up', [3, 0, 1], [15, 8, 15])).toEqual([3, 1, 15, 15]);
    expect(faceUv('south', [1, 0, 1], [15, 8, 15])).toEqual([1, 8, 15, 16]);
    expect(faceUv('west', [3, 0, 1], [15, 8, 15])).toEqual([1, 8, 15, 16]);
    expect(faceUv('north', [3, 0, 1], [15, 8, 15])).toEqual([1, 8, 13, 16]);
  });

  it('T-TPL-C097-4 蜡烛：1–4 根的位置和高度照游戏的模型，都在蛋糕顶上；贴图 ID', () => {
    expect(candles(1)).toEqual([{ x: 0, z: 0, height: 6, top: 14 }]);
    expect(candles(4).map((c) => c.height)).toEqual([3, 5, 5, 6]);
    for (let n = 1; n <= 4; n++) {
      const list = candles(n);
      expect(list).toHaveLength(n);
      for (const c of list) {
        expect(Math.abs(c.x) + 1).toBeLessThanOrEqual(7);
        expect(Math.abs(c.z) + 1).toBeLessThanOrEqual(7);
      }
    }
    expect(candles(9)).toHaveLength(4);
    expect(candleTexture('plain', false)).toBe('minecraft:block/candle');
    expect(candleTexture('light_blue', true)).toBe('minecraft:block/light_blue_candle_lit');
  });

  it('T-TPL-C097-5 版式：三种画幅都放得下；俯视、侧转后的点', () => {
    for (const [w, h] of [[1920, 1080], [1080, 1920], [1080, 1080]] as const) {
      const l = cakeLayout(w, h, 0.6, true);
      expect(l.baseY + ABOVE * l.px).toBeLessThanOrEqual(h / 2);
      expect(l.textY - (9 * l.textSize) / 2).toBeGreaterThanOrEqual(-h / 2);
      expect(l.baseY - BELOW * l.px).toBeGreaterThan(l.textY);
      expect(HALF_W * l.px).toBeLessThanOrEqual(w / 2);
    }
    const p = worldPoint([0, 8, 0], 10, 0, 0, 1, [0, 5, 0]);
    expect(p[0]).toBeCloseTo(0);
    expect(p[1]).toBeCloseTo(85);
    expect(p[2]).toBeCloseTo(0);
    // 俯视：靠近相机（+z）的点往下
    expect(worldPoint([0, 0, 5], 1, 0, 0.5, 1, [0, 0, 0])[1]).toBeLessThan(0);
  });

  it('T-TPL-C097-6 时间：落地弹两下、蜡烛依次插上和点亮、7 口均匀、退出缩没', () => {
    expect(bounceOut(0)).toBe(0);
    expect(bounceOut(1)).toBe(1);
    expect(bounceOut(1 / 2.75)).toBeCloseTo(1);
    expect(candleDrop(0.35, 0, 3)).toBe(0);
    expect(candleDrop(0.65, 2, 3)).toBe(1);
    expect(candleDrop(0.45, 0, 3)).toBe(1);
    expect(lightAt(0, 2)).toBeLessThan(lightAt(1, 2));
    expect(lightAt(1, 2)).toBeLessThan(1);
    const e = evenTimes(7, 1, 4.5);
    expect(e).toHaveLength(7);
    expect(e[0]).toBeCloseTo(1.25);
    expect(e[6]).toBeCloseTo(4.25);
    expect(exitScale(0)).toBe(1);
    expect(exitScale(1)).toBe(0);
  });
});
