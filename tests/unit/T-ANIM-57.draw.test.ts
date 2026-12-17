import { describe, expect, it } from 'vitest';
import { propValue } from '../../apps/desktop/src/shared/animation/edit';
import { resolveDoc } from '../../apps/desktop/src/shared/animation/resolve';
import { AnimationDocSchema, newAnimationDoc, parseAnimation, serializeAnimation } from '../../apps/desktop/src/shared/animation/schema';
import { runAnimation, type THREE } from './helpers/anim-runtime';

const linear = () => (x: number) => x;
const draw = { keys: [{ t: 0, v: 0 }, { t: 1, v: 1 }] };
const doc = (...layers: unknown[]) => AnimationDocSchema.parse({ ...newAnimationDoc('Draw'), duration: 1, layers });

type Mesh = InstanceType<typeof THREE.Mesh>;
function meshes(scene: InstanceType<typeof THREE.Scene>): Mesh[] {
  const out: Mesh[] = [];
  scene.traverse((o) => {
    if ((o as Mesh).isMesh) out.push(o as Mesh);
  });
  return out;
}
/** 几何在 x 方向实际画出的范围（按绘制区间里的顶点） */
function spanX(m: Mesh): [number, number] {
  const g = m.geometry;
  const pos = g.attributes.position!;
  const index = g.index;
  const count = Math.min(g.drawRange.count, index ? index.count : pos.count);
  let lo = Infinity;
  let hi = -Infinity;
  for (let i = g.drawRange.start; i < g.drawRange.start + count; i++) {
    const v = index ? index.getX(i) : i;
    lo = Math.min(lo, pos.getX(v));
    hi = Math.max(hi, pos.getX(v));
  }
  return [Math.round(lo * 1000) / 1000 + 0, Math.round(hi * 1000) / 1000 + 0];
}

describe('T-ANIM-57 描边绘制', () => {
  it('draw 是普通属性：缺省 1，可加关键帧，保存往返不变', () => {
    const d = doc({ id: 'l', name: 'l', type: 'line', width: 400, height: 12, props: { draw } });
    expect(propValue({ props: {} }, 'draw', 0.3, linear)).toBe(1);
    expect(propValue(resolveDoc(d).layers[0]!, 'draw', 0.25, linear)).toBe(0.25);
    const back = parseAnimation(serializeAnimation(d));
    expect(back.ok && back.doc.layers[0]!.props.draw).toEqual(draw);
  });

  it('线从左端画出，跳帧、倒放结果相同，画全时换回原几何', async () => {
    const r = await runAnimation(doc({ id: 'l', name: 'l', type: 'line', width: 400, height: 12, props: { draw } }));
    const [line] = meshes(r.scene);
    const at = (t: number) => {
      r.instance.update(t);
      return spanX(line!);
    };
    const full = line!.geometry;
    const forward = [0.25, 0.5, 0.75].map(at);
    expect(forward).toEqual([[-200, -100], [-200, 0], [-200, 100]]);
    expect([0.75, 0.25, 0.5].map(at)).toEqual([forward[2], forward[0], forward[1]]);
    at(1);
    expect(line!.geometry).toBe(full);
    r.instance.update(0);
    expect(line!.geometry.attributes.position!.count).toBe(0);
  });

  it('矩形的描边沿轮廓按弧长画出，填充始终完整；没有描边时不受影响', async () => {
    const r = await runAnimation(doc({ id: 'r', name: 'r', type: 'rect', width: 200, height: 100, stroke: { color: '#FFFFFF', width: 10 }, props: { draw } }));
    const [fill, ring] = meshes(r.scene);
    const fillGeometry = fill!.geometry;
    const ringGeometry = ring!.geometry;
    r.instance.update(0.5);
    expect(fill!.geometry).toBe(fillGeometry);
    expect(ring!.geometry).not.toBe(ringGeometry);
    // 周长 600，起点在左下角逆时针：一半是走完底边（200）再走完右边（100）
    expect(ring!.geometry.drawRange.count).toBe(128 * 6);
    expect(spanX(ring!)).toEqual([-100, 100]);
    // 每个三角形都是逆时针（正面），单面材质不会剔除
    const strip = ring!.geometry;
    const p = strip.attributes.position!;
    for (let i = 0; i < strip.drawRange.count; i += 3) {
      const [a, b, c] = [0, 1, 2].map((k) => strip.index!.getX(i + k));
      const cross = (p.getX(b!) - p.getX(a!)) * (p.getY(c!) - p.getY(a!)) - (p.getY(b!) - p.getY(a!)) * (p.getX(c!) - p.getX(a!));
      expect(cross).toBeGreaterThanOrEqual(0);
    }
    r.instance.update(1 / 6);
    expect(spanX(ring!)).toEqual([-100, 0]);
    r.instance.update(1);
    expect(ring!.geometry).toBe(ringGeometry);

    const plain = await runAnimation(doc({ id: 'p', name: 'p', type: 'rect', width: 200, height: 100, props: { draw } }));
    const [only] = meshes(plain.scene);
    const g = only!.geometry;
    plain.instance.update(0.5);
    expect(meshes(plain.scene)).toHaveLength(1);
    expect(only!.geometry).toBe(g);
  });
});
