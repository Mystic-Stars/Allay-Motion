// S6 自建动画的镜头（docs/structures.md 13.4、13.5 的 T-STR-ANIM-2、T-STR-ANIM-3）：cameraPath 参数按 4.4 的规则清洗；
// 路径点插值是 t 的纯函数、首末点处位姿等于路径点；四种镜头预设也是 t 的纯函数。
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { cameraPathAt } from '../../packages/templates/_lib/src/camera-path';
import { cameraAzimuth, cameraPose, type CameraMove } from '../../packages/templates/structure-reveal/src/reveal';
import { CAMERA_PATH_MAX, parseManifest, sanitizeCameraPath, sanitizeParams } from '../../packages/template-sdk/src/index';

const P = (t: number, pos: [number, number, number], look: [number, number, number] = [0, 0, 0]) => ({ t, pos, look });

describe('T-STR-ANIM-2 cameraPath 的清洗', () => {
  it('点数上限 16；坏点丢掉；时间乱序时排好；t 相同的只留第一个；t 钳到 0–1', () => {
    const many = Array.from({ length: 40 }, (_, i) => P(i / 40, [i, 1, 1]));
    expect(sanitizeCameraPath(many)).toHaveLength(CAMERA_PATH_MAX);
    const out = sanitizeCameraPath([P(0.8, [1, 0, 0]), { t: 'x', pos: [0, 0, 0], look: [1, 0, 0] }, P(0.2, [2, 0, 0]), P(0.2, [3, 0, 0]), P(2, [4, 0, 0]), { t: 0.5, pos: [0, Number.NaN, 0], look: [0, 0, 0] }, null, 'x']);
    expect(out.map((p) => [p.t, p.pos[0]])).toEqual([
      [0.2, 2],
      [0.8, 1],
      [1, 4],
    ]);
    expect(sanitizeCameraPath('nope')).toEqual([]);
    // 位置和看向点重合的点没有方向，丢掉
    expect(sanitizeCameraPath([P(0, [1, 1, 1], [1, 1, 1])])).toEqual([]);
  });

  it('结构登场的 manifest：镜头预设、镜头缓动、路径点（默认空）', () => {
    const r = parseManifest(JSON.parse(readFileSync(join(import.meta.dirname, '../../packages/templates/structure-reveal/manifest.json'), 'utf8')));
    if (!r.ok) throw new Error('manifest invalid');
    const defs = r.manifest.params ?? [];
    const v = sanitizeParams(defs, {});
    expect(v.cameraMove).toBe('orbit');
    expect(v.cameraPath).toEqual([]);
    const move = defs.find((p) => p.key === 'cameraMove');
    expect(move?.type === 'enum' ? move.options.map((o) => o.value) : []).toEqual(['orbit', 'pushIn', 'dive', 'flyThrough']);
  });
});

describe('T-STR-ANIM-3 路径点插值', () => {
  const pts = [P(0, [10, 5, 0], [0, 0, 0]), P(0.4, [0, 5, 10], [0, 1, 0]), P(1, [-10, 2, 0], [0, 0, 2])];

  it('首末点和中间每个路径点处，位姿等于路径点；首点之前、末点之后停在首末点', () => {
    for (const p of pts) {
      const at = cameraPathAt(pts, p.t)!;
      at.pos.forEach((v, k) => expect(v).toBeCloseTo(p.pos[k]!, 9));
      at.look.forEach((v, k) => expect(v).toBeCloseTo(p.look[k]!, 9));
    }
    const late = [P(0.3, [1, 2, 3]), P(0.6, [3, 2, 1])];
    expect(cameraPathAt(late, 0)!.pos).toEqual([1, 2, 3]);
    expect(cameraPathAt(late, 1)!.pos).toEqual([3, 2, 1]);
    expect(cameraPathAt([], 0.5)).toBeNull();
  });

  it('是 t 的纯函数：同一个 t 两次结果相同，顺序无关；段内连续', () => {
    const a = cameraPathAt(pts, 0.7);
    cameraPathAt(pts, 0.1);
    expect(cameraPathAt(pts, 0.7)).toEqual(a);
    const near = cameraPathAt(pts, 0.4 + 1e-6)!;
    near.pos.forEach((v, k) => expect(v).toBeCloseTo(pts[1]!.pos[k]!, 3));
  });

  it('段内的时间按缓动', () => {
    const two = [P(0, [0, 0, 0], [0, 0, -1]), P(1, [10, 0, 0], [10, 0, -1])];
    const lin = cameraPathAt(two, 0.25)!;
    const eased = cameraPathAt(two, 0.25, (x) => x * x)!;
    expect(eased.pos[0]).toBeLessThan(lin.pos[0]);
  });
});

describe('镜头预设', () => {
  const ctx = { size: [10, 6, 8] as const, distance: 30, orbit: { start: 35, sweep: 60, elevation: 30 } };
  const lin = (x: number) => x;
  it('四种预设都是 t 的纯函数；推近越来越近，俯冲越来越低，穿行从南到北、在眼睛高度', () => {
    for (const m of ['orbit', 'pushIn', 'dive', 'flyThrough'] as CameraMove[]) expect(cameraPose(m, 1.3, 4, ctx, lin)).toEqual(cameraPose(m, 1.3, 4, ctx, lin));
    const len = (v: readonly number[]) => Math.hypot(v[0]!, v[1]!, v[2]!);
    expect(len(cameraPose('pushIn', 4, 4, ctx, lin).pos)).toBeLessThan(len(cameraPose('pushIn', 0, 4, ctx, lin).pos));
    expect(cameraPose('dive', 4, 4, ctx, lin).pos[1]).toBeLessThan(cameraPose('dive', 0, 4, ctx, lin).pos[1]);
    const f0 = cameraPose('flyThrough', 0, 4, ctx, lin);
    const f1 = cameraPose('flyThrough', 4, 4, ctx, lin);
    expect(f0.pos[2]).toBeGreaterThan(4);
    expect(f1.pos[2]).toBeCloseTo(0, 9);
    expect(f0.pos[1]).toBeCloseTo(-3 + 1.62, 9);
    expect(cameraAzimuth(f0.pos, f0.look)).toBeCloseTo(0, 9);
  });
});
