// T-ANIM-26：复制器（docs/animation-editor.md 3.6）——网格、一条线、一圈的位置与朝向；按名次错开播放；
// 同一个种子结果相同、换种子结果不同（确定性随机，硬性规则 2）；方块列表按“方块排列”放，与模板的排列规则一致。
import { describe, expect, it } from 'vitest';
import { arrangeCells } from '../../packages/templates/block-wipe/src/arrangement';
import { randomMates, setLayerRepeat } from '../../apps/desktop/src/shared/animation/repeat';
import { AnimationDocSchema, copyCount, MAX_COPIES, newAnimationDoc, type AnimationDoc } from '../../apps/desktop/src/shared/animation/schema';
import { pos, runAnimation, THREE } from './helpers/anim-runtime';

const doc = (repeat: Record<string, unknown>, extra: Record<string, unknown> = {}): AnimationDoc =>
  AnimationDocSchema.parse({ ...newAnimationDoc('R', 'B'), layers: [{ id: 'b', name: 'B', type: 'block', block: 'minecraft:stone', size: 10, props: {}, repeat, ...extra }] });

const positions = async (d: AnimationDoc, t = 0) => {
  const r = await runAnimation(d);
  r.instance.update(t);
  return r.drawn.map((x) => {
    const p = pos(x.matrix());
    return [Math.round(p.x * 100) / 100, Math.round(p.y * 100) / 100];
  });
};

/** 加第三个方向之前的运行时算出来的第 1、6、16 份（最后一份还没轮到，缩成一个点） */
const OLD = [
  [10.3129, -2.0845, 0, 0, 2.0845, 10.3129, 0, 0, 0, 0, 10.5215, 0, -41.1215, 52.6572, 0, 1],
  [7.3373, 1.0608, 0, 0, -1.0608, 7.3373, 0, 0, 0, 0, 7.4136, 0, 12.0472, 49.4456, 0, 1],
  [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 1],
];

describe('T-ANIM-26 复制器', () => {
  it('网格：按行从左上到右下，以图层位置为中心排开', async () => {
    expect(await positions(doc({ mode: 'grid', cols: 3, rows: 2, spacing: { x: 100, y: 50 } }))).toEqual([
      [-100, 25], [0, 25], [100, 25],
      [-100, -25], [0, -25], [100, -25],
    ]);
  });

  it('一条线：每一份相对上一份位移 spacing', async () => {
    expect(await positions(doc({ mode: 'linear', count: 3, spacing: { x: 40, y: -10 } }))).toEqual([[0, 0], [40, -10], [80, -20]]);
  });

  it('一圈：从正上方顺时针均匀分布，朝外转', async () => {
    const r = await runAnimation(doc({ mode: 'radial', count: 4, radius: 100 }));
    r.instance.update(0);
    const p = r.drawn.map((x) => pos(x.matrix()));
    expect(p[0]!.x).toBeCloseTo(0);
    expect(p[0]!.y).toBeCloseTo(100);
    expect(p[1]!.x).toBeCloseTo(100);
    expect(p[1]!.y).toBeCloseTo(0);
    // 第二份转了 -90°（朝外）
    const q = new THREE.Quaternion();
    r.drawn[1]!.matrix().decompose(new THREE.Vector3(), q, new THREE.Vector3());
    expect(new THREE.Euler().setFromQuaternion(q).z).toBeCloseTo(-Math.PI / 2);
  });

  it('错开：每一份按名次晚 stagger 秒播放图层自己的动画，可见区间也跟着晚', async () => {
    const d = doc({ mode: 'linear', count: 3, spacing: { x: 0, y: 0 }, stagger: 0.5 }, { to: 0.4, props: { x: { keys: [{ t: 0, v: 0 }, { t: 1, v: 100 }] } } });
    const r = await runAnimation(d);
    r.instance.update(0.6);
    // 第 0 份已过可见区间（to = 0.4），第 1 份在 tt = 0.1，第 2 份还没轮到（tt < 0，不画）：复制器一份一份地出现
    expect(r.drawn.map((x) => x.opacity() > 0)).toEqual([false, true, false]);
    expect(pos(r.drawn[1]!.matrix()).x).toBeCloseTo(10);
  });

  it('从中心向外：同样远的同一名次', async () => {
    const d = doc({ mode: 'linear', count: 5, spacing: { x: 10, y: 0 }, stagger: 1, order: 'center' }, { props: { y: { keys: [{ t: 0, v: 0 }, { t: 1, v: 100 }] } } });
    const r = await runAnimation(d);
    r.instance.update(1);
    // 中间一份（名次 0）已到 100，旁边两份（名次 1）在起点，最外两份（名次 2）还没开始
    expect(r.drawn.map((x) => Math.round(pos(x.matrix()).y))).toEqual([0, 0, 100, 0, 0]);
  });

  it('随机：同一个种子结果相同，换种子结果不同；画面只取决于 t（乱序取帧结果相同）', async () => {
    const rep = { mode: 'grid', cols: 4, rows: 4, spacing: { x: 50, y: 50 }, jitter: { x: 20, y: 20, rot: 30, scale: 0.3 }, order: 'random', stagger: 0.1 };
    const a = await positions(doc({ ...rep, seed: 7 }));
    expect(await positions(doc({ ...rep, seed: 7 }))).toEqual(a);
    expect(await positions(doc({ ...rep, seed: 8 }))).not.toEqual(a);
    const r = await runAnimation(doc({ ...rep, seed: 7 }, { props: { x: { keys: [{ t: 0, v: 0 }, { t: 1, v: 100 }] } } }));
    const snap = () => r.drawn.map((x) => x.matrix().toArray().join(','));
    r.instance.update(0.7);
    const at07 = snap();
    r.instance.update(0.1);
    r.instance.update(0.9);
    r.instance.update(0.7);
    expect(snap()).toEqual(at07);
  });

  it('方块列表按方块排列放：与模板 arrangement.ts 的规则一致', async () => {
    const blocks = [
      { id: 'minecraft:red_wool', weight: 1 },
      { id: 'minecraft:blue_wool', weight: 2 },
      { id: 'minecraft:white_wool', weight: 1 },
    ];
    for (const arrangement of ['columns', 'rows', 'diagonal', 'checker', 'rings'] as const) {
      const d = doc({ mode: 'grid', cols: 5, rows: 4, spacing: { x: 10, y: 10 }, blocks, arrangement });
      const r = await runAnimation(d);
      r.instance.update(0);
      // 每一份的方块：按位置找回它是第几格
      const byCell = new Map<string, string>();
      for (const x of r.drawn) {
        const p = pos(x.matrix());
        byCell.set(`${Math.round(p.x / 10 + 2)},${Math.round(1.5 - p.y / 10)}`, x.what);
      }
      const expected = arrangeCells(arrangement, blocks, 5, 4, { next: () => 0 });
      for (let i = 0; i < 20; i++) expect(byCell.get(`${i % 5},${Math.floor(i / 5)}`)).toBe(blocks[expected[i]!]!.id);
    }
  });

  it('组不能复制；方块列表只给方块图层；方块最多 4096 份，别的图层最多 256 份', () => {
    const base = { ...newAnimationDoc('R', 'B') };
    expect(AnimationDocSchema.safeParse({ ...base, layers: [{ id: 'g', name: 'G', type: 'group', props: {}, repeat: { mode: 'linear' } }] }).success).toBe(false);
    expect(AnimationDocSchema.safeParse({ ...base, layers: [{ id: 'r', name: 'R', type: 'rect', props: {}, repeat: { mode: 'linear', blocks: [{ id: 'minecraft:stone', weight: 1 }] } }] }).success).toBe(false);
    expect(AnimationDocSchema.safeParse({ ...base, layers: [{ id: 'b', name: 'B', type: 'block', block: 'minecraft:stone', props: {}, repeat: { mode: 'grid', cols: 20, rows: 20, layers: 11 } }] }).success).toBe(false);
    expect(copyCount(doc({ mode: 'grid', cols: 16, rows: 16, layers: 16 }).layers[0]!.repeat!)).toBe(MAX_COPIES);
    const rect = (cols: number) => AnimationDocSchema.safeParse({ ...base, layers: [{ id: 'r', name: 'R', type: 'rect', props: {}, repeat: { mode: 'grid', cols, rows: 16 } }] }).success;
    expect([rect(16), rect(17)]).toEqual([true, false]);
  });

  const all = async (d: AnimationDoc, t = 0) => {
    const r = await runAnimation(d);
    r.instance.update(t);
    return r.drawn.map((x) => x.matrix().toArray().map((v) => Math.round(v * 1e4) / 1e4 + 0));
  };

  it('旧工程的随机不变：没写层数、Z 和水平转时，各份的位置和加第三个方向之前逐个相同', async () => {
    const m = await all(doc({ mode: 'grid', cols: 4, rows: 4, spacing: { x: 50, y: 50 }, jitter: { x: 20, y: 20, rot: 30, scale: 0.3 }, order: 'random', stagger: 0.1, seed: 7 }, { props: { x: { keys: [{ t: 0, v: 0 }, { t: 1, v: 100 }] } } }), 0.7);
    expect([m[0], m[5], m[15]]).toEqual(OLD);
  });

  it('第三个方向：层沿 Z 排开，第一层最远；一条线也能沿 Z 走；水平转绕竖直的轴', async () => {
    const z = (m: number[][]) => m.map((a) => a.slice(12, 15));
    expect(z(await all(doc({ mode: 'grid', cols: 2, rows: 1, layers: 2, spacing: { x: 100, y: 0, z: 60 } })))).toEqual([[-50, 0, -30], [50, 0, -30], [-50, 0, 30], [50, 0, 30]]);
    expect(z(await all(doc({ mode: 'linear', count: 3, spacing: { x: 0, y: 0, z: -40 } })))).toEqual([[0, 0, 0], [0, 0, -40], [0, 0, -80]]);
    const turned = await all(doc({ mode: 'linear', count: 6, spacing: { x: 0, y: 0 }, jitter: { x: 0, y: 0, rot: 0, scale: 0, z: 0, rotY: 90 } }));
    // 竖直方向不动，水平方向各转各的
    for (const a of turned) expect(a.slice(4, 7)).toEqual([0, 10, 0]);
    expect(new Set(turned.map((a) => a[0])).size).toBe(6);
  });

  it('共用随机：树干和雪檐逐份一起偏移；先选的那个样子不变，换种子一起换，不再共用后各随各的', async () => {
    const grid = { mode: 'grid', cols: 4, rows: 1, layers: 3, spacing: { x: 90, y: 0, z: 90 } };
    const block = (id: string, y: number, repeat: Record<string, unknown>) => ({ id, name: id, type: 'block', block: 'minecraft:stone', size: 10, props: { y }, repeat });
    const jitter = { x: 30, y: 0, rot: 8, scale: 0.4, z: 30, rotY: 180 };
    const start = AnimationDocSchema.parse({ ...newAnimationDoc('R', 'B'), layers: [block('snow', 50, { ...grid, seed: 3 }), block('trunk', 0, { ...grid, seed: 9, jitter })] });
    const together = AnimationDocSchema.parse(setLayerRepeat(start, 'snow', start.layers[0]!.repeat, 'trunk'));
    expect(randomMates(together, 'snow')).toEqual(['trunk']);
    const [before, after] = [await all(start), await all(together)];
    expect(after.slice(12)).toEqual(before.slice(12));
    // 雪在树干上方 50（跟着那一份转、缩放）：同一份的旋转缩放相同，位置差是那一份自己的“上”
    for (let i = 0; i < 12; i++) {
      const [s, k] = [after[i]!, after[12 + i]!];
      expect(s.slice(0, 11)).toEqual(k.slice(0, 11));
      for (const a of [0, 1, 2]) expect(s[12 + a]! - k[12 + a]!).toBeCloseTo(k[4 + a]! * 5, 2);
    }
    const reseeded = setLayerRepeat(together, 'snow', { ...together.layers[0]!.repeat!, seed: 21 })!;
    expect(reseeded.layers.map((l) => l.repeat!.seed)).toEqual([21, 21]);
    const alone = setLayerRepeat(together, 'snow', together.layers[0]!.repeat, null)!;
    expect(randomMates(alone, 'trunk')).toEqual([]);
    expect((await all(alone)).slice(0, 12)).not.toEqual(after.slice(0, 12));
    expect(setLayerRepeat(start, 'snow', start.layers[0]!.repeat, 'nobody')).toBeNull();
  });
});
