// 067 音波与黑暗 allay.builtin.sonic-darkness 的验收测试（docs/template-catalog.md 第 2 节、docs/templates/sonic-darkness.md）。
// 画面本身由 test:engine 的 T-TPL-3、4、5 检查；这里测 manifest 和纯函数（心跳的阶梯、黑暗的半径、音波环的时刻）。
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { applyPreset, defaultParams, localizePresetParams, parseManifest, sameValue, sanitizeParams, type ParamDef } from '../../packages/template-sdk/src/index';
import { eased, transitionWindows } from '../../packages/templates/_lib/src/timing';
import { BEAT_ATTACK, beatCount, beatSteps, beatThrob, darknessAlpha, darknessRadius, ringTimes } from '../../packages/templates/sonic-darkness/src/layout';

const manifest = (() => {
  const r = parseManifest(JSON.parse(readFileSync(join(import.meta.dirname, '../../packages/templates/sonic-darkness/manifest.json'), 'utf8')));
  if (!r.ok) throw new Error(`manifest invalid: ${JSON.stringify(r)}`);
  return r.manifest;
})();
const defs = manifest.params ?? [];
const range = (key: string): [number, number] => {
  const p: ParamDef = defs.find((d) => d.key === key)!;
  if (p.type !== 'duration' && p.type !== 'integer') throw new Error(key);
  return [p.min, p.max];
};

describe('T-TPL-C067 音波与黑暗', () => {
  it('T-TPL-C067-1 manifest 合法，默认参数清洗后不变；转场、分组 particles、三段时间线；默认音效监守者', () => {
    expect(manifest.id).toBe('allay.builtin.sonic-darkness');
    expect(manifest.category).toBe('transition');
    expect(manifest.tags?.[0]).toBe('particles');
    const d = defaultParams(defs, { locale: 'zh-CN' });
    expect(sanitizeParams(defs, d)).toEqual(d);
    expect(manifest.timeline?.segments.map((s) => s.param)).toEqual(['inDuration', 'hold', 'outDuration']);
    const [i, h, o] = [range('inDuration'), range('hold'), range('outDuration')];
    expect(i[0] + h[0] + o[0]).toBeGreaterThanOrEqual(0.1);
    expect(i[1] + h[1] + o[1]).toBeLessThanOrEqual(30);
    expect(d.boomSound).toBe('minecraft:entity.warden.sonic_boom');
    expect(d.heartbeatSound).toBe('minecraft:entity.warden.heartbeat');
    expect(range('rings')[1]).toBeLessThanOrEqual(12);
  });

  it('T-TPL-C067-2 每个自带预设都能载入', () => {
    expect(manifest.presets?.length).toBeGreaterThanOrEqual(2);
    for (const preset of manifest.presets ?? []) {
      for (const locale of ['zh-CN', 'en']) {
        const applied = applyPreset(defs, preset, { locale });
        for (const [k, v] of Object.entries(localizePresetParams(defs, preset.params, locale))) expect(sameValue(applied[k], v), `${preset.key}.${k} ${locale}`).toBe(true);
      }
    }
  });

  it('T-TPL-C067-3 心跳的阶梯：两端精确 0、1，单调，每拍开头合拢一截后停住', () => {
    expect(beatSteps(0, 4)).toBe(0);
    expect(beatSteps(1, 4)).toBe(1);
    let prev = 0;
    for (let k = 0; k <= 400; k++) {
      const s = beatSteps(k / 400, 4);
      expect(s).toBeGreaterThanOrEqual(prev - 1e-12);
      prev = s;
    }
    // 第一拍合拢完到第二拍开始之间不动
    expect(beatSteps(0.25 * BEAT_ATTACK + 0.01, 4)).toBeCloseTo(0.25, 9);
    expect(beatSteps(0.24, 4)).toBeCloseTo(0.25, 9);
    expect(beatThrob(0, 4)).toBe(0);
    expect(beatThrob(1, 4)).toBe(0);
    expect(beatThrob(0.25, 4)).toBeCloseTo(1, 9);
    expect(beatCount(1.6, 2)).toBe(3);
    expect(beatCount(0.1, 0.5)).toBe(1);
  });

  it('T-TPL-C067-4 黑暗：首末帧全空，剪辑点 ±1 帧全黑（三种画幅，含边缘起伏的余量）', () => {
    for (const [W, H] of [[1920, 1080], [1080, 1920], [1080, 1080]] as const) {
      const soft = 0.25 * Math.min(W, H);
      const r0 = Math.hypot(W / 2, H / 2) + soft * 1.3;
      const win = transitionWindows(60, 1.6, 0.3, 1.2);
      const s = (t: number) => beatSteps(eased(t, win.in, (x) => x), 3) * (1 - beatSteps(eased(t, win.out, (x) => x), 2));
      const wobble = 0.25 * soft;
      for (const t of [0, 1 / 60, win.duration - 1 / 60, win.duration]) {
        // 最远的角、边缘往里起伏到最大时也还在边缘以外
        expect(s(t)).toBe(0);
        expect(darknessAlpha(Math.hypot(W / 2, H / 2) + wobble, darknessRadius(s(t), r0, soft), soft)).toBe(0);
      }
      for (const t of [win.cutTime - 1 / 60, win.cutTime, win.cutTime + 1 / 60]) {
        expect(s(t)).toBe(1);
        expect(darknessAlpha(0 - wobble, darknessRadius(s(t), r0, soft), soft)).toBe(1);
      }
    }
  });

  it('T-TPL-C067-5 音波环：一拍一个；环比拍子多时排在进入阶段的前 70%', () => {
    expect(ringTimes(0, 1.6, 3, 3)).toEqual([0, 1.6 / 3, 3.2 / 3]);
    expect(ringTimes(0, 1, 2, 0)).toEqual([]);
    const t = ringTimes(0, 1, 2, 5);
    expect(t).toHaveLength(5);
    expect(t.at(-1)).toBeCloseTo(0.7, 9);
  });
});
