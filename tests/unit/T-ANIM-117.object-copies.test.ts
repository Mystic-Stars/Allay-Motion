// 整个物体画很多份（packages/engine/src/object-copies.ts，T-ANIM-117）：共用网格、姿势各自不同、上限。
import type { InstancedMesh, Mesh } from 'three';
import { describe, expect, it } from 'vitest';
import { AnimationDocSchema, newAnimationDoc } from '../../apps/desktop/src/shared/animation/schema';
import { createObjectCopies } from '../../packages/engine/src/object-copies';
import { runAnimation, THREE } from './helpers/anim-runtime';

const at = (x: number) => new THREE.Matrix4().makeTranslation(x, 0, 0);
/** 一块不透明的、一块半透明的，挂在会动的骨骼上 */
function thing() {
  const object = new THREE.Group();
  const bone = new THREE.Group();
  const [solid, glass] = [new THREE.Mesh(new THREE.BoxGeometry(), new THREE.MeshBasicMaterial()), new THREE.Mesh(new THREE.BoxGeometry(), new THREE.MeshBasicMaterial({ transparent: true }))];
  bone.add(glass);
  object.add(solid, bone);
  return { object, bone, solid, glass };
}
const instances = (o: { children: unknown[] }) => o.children as InstancedMesh[];
const xOf = (m: InstancedMesh, i: number) => {
  const local = new THREE.Matrix4();
  m.getMatrixAt(i, local);
  return local.premultiply(m.matrix).elements[12];
};

describe('T-ANIM-117 整个物体画很多份', () => {
  it('不透明的一次画完，半透明的一份一次；顶点都和原来的共用', () => {
    const { object, solid, glass } = thing();
    const c = createObjectCopies(object, 5, 'thing');
    const [all, ...each] = instances(c.object);
    expect(each).toHaveLength(5);
    expect(all!.geometry.getAttribute('position')).toBe((solid as Mesh).geometry.getAttribute('position'));
    for (const m of each) expect(m.geometry.getAttribute('position')).toBe((glass as Mesh).geometry.getAttribute('position'));
    for (let i = 0; i < 5; i++) c.set(i, at(i * 10), i === 2 ? 0 : 0.5);
    c.commit();
    // 看不见的那份不占位置
    expect(all!.count).toBe(4);
    expect([0, 1, 2, 3].map((i) => xOf(all!, i))).toEqual([0, 10, 30, 40]);
    expect(each.map((m) => m.count)).toEqual([1, 1, 0, 1, 1]);
  });

  it('每一份用 set 那一刻的姿势；藏起来的骨骼不画', () => {
    const { object, bone } = thing();
    let version = 0;
    const c = createObjectCopies(object, 3, 'thing', () => version);
    [1, 2, 3].forEach((x, i) => {
      bone.position.x = x;
      bone.visible = i !== 1;
      version++;
      c.set(i, at(i * 10));
    });
    c.commit();
    const each = instances(c.object).slice(1);
    expect(each.map((m) => m.count)).toEqual([1, 0, 1]);
    expect([xOf(each[0]!, 0), xOf(each[2]!, 0)]).toEqual([1, 23]);
  });

  it('太多时报错，说出多少、上限是多少', () => {
    const big = new THREE.Mesh(new THREE.PlaneGeometry(1, 1, 200, 200), new THREE.MeshBasicMaterial());
    expect(() => createObjectCopies(big, 40, 'structure x')).not.toThrow();
    expect(() => createObjectCopies(big, 100, 'structure x')).toThrow(/100 copies of structure x .*8000000 triangles \(max 4000000\)/);
    big.material.transparent = true;
    expect(() => createObjectCopies(big, 40, 'structure x')).toThrow(/translucent faces/);
    expect(() => createObjectCopies(big, 257, 'structure x')).toThrow(RangeError);
  });

  it('结构和模型图层可以复制，最多 256 份；和碎裂一起用时拒绝；没装的结构照样能播', async () => {
    const parse = (extra: object) => AnimationDocSchema.safeParse({ ...newAnimationDoc('R', 'B'), layers: [{ id: 'a', name: 'A', props: {}, type: 'structure', structure: 'minecraft:test/hut', ...extra }] });
    const model = (extra: object) => AnimationDocSchema.safeParse({ ...newAnimationDoc('R', 'B'), layers: [{ id: 'a', name: 'A', props: {}, type: 'model', model: 'a'.repeat(64), ...extra }] });
    const repeat = { mode: 'grid', cols: 16, rows: 16 };
    expect(parse({ repeat }).success).toBe(true);
    expect(model({ repeat }).success).toBe(true);
    expect(parse({ repeat: { ...repeat, cols: 17 } }).success).toBe(false);
    expect(parse({ repeat, shatter: { at: 1 } }).error?.issues.map((i) => i.message).join()).toMatch(/shatter cannot be combined/);
    const run = await runAnimation(parse({ structure: `user:${'0'.repeat(32)}`, repeat }).data!);
    expect(() => run.instance.update(0.5, {} as never)).not.toThrow();
    // 太多时说出是哪个图层
    const heavy = model({ repeat }).data!;
    const handle = { object: new THREE.Group(), bones: [], animations: [], setPose: () => undefined, copies: () => { throw new RangeError('256 copies of model x are too much to draw'); } };
    await expect(runAnimation(heavy, {}, undefined, { model: async () => handle as never })).rejects.toThrow(/layer a: 256 copies of model x/);
  });
});
