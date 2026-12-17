// 020 剑斩 allay.builtin.sword-slash 的验收测试（docs/template-catalog.md 第 2 节、docs/templates/sword-slash.md）。
// 画面本身（首末帧透明、剪辑点不透明、确定性、三种画幅）由 test:engine 的 T-TPL-3、4、5 检查；这里测 manifest 和纯函数。
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { applyPreset, defaultParams, localizePresetParams, parseManifest, sameValue, sanitizeParams } from '../../packages/template-sdk/src/index';
import {
  closing,
  halfDiagonal,
  passProgress,
  plateGap,
  plateLength,
  shear,
  slideTravel,
  SWEEP_FRAMES,
  SWEEP_LIFE,
  sweepFrame,
  sweepXs,
  SWING,
  swordSize,
  swordX,
} from '../../packages/templates/sword-slash/src/layout';

const manifest = (() => {
  const r = parseManifest(JSON.parse(readFileSync(join(import.meta.dirname, '../../packages/templates/sword-slash/manifest.json'), 'utf8')));
  if (!r.ok) throw new Error(`manifest invalid: ${JSON.stringify(r)}`);
  return r.manifest;
})();
const defs = manifest.params ?? [];
const STAGES: [number, number][] = [
  [1920, 1080],
  [1080, 1920],
  [1080, 1080],
];

describe('T-TPL-C020 剑斩', () => {
  it('T-TPL-C020-1 manifest 合法，默认参数清洗后不变；转场、分组 items、三段时间线；默认是钻石剑和横扫音效', () => {
    expect(manifest.id).toBe('allay.builtin.sword-slash');
    expect(manifest.category).toBe('transition');
    expect(manifest.tags?.[0]).toBe('items');
    const d = defaultParams(defs, { locale: 'zh-CN' });
    expect(sanitizeParams(defs, d)).toEqual(d);
    expect(manifest.timeline?.segments.map((s) => s.param)).toEqual(['inDuration', 'hold', 'outDuration']);
    expect(d.item).toBe('minecraft:diamond_sword');
    expect(d.sweepSound).toBe('minecraft:entity.player.attack.sweep');
  });

  it('T-TPL-C020-2 每个自带预设都能载入，时长在 0.1–30 秒之间', () => {
    expect(manifest.presets?.length).toBeGreaterThanOrEqual(2);
    for (const preset of manifest.presets ?? []) {
      for (const locale of ['zh-CN', 'en']) {
        const applied = applyPreset(defs, preset, { locale });
        for (const [k, v] of Object.entries(localizePresetParams(defs, preset.params, locale))) expect(sameValue(applied[k], v), `${preset.key}.${k} ${locale}`).toBe(true);
        const total = (applied.inDuration as number) + (applied.hold as number) + (applied.outDuration as number);
        expect(total).toBeGreaterThanOrEqual(0.1);
        expect(total).toBeLessThanOrEqual(30);
      }
    }
  });

  it('T-TPL-C020-3 剑从一边画外挥到另一边画外；挥过中心的时刻和 passProgress 一致', () => {
    for (const [w, h] of STAGES) {
      const d = halfDiagonal(w, h);
      const s = swordSize(w, h);
      expect(swordX(0, d, s)).toBeNull();
      expect(swordX(SWING.end, d, s)).toBeNull();
      expect(swordX(1e-6, d, s)!).toBeLessThan(-d);
      expect(swordX(SWING.end - 1e-6, d, s)!).toBeGreaterThan(d);
      for (const x of [-d / 2, 0, d / 3]) expect(swordX(passProgress(x, d, s), d, s)!).toBeCloseTo(x, 6);
    }
  });

  it('T-TPL-C020-4 色板：进入前整块在画外，合上时贴在斩线上；退出滑完后整块在画外', () => {
    const ease = (x: number) => x;
    expect(closing(0, ease)).toBe(0);
    expect(closing(1, ease)).toBe(1);
    for (const [w, h] of STAGES) {
      const d = halfDiagonal(w, h);
      const m = 0.02 * Math.min(w, h);
      // 进入前：板离斩线 D + margin，画面里的点到斩线的距离都不超过 D
      expect(plateGap(0, d, m)).toBeGreaterThan(d);
      expect(plateGap(1, d, m)).toBe(0);
      // 退出后：板的近端（中心 − 半长）越过 D
      const half = plateLength(d, m) / 2;
      const travel = slideTravel(half, d, m);
      expect(shear(0, 50, travel)).toBe(0);
      expect(shear(1, 50, travel) - half).toBeGreaterThan(d);
    }
  });

  it('T-TPL-C020-5 横扫粒子：8 帧按年龄播，寿命外不显示；沿斩线均匀摆在画面里', () => {
    expect(sweepFrame(-0.01)).toBe(-1);
    expect(sweepFrame(0)).toBe(0);
    expect(sweepFrame(SWEEP_LIFE - 1e-6)).toBe(SWEEP_FRAMES - 1);
    expect(sweepFrame(SWEEP_LIFE)).toBe(-1);
    const xs = sweepXs(5, 1000);
    expect(xs).toHaveLength(5);
    expect(xs[2]).toBeCloseTo(0, 9);
    for (const x of xs) expect(Math.abs(x)).toBeLessThan(1000);
  });
});
