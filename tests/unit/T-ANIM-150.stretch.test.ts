// 分轴缩放和挤压拉伸（docs/animation-editor.md 3.3，T-ANIM-150）：画面上的框和点选跟着变形
import { describe, expect, it } from 'vitest';
import { shownProps } from '../../apps/desktop/src/renderer/features/animation/InspectorFields';
import { resolveDoc } from '../../apps/desktop/src/shared/animation/resolve';
import { ANIMATION_FORMAT_VERSION, AnimationDocSchema, BONE_PROPS, type Layer } from '../../apps/desktop/src/shared/animation/schema';
import { corners, hitTest, layerFrames, localPoint, stretchOf } from '../../apps/desktop/src/shared/animation/stage-geometry';

const ease = (_e: unknown, p: number) => p;
const doc = (layers: object[]) => resolveDoc(AnimationDocSchema.parse({ kind: 'allay-animation', formatVersion: ANIMATION_FORMAT_VERSION, name: 'x', duration: 2, layers }));
const frame = (layers: object[], i = 0) => layerFrames(doc(layers), 0, ease as never)[i]!;
const rect = (props: object, more: object = {}) => ({ id: 'r', name: 'r', type: 'rect', width: 200, height: 100, props, ...more });
const size = (f: ReturnType<typeof frame>) => {
  const [a, b, c] = corners(f);
  return [Math.hypot(b!.x - a!.x, b!.y - a!.y), Math.hypot(c!.x - b!.x, c!.y - b!.y)];
};

describe('T-ANIM-150 拉伸', () => {
  it('三个方向各乘各的；挤压拉伸不改变体积，1 是原样', () => {
    const at = (p: object) => stretchOf((k) => ({ scaleX: 1, scaleY: 1, scaleZ: 1, stretch: 1, ...p })[k]);
    expect(at({})).toEqual([1, 1, 1]);
    expect(at({ scaleX: 2, scaleZ: 0.5 })).toEqual([2, 1, 0.5]);
    for (const stretch of [0.3, 0.7, 1.6, 4]) expect(at({ stretch }).reduce((n, v) => n * v)).toBeCloseTo(1, 10);
    expect(at({ stretch: 0 }).every(Number.isFinite)).toBe(true);
  });

  it('框跟着拉伸，先拉伸再旋转，乘在 scale 上；子图层跟着父级', () => {
    const close = (a: number[], b: number[]) => a.forEach((v, i) => expect(v).toBeCloseTo(b[i]!, 6));
    close(size(frame([rect({ scale: 2, scaleX: 1.5, scaleY: 0.5 })])), [600, 100]);
    close(size(frame([rect({ stretch: 4, rotZ: 30 })])), [100, 400]);
    close(size(frame([{ id: 'g', name: 'g', type: 'group', props: { scaleY: 3 } }, rect({}, { parent: 'g' })], 1)), [200, 300]);
    // 有厚度的转过 90 度，露出来的宽是原来的厚
    const block = (props: object) => size(frame([{ id: 'b', name: 'b', type: 'block', block: 'minecraft:stone', size: 100, props: { rotX: 0, ...props } }]));
    close(block({ rotY: 90, scaleX: 3 }), [100, 100]);
    close(block({ rotY: 90, scaleZ: 3 }), [300, 100]);
  });

  it('点选和拖旋转用的坐标对得上', () => {
    const d = doc([rect({ scaleX: 2, scaleY: 0.5 })]);
    const f = layerFrames(d, 0, ease as never);
    expect(hitTest(f, d, 190, 0)).toBe('r');
    expect(hitTest(f, d, 0, 40)).toBeNull();
    const spun = frame([rect({ scaleX: 2, scaleY: 0.5, rotZ: 40 })]);
    const p = localPoint(spun, 100, 0)!;
    expect((Math.atan2(p.y * spun.aspect, p.x) * 180) / Math.PI).toBeCloseTo(-40, 6);
  });

  it('检查器：没有厚度的图层不列 Z；骨骼也有', () => {
    const shown = (l: object) => shownProps(l as Layer);
    expect(shown(rect({}))).toEqual(expect.arrayContaining(['scaleX', 'scaleY', 'stretch']));
    expect(shown(rect({}))).not.toContain('scaleZ');
    expect(shown({ type: 'player' })).toContain('scaleZ');
    expect(BONE_PROPS).toEqual(expect.arrayContaining(['scaleX', 'scaleY', 'scaleZ', 'stretch']));
  });
});
