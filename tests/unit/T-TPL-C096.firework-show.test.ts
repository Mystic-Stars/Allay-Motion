// 096 烟花 allay.builtin.firework-show 的验收测试（docs/template-catalog.md 第 2 节、docs/templates/firework-show.md）。
// 画面本身由 test:engine 的 T-TPL-3、4、5 检查；这里测 manifest 和纯函数（形状、闭式位移、闪烁、预算、闪光）。
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { applyPreset, defaultParams, localizePresetParams, parseManifest, sameValue, sanitizeParams, type ParamDef } from '../../packages/template-sdk/src/index';
import {
  budgetScale,
  CREEPER,
  fadeMix,
  flashAt,
  launchTimes,
  outlinePoints,
  rocketRise,
  SHAPE_COUNT,
  shapeDirections,
  SHAPES,
  sparkOffset,
  SPARK_DRAG,
  STAR,
  TRAIL_TAUS,
  twinkleHidden,
} from '../../packages/templates/firework-show/src/layout';

const manifest = (() => {
  const r = parseManifest(JSON.parse(readFileSync(join(import.meta.dirname, '../../packages/templates/firework-show/manifest.json'), 'utf8')));
  if (!r.ok) throw new Error(`manifest invalid: ${JSON.stringify(r)}`);
  return r.manifest;
})();
const defs = manifest.params ?? [];
const range = (key: string): [number, number] => {
  const p: ParamDef = defs.find((d) => d.key === key)!;
  if (p.type !== 'duration' && p.type !== 'integer' && p.type !== 'number') throw new Error(key);
  return [p.min, p.max];
};

/** 一串固定的伪随机数（测试里代替 ctx.random） */
const lcg = (seed: number) => {
  let s = seed >>> 0;
  return () => {
    s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
    return s / 4294967296;
  };
};

describe('T-TPL-C096 烟花', () => {
  it('T-TPL-C096-1 manifest 合法，默认参数清洗后不变；叠加层、分组 particles、三段时间线；默认音效烟花', () => {
    expect(manifest.id).toBe('allay.builtin.firework-show');
    expect(manifest.category).toBe('overlay');
    expect(manifest.tags?.[0]).toBe('particles');
    const d = defaultParams(defs, { locale: 'zh-CN' });
    expect(sanitizeParams(defs, d)).toEqual(d);
    expect(manifest.timeline?.segments.map((s) => s.param)).toEqual(['inDuration', 'hold', 'outDuration']);
    const [i, h, o] = [range('inDuration'), range('hold'), range('outDuration')];
    expect(i[0] + h[0] + o[0]).toBeGreaterThanOrEqual(0.1);
    expect(i[1] + h[1] + o[1]).toBeLessThanOrEqual(30);
    for (const k of ['launchSound', 'blastSound', 'largeBlastSound', 'twinkleSound']) expect(String(d[k])).toMatch(/^minecraft:entity\.firework_rocket\./);
  });

  it('T-TPL-C096-2 每个自带预设都能载入', () => {
    expect(manifest.presets?.length).toBeGreaterThanOrEqual(2);
    for (const preset of manifest.presets ?? []) {
      for (const locale of ['zh-CN', 'en']) {
        const applied = applyPreset(defs, preset, { locale });
        for (const [k, v] of Object.entries(localizePresetParams(defs, preset.params, locale))) expect(sameValue(applied[k], v), `${preset.key}.${k} ${locale}`).toBe(true);
      }
    }
  });

  it('T-TPL-C096-3 粒子预算：最多的参数组合按比例缩到 4600 以内（加上火箭、闪光各 10 个也不到 5000）', () => {
    const maxShells = range('shells')[1];
    const maxDensity = range('density')[1];
    const planned = maxShells * (Math.round(SHAPE_COUNT.largeBall * maxDensity) * (1 + TRAIL_TAUS.length) + 12);
    const scale = budgetScale(planned, 4600);
    expect(planned * scale).toBeLessThanOrEqual(4600 + 1e-6);
    expect(planned * scale + 2 * maxShells).toBeLessThan(5000);
    expect(budgetScale(100, 4600)).toBe(1);
  });

  it('T-TPL-C096-4 形状：球的方向在单位圆内；星形、苦力怕左右对称、点数对；迸裂往上', () => {
    const rand = lcg(7);
    for (const shape of SHAPES) {
      const dirs = shapeDirections(shape, SHAPE_COUNT[shape], rand);
      expect(dirs).toHaveLength(SHAPE_COUNT[shape]);
      for (const [x, y] of dirs) expect(Math.hypot(x, y)).toBeLessThanOrEqual(1.1);
    }
    const star = outlinePoints(STAR, 10);
    expect(star).toHaveLength(20);
    for (let k = 0; k < star.length; k += 2) expect(star[k + 1]).toEqual([-star[k]![0], star[k]![1]]);
    expect(outlinePoints(CREEPER, 4)).toHaveLength(8);
    for (const [, y] of shapeDirections('burst', 50, rand)) expect(y).toBeGreaterThan(0);
  });

  it('T-TPL-C096-5 闭式：火星停在 v/k；火箭从 0 升到 1、越来越快；闪烁过了三分之一寿命才开始；渐变过半才开始', () => {
    expect(sparkOffset(100, 1, 0, SPARK_DRAG, 0)[0]).toBeCloseTo(1 / SPARK_DRAG, 6);
    expect(rocketRise(0)).toBe(0);
    expect(rocketRise(1)).toBe(1);
    expect(rocketRise(0.75) - rocketRise(0.5)).toBeGreaterThan(rocketRise(0.25) - rocketRise(0));
    expect(twinkleHidden(0.1, 2.4)).toBe(false);
    const states = Array.from({ length: 40 }, (_, k) => twinkleHidden(0.9 + k * 0.05, 2.4));
    expect(states).toContain(true);
    expect(states).toContain(false);
    expect(fadeMix(0.4)).toBe(0);
    expect(fadeMix(0.8)).toBe(1);
    expect(launchTimes(0.1, 2, 4)).toEqual([0.1, 0.6, 1.1, 1.6]);
  });

  it('T-TPL-C096-6 闪光：4 刻里先变大再变小，不透明度从 0.6 降', () => {
    expect(flashAt(0)).toEqual({ size: 0, alpha: 0.6 });
    expect(flashAt(2).size).toBeCloseTo(7.1, 9);
    expect(flashAt(4).size).toBeCloseTo(0, 9);
    expect(flashAt(4).alpha).toBeCloseTo(0.1, 9);
  });
});
