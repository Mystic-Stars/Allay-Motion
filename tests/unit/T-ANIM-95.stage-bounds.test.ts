import { describe, expect, it } from 'vitest';
import { contentBounds } from '../../packages/engine/src/content-bounds';
import { alignLayers } from '../../apps/desktop/src/shared/animation/layer-edit';
import { resolveDoc } from '../../apps/desktop/src/shared/animation/resolve';
import { AnimationDocSchema } from '../../apps/desktop/src/shared/animation/schema';
import { corners, hitTest, layerFrames } from '../../apps/desktop/src/shared/animation/stage-geometry';
import { THREE } from './helpers/anim-runtime';

const linear = () => (x: number) => x;
const doc = (layers: object[], extra: object = {}) => AnimationDocSchema.parse({ kind: 'allay-animation', formatVersion: 2, name: 'T', duration: 2, layers, ...extra });

describe('T-ANIM-95 选框的大小', () => {
  it('没量到之前按字的种类估：中日韩 9 个字体像素宽，其余 6 个；左右对齐时框不以原点为中心', () => {
    const text = (t: string, align = 'center') => layerFrames(resolveDoc(doc([{ id: 't', name: 'T', type: 'text', text: t, size: 10, align, props: {} }])), 0, linear)[0]!;
    expect(text('abcd').halfW).toBe(120);
    expect(text('标题').halfW).toBe(90);
    expect(text('第 2 集').halfW).toBe((9 * 2 + 6 * 3) * 5);
    expect(text('ab', 'left')).toMatchObject({ halfW: 60, midX: 60 });
    expect(corners(text('ab', 'right'))[0]!.x).toBeCloseTo(-120);
  });

  it('量到以后用量到的，点选和对齐也按它', () => {
    const d = doc([{ id: 't', name: 'T', type: 'text', text: 'x', size: 10, props: { x: 100 } }]);
    const measured = { t: { min: [-50, -20, 0], max: [70, 40, 0] } };
    const r = resolveDoc(d);
    const frames = layerFrames(r, 0, linear, 1080, true, measured);
    expect(corners(frames[0]!)).toEqual([{ x: 50, y: 40 }, { x: 170, y: 40 }, { x: 170, y: -20 }, { x: 50, y: -20 }]);
    expect([hitTest(frames, r, 165, 35), hitTest(frames, r, 45, 0)]).toEqual(['t', null]);
    const out = alignLayers(d, ['t'], 'centerX', 0, { width: 1920, height: 1080 }, linear, { raw: d, outer: 0, measured });
    expect('doc' in out && out.doc.layers[0]!.props.x).toBeCloseTo(-10);
  });

  it('引擎量内容：文字按贴图里有颜色的部分，几何按包围盒；同一个 id 合并；自己的位置不算', () => {
    // 8 × 4 的贴图，只有 (2..4, 1..2) 有颜色；四边形 16 × 8
    const data = new Uint8Array(8 * 4 * 4);
    for (const [x, y] of [[2, 1], [3, 1], [4, 2]] as const) data[(y * 8 + x) * 4 + 3] = 255;
    const map = new THREE.DataTexture(data, 8, 4);
    const mesh = new THREE.Mesh(new THREE.PlaneGeometry(16, 8), new THREE.MeshBasicMaterial({ map }));
    const holder = new THREE.Object3D();
    holder.position.set(500, 500, 0);
    holder.add(mesh);
    const solid = new THREE.Object3D();
    const cube = new THREE.Mesh(new THREE.BoxGeometry(2, 4, 6), new THREE.MeshBasicMaterial());
    cube.position.y = 2;
    solid.add(cube);
    const empty = new THREE.Object3D();
    expect(contentBounds([{ id: 't', object: holder }, { id: 's', object: solid }, { id: 'none', object: empty }])).toEqual({
      t: { min: [-4, -2, 0], max: [2, 2, 0] },
      s: { min: [-1, 0, -3], max: [1, 4, 3] },
    });
    expect(contentBounds([{ id: 't', object: holder }, { id: 't', object: holder, offset: new THREE.Matrix4().makeTranslation(20, 0, 0) }]).t).toEqual({ min: [-4, -2, 0], max: [22, 2, 0] });
  });
});
