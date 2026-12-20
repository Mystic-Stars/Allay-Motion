// C119 薄刃翻面 allay.builtin.edge-on-token 的验收测试（docs/templates/edge-on-token.md）。
// 画面本身（首末帧透明、同一时刻两次渲染一致、三种画幅）由 test:engine 的 T-TPL-3、4、5 检查；这里测 manifest 和纯函数。
// 期望值来自参考片按帧号逐帧量出的主轴长、角度和长短轴比（docs/decisions.md“ccleaf-234 任务包的三张样板”的做法）。
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { overlayWindows } from '../../packages/templates/_lib/src/timing';
import { bladeYaw, fromRef, GUARD_WIDTH, LENGTH, popStart, poseAt, refFrame, SEG } from '../../packages/templates/edge-on-token/src/layout';
import { applyPreset, defaultParams, parseManifest, sanitizeParams, type ParamValue } from '../../packages/template-sdk/src/index';

const manifest = (() => {
  const r = parseManifest(JSON.parse(readFileSync(join(import.meta.dirname, '../../packages/templates/edge-on-token/manifest.json'), 'utf8')));
  if (!r.ok) throw new Error(`manifest invalid: ${JSON.stringify(r)}`);
  return r.manifest;
})();
const defs = manifest.params ?? [];
const ALLOWED_SOUNDS = new Set<ParamValue>([null, 'minecraft:entity.item.pickup']);
const win = overlayWindows(60, 1.2, 2.4, 0.767);
const at = (f: number) => fromRef(f, win);

describe('T-TPL-C119 薄刃翻面', () => {
  it('manifest 合法：默认参数能装载，叠加层，保留 4.367 s 旧工程的自定义时长', () => {
    expect(manifest.id).toBe('allay.builtin.edge-on-token');
    expect(manifest.category).toBe('overlay');
    for (const locale of ['zh-CN', 'en'] as const) {
      const d = defaultParams(defs, { locale });
      expect(sanitizeParams(defs, d)).toEqual(d);
    }
    expect(ALLOWED_SOUNDS.has(defaultParams(defs, { locale: 'en' }).sound!)).toBe(true);
    expect(win.duration).toBeCloseTo(4.367, 2);
  });

  it('T-TPL-C119-1 大小和参考片逐帧一致：第 2 帧冒出、第 44 帧 1.149 倍、第 72 帧原大、第 236 帧 1.07 倍、第 261 帧不见', () => {
    expect(poseAt(at(1), win, 0.149).scale).toBe(0);
    expect(poseAt(at(2), win, 0.149).scale).toBeGreaterThan(0);
    expect(poseAt(at(44), win, 0.149).scale).toBeCloseTo(1.149, 3);
    expect(poseAt(at(72), win, 0.149).scale).toBeCloseTo(1, 3);
    expect(poseAt(at(150), win, 0.149).scale).toBe(1);
    expect(poseAt(at(236), win, 0.149).scale).toBeCloseTo(1.07, 3);
    expect(poseAt(at(261), win, 0.149).scale).toBe(0);
    expect(poseAt(at(44), win, 0).scale).toBe(1);
    expect(refFrame(at(100), win)).toBeCloseTo(100, 6);
  });

  it('T-TPL-C119-2 角度：第 12 帧正竖，第 40 帧偏右约 21°，停留时在 18–22° 之间；退出时宽度先于长度收窄', () => {
    expect(poseAt(at(12), win, 0.149).tilt).toBeCloseTo(0, 6);
    expect(poseAt(at(40), win, 0.149).tilt).toBeCloseTo(21.2, 1);
    for (let f = 72; f <= 216; f += 4) {
      const tilt = poseAt(at(f), win, 0.149).tilt;
      expect(tilt).toBeGreaterThan(18);
      expect(tilt).toBeLessThan(22);
    }
    expect(poseAt(at(150), win, 0.149).width).toBe(1);
    const p = poseAt(at(256), win, 0.149);
    expect(p.width).toBeLessThan(p.scale);
  });

  it('T-TPL-C119-3 两个预设：下界合金剑只换物品，没有未知键', () => {
    const presets = manifest.presets ?? [];
    expect(presets.map((x) => x.key)).toEqual(['standard', 'netherite']);
    const keys = new Set(defs.map((x) => x.key));
    for (const x of presets) for (const k of Object.keys(x.params)) expect(keys.has(k)).toBe(true);
    expect(applyPreset(defs, presets[1]!, { locale: 'en' }).item).toBe('minecraft:netherite_sword');
  });

  it('T-TPL-C119-4 出现前一帧、当帧、后一帧：先取别的时刻再回取，结果一致；时长改变时仍首末全空', () => {
    const p = popStart(win);
    const ts = [p - 1 / 60, p, p + 1 / 60, at(40)];
    const first = ts.map((t) => poseAt(t, win, 0.149));
    poseAt(3, win, 0.149);
    expect(ts.map((t) => poseAt(t, win, 0.149))).toEqual(first);
    for (const [i, h, o] of [[0.2, 0.2, 0.2], [3, 12, 3]] as const) {
      const w = overlayWindows(60, i, h, o);
      expect(poseAt(0, w, 0.149).scale).toBe(0);
      expect(poseAt(w.duration, w, 0.149).scale).toBe(0);
    }
  });
});

describe('T-TPL-C119 真实资源逐帧返修', () => {
  const d = defaultParams(defs, { locale: 'en' });
  const full = overlayWindows(60, Number(d.inDuration), Number(d.hold), Number(d.outDuration));
  const sample = (f: number) => poseAt(f / 60, full, Number(d.overshoot));

  it('T-TPL-C119-5 含终点 281 帧，补齐空尾不拉长翻面', () => {
    expect(d).toMatchObject({ item: 'minecraft:diamond_sword', finish: true, thickness: 1.5 });
    expect(Math.ceil(full.duration * 60 - 1e-6) + 1).toBe(281);
    expect(SEG.outEnd).toBe(279);
    for (let f = 0; f <= 280; f++) {
      expect(refFrame(f / 60, full)).toBeCloseTo(f, 8);
      expect(sample(f).scale > 0).toBe(f >= 2 && f <= 260);
    }
    expect([258, 259, 260].map(f => Math.round(sample(f).scale * LENGTH))).toEqual([109, 78, 34]);
    expect(fromRef(236, full) * 60).toBeCloseTo(236, 8);
  });

  it('T-TPL-C119-6 中点独立漂移，按护手投影扣除侧壁，反光经过剑柄', () => {
    expect(sample(2).y).toBeCloseTo(174.5);
    expect(sample(12).y).toBeCloseTo(182.5);
    expect(sample(100).y).toBeCloseTo(186, 0);
    expect(sample(228).x).toBeCloseTo(326.1);
    expect(sample(259).y).toBeCloseTo(176.75, 1);
    expect(sample(3).width).toBeLessThan(sample(100).width / 2);
    expect(sample(14).width).toBeGreaterThan(1.18);
    expect(sample(259).width).toBeLessThan(.2);
    for (const f of [8, 14, 44, 100, 250, 259]) {
      const { width } = sample(f);
      const yaw = bladeYaw(width, 1.5);
      const projected = 1.25 / Math.SQRT2 * Math.cos(yaw) + (1.5 / 16) * Math.sin(yaw);
      expect(projected * LENGTH / Math.SQRT2).toBeCloseTo(width * GUARD_WIDTH, 6);
    }
    expect(sample(70).sheen).toBeCloseTo(.345);
    expect(sample(145).sheen).toBeCloseTo(.035);
    expect(sample(195).sheen).toBeLessThan(0);
  });
});
