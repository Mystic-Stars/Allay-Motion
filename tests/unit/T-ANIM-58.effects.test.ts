import { describe, expect, it } from 'vitest';
import { hitTest, layerFrames } from '../../apps/desktop/src/shared/animation/stage-geometry';
import { resolveDoc } from '../../apps/desktop/src/shared/animation/resolve';
import { AnimationDocSchema, newAnimationDoc, parseAnimation, serializeAnimation } from '../../apps/desktop/src/shared/animation/schema';
import { runAnimation, type THREE } from './helpers/anim-runtime';

type Object3D = InstanceType<typeof THREE.Object3D>;
const linear = () => (x: number) => x;
const rect = (id: string, fields: Record<string, unknown> = {}) => ({ id, name: id, type: 'rect', width: 100, height: 100, props: {}, ...fields });
const doc = (...layers: unknown[]) => AnimationDocSchema.parse({ ...newAnimationDoc('Effects'), duration: 1, layers });

/** 有效果设置的显示平面（替身把 setEffects 的参数记在 userData 上） */
function surfaces(root: Object3D): Object3D[] {
  const out: Object3D[] = [];
  root.traverse((o) => {
    if (o.userData.effects) out.push(o);
  });
  return out;
}
/** 第 n 个形状网格（按加入顺序）所在的显示平面；直接在根场景时为 null */
function holderOf(mesh: Object3D, all: Object3D[]): Object3D | null {
  for (let p = mesh.parent; p; p = p.parent) if (all.includes(p)) return p;
  return null;
}

describe('T-ANIM-58 模糊、发光与调整层', () => {
  it('整组合成按自己的时刻设模糊、发光和发光半径', async () => {
    const d = doc(
      { id: 'g', name: 'g', type: 'group', composite: true, glowRadius: 40, props: { blur: { keys: [{ t: 0, v: 0 }, { t: 1, v: 100 }] }, glow: 1.5 } },
      rect('a', { parent: 'g' }),
    );
    const r = await runAnimation(d);
    r.instance.update(0.5);
    const [surface] = surfaces(r.scene);
    expect(surface!.userData.effects).toMatchObject({ blur: 50, glow: 1.5, glowRadius: 40 });
    r.instance.update(0.25);
    expect(surface!.userData.effects).toMatchObject({ blur: 25, glow: 1.5, glowRadius: 40 });
    // 调色与投影（T-ANIM-64）缺省全关
    expect(surface!.userData.effects).toMatchObject({ brightness: 0, contrast: 0, hue: 0, saturation: 0, tint: 0, shadow: 0 });
  });

  it('调整层把同一合成里画在它下面的图层收进自己的合成，上面的照常；效果只在可见区间里、乘不透明度', async () => {
    const d = doc(
      rect('a'),
      rect('b'),
      { id: 'fx', name: 'fx', type: 'adjust', from: 0.5, props: { blur: 30, glow: 2, opacity: 0.5 } },
      rect('c'),
      { id: 'fx2', name: 'fx2', type: 'adjust', props: { blur: 10 } },
    );
    const r = await runAnimation(d);
    r.instance.update(0.75);
    const all = surfaces(r.scene);
    expect(all).toHaveLength(2);
    const meshes: Object3D[] = [];
    r.scene.traverse((o) => {
      if ((o as { isMesh?: boolean }).isMesh) meshes.push(o);
    });
    const fx = all.find((s) => s.userData.effects.glow > 0)!;
    const fx2 = all.find((s) => s !== fx)!;
    expect(fx.userData.effects).toMatchObject({ blur: 15, glow: 1, glowRadius: 24 });
    expect(fx2.userData.effects).toMatchObject({ blur: 10, glow: 0, glowRadius: 24 });
    // a、b 在 fx 里；c 在 fx2 里；fx 的显示平面也在 fx2 里（两个调整层叠加）
    expect(meshes.map((m) => holderOf(m, all))).toEqual([fx, fx, fx2]);
    expect(holderOf(fx, all)).toBe(fx2);
    expect(holderOf(fx2, all)).toBeNull();
    r.instance.update(0.25);
    expect(fx.userData.effects).toMatchObject({ blur: 0, glow: 0, glowRadius: 24 });
    expect(fx.visible).toBe(true);
  });

  it('隐藏调整层时效果关掉；格式校验：调整层不能当父级、不能当遮罩源、不能有父级；保存往返不变', async () => {
    const hidden = await runAnimation(doc(rect('a'), { id: 'fx', name: 'fx', type: 'adjust', hidden: true, props: { blur: 30 } }));
    hidden.instance.update(0.5);
    expect(surfaces(hidden.scene)[0]!.userData.effects).toMatchObject({ blur: 0, glow: 0, glowRadius: 24 });
    const parse = (...layers: unknown[]) => AnimationDocSchema.safeParse({ ...newAnimationDoc('x'), layers });
    expect(parse({ id: 'fx', name: 'fx', type: 'adjust', props: {} }, rect('a', { parent: 'fx' })).success).toBe(false);
    expect(parse({ id: 'fx', name: 'fx', type: 'adjust', props: {} }, rect('a', { matte: { source: 'fx' } })).success).toBe(false);
    expect(parse({ id: 'fx', name: 'fx', type: 'adjust', repeat: { mode: 'grid', cols: 2, rows: 1 }, props: {} }).success).toBe(false);
    // 父级决定它在哪个合成里
    expect(parse({ id: 'g', name: 'g', type: 'group', composite: true, props: {} }, rect('a', { parent: 'g' }), { id: 'fx', name: 'fx', type: 'adjust', parent: 'g', props: {} }).success).toBe(true);
    const d = doc(rect('a'), { id: 'fx', name: 'fx', type: 'adjust', glowRadius: 12, props: { glow: { keys: [{ t: 0, v: 0 }, { t: 1, v: 2 }] } } });
    const back = parseAnimation(serializeAnimation(d));
    expect(back.ok && back.doc).toEqual(d);
  });

  it('舞台点选跳过调整层，下面的图层照常选中', () => {
    const d = doc(rect('a'), { id: 'fx', name: 'fx', type: 'adjust', props: { blur: 30 } });
    const resolved = resolveDoc(d);
    expect(hitTest(layerFrames(resolved, 0.5, linear), resolved, 0, 0)).toBe('a');
  });

  it('整组合成里的调整层只收同一合成里在它下面的图层', async () => {
    const d = doc(
      rect('outside'),
      { id: 'g', name: 'g', type: 'group', composite: true, props: {} },
      rect('a', { parent: 'g' }),
      { id: 'fx', name: 'fx', type: 'adjust', parent: 'g', props: { blur: 5 } },
      rect('b', { parent: 'g' }),
    );
    const r = await runAnimation(d);
    r.instance.update(0.5);
    const all = surfaces(r.scene);
    const fx = all.find((s) => s.userData.effects.blur === 5)!;
    const group = all.find((s) => s !== fx)!;
    const meshes: Object3D[] = [];
    r.scene.traverse((o) => {
      if ((o as { isMesh?: boolean }).isMesh) meshes.push(o);
    });
    expect(meshes.map((m) => holderOf(m, all))).toEqual([null, fx, group]);
    expect(holderOf(fx, all)).toBe(group);
  });
});
