// C216 掉落物阵雨 allay.builtin.item-rain 的验收测试（docs/templates/item-rain.md）。
// 画面本身由 test:engine 的 T-TPL-3、4、5 检查；这里测 manifest、默认时长、按参考片量出的下落规律。
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { refDurations } from '../../packages/templates/_lib/src/ref-track';
import { FLIGHTS } from '../../packages/templates/item-rain/src/flights';
import { RAIN, SEG, TAIL, arrangeRain, dropY, fallTime, flightPose, makeDrops, rainAt, rainCapacity, rainTiming } from '../../packages/templates/item-rain/src/layout';
import { defaultParams, parseManifest, sanitizeParams } from '../../packages/template-sdk/src/index';

const manifest = (() => {
  const r = parseManifest(JSON.parse(readFileSync(join(import.meta.dirname, '../../packages/templates/item-rain/manifest.json'), 'utf8')));
  if (!r.ok) throw new Error(`manifest invalid: ${JSON.stringify(r)}`);
  return r.manifest;
})();
const defs = manifest.params ?? [];

// 确定的伪随机（测试用）
function lcg(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
    return s / 2 ** 32;
  };
}

describe('T-TPL-C216 掉落物阵雨', () => {
  it('manifest 合法：默认参数能装载，叠加层；默认时长按参考片三段、首末各留一帧', () => {
    expect(manifest.id).toBe('allay.builtin.item-rain');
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

  it('T-TPL-C216-1 按参考片：一帧落 68 像素；约一帧落一件、同屏约 20 件；最大的一件约 21 帧落完；开始时上边已经有落了一半的', () => {
    expect(RAIN.speed / 60).toBe(68);
    expect(fallTime(RAIN.sizeMax, RAIN.speed) * 60).toBeCloseTo(21.3, 1);
    const spawnFor = (SEG.outStart - SEG.inStart) / 60;
    const drops = makeDrops(lcg(1), RAIN.rate, spawnFor, RAIN.preroll);
    // 开始时刻严格递增（池子轮流用的前提），大小在范围内
    for (let i = 1; i < drops.length; i++) expect(drops[i]!.start).toBeGreaterThan(drops[i - 1]!.start);
    for (const d of drops) expect(d.size >= RAIN.sizeMin && d.size <= RAIN.sizeMax).toBe(true);
    // 停留中段同屏件数
    const tau = 3;
    const on = drops.filter((d) => {
      const y = dropY(d, tau, RAIN.speed);
      return y !== null && y + d.size / 2 > 0 && y - d.size / 2 < 1080;
    }).length;
    expect(on).toBeGreaterThanOrEqual(16);
    expect(on).toBeLessThanOrEqual(26);
    // 第一帧（τ = 0）就有落进画面的
    expect(drops.some((d) => (dropY(d, 0, RAIN.speed) ?? -1e9) + d.size / 2 > 0)).toBe(true);
    // 停止落新的之后，最长 fallTime 内全部落出画面
    const end = spawnFor + fallTime(RAIN.sizeMax, RAIN.speed);
    for (const d of drops) expect((dropY(d, end, RAIN.speed) ?? 1e9) - d.size / 2).toBeGreaterThan(1080);
  });

  it('T-TPL-C216-2 同时在画面里的件数不超过池子大小（池子 = 速率 × 最长下落时间 + 2）', () => {
    for (const [density, speed] of [[1, 1], [2, 0.5], [0.25, 2]] as const) {
      const rate = RAIN.rate * density;
      const v = RAIN.speed * speed;
      const pool = Math.ceil(rate * fallTime(RAIN.sizeMax, v)) + 2;
      const drops = makeDrops(lcg(7), rate, 5, RAIN.preroll);
      for (let tau = 0; tau < 5; tau += 0.05) {
        const live = drops.filter((d) => {
          const y = dropY(d, tau, v);
          return y !== null && y - d.size / 2 <= 1080;
        });
        expect(live.length).toBeLessThanOrEqual(pool);
        // 同一格不会同时给两件用
        expect(new Set(drops.map((d, i) => (live.includes(d) ? i % pool : -1 - i))).size).toBe(drops.length);
      }
    }
  });

  it('T-TPL-C216-3 以默认秒数对齐第 1 至 442 帧，尾段不重播也不拉慢', () => {
    const p = defaultParams(defs, { locale: 'en' });
    expect(p.tail).toBe(TAIL);
    const clock = rainTiming(60, Number(p.inDuration), Number(p.hold), Number(p.outDuration), TAIL);
    expect(clock.duration * 60).toBeCloseTo(467, 8);
    expect(clock.frame(0.5 / 60)).toBeNull();
    for (let f = 1; f <= 442; f++) expect(clock.frame(f / 60)).toBeCloseTo(f, 8);
    const sample = (i: number) => rainAt(FLIGHTS, clock.frame(i / 60), 1, 1);
    expect(sample(0)).toEqual([]);
    expect(sample(1).some(d => d.y > 0)).toBe(true);
    expect(sample(442).some(d => d.y - d.size * 7 / 16 < 360)).toBe(true);
    for (let f = 443; f <= 467; f++) expect(sample(f)).toEqual([]);
    const a = sample(90);
    sample(421);
    expect(sample(90)).toEqual(a);
  });

  it('T-TPL-C216-4 第 12 帧无遮挡图腾的格心、边长和加速度，调密后不超池也不打乱遮挡', () => {
    const at = (f: number) => flightPose(FLIGHTS[0]!, f, 1, 1)!;
    expect(at(12).x).toBeCloseTo(458.8, 1);
    expect(at(12).y).toBeCloseTo(298.1, 1);
    expect(at(12).size).toBeCloseTo(73.36, 2);
    expect(at(13).y - at(12).y).toBeGreaterThan(at(6).y - at(5).y);
    expect(arrangeRain(1, () => { throw new Error('标准轨迹不取随机数'); })).toEqual(FLIGHTS);
    expect(new Set(FLIGHTS.map(t => t[5])).size).toBe(FLIGHTS.length);
    for (const [density, speed] of [[0.25, 2], [1, 1], [2, 0.5]] as const) {
      const tracks = arrangeRain(density, lcg(7));
      const capacity = rainCapacity(tracks, speed);
      for (let f = 1; f <= 442; f += 3) {
        const visible = rainAt(tracks, f, speed, 1.5);
        expect(visible.length).toBeLessThanOrEqual(capacity);
        expect(visible.every((v, j) => !j || visible[j - 1]!.depth < v.depth)).toBe(true);
      }
    }
  });
});
