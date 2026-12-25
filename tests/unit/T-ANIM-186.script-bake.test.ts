// 脚本转成关键帧（docs/animation-editor.md 15.8）：转完和转之前画的是同一段动画，键数少，跳变和折角都在。
import { describe, expect, it } from 'vitest';
import { bakeScript, bakeTimes, fitCurve, type BakeProblem, type BakeResult } from '../../apps/desktop/src/shared/animation/bake';
import { AnimationDocSchema, newAnimationDoc, type AnimationDoc } from '../../apps/desktop/src/shared/animation/schema';
import type { ScriptSamples } from '../../packages/template-sdk/src/index';
import { easingFn } from '../../packages/ui/src/editor/easing';
import { sampleTrack, type EaseEval } from '../../apps/desktop/src/shared/animation/edit';
import { ease as easeLibrary } from '../../packages/engine/src/ease';
import { pos, runAnimation as runWith, type Run } from './helpers/anim-runtime';

/** 曲线要按真的缓动算 */
const runAnimation = (doc: AnimationDoc) => runWith(doc, {}, undefined, undefined, easeLibrary);

const ease: EaseEval = (e) => (e === undefined || e === 'hold' ? (x) => x : easingFn(e));
const block = (id: string, props: object = {}, extra: object = {}) => ({ id, name: id, type: 'block', block: 'minecraft:stone', size: 100, props, ...extra });
const make = (code: string, layers: object[], extra: object = {}): AnimationDoc => AnimationDocSchema.parse({ ...newAnimationDoc('A', 'B'), duration: 2, layers, script: { code }, ...extra });
const FPS = 60;

async function bake(doc: AnimationDoc, tolerance?: number): Promise<BakeResult | BakeProblem> {
  const run = await runAnimation(doc);
  const times = bakeTimes(2, FPS);
  const samples = (run.instance as unknown as { scriptSamples(t: number[]): ScriptSamples }).scriptSamples(times);
  return bakeScript(doc, times, samples, tolerance);
}
const baked = async (doc: AnimationDoc, tolerance?: number) => {
  const r = await bake(doc, tolerance);
  if ('kind' in r) throw new Error(JSON.stringify(r));
  // 写得回文档里
  return { ...r, doc: AnimationDocSchema.parse(r.doc) };
};
/** 一帧画出来的东西：种类、位置、转到哪边，按位置排好 */
const drawn = (r: Run, t: number) => {
  r.instance.update(t);
  return r.drawn
    .filter((d) => d.visible() && d.opacity() > 0)
    .map((d) => ({ what: d.what, p: pos(d.matrix()).toArray(), axis: d.matrix().elements.slice(0, 3).map((v) => v / 100), o: d.opacity() }));
};
async function same(doc: AnimationDoc, after: AnimationDoc, off: number, times = [0, 0.25, 0.5, 1, 1.4, 1.9]) {
  const [a, b] = [await runAnimation(doc), await runAnimation(after)];
  for (const t of times) {
    const [x, y] = [drawn(a, t), drawn(b, t)];
    expect(y.length, `at ${t}`).toBe(x.length);
    // 一一对应：每一个都在另一边找得到最近的
    const left = [...y];
    for (const one of x) {
      const cost = (d: (typeof y)[number]) => (d.what === one.what ? Math.hypot(...d.p.map((v, i) => v - one.p[i]!)) : Infinity);
      const best = left.reduce((m, d) => (cost(d) < cost(m) ? d : m));
      expect(cost(best), `${one.what} at ${t}`).toBeLessThanOrEqual(off);
      best.axis.forEach((v, i) => expect(Math.abs(v - one.axis[i]!)).toBeLessThan(0.02));
      expect(Math.abs(best.o - one.o)).toBeLessThan(0.01);
      left.splice(left.indexOf(best), 1);
    }
  }
}

describe('T-ANIM-186 合成曲线', () => {
  const times = bakeTimes(4, FPS);
  const check = (f: (t: number) => number, tolerance: number) => {
    const values = times.map(f);
    const track = fitCurve(times, values, tolerance);
    if (typeof track === 'number') return { track, worst: Math.max(...values.map((v) => Math.abs(v - track))), keys: [] };
    return { track, keys: track, worst: Math.max(...times.map((t, i) => Math.abs(sampleTrack({ keys: track }, 0, t, ease) - values[i]!))) };
  };

  it('不动的是一个数，匀速的只要两个关键帧', () => {
    expect(check(() => 7, 0.5).track).toBe(7);
    expect(check((t) => t * 90, 0.5).track).toEqual([{ t: 0, v: 0 }, { t: 4, v: 360 }]);
  });

  it('正弦：误差在上限以内，关键帧落在最高、最低点，比帧数少得多', () => {
    for (const tolerance of [0.1, 0.5, 5]) {
      const { worst, keys } = check((t) => Math.sin(t * Math.PI) * 200, tolerance);
      expect(worst).toBeLessThanOrEqual(tolerance * 1.05 + 1e-3);
      expect(keys.length).toBeLessThan(30);
      for (const top of [0.5, 1.5, 2.5, 3.5]) expect(keys.some((k) => Math.abs(k.t - top) < 0.02)).toBe(true);
    }
  });

  it('跳变用“保持”，跳之前不提前动；折角不磨圆', () => {
    const jump = check((t) => (t < 1.5 ? 10 : 500), 0.5);
    expect(jump.worst).toBeLessThan(0.5);
    expect(jump.keys.some((k) => k.ease === 'hold')).toBe(true);
    const corner = check((t) => Math.min(t, 1) * 300, 0.5);
    expect(corner.worst).toBeLessThanOrEqual(0.51);
    expect(corner.keys).toHaveLength(3);
  });

  it('衰减的弹跳、噪声一样的曲线也守得住上限', () => {
    for (const f of [(t: number) => Math.abs(Math.sin(t * 5)) * 300 * Math.exp(-t), (t: number) => 80 * Math.sin(t * 3.1) + 40 * Math.sin(t * 7.7 + 1) + 15 * Math.sin(t * 17)]) {
      expect(check(f, 0.5).worst).toBeLessThanOrEqual(0.55);
    }
  });
});

describe('T-ANIM-186 整份文档', () => {
  it('100 份副本变成 100 个图层，收进一个组，画面在误差之内', async () => {
    const doc = make(
      `const all = copies('a', 100, { blocks: ['minecraft:stone', 'minecraft:dirt'] });
       onFrame((t) => { for (const c of all) { const w = c.index * 0.3 + t * 2; c.x = Math.cos(w) * (200 + c.index * 4); c.y = Math.sin(w * 1.3) * 300; c.rotY = t * 90 + c.index; } });`,
      [block('a'), block('b', { x: 900 })],
    );
    const r = await baked(doc);
    expect(r.doc.script).toBeUndefined();
    expect(r.layers).toBe(100);
    expect(r.doc.layers).toHaveLength(102);
    const group = r.doc.layers.find((l) => l.type === 'group')!;
    expect(r.doc.layers.filter((l) => l.parent === group.id)).toHaveLength(100);
    expect(r.keys / 300).toBeLessThan(6);
    await same(doc, r.doc, 1);
  });

  it('只改写过的属性；没写的关键帧、链接照旧，写过的链接去掉', async () => {
    const x = { keys: [{ t: 0, v: 0 }, { t: 2, v: 200 }] };
    const doc = make(`onFrame((t) => { layer('a').y = Math.sin(t * 3) * 100; });`, [block('a', { x }, { links: { y: { source: 'b', prop: 'x' } } }), block('b', {}, { links: { z: { source: 'a', prop: 'y', factor: 2 } } })]);
    const r = await baked(doc);
    const [a, b] = r.doc.layers;
    expect(a!.props.x).toEqual(doc.layers[0]!.props.x);
    expect(a!.links).toBeUndefined();
    expect(b!.links).toEqual(doc.layers[1]!.links);
    await same(doc, r.doc, 2);
  });

  it('晚开始的副本：自己的关键帧、出现的时间都跟着晚', async () => {
    const doc = make(`const all = copies('a', 4, { delay: 0.2 }); onFrame((t) => { for (const c of all) c.y = c.index * 150; });`, [block('a', { x: { keys: [{ t: 0, v: 0, ease: 'cubicInOut' }, { t: 1, v: 400 }] } }, { from: 0.1, to: 1.5 })]);
    await same(doc, (await baked(doc)).doc, 1.2, [0, 0.05, 0.25, 0.52, 0.95, 1.55, 1.85]);
  });

  it('现成复制器排开的副本带着自己的位置；带转角的说清楚为什么不行', async () => {
    const code = `const all = copies('a'); onFrame((t) => { for (const c of all) c.y += Math.sin(t * 2 + c.index) * 50; });`;
    const line = make(code, [block('a', {}, { repeat: { mode: 'linear', count: 5, spacing: { x: 120, y: 10, z: 0 } } })]);
    await same(line, (await baked(line)).doc, 1);
    expect(await bake(make(code, [block('a', {}, { repeat: { mode: 'radial', count: 5 } })]))).toEqual({ kind: 'arranged', layer: 'a' });
  });

  it('合成里的图层按自己的时刻落关键帧；变速的合成不转', async () => {
    const inner = block('a', {}, { parent: 'g' });
    const code = `onFrame((t) => { layer('a').x = t * 100; });`;
    const at = make(code, [{ id: 'g', name: 'g', type: 'group', composite: true, offset: 0.5, props: {} }, inner]);
    const track = (await baked(at)).doc.layers.find((l) => l.id === 'a')!.props.x as { keys: { t: number; v: number }[] };
    expect(track.keys[0]).toEqual({ t: 0, v: 50 });
    expect(track.keys.at(-1)).toEqual({ t: 1.5, v: 200 });
    const slow = make(code, [{ id: 'g', name: 'g', type: 'group', composite: true, remap: { keys: [{ t: 0, v: 0 }, { t: 2, v: 1 }] }, props: {} }, inner]);
    expect(await bake(slow)).toEqual({ kind: 'remap', layer: 'a' });
  });

  it('镜头：环绕、对准都落进镜头轨道，和脚本算的一致', async () => {
    const doc = make(`onFrame((t) => { const w = t * 2; camera.set({ x: Math.sin(w) * 800, y: 200, z: Math.cos(w) * 800 - 1483, fov: 40 + t * 5 }); camera.lookAt(layer('a')); });`, [block('a', { x: 50 })], { camera: { type: 'perspective', fov: 40 } });
    const r = await baked(doc);
    expect(r.doc.camera.type === 'perspective' && r.doc.camera.motion!.keys.length).toBeLessThan(36);
    const [a, b] = [await runAnimation(doc), await runAnimation(r.doc)];
    for (const t of [0, 0.33, 0.8, 1.2, 1.77, 2]) {
      a.instance.update(t);
      b.instance.update(t);
      const [p, q] = [a.cameras[0]!, b.cameras[0]!];
      expect(p.position.distanceTo(q.position)).toBeLessThan(1.2);
      expect((p.quaternion.angleTo(q.quaternion) * 180) / Math.PI).toBeLessThan(0.1);
      expect(Math.abs(p.fov - q.fov)).toBeLessThan(0.05);
    }
  });

  it('副本太多时先说图层放不下', async () => {
    expect(await bake(make(`const all = copies('a', 1200); onFrame(() => { all[0].x = 1; });`, [block('a')]))).toEqual({ kind: 'layers', count: 1201 });
  });
});
