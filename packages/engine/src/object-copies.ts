// 把一整个物体（结构、用户的模型）画很多份：StructureMesh.copies()、ModelHandle.copies()（docs/04-templates.md 4.5）。
//
// 网格和贴图只有一份。不透明、镂空的面按材质各一组实例；半透明的面要由远到近画，每一份单独一次绘制，
// 但顶点仍是共用的，只有排序用的下标各有一份。
// 淡入淡出用有序抖动丢片元，不混合：整个物体混合会透出里面的面。
import type { ObjectCopies } from '@allay/template-sdk';
import * as THREE from 'three';
import { COPY_FADE_LINE, litKindOf, originalCompile, registerLit } from './lighting';
import { groupLines, lineKeyOf } from './look-lines';
import { layerOf, markLayer } from './shaders/scene';
import { sortTranslucent } from './structure-mesh';

export const MAX_OBJECT_COPIES = 256;
/** 所有份加起来最多多少个三角形、每帧要排序的半透明面、绘制调用 */
export const MAX_COPIED_TRIANGLES = 4_000_000;
export const MAX_COPIED_SORTED_FACES = 100_000;
export const MAX_COPIED_DRAWS = 2048;

const FADE = /* glsl */ `flat varying float vCopyOpacity;
const float COPY_BAYER[16] = float[16](0.0, 8.0, 2.0, 10.0, 12.0, 4.0, 14.0, 6.0, 3.0, 11.0, 1.0, 9.0, 15.0, 7.0, 13.0, 5.0);
void copyFade(float k) {
  ivec2 p = ivec2(gl_FragCoord.xy) % 4;
  if (k < 1.0 && k < (COPY_BAYER[p.y * 4 + p.x] + 0.5) / 16.0) discard;
}
`;

function replace(source: string, from: string, to: string): string {
  if (!source.includes(from)) throw new Error(`cannot draw copies: shader has no "${from}"`);
  return source.replace(from, () => to);
}

/** 材质的一份，多一个逐实例的不透明度 */
function copyMaterial(base: THREE.Material): THREE.Material {
  let m: THREE.Material;
  if (base instanceof THREE.ShaderMaterial) {
    // 统一变量共用：clone 会把贴图也复制一份
    const uniforms = base.uniforms;
    base.uniforms = {};
    m = base.clone();
    base.uniforms = uniforms;
    (m as THREE.ShaderMaterial).uniforms = { ...uniforms };
  } else m = base.clone();
  const { compile, key } = originalCompile(base);
  m.onBeforeCompile = (shader, renderer) => {
    compile.call(m, shader, renderer);
    shader.vertexShader = replace(`attribute float instanceOpacity;\nflat varying float vCopyOpacity;\n${shader.vertexShader}`, 'void main() {', 'void main() {\n  vCopyOpacity = instanceOpacity;');
    shader.fragmentShader = replace(FADE + shader.fragmentShader, 'void main() {', `void main() {\n  ${COPY_FADE_LINE}`);
  };
  m.customProgramCacheKey = () => `${key}|allay-copies`;
  const kind = litKindOf(base);
  if (kind) registerLit(m, kind);
  groupLines(lineKeyOf(base), m);
  return m;
}

/** 和原来的几何共用顶点；下标、逐实例的不透明度是自己的 */
function shareGeometry(from: THREE.BufferGeometry, opacity: THREE.InstancedBufferAttribute, ownIndex: boolean): THREE.BufferGeometry {
  const g = new THREE.BufferGeometry();
  for (const [name, attribute] of Object.entries(from.attributes)) g.setAttribute(name, attribute);
  g.setIndex(ownIndex ? (from.index?.clone() ?? null) : from.index);
  g.setAttribute('instanceOpacity', opacity);
  g.userData = from.userData;
  if (!from.boundingSphere) from.computeBoundingSphere();
  g.boundingSphere = from.boundingSphere!.clone();
  return g;
}

interface Source {
  mesh: THREE.Mesh;
  /** 每一份的矩阵、画不画 */
  matrices: Float32Array;
  shown: Uint8Array;
  /** 不透明的：所有份一组实例；半透明的：每份一个 */
  batches: { mesh: THREE.InstancedMesh; opacity: THREE.InstancedBufferAttribute }[];
  sorted: boolean;
}

const facesOf = (g: THREE.BufferGeometry): number => (g.index ? g.index.count : g.getAttribute('position').count) / 3;

/** object 现在的样子画 count 份。what 是报错时怎么称呼它；version 变了说明 object 里面动过（换了姿势） */
export function createObjectCopies(object: THREE.Object3D, count: number, what: string, version: () => number = () => 0): ObjectCopies {
  if (!Number.isInteger(count) || count < 1 || count > MAX_OBJECT_COPIES) throw new RangeError(`copies must be 1 to ${MAX_OBJECT_COPIES}`);
  const meshes: THREE.Mesh[] = [];
  object.traverse((o) => void (o instanceof THREE.Mesh && meshes.push(o as THREE.Mesh)));
  let [triangles, sortedFaces, draws] = [0, 0, 0];
  for (const m of meshes) {
    const faces = facesOf(m.geometry);
    const sorted = (m.material as THREE.Material).transparent;
    triangles += faces * count;
    if (sorted) sortedFaces += (faces / 2) * count;
    draws += sorted ? count : 1;
  }
  const over = (n: number, max: number, unit: string) => {
    if (n > max) throw new RangeError(`${count} copies of ${what} are too much to draw: ${n} ${unit} (max ${max}); use fewer copies or something smaller`);
  };
  over(triangles, MAX_COPIED_TRIANGLES, 'triangles');
  over(sortedFaces, MAX_COPIED_SORTED_FACES, 'translucent faces');
  over(draws, MAX_COPIED_DRAWS, 'draw calls');

  const group = new THREE.Group();
  group.name = 'copies';
  // 画贴图时只转原来那一份（paint.ts）
  group.userData.copies = true;
  const layer = layerOf(object);
  if (layer) markLayer(group, layer.layer, layer.id, { blockAt: layer.blockAt, centerAt: layer.centerAt });

  const materials = new Map<THREE.Material, THREE.Material>();
  const sources = meshes.map((mesh): Source => {
    if (Array.isArray(mesh.material)) throw new TypeError('copies need one material per mesh');
    let material = materials.get(mesh.material);
    if (!material) materials.set(mesh.material, (material = copyMaterial(mesh.material)));
    const sorted = material.transparent;
    const batches = Array.from({ length: sorted ? count : 1 }, () => {
      const size = sorted ? 1 : count;
      const opacity = new THREE.InstancedBufferAttribute(new Float32Array(size).fill(1), 1);
      const faces = sorted && material.userData.render === 'translucent';
      const batch = new THREE.InstancedMesh(shareGeometry(mesh.geometry, opacity, faces), material, size);
      batch.matrixAutoUpdate = false;
      batch.renderOrder = mesh.renderOrder;
      batch.count = 0;
      batch.raycast = () => undefined;
      if (sorted) {
        // 位置放在网格自己的矩阵上，远近按它的中心排
        batch.setMatrixAt(0, new THREE.Matrix4());
        batch.boundingSphere = mesh.geometry.boundingSphere!.clone();
        if (faces) sortTranslucent(batch);
      } else {
        // 固定住：不然绘制顺序取决于先画了哪一帧（blocks.ts 同样的处理）
        batch.frustumCulled = false;
        batch.boundingSphere = new THREE.Sphere(new THREE.Vector3(), 1e9);
      }
      group.add(batch);
      return { mesh: batch, opacity };
    });
    return { mesh, matrices: new Float32Array(16 * count), shown: new Uint8Array(count), batches, sorted };
  });

  const opacities = new Float32Array(count);
  const locals = meshes.map(() => new THREE.Matrix4());
  const there = meshes.map(() => true);
  let read = NaN;
  /** 每个网格相对 object 外面的变换；藏起来的骨骼下面不画 */
  const pose = () => {
    if (read === version()) return;
    read = version();
    object.traverse((o) => void (o.matrixAutoUpdate && o.updateMatrix()));
    meshes.forEach((mesh, k) => {
      const m = locals[k]!.identity();
      there[k] = true;
      for (let o: THREE.Object3D | null = mesh; o; o = o === object ? null : o.parent) {
        m.premultiply(o.matrix);
        if (!o.visible) there[k] = false;
      }
    });
  };
  const tmp = new THREE.Matrix4();
  return {
    object: group,
    count,
    set(i, matrix, opacity = 1) {
      if (!Number.isInteger(i) || i < 0 || i >= count) throw new RangeError(`copy index out of range: ${i}`);
      const k = Math.min(1, Math.max(0, Number.isFinite(opacity) ? opacity : 0));
      opacities[i] = k;
      if (k === 0) return;
      pose();
      sources.forEach((s, n) => {
        s.shown[i] = there[n] ? 1 : 0;
        if (there[n]) tmp.multiplyMatrices(matrix, locals[n]!).toArray(s.matrices, i * 16);
      });
    },
    commit() {
      for (const s of sources) {
        let n = 0;
        let flip = false;
        for (let i = 0; i < count; i++) {
          const drawn = opacities[i]! > 0 && s.shown[i] === 1;
          if (s.sorted) {
            const { mesh, opacity } = s.batches[i]!;
            mesh.count = drawn ? 1 : 0;
            if (!drawn) continue;
            mesh.matrix.fromArray(s.matrices, i * 16);
            mesh.matrixWorldNeedsUpdate = true;
            opacity.array[0] = opacities[i]!;
            opacity.needsUpdate = true;
          } else if (drawn) {
            const { mesh, opacity } = s.batches[0]!;
            const to = mesh.instanceMatrix.array as Float32Array;
            to.set(s.matrices.subarray(i * 16, i * 16 + 16), n * 16);
            // 镜像放在整组上：正反面按整组判断，写进实例里会画成里外翻转。以画出来的第一份为准，各份正负应当相同
            if (n === 0) {
              flip = tmp.fromArray(s.matrices, i * 16).determinant() < 0;
              mesh.matrix.makeScale(flip ? -1 : 1, 1, 1);
              mesh.matrixWorldNeedsUpdate = true;
            }
            if (flip) for (let k = 0; k < 16; k += 4) to[n * 16 + k] = -to[n * 16 + k]!;
            opacity.array[n++] = opacities[i]!;
          }
        }
        if (s.sorted) continue;
        const { mesh, opacity } = s.batches[0]!;
        mesh.count = n;
        mesh.instanceMatrix.needsUpdate = true;
        opacity.needsUpdate = true;
      }
    },
  };
}
