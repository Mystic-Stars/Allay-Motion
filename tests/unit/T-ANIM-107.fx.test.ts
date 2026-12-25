// T-ANIM-107 特效图层：粒子的位置只由时间和种子决定，跟着目标图层，格式校验，引用清理
import { describe, expect, it } from 'vitest';
import { FX_FIELDS, FX_KINDS, FX_PARTS, hasParticles } from '../../apps/desktop/src/shared/animation/fx';
import { duplicateLayers, removeLayer } from '../../apps/desktop/src/shared/animation/layers';
import { resolveDoc } from '../../apps/desktop/src/shared/animation/resolve';
import { fxTargets } from '../../apps/desktop/src/shared/animation/scene3d';
import { AnimationDocSchema, newAnimationDoc } from '../../apps/desktop/src/shared/animation/schema';
import { runAnimation, type Run, type THREE } from './helpers/anim-runtime';

const raw = (layers: unknown[]) => ({ ...newAnimationDoc('T'), duration: 4, layers });
const doc = (layers: unknown[]) => AnimationDocSchema.parse(raw(layers));
const fx = (fields: object = {}, props: object = {}) => ({ id: 'fx', name: 'fx', type: 'fx', ...fields, props });
const mover = { id: 'm', name: 'm', type: 'null', props: { x: { keys: [{ t: 0, v: 0, ease: 'linear' }, { t: 4, v: 800 }] } } };
const group = (id: string, fields: object = {}) => ({ id, name: id, type: 'group', props: {}, ...fields });

interface Drawn { place: number[][]; color: number[][] }
/** 这一刻画出来的每颗粒子：位置和大小、颜色 */
function particles(run: Run, t: number): Drawn {
  run.instance.update(t);
  const out: Drawn = { place: [], color: [] };
  run.scene.traverse((o) => {
    const mesh = o as InstanceType<typeof THREE.Mesh>;
    const place = mesh.isMesh ? mesh.geometry.getAttribute('fxPlace') : undefined;
    if (!place || !mesh.parent?.visible) return;
    mesh.onBeforeRender(null as never, null as never, (run.cameras.at(-1) ?? run.defaultCamera) as never, null as never, null as never, null as never);
    const n = (mesh.geometry as InstanceType<typeof THREE.InstancedBufferGeometry>).instanceCount;
    const color = mesh.geometry.getAttribute('fxColor')!;
    for (let i = 0; i < n; i++) {
      out.place.push([0, 1, 2, 3].map((k) => place.array[i * 4 + k]!));
      out.color.push([0, 1, 2, 3].map((k) => color.array[i * 4 + k]!));
    }
  });
  return out;
}
const start = async (layers: unknown[]) => runAnimation(resolveDoc(doc(layers)) as never);
const mean = (list: number[][], k: number) => list.reduce((n, p) => n + p[k]!, 0) / list.length;

describe('T-ANIM-107 特效图层', () => {
  it('倒着拖、跳着放、只画一帧，和顺着放的完全一样；换种子才变', async () => {
    for (const kind of FX_KINDS.filter(hasParticles)) {
      const layers = [mover, fx({ kind, target: 'm', prewarm: true, count: 40 }, { y: 40, rotZ: 20 })];
      const run = await start(layers);
      const forward = [0.1, 0.4, 0.9, 1.1].map((t) => particles(run, t));
      expect(forward[1]!.place.length, kind).toBeGreaterThan(5);
      for (const i of [3, 1, 0, 2]) expect(particles(run, [0.1, 0.4, 0.9, 1.1][i]!), kind).toEqual(forward[i]);
      expect(particles(await start(layers), 0.9), kind).toEqual(forward[2]);
      expect(particles(await start([mover, fx({ kind, target: 'm', prewarm: true, count: 40, seed: 9 }, { y: 40, rotZ: 20 })]), 0.4), kind).not.toEqual(forward[1]);
    }
  });

  it('常用粒子：站着不动不扬尘；附魔的字符聚到图层；暴击、水花、图腾在入点迸开', async () => {
    const still = { ...mover, props: { x: 0 } };
    expect(particles(await start([still, fx({ kind: 'step', target: 'm' })]), 1).place).toHaveLength(0);
    expect(particles(await start([mover, fx({ kind: 'step', target: 'm' })]), 1).place.length).toBeGreaterThan(8);
    const glyphs = particles(await start([fx({ kind: 'enchant', count: 200, radius: 300, prewarm: true })]), 1).place.map((p) => Math.hypot(p[0]!, p[1]!, p[2]!));
    expect(Math.max(...glyphs)).toBeLessThanOrEqual(300);
    expect(Math.min(...glyphs)).toBeLessThan(30);
    for (const kind of ['crit', 'splash', 'totem'] as const) {
      const run = await start([fx({ kind, from: 1, emit: 0, count: 40 })]);
      expect(particles(run, 0.9).place, kind).toHaveLength(0);
      expect(particles(run, 1).place, kind).toHaveLength(40);
    }
    const notes = particles(await start([fx({ kind: 'note', count: 30, prewarm: true })]), 1).color.map((c) => c.slice(0, 3).join());
    expect(new Set(notes).size).toBeGreaterThan(notes.length / 2);
  });

  it('爆炸从入点开始，数量照填，寿命过了就没有了', async () => {
    const run = await start([fx({ kind: 'explosion', from: 1, count: 50, life: 1, emit: 0 })]);
    expect(particles(run, 0.9).place).toHaveLength(0);
    expect(particles(run, 1).place).toHaveLength(50);
    expect(particles(run, 2.31).place).toHaveLength(0);
  });

  it('一直冒的特效：空中的数量大致是填的数量，停了以后慢慢没有；一开始就有时不从零冒起', async () => {
    const run = await start([fx({ kind: 'smoke', count: 100, life: 1, emit: 2 })]);
    expect(particles(run, 0).place.length).toBeLessThan(3);
    const n = particles(run, 1.8).place.length;
    expect(n).toBeGreaterThan(80);
    expect(n).toBeLessThan(120);
    expect(particles(run, 3.4).place).toHaveLength(0);
    expect(particles(await start([fx({ kind: 'smoke', count: 100, life: 1, prewarm: true })]), 0).place.length).toBeGreaterThan(80);
  });

  it('粒子留在冒出来的地方：拖尾跟着目标走过的路排开，不跟着一起平移', async () => {
    const run = await start([mover, fx({ kind: 'trail', target: 'm', speed: 0, radius: 0, life: 1, count: 60 }, { y: 100 })]);
    const { place } = particles(run, 3);
    const xs = place.map((p) => p[0]!);
    // 目标每秒走 200：现在在 600，一秒前在 400
    expect(Math.max(...xs)).toBeGreaterThan(590);
    expect(Math.max(...xs)).toBeLessThanOrEqual(600.01);
    expect(Math.min(...xs)).toBeLessThan(420);
    for (const p of place) expect(p[1]).toBeCloseTo(100, 3);
  });

  it('重力往下、负的往上；转动图层改变喷的方向', async () => {
    const at = async (fields: object, props = {}) => particles(await start([fx({ kind: 'sparks', spread: 0, drag: 0, radius: 0, speed: 100, life: 2, ...fields }, props)]), 1.2).place;
    expect(mean(await at({ gravity: 500 }), 1)).toBeLessThan(mean(await at({ gravity: 0 }), 1));
    expect(mean(await at({ gravity: -500 }), 1)).toBeGreaterThan(mean(await at({ gravity: 0 }), 1));
    const side = await at({ gravity: 0 }, { rotZ: -90 });
    expect(mean(side, 0)).toBeGreaterThan(20);
    expect(Math.abs(mean(side, 1))).toBeLessThan(0.01);
  });

  it('场景里的烟受聚光灯和面光照亮：圈外、发光面背后照不到；大面板贴着时接近正对着的一半', async () => {
    const at = async (light: object, x: number, y = 0) => {
      const run = await start([group('s', { composite: true, scene3d: true, camera: { type: 'perspective', fov: 40 } }), { id: 'l', name: 'l', type: 'light', parent: 's', ...light }, fx({ kind: 'smoke', parent: 's', speed: 0, gravity: 0, radius: 0, size: 10, prewarm: true }, { x, y })]);
      const { color } = particles(run, 1);
      expect(color.length).toBeGreaterThan(5);
      return mean(color, 0);
    };
    const full = await at({ kind: 'ambient', props: { intensity: 1 } }, 0);
    const spot = { kind: 'spot', range: 1000, angle: 40, props: { y: 300 } };
    expect(await at(spot, 0) / full).toBeCloseTo(0.5 * (1 - 0.3 ** 2) ** 2, 2);
    expect(await at(spot, 400)).toBe(0);
    const area = (y: number) => ({ kind: 'area', width: 4000, height: 4000, props: { y } });
    expect(await at(area(20), 0) / full).toBeCloseTo(0.5, 1);
    expect(await at(area(2000), 0)).toBeLessThan(await at(area(20), 0) * 0.7);
    expect(await at(area(-20), 0)).toBe(0);
  });

  it('缺省贴图来自资源栈，换了贴图只用那一张', async () => {
    expect((await start([fx({ kind: 'smoke' })])).textures).toEqual([...FX_PARTS.smoke[0]!.frames]);
    expect((await start([fx({ kind: 'explosion', texture: 'minecraft:particle/flame' })])).textures).toEqual(['minecraft:particle/flame']);
    for (const parts of Object.values(FX_PARTS)) {
      expect(new Set(parts.flatMap((p) => p.frames)).size).toBeLessThanOrEqual(16);
      expect(parts.reduce((n, p) => n + p.share, 0)).toBeCloseTo(1);
    }
    expect(Object.keys(FX_FIELDS)).toEqual([...FX_KINDS]);
  });

  it('目标要在同一合成里，不能是自己、调整层；特效不能做复制器', () => {
    const ok = (layers: unknown[]) => AnimationDocSchema.safeParse(raw(layers)).success;
    expect(ok([mover, fx({ target: 'm' })])).toBe(true);
    expect(ok([fx({ target: 'fx' })])).toBe(false);
    expect(ok([fx({ target: 'gone' })])).toBe(false);
    expect(ok([{ id: 'a', name: 'a', type: 'adjust', props: {} }, fx({ target: 'a' })])).toBe(false);
    expect(ok([group('s', { composite: true, scene3d: true }), { ...mover, parent: 's' }, fx({ target: 'm' })])).toBe(false);
    expect(ok([group('s', { composite: true, scene3d: true }), { ...mover, parent: 's' }, fx({ target: 'm', parent: 's' })])).toBe(true);
    expect(ok([fx({ repeat: { mode: 'radial', count: 3 } })])).toBe(false);
    expect(fxTargets(doc([group('s', { composite: true, scene3d: true }), { ...mover, parent: 's' }, mover2, fx()]), 'fx').map((l) => l.id)).toEqual(['s', 'n']);
  });

  it('删掉目标时解除，连同目标一起复制时指向副本', () => {
    const d = doc([mover, fx({ target: 'm' })]);
    const removed = removeLayer(d, 'm')!;
    expect(removed.layers).toHaveLength(1);
    expect(removed.layers[0]).not.toHaveProperty('target');
    const copied = duplicateLayers(d, ['m', 'fx'], ' 2')!.doc;
    const twin = copied.layers.filter((l) => l.type === 'fx' && l.id !== 'fx')[0]!;
    expect(twin).toHaveProperty('target', copied.layers.find((l) => l.type === 'null' && l.id !== 'm')!.id);
  });
});
const mover2 = { id: 'n', name: 'n', type: 'null', props: {} };
