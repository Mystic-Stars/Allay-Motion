// 整个物体画很多份（packages/engine/src/object-copies.ts，T-ANIM-120）：共用网格、姿势各自不同、上限。
import { describe, expect, it } from 'vitest';
import { AnimationDocSchema, newAnimationDoc } from '../../apps/desktop/src/shared/animation/schema';
import { createObjectCopies } from '../../packages/engine/src/object-copies';
import { runAnimation, THREE } from './helpers/anim-runtime';

type InstancedMesh = InstanceType<typeof THREE.InstancedMesh>;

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

describe('T-ANIM-120 整个物体画很多份', () => {
  it('不透明的一次画完，半透明的一份一次；顶点都和原来的共用', () => {
    const { object, solid, glass } = thing();
    const c = createObjectCopies(object, 5, 'thing');
    const [all, ...each] = instances(c.object);
    expect(each).toHaveLength(5);
    expect(all!.geometry.getAttribute('position')).toBe(solid.geometry.getAttribute('position'));
    for (const m of each) expect(m.geometry.getAttribute('position')).toBe(glass.geometry.getAttribute('position'));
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

  it('T-ANIM-156 镜像的：位置不变，翻转放在整组上，正反面才对', () => {
    const c = createObjectCopies(thing().object, 3, 'thing');
    const all = instances(c.object)[0]!;
    const put = (sx: number) => {
      for (let i = 0; i < 3; i++) c.set(i, at(i * 10 + 5).scale(new THREE.Vector3(sx, 2, 1)));
      c.commit();
      expect([0, 1, 2].map((i) => xOf(all, i))).toEqual([5, 15, 25]);
      const one = new THREE.Matrix4();
      all.getMatrixAt(1, one);
      expect(one.determinant()).toBeGreaterThan(0);
      expect(Math.sign(all.matrix.determinant())).toBe(Math.sign(sx));
      expect(one.premultiply(all.matrix).elements[0]).toBeCloseTo(sx);
    };
    for (const sx of [-1.5, 1.5, -1]) put(sx);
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
    expect(() => run.instance.update(0.5)).not.toThrow();
    // 太多时说出是哪个图层
    const heavy = model({ repeat }).data!;
    const handle = { object: new THREE.Group(), bones: [], animations: [], setPose: () => undefined, copies: () => { throw new RangeError('256 copies of model x are too much to draw'); } };
    await expect(runAnimation(heavy, {}, undefined, { model: async () => handle as never })).rejects.toThrow(/layer a: 256 copies of model x/);
  });

  it('编辑器量骨骼末端时，第一份的位置带着复制器的偏移和自己的时刻', async () => {
    const doc = AnimationDocSchema.parse({ ...newAnimationDoc('R', 'B'), layers: [{ id: 'm', name: 'M', type: 'model', model: 'a'.repeat(64), size: 10, props: { x: { keys: [{ t: 0, v: 0, ease: 'linear' }, { t: 1, v: 100 }] } }, repeat: { mode: 'grid', cols: 3, rows: 1, spacing: { x: 200, y: 0 }, stagger: 0.25, order: 'reverse' } }] });
    const { object } = thing();
    const handle = { object, bones: [], animations: [], setPose: () => undefined, copies: (n: number) => createObjectCopies(object, n, 'thing') };
    const run = await runAnimation(doc, {}, undefined, { model: async () => handle as never });
    run.instance.update(1);
    const local = (object.parent!.userData.local as () => InstanceType<typeof THREE.Matrix4>)().elements;
    // 倒序：第一份晚 0.5 秒；三份居中，第一份在 −200
    expect(local[12]).toBeCloseTo(-150);
    expect(local[0]).toBeCloseTo(10);
  });
});
