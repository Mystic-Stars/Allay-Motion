// 029 图腾激活 allay.builtin.totem-pop 的验收测试（docs/template-catalog.md 第 2 节、docs/templates/totem-pop.md）。
// 画面本身由 test:engine 的 T-TPL-3、4、5 检查；这里测 manifest 和纯函数（激活动画的曲线、时间窗、粒子的运动）。
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { applyPreset, defaultParams, localizePresetParams, parseManifest, sameValue, sanitizeParams, type ParamDef } from '../../packages/template-sdk/src/index';
import {
  ACTIVATION_TICKS,
  activationCurve,
  activationPose,
  clampCenter,
  DRAG,
  EMIT_TICKS,
  glitterFrame,
  GRAVITY,
  guiUnit,
  particleAlpha,
  particleOffset,
  PER_TICK,
  shrinkTime,
  totemWindows,
} from '../../packages/templates/totem-pop/src/layout';

const manifest = (() => {
  const r = parseManifest(JSON.parse(readFileSync(join(import.meta.dirname, '../../packages/templates/totem-pop/manifest.json'), 'utf8')));
  if (!r.ok) throw new Error(`manifest invalid: ${JSON.stringify(r)}`);
  return r.manifest;
})();
const defs = manifest.params ?? [];
const def = (key: string): ParamDef => defs.find((p) => p.key === key)!;
const range = (key: string): [number, number] => {
  const p = def(key);
  if (p.type !== 'duration') throw new Error(key);
  return [p.min, p.max];
};

describe('T-TPL-C029 图腾激活', () => {
  it('T-TPL-C029-1 manifest 合法，默认参数清洗后不变；叠加层、分组 items、三段时间线；默认物品是不死图腾、音效 item.totem.use', () => {
    expect(manifest.id).toBe('allay.builtin.totem-pop');
    expect(manifest.category).toBe('overlay');
    expect(manifest.tags?.[0]).toBe('items');
    const d = defaultParams(defs, { locale: 'zh-CN' });
    expect(sanitizeParams(defs, d)).toEqual(d);
    expect(manifest.timeline?.segments.map((s) => s.param)).toEqual(['inDuration', 'activation', 'outDuration']);
    const [i, a, o] = [range('inDuration'), range('activation'), range('outDuration')];
    expect(i[0] + a[0] + o[0]).toBeGreaterThanOrEqual(0.1);
    expect(i[1] + a[1] + o[1]).toBeLessThanOrEqual(30);
    expect(d.item).toBe('minecraft:totem_of_undying');
    expect(d.sound).toBe('minecraft:item.totem.use');
    expect(d.activation).toBe(ACTIVATION_TICKS / 20);
    expect(d.particles).toBe(EMIT_TICKS * PER_TICK);
  });

  it('T-TPL-C029-2 每个自带预设都能载入；有原版时长（40 刻）和换物品的预设', () => {
    const presets = manifest.presets ?? [];
    expect(presets.length).toBeGreaterThanOrEqual(2);
    expect(presets.some((p) => p.params.activation === 2 && p.params.item === 'minecraft:totem_of_undying')).toBe(true);
    expect(presets.some((p) => p.params.item === 'minecraft:enchanted_golden_apple')).toBe(true);
    for (const preset of presets) {
      for (const locale of ['zh-CN', 'en']) {
        const applied = applyPreset(defs, preset, { locale });
        for (const [k, v] of Object.entries(localizePresetParams(defs, preset.params, locale))) expect(sameValue(applied[k], v), `${preset.key}.${k} ${locale}`).toBe(true);
      }
    }
  });

  it('T-TPL-C029-3 激活曲线：g(0) = 0、g(1) = 1，中间一段停在 0.5 附近；物品 50 → 225 → 50 界面像素，转 900° 再转回', () => {
    expect(activationCurve(0)).toBe(0);
    expect(activationCurve(1)).toBeCloseTo(1, 9);
    for (const f of [0.3, 0.4, 0.5, 0.6, 0.7]) expect(Math.abs(activationCurve(f) - 0.5)).toBeLessThan(0.04);
    const p0 = activationPose(0);
    const mid = activationPose(0.5);
    const p1 = activationPose(1);
    expect(p0.size).toBeCloseTo(50, 6);
    expect(p1.size).toBeCloseTo(50, 3);
    expect(mid.size).toBeGreaterThan(224);
    expect(mid.yaw).toBeGreaterThan(899);
    expect(p0.yaw).toBeCloseTo(0, 6);
    // 偏移在 g = 0.25、0.75 时最大，中间和两端回到中心
    expect(mid.swing).toBeLessThan(0.03);
    expect(p0.swing).toBeCloseTo(0, 6);
    expect(Math.max(...[0.02, 0.04, 0.06, 0.08, 0.1].map((f) => activationPose(f).swing))).toBeGreaterThan(0.9);
    expect(p0.tilt).toBeCloseTo(6, 6);
  });

  it('T-TPL-C029-4 时间窗：首末各让出一帧，激活动画恰好在进入和退出之间；物品缩没不超过 0.15 秒', () => {
    const w = totemWindows(60, 0.08, 2, 0.8);
    expect(w.duration).toBeCloseTo(2.88, 9);
    expect(w.in.start).toBeCloseTo(1 / 60, 9);
    expect(w.out.end).toBeCloseTo(2.88 - 1 / 60, 9);
    expect(w.activation.start).toBeCloseTo(0.08, 9);
    expect(w.activation.end).toBeCloseTo(2.08, 9);
    expect(shrinkTime(0.8)).toBe(0.15);
    expect(shrinkTime(0.05)).toBeCloseTo(0.03, 9);
  });

  it('T-TPL-C029-5 粒子：总位移和游戏的逐刻摩擦一致（每刻 × 0.6，一刻 1 格的速度走 2.5 格）；后来往下飘；帧从 glitter_7 走到 glitter_0', () => {
    const v = 1 * 2.5 * DRAG;
    expect(particleOffset(100, [v, 0, 0])[0]).toBeCloseTo(2.5, 6);
    expect(particleOffset(0, [v, v, v])).toEqual([0, 0, 0]);
    // 终端速度 g / k，往下
    const y1 = particleOffset(3, [0, 0, 0])[1];
    const y2 = particleOffset(4, [0, 0, 0])[1];
    expect(y2 - y1).toBeCloseTo(-GRAVITY / DRAG, 3);
    expect(particleAlpha(0.5, 3)).toBe(1);
    expect(particleAlpha(3, 3)).toBe(0);
    expect(particleAlpha(-0.1, 3)).toBe(0);
    expect(glitterFrame(0, 3)).toBe(7);
    expect(glitterFrame(2.99, 3)).toBe(1);
    expect(glitterFrame(3, 3)).toBe(0);
  });

  it('T-TPL-C029-6 大小与位置：scale = 1 时一个界面像素 4 个设计单位，竖屏放不下时缩小；偏移后的物品收进画内', () => {
    expect(guiUnit(1920, 1080, 1)).toBe(4);
    expect(guiUnit(1080, 1920, 1) * 225).toBeLessThanOrEqual(0.95 * 1080 + 1e-9);
    expect(clampCenter(0, 800, 200, 960, 0)).toBe(760);
    expect(clampCenter(0, -100, 200, 960, 0)).toBe(-100);
    expect(clampCenter(0, 300, 600, 540, 0)).toBe(0);
  });
});
