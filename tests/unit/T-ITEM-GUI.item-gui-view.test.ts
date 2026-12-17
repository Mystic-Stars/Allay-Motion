// T-ITEM-GUI：物品栏里的方块物品（ItemHandle.kind、single({ view: 'gui' })，docs/04-templates.md 4.5）。
// 只测几何、朝向和面明暗；像素级的确定性由引擎测试 T-ITEM-GUI-ENG（tests/engine/m2.spec.ts）管。
import { createRequire } from 'node:module';
import { pathToFileURL } from 'node:url';
import { describe, expect, it } from 'vitest';
import { FACES, type Face } from '../../packages/assets/src/index';
import { createBlockHandle, FACE_SHADE, GUI_BLOCK_ROTATION_DEG, GUI_BLOCK_SCALE, GUI_FACE_SHADE } from '../../packages/engine/src/blocks';
import { createItemHandle } from '../../packages/engine/src/items';
import { EngineResources } from '../../packages/engine/src/resources';
import type { SetupContext } from '../../packages/template-sdk/src/index';

// three 是引擎包的依赖、不在仓库根目录：从引擎包解析（同 T-ANIM-1），和引擎代码用同一份模块
const THREE = (await import(pathToFileURL(createRequire(new URL('../../packages/engine/package.json', import.meta.url)).resolve('three')).href)) as SetupContext['THREE'];
type Mesh = InstanceType<typeof THREE.Mesh>;
type Geometry = Mesh['geometry'];

const NORMALS: Record<Face, [number, number, number]> = {
  up: [0, 1, 0], down: [0, -1, 0], north: [0, 0, -1], south: [0, 0, 1], east: [1, 0, 0], west: [-1, 0, 0],
};

function guiRotation(): InstanceType<typeof THREE.Euler> {
  const [x, y, z] = GUI_BLOCK_ROTATION_DEG.map(THREE.MathUtils.degToRad) as [number, number, number];
  return new THREE.Euler(x, y, z, 'XYZ');
}

/**
 * 按游戏界面里 3D 物品的光照推一遍面明暗：light.glsl（26.1.2 jar 里核对过）的
 * min(1, (max(0, L0·n) + max(0, L1·n)) × 0.6 + 0.4)。两盏光的方向和光矩阵是凭记忆的（docs/decisions.md）：
 * L0 = (0.2, 1, −0.7)、L1 = (−0.2, 1, 0.7) 归一化，经 rotateYXZ(1.0821041, 3.2375858, 0)·rotateYXZ(−0.3926991, 2.3561945, 0)。
 */
function derivedGuiShade(face: Face): number {
  const light = (x: number, y: number, z: number) =>
    new THREE.Vector3(x, y, z).normalize()
      .applyEuler(new THREE.Euler(2.3561945, -0.3926991, 0, 'YXZ'))
      .applyEuler(new THREE.Euler(3.2375858, 1.0821041, 0, 'YXZ'));
  const l0 = light(0.2, 1, -0.7);
  const l1 = light(-0.2, 1, 0.7);
  const n = new THREE.Vector3(...NORMALS[face]).applyEuler(guiRotation());
  return Math.min(1, (Math.max(0, l0.dot(n)) + Math.max(0, l1.dot(n))) * 0.6 + 0.4);
}

/** 假资源栈：每张贴图都是 16×16 不透明的单色图（物品要像素数据来挤出网格） */
function fakeResources(missing: readonly string[] = []): EngineResources {
  return new EngineResources(async (kind, id) => {
    if (kind !== 'texture' || missing.includes(id)) return null;
    const data = new Uint8Array(16 * 16 * 4).fill(255);
    return { kind: 'rgba', width: 16, height: 16, data };
  }, () => undefined);
}

function srgbToLinear(c: number): number {
  return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
}

/** 几何体里某个面的顶点色的 R 分量。每个面是连续的 4 个顶点，按四个角的中点判断是哪个面 */
function faceShadeR(geometry: Geometry, face: Face): number[] {
  const pos = geometry.getAttribute('position');
  const col = geometry.getAttribute('color');
  const [nx, ny, nz] = NORMALS[face];
  const out: number[] = [];
  for (let q = 0; q < pos.count; q += 4) {
    let d = 0;
    for (let i = q; i < q + 4; i++) d += (pos.getX(i) * nx + pos.getY(i) * ny + pos.getZ(i) * nz) / 4;
    if (d > 0.49) for (let i = q; i < q + 4; i++) out.push(col.getX(i));
  }
  return out;
}

describe('T-ITEM-GUI 物品栏里的方块物品', () => {
  it('T-ITEM-GUI-1 面明暗和按游戏光照推出来的一致（4 位小数）；看得见的三面是顶、东（左）、北（右）', () => {
    for (const face of FACES) expect(GUI_FACE_SHADE[face]).toBeCloseTo(derivedGuiShade(face), 4);
    const visible = FACES.filter((face) => new THREE.Vector3(...NORMALS[face]).applyEuler(guiRotation()).z > 0);
    expect(visible.sort()).toEqual(['east', 'north', 'up']);
    const screenX = (face: Face) => new THREE.Vector3(...NORMALS[face]).applyEuler(guiRotation()).x;
    expect(screenX('east')).toBeLessThan(0);
    expect(screenX('north')).toBeGreaterThan(0);
    // 顶最亮、左比右亮
    expect(GUI_FACE_SHADE.up).toBeGreaterThan(GUI_FACE_SHADE.east);
    expect(GUI_FACE_SHADE.east).toBeGreaterThan(GUI_FACE_SHADE.north);
  });

  it('T-ITEM-GUI-2 kind：方块 ID 是 block，物品目录里的和不认识的是 item', async () => {
    const res = fakeResources();
    const warnings: string[] = [];
    const warn = (m: string) => warnings.push(m);
    expect((await createItemHandle(res, 'minecraft:stone', warn)).kind).toBe('block');
    expect((await createItemHandle(res, 'minecraft:diamond', warn)).kind).toBe('item');
    expect((await createItemHandle(res, 'minecraft:not_an_item', warn)).kind).toBe('item');
    expect((await createItemHandle(res, 'minecraft:grass_block', warn, true))?.kind).toBe('block');
    expect(warnings).toEqual(['item minecraft:not_an_item is not in the item catalog; a placeholder is used']);
  });

  it('T-ITEM-GUI-3 方块的 gui 视角：Group 里一个按 display.gui 转、缩到 0.625 的立方体，面明暗用界面光照', async () => {
    const item = await createItemHandle(fakeResources(), 'minecraft:stone', () => undefined);
    const gui = item.single({ view: 'gui' });
    expect(gui).toBeInstanceOf(THREE.Group);
    expect(gui.position.toArray()).toEqual([0, 0, 0]);
    expect(gui.scale.toArray()).toEqual([1, 1, 1]);
    expect(gui.children).toHaveLength(1);
    const mesh = gui.children[0] as Mesh;
    expect(mesh.scale.toArray()).toEqual([GUI_BLOCK_SCALE, GUI_BLOCK_SCALE, GUI_BLOCK_SCALE]);
    expect(mesh.rotation.order).toBe('XYZ');
    expect([mesh.rotation.x, mesh.rotation.y, mesh.rotation.z]).toEqual(GUI_BLOCK_ROTATION_DEG.map(THREE.MathUtils.degToRad));
    for (const face of FACES) {
      const r = faceShadeR(mesh.geometry, face);
      expect(r.length).toBeGreaterThan(0);
      for (const v of r) expect(v).toBeCloseTo(srgbToLinear(GUI_FACE_SHADE[face]), 6);
    }
    // 转完缩完的包围盒落在格子（边长 1）里：宽 0.625·√2，高 0.625·(cos30° + √2·sin30°)
    const box = new THREE.Box3().setFromObject(gui);
    const size = box.getSize(new THREE.Vector3());
    expect(size.x).toBeCloseTo(0.625 * Math.SQRT2, 5);
    expect(size.y).toBeCloseTo(0.625 * (Math.cos(Math.PI / 6) + Math.SQRT2 * 0.5), 5);
    expect(size.y).toBeLessThan(1);
  });

  it('T-ITEM-GUI-4 默认视角不变：方块同 BlockHandle.single()（世界里的面明暗），平面物品两种视角相同；不认识的视角抛 TypeError', async () => {
    const res = fakeResources();
    const warn = () => undefined;
    const block = await createItemHandle(res, 'minecraft:stone', warn);
    const model = block.single() as Mesh;
    const explicit = block.single({ view: 'model' }) as Mesh;
    const reference = (await createBlockHandle(res, 'minecraft:stone', undefined, warn)).single() as Mesh;
    for (const m of [model, explicit]) {
      expect(m).toBeInstanceOf(THREE.Mesh);
      expect(m.rotation.toArray().slice(0, 3)).toEqual([0, 0, 0]);
      for (const name of ['position', 'uv', 'color'] as const) {
        expect(Array.from(m.geometry.getAttribute(name).array)).toEqual(Array.from(reference.geometry.getAttribute(name).array));
      }
    }
    for (const face of FACES) for (const v of faceShadeR(model.geometry, face)) expect(v).toBeCloseTo(srgbToLinear(FACE_SHADE[face]), 6);

    const diamond = await createItemHandle(res, 'minecraft:diamond', warn);
    const flat = diamond.single() as Mesh;
    const flatGui = diamond.single({ view: 'gui' }) as Mesh;
    expect(Array.from(flatGui.geometry.getAttribute('position').array)).toEqual(Array.from(flat.geometry.getAttribute('position').array));
    expect(() => diamond.single({ view: 'side' as 'gui' })).toThrow(TypeError);
    expect(() => block.single({ view: 'side' as 'gui' })).toThrow(TypeError);
  });
});
