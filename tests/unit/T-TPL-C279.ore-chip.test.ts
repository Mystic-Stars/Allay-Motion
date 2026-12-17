// C279 凿块出物 allay.builtin.ore-chip 的验收测试（docs/templates/ore-chip.md），也测共用的 _lib/src/crack.ts 的级数换算。
// 画面本身由 test:engine 的 T-TPL-3、4、5 检查；这里测 manifest、弹出、裂纹的节奏和碎开的时刻。
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { crackStageAt, destroyStageId } from '../../packages/templates/_lib/src/crack';
import { lerpKeys, refDurations, refFrameAt, timeAtRef } from '../../packages/templates/_lib/src/ref-track';
import { overlayWindows } from '../../packages/templates/_lib/src/timing';
import { CRACK_TIMES, ITEM_S, ROLL_DEG, SEG, SHATTER } from '../../packages/templates/ore-chip/src/layout';
import { destroyBlockSeeds, terrainParticleAt } from '../../packages/templates/_lib/src/vanilla-particles';
import { defaultParams, parseManifest, sanitizeParams } from '../../packages/template-sdk/src/index';

const manifest = (() => {
  const r = parseManifest(JSON.parse(readFileSync(join(import.meta.dirname, '../../packages/templates/ore-chip/manifest.json'), 'utf8')));
  if (!r.ok) throw new Error(`manifest invalid: ${JSON.stringify(r)}`);
  return r.manifest;
})();
const defs = manifest.params ?? [];

describe('T-TPL-C279 凿块出物', () => {
  it('manifest 合法：默认参数能装载，叠加层；默认时长按参考片三段、首末各留一帧；预设没有未知键', () => {
    expect(manifest.id).toBe('allay.builtin.ore-chip');
    for (const locale of ['zh-CN', 'en'] as const) {
      const d = defaultParams(defs, { locale });
      expect(sanitizeParams(defs, d)).toEqual(d);
    }
    const r = refDurations(SEG);
    const get = (k: string) => defs.find((d) => d.key === k)?.default;
    expect(get('inDuration')).toBeCloseTo(r.inDuration, 3);
    expect(get('hold')).toBeCloseTo(r.hold, 3);
    expect(get('outDuration')).toBeCloseTo(r.outDuration, 3);
    const keys = new Set(defs.map((x) => x.key));
    for (const x of manifest.presets ?? []) for (const k of Object.keys(x.params)) expect(keys.has(k)).toBe(true);
  });

  it('T-TPL-C279-1 第 0 帧冒出来、冲到 1.06 倍、第 10 帧回到原大；裂开时胀到 1.10 倍', () => {
    expect(lerpKeys(ITEM_S, -1)).toBe(0);
    expect(Math.max(...ITEM_S.filter(([f]) => f < 20).map(([, v]) => v))).toBeCloseTo(1.06, 3);
    expect(lerpKeys(ITEM_S, 30)).toBe(1);
    expect(lerpKeys(ITEM_S, SHATTER.frame)).toBeCloseTo(1.099, 3);
  });

  it('T-TPL-C279-2 十级裂纹按实测帧号出现，切换在相邻整数帧之间，跳回前一帧也成立', () => {
    const frames = [50, 62, 68, 72, 76, 80, 85, 89, 93, 99];
    expect(CRACK_TIMES).toHaveLength(frames.length);
    frames.forEach((frame, stage) => {
      expect(crackStageAt(frame, CRACK_TIMES)).toBe(stage);
      expect(crackStageAt(frame - 0.5, CRACK_TIMES)).toBe(stage);
      expect(crackStageAt(frame - 0.51, CRACK_TIMES)).toBe(stage - 1);
    });
    expect(crackStageAt(SHATTER.frame - 1, CRACK_TIMES)).toBe(9);
    expect(crackStageAt(Number.NaN, CRACK_TIMES)).toBe(-1);
    expect(destroyStageId(3)).toBe('minecraft:block/destroy_stage_3');
  });

  it('T-TPL-C279-4 默认 60 fps 下参考第 0 帧对应输出第 2 帧，裂开时左右摇摆逐渐加快', () => {
    const w = overlayWindows(60, 0.2, 1.6, 0.675);
    for (const frame of [0, 1, 50, 99, 106]) expect(timeAtRef(frame, w, SEG) * 60).toBeCloseTo(frame + 2, 6);
    for (const [frame, angle] of [[30, 0], [65, -2], [82, 3], [93, -3], [101, 4], [105, -3.9]] as const) {
      expect(lerpKeys(ROLL_DEG, frame)).toBeCloseTo(angle, 1);
    }
  });

  it('T-TPL-C279-3 第 106 帧碎开，碎成原版的破坏粒子；参考片帧号和时刻互逆（时长改变也成立）', () => {
    expect(SHATTER.frame).toBe(SEG.outStart);
    // 原版粒子：最上面一块约 4 tick 升到最高、不超过一格（初速往上最多 0.28 格 / tick）；最短的寿命 4 tick（参考片第 120 帧死掉约两成）
    let x = 7;
    const random = () => ((x = (x * 1103515245 + 12345) % 2147483648) / 2147483648);
    const seeds = destroyBlockSeeds(random, SHATTER.rules);
    expect(seeds).toHaveLength(64);
    expect(Math.min(...seeds.map((p) => p.lifetime))).toBeGreaterThanOrEqual(4);
    for (const p of seeds) {
      let top = -Infinity;
      for (let t = 0; t < p.lifetime / 20; t += 1 / 60) top = Math.max(top, terrainParticleAt(p, t)?.[1] ?? -Infinity);
      expect(top - p.y).toBeLessThan(1);
    }
    for (const [i, h, o] of [[0.2, 1.6, 0.675], [0.1, 0.1, 0.1], [3, 12, 3]] as const) {
      const w = overlayWindows(60, i, h, o);
      for (const f of [5, ...CRACK_TIMES, 120]) expect(refFrameAt(timeAtRef(f, w, SEG), w, SEG)).toBeCloseTo(f, 6);
    }
  });
});
