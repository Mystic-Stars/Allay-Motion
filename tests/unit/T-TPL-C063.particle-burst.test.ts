// 063 粒子迸发 allay.builtin.particle-burst 的验收测试（docs/template-catalog.md 第 2 节、docs/templates/particle-burst.md）。
// 画面本身由 test:engine 的 T-TPL-3、4、5 检查；这里测 manifest 和纯函数（迸发的时刻、闭式位移、音符颜色）。
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { applyPreset, defaultParams, localizePresetParams, parseManifest, sameValue, sanitizeParams, type ParamDef } from '../../packages/template-sdk/src/index';
import { overlayWindows } from '../../packages/templates/_lib/src/timing';
import { burstOffset, burstTimes, KINDS, noteColor, noteRate, PROFILES } from '../../packages/templates/particle-burst/src/layout';

const manifest = (() => {
  const r = parseManifest(JSON.parse(readFileSync(join(import.meta.dirname, '../../packages/templates/particle-burst/manifest.json'), 'utf8')));
  if (!r.ok) throw new Error(`manifest invalid: ${JSON.stringify(r)}`);
  return r.manifest;
})();
const defs = manifest.params ?? [];
const def = (key: string): ParamDef => defs.find((p) => p.key === key)!;
const range = (key: string): [number, number] => {
  const p = def(key);
  if (p.type !== 'duration' && p.type !== 'integer' && p.type !== 'number') throw new Error(key);
  return [p.min, p.max];
};

describe('T-TPL-C063 粒子迸发', () => {
  it('T-TPL-C063-1 manifest 合法，默认参数清洗后不变；叠加层、分组 particles、三段时间线、总时长在 0.1–30 秒；默认音效是暴击', () => {
    expect(manifest.id).toBe('allay.builtin.particle-burst');
    expect(manifest.category).toBe('overlay');
    expect(manifest.tags?.[0]).toBe('particles');
    const d = defaultParams(defs, { locale: 'zh-CN' });
    expect(sanitizeParams(defs, d)).toEqual(d);
    expect(manifest.timeline?.segments.map((s) => s.param)).toEqual(['inDuration', 'hold', 'outDuration']);
    const [i, h, o] = [range('inDuration'), range('hold'), range('outDuration')];
    expect(i[0] + h[0] + o[0]).toBeGreaterThanOrEqual(0.1);
    expect(i[1] + h[1] + o[1]).toBeLessThanOrEqual(30);
    expect(d.sound).toBe('minecraft:entity.player.attack.crit');
    const kind = def('kind');
    expect(kind.type === 'enum' ? kind.options.map((x) => x.value) : []).toEqual([...KINDS]);
  });

  it('T-TPL-C063-2 每个自带预设都能载入：值经过清洗后不变；暴击、爱心、音符、旋风各有一个（目录 1.9）', () => {
    expect(manifest.presets?.length).toBeGreaterThanOrEqual(4);
    for (const preset of manifest.presets ?? []) {
      for (const locale of ['zh-CN', 'en']) {
        const applied = applyPreset(defs, preset, { locale });
        for (const [k, v] of Object.entries(localizePresetParams(defs, preset.params, locale))) expect(sameValue(applied[k], v), `${preset.key}.${k} ${locale}`).toBe(true);
      }
    }
    const kinds = (manifest.presets ?? []).map((p) => p.params.kind);
    for (const k of ['crit', 'heart', 'note', 'gust']) expect(kinds).toContain(k);
  });

  it('T-TPL-C063-3 粒子数的上限：每次几颗 × 次数 ≤ 1600，加上旋风的 12 张图也在实例和绘制调用的预算里', () => {
    const [, maxCount] = range('count');
    const [, maxRepeat] = range('repeat');
    expect(maxCount * maxRepeat).toBeLessThanOrEqual(1600);
    // 每张图一个批次：绘制调用 = 张数
    for (const k of KINDS) expect(PROFILES[k].textures.length).toBeLessThanOrEqual(12);
  });

  it('T-TPL-C063-4 迸发的时刻：从进入阶段的末尾起均匀排在“迸发”一段里，最后一次在段内', () => {
    burstTimes(0.1, 0.9, 3).forEach((t, k) => expect(t).toBeCloseTo([0.1, 0.4, 0.7][k]!, 12));
    expect(burstTimes(0.1, 0.9, 1)).toEqual([0.1]);
    const win = overlayWindows(60, 0.1, 0.9, 0.6);
    const times = burstTimes(win.in.end, 0.9, 8);
    expect(times[0]).toBeGreaterThanOrEqual(win.in.start);
    expect(times.at(-1)!).toBeLessThan(win.out.start);
  });

  it('T-TPL-C063-5 闭式位移：阻力下停在 v/k 处；重力下最终匀速下落 g/k；k → 0 退化成匀加速；和逐刻积分的游戏近似', () => {
    const [x] = burstOffset(100, 7, 0, PROFILES.crit.drag, 0);
    expect(x).toBeCloseTo(7 / PROFILES.crit.drag, 6);
    const [, y1] = burstOffset(10, 0, 0, 2, 4);
    const [, y2] = burstOffset(11, 0, 0, 2, 4);
    expect(y2 - y1).toBeCloseTo(-2, 3);
    const [, y] = burstOffset(1, 0, 0, 0, 2);
    expect(y).toBeCloseTo(-1, 9);
    expect(burstOffset(0.5, 3, 1, 1e-6, 0)[0]).toBeCloseTo(burstOffset(0.5, 3, 1, 0, 0)[0], 5);
    // 逐刻：v *= friction，每刻走 v / 20；20 刻之后的距离和闭式差不到 20%（逐刻的第一步按满速走，连续的一开始就减速）
    let pos = 0;
    let v = 7;
    for (let k = 0; k < 20; k++) {
      pos += v / 20;
      v *= 0.7;
    }
    expect(Math.abs(pos - burstOffset(1, 7, 0, PROFILES.crit.drag, 0)[0]) / pos).toBeLessThan(0.2);
    // 爱心往上飘
    expect(burstOffset(0.8, 0, PROFILES.heart.rise, PROFILES.heart.drag, 0)[1]).toBeGreaterThan(0.3);
  });

  it('T-TPL-C063-6 音符颜色：音高 0 是绿色（游戏里最低的升 F），三个通道都在 0–1；音符盒的速率 2^((n − 12) / 12)', () => {
    const c0 = noteColor(0);
    expect(c0[0]).toBeCloseTo(0.35, 9);
    expect(c0[1]).toBeGreaterThan(0.9);
    expect(c0[2]).toBe(0);
    for (let n = 0; n <= 24; n++) for (const c of noteColor(n)) expect(c >= 0 && c <= 1).toBe(true);
    expect(noteRate(12)).toBe(1);
    expect(noteRate(0)).toBe(0.5);
    expect(noteRate(24)).toBe(2);
  });
});
