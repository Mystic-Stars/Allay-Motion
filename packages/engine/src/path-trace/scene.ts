// 高质量渲染（docs/path-tracing.md）第一步：把一个带灯光的合成这一刻的样子换成路径追踪用的场景。
// 只抄数据，不改模板的对象，也不碰 WebGPU。引擎的材质没有法线、烘着面明暗、自己有一套着色器，这里换成标准材质：
// 顶点颜色除掉烘好的明暗，动画位置、逐方块变换、附魔光效都按这一刻算好。
import * as THREE from 'three';
import { litKindOf, surfaceOf, type LightState } from '../lighting';
import type { LookState } from '../look';
import { GROUND_BAND, GROUND_MIRROR, rippleSlope, rippleTile, WATER_F0, WATER_FLOOR } from '../reflect';
import { layerOf } from '../shaders/scene';

export interface TraceView {
  width: number;
  height: number;
  camera: THREE.PerspectiveCamera;
  /** 对焦距离和虚化的大小（PhysicalCamera 的 focusDistance、bokehSize）；0 是不虚化 */
  focus: number;
  bokeh: number;
}
export interface TraceScene {
  scene: THREE.Scene;
  view: TraceView;
  triangles: number;
}
/** 环境贴图的尺寸（等距柱状） */
export const SKY_SIZE = { width: 2048, height: 1024 } as const;
/** 太阳盘的半径（度）：影子的软边由它来 */
const SUN_RADIUS = 1;
/** 光圈换算：实时版的弥散圆是半分辨率像素，对着同一画面看图定的 */
const BOKEH = 2.4;
/** 叠在同一平面上的贴图层沿法线抬起多少（格） */
const LIFT = 0.002;
const GLINT_SIZE = 256;

const lin = (c: number) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);
const srgb = (c: number) => (c <= 0.0031308 ? c * 12.92 : 1.055 * c ** (1 / 2.4) - 0.055);

interface Pixels { data: Uint8Array; width: number; height: number }

/** 贴图的像素，第一行是 v = 0 那一行 */
function pixelsOf(texture: THREE.Texture): Pixels | null {
  const image = texture.image as { data?: ArrayBufferView; width: number; height: number } | null;
  if (!image || !(image.width > 0) || !(image.height > 0)) return null;
  const { width, height } = image;
  let data: Uint8Array;
  if (image.data) {
    if (texture.type !== THREE.UnsignedByteType || image.data.byteLength < width * height * 4) return null;
    data = new Uint8Array(image.data.buffer, image.data.byteOffset, width * height * 4).slice();
  } else {
    const g = new OffscreenCanvas(width, height).getContext('2d', { willReadFrequently: true });
    if (!g) return null;
    g.drawImage(image as unknown as ImageBitmap, 0, 0);
    data = new Uint8Array(g.getImageData(0, 0, width, height).data.buffer);
  }
  if (!texture.flipY) return { data, width, height };
  const flipped = new Uint8Array(data.length);
  const row = width * 4;
  for (let y = 0; y < height; y++) flipped.set(data.subarray(y * row, (y + 1) * row), (height - 1 - y) * row);
  return { data: flipped, width, height };
}

function dataTexture(p: Pixels, filter: THREE.MagnificationTextureFilter): THREE.DataTexture {
  const t = new THREE.DataTexture(p.data, p.width, p.height);
  t.colorSpace = THREE.SRGBColorSpace;
  t.magFilter = filter;
  t.minFilter = filter;
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.needsUpdate = true;
  return t;
}

type Uniforms = Record<string, THREE.IUniform>;
const isGlint = (m: THREE.Material): m is THREE.ShaderMaterial => m instanceof THREE.ShaderMaterial && 'glint' in m.uniforms;

/** 附魔：按底下那层贴图的坐标，把这一刻的光效烤成一张自发光贴图（公式同 glint.ts） */
function bakeGlint(base: Pixels, glint: Pixels, u: Uniforms): Pixels {
  const s = Math.max(1, Math.floor(GLINT_SIZE / base.width));
  const width = base.width * s;
  const height = base.height * s;
  const out = new Uint8Array(width * height * 4);
  const offset = u.offset!.value as THREE.Vector2;
  const scale = u.scale!.value as number;
  const strength = u.strength!.value as number;
  const at = (x: number, y: number, c: number) => glint.data[((((y % glint.height) + glint.height) % glint.height) * glint.width + (((x % glint.width) + glint.width) % glint.width)) * 4 + c]! / 255;
  const A = Math.sin(Math.PI / 18);
  const B = Math.cos(Math.PI / 18);
  for (let y = 0; y < height; y++)
    for (let x = 0; x < width; x++) {
      const from = (Math.floor(y / s) * base.width + Math.floor(x / s)) * 4;
      if (base.data[from + 3]! < 26) continue;
      const px = ((x + 0.5) / width) * scale;
      const py = ((y + 0.5) / height) * scale;
      const gu = (B * px - A * py - offset.x) * glint.width - 0.5;
      const gv = (A * px + B * py + offset.y) * glint.height - 0.5;
      const x0 = Math.floor(gu);
      const y0 = Math.floor(gv);
      const f = gu - x0;
      const k = gv - y0;
      const to = (y * width + x) * 4;
      for (let c = 0; c < 3; c++) {
        const add = ((at(x0, y0, c) * (1 - f) + at(x0 + 1, y0, c) * f) * (1 - k) + (at(x0, y0 + 1, c) * (1 - f) + at(x0 + 1, y0 + 1, c) * f) * k) * strength;
        const b = base.data[from + c]! / 255;
        out[to + c] = Math.round(255 * srgb(Math.max(0, lin(Math.min(1, b + add * add)) - lin(b))));
      }
      out[to + 3] = 255;
    }
  return { data: out, width, height };
}

/** 这个网格交给路径追踪；false 的（文字、图片、嵌套的合成、模板自己的材质）由引擎随后照常叠上去 */
export function isTraced(mesh: THREE.Mesh): boolean {
  const list = (Array.isArray(mesh.material) ? mesh.material : [mesh.material]) as THREE.Material[];
  return list.length > 0 && list.every((m) => {
    const kind = litKindOf(m)?.kind;
    if (!kind) return false;
    return kind !== 'unlit' || m.blending !== THREE.AdditiveBlending;
  });
}

const reads = (a: THREE.BufferAttribute | THREE.InterleavedBufferAttribute | undefined, i: number, k: number): number => (a ? a.getComponent(i, k) : 0);

/** 环境：天空（线性，第一行朝下）的颜色按环境光的多少缩放，再画上一个有大小的太阳（withSun 为 false 时不画） */
export function environment(sky: Float32Array | null, light: LightState, withSun = true): THREE.DataTexture {
  const sun = withSun ? sunOf(light) : -1;
  const { width: W, height: H } = SKY_SIZE;
  const env = new Float32Array(W * H * 4);
  const ambient = light.ambient.toArray();
  const mean = [0, 0, 0];
  const solid = (j: number) => ((2 * Math.PI) / W) * (Math.PI / H) * Math.cos(((j + 0.5) / H - 0.5) * Math.PI);
  if (sky)
    for (let j = 0; j < H; j++) {
      const w = solid(j) / (4 * Math.PI);
      for (let i = 0; i < W; i++) for (let k = 0; k < 3; k++) mean[k]! += sky[(j * W + i) * 4 + k]! * w;
    }
  // 天空只管颜色怎么分布，多亮由场景的环境光决定，和实时渲染是同一组灯
  const gain = ambient.map((a, k) => (mean[k]! > 1e-4 ? Math.min(8, a / mean[k]!) : 0));
  const dir = sun >= 0 ? light.dir[sun]! : null;
  const inside: number[] = [];
  let covered = 0;
  const cut = Math.cos((SUN_RADIUS * Math.PI) / 180);
  for (let j = 0; j < H; j++) {
    const th = ((j + 0.5) / H - 0.5) * Math.PI;
    const y = Math.sin(th);
    const c = Math.cos(th);
    for (let i = 0; i < W; i++) {
      const at = (j * W + i) * 4;
      for (let k = 0; k < 3; k++) env[at + k] = sky ? sky[at + k]! * gain[k]! : ambient[k]!;
      env[at + 3] = 1;
      if (!dir) continue;
      const ph = ((i + 0.5) / W - 0.5) * 2 * Math.PI;
      if (Math.cos(ph) * c * dir.x + y * dir.y + Math.sin(ph) * c * dir.z < cut) continue;
      inside.push(at);
      covered += solid(j);
    }
  }
  // 太阳落在离散的像素上：按实际盖到的立体角归一，照到东西上的总量和平行光一样
  if (dir && covered > 0) {
    const color = light.dirColor[sun]!.toArray();
    for (const at of inside) for (let k = 0; k < 3; k++) env[at + k]! += (color[k]! * Math.PI) / covered;
  }
  const half = new Uint16Array(env.length);
  for (let i = 0; i < env.length; i++) half[i] = THREE.DataUtils.toHalfFloat(Math.min(60000, env[i]!));
  const t = new THREE.DataTexture(half, W, H, THREE.RGBAFormat, THREE.HalfFloatType);
  t.mapping = THREE.EquirectangularReflectionMapping;
  t.magFilter = t.minFilter = THREE.LinearFilter;
  t.needsUpdate = true;
  return t;
}

/** 照亮场景的那盏“太阳”：投影子的平行光，没有时是第一盏（同 look.ts） */
export const sunOf = (light: LightState): number => (light.shadowIndex >= 0 ? light.shadowIndex : light.dirCount > 0 ? 0 : -1);

/**
 * 点光源常常放在灯笼、萤石方块里面。实时渲染的阴影贴图只画正面，从里面看出去都是背面，灯照得出来；
 * 追踪时照这个办法：灯附近（范围的一成以内）背对着灯的三角形不挡影子光线，单独成一个物体。
 * 离灯远的背面后面总有正面挡着，不用管。pos 是世界坐标，每三个顶点一个三角形
 */
export function aroundLamps(pos: Float32Array, light: LightState): { solid: Uint32Array; around: Uint32Array | null } {
  const solid: number[] = [];
  const around: number[] = [];
  const [a, b, c, normal, to] = [new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3()];
  for (let v = 0; v < pos.length / 3; v += 3) {
    a.fromArray(pos, v * 3);
    b.fromArray(pos, v * 3 + 3);
    c.fromArray(pos, v * 3 + 6);
    normal.copy(b).sub(a).cross(to.copy(c).sub(a));
    let inside = false;
    for (let i = 0; i < light.pointCount && !inside; i++) {
      const p = light.point[i]!;
      to.set(p.x, p.y, p.z);
      const reach = p.w * 0.1;
      inside = Math.min(to.distanceToSquared(a), to.distanceToSquared(b), to.distanceToSquared(c)) < reach * reach && normal.dot(to.sub(a)) < 0;
    }
    (inside ? around : solid).push(v, v + 1, v + 2);
  }
  return { solid: Uint32Array.from(solid), around: around.length ? Uint32Array.from(around) : null };
}

/**
 * source 里登记过的东西 → 路径追踪的场景。env 是 environment() 的结果，归调用方释放。
 * width、height 是要画的尺寸，unit 是一个设计单位几个像素
 */
export function buildTraceScene(source: THREE.Scene, camera: THREE.PerspectiveCamera, light: LightState, look: LookState | null, env: THREE.DataTexture, width: number, height: number, unit: number): TraceScene {
  const scene = new THREE.Scene();
  const bases = new Map<THREE.Texture, Pixels | null>();
  const pixels = (t: THREE.Texture) => {
    if (!bases.has(t)) bases.set(t, pixelsOf(t));
    return bases.get(t)!;
  };
  const maps = new Map<THREE.Texture, THREE.DataTexture | null>();
  const mapOf = (t: THREE.Texture | null | undefined): THREE.DataTexture | null => {
    if (!t) return null;
    if (!maps.has(t)) {
      const p = pixels(t);
      maps.set(t, p && dataTexture(p, t.magFilter === THREE.LinearFilter ? THREE.LinearFilter : THREE.NearestFilter));
    }
    return maps.get(t)!;
  };

  source.updateMatrixWorld();
  camera.updateMatrixWorld();
  const meshes: THREE.Mesh[] = [];
  source.traverseVisible((o) => {
    if (o instanceof THREE.Mesh && o.layers.test(camera.layers) && isTraced(o)) meshes.push(o);
  });
  // 光效层没有自己的颜色：找同一个位置、同一份几何的底层，烤到它上面
  const glints = meshes.filter((m) => isGlint(m.material as THREE.Material));
  const glintFor = (m: THREE.Mesh) => glints.find((g) => g.matrixWorld.equals(m.matrixWorld) && (g.geometry === m.geometry || samePositions(g.geometry, m.geometry)));

  const mirror = look?.on && look.reflect && new THREE.Vector3().setFromMatrixPosition(camera.matrixWorld).y > look.reflectHeight ? look : null;
  /** 反光地面：落在那个高度上的顶面，另铺一层镜子 */
  const ground: number[] = [];

  let triangles = 0;
  for (const mesh of meshes) {
    if (isGlint(mesh.material as THREE.Material)) continue;
    const g = mesh.geometry as THREE.BufferGeometry;
    const position = g.getAttribute('position');
    if (!position) continue;
    const uv = g.getAttribute('uv');
    const color = g.getAttribute('color');
    const luminance = g.getAttribute('luminance');
    const blockId = g.getAttribute('blockId');
    const layer = blockId ? layerOf(mesh) : undefined;
    const blocks = layer?.transform?.() ?? null;
    const structure = blocks ? (layer!.opacity?.() ?? 1) : 1;
    const shade = g.userData.faceShade as Float32Array | undefined;
    const list = (Array.isArray(mesh.material) ? mesh.material : [mesh.material]) as THREE.Material[];
    const range = g.drawRange;
    const total = g.index ? g.index.count : position.count;
    const start = Math.max(0, range.start);
    const end = Math.min(total, range.start + range.count);
    const groups = Array.isArray(mesh.material) ? g.groups : [{ start, count: end - start, materialIndex: 0 }];
    const glint = glintFor(mesh);
    const instanced = mesh instanceof THREE.InstancedMesh ? mesh : null;
    const instanceOpacity = instanced ? g.getAttribute('instanceOpacity') : undefined;

    for (const group of groups) {
      const material = list[group.materialIndex ?? 0];
      if (!material) continue;
      const surface = surfaceOf(material);
      const kind = litKindOf(material)!;
      const basic = material as THREE.MeshBasicMaterial;
      const u = material instanceof THREE.ShaderMaterial ? (material.uniforms as Uniforms) : null;
      const source = (u ? u.map?.value : basic.map) as THREE.Texture | null | undefined;
      const map = mapOf(source);
      const scroll = u?.uvOffset?.value as THREE.Vector2 | undefined;
      if (source && !u && source.matrixAutoUpdate) source.updateMatrix();
      const uvMatrix = source && !u ? source.matrix.elements : null;
      const tint = u ? ((u.tint?.value as THREE.Vector3 | undefined)?.toArray().map(lin) ?? [1, 1, 1]) : basic.color.toArray();
      // 受伤的红色叠加：混进染色里，近似
      const hurt = u?.overlay?.value as THREE.Vector4 | undefined;
      if (hurt && hurt.w > 0) for (let k = 0; k < 3; k++) tint[k] = tint[k]! * (1 - hurt.w) + lin(hurt.getComponent(k)) * hurt.w;
      const translucent = material.userData.render === 'translucent';
      const whole = surface.x * (u ? 1 : material.opacity);
      const emission = surface.y;
      const bright = kind.luminance && emission > 0;
      const shiny = (kind.gloss ?? 0) > 0 && (look?.on ? look.shine : 0) > 0;
      // 自发光层按贴图的透明度叠在本体上；不标成透明，库就不看贴图的 alpha，整层是盖住本体的壳
      const blended = kind.kind === 'unlit' && material.transparent;
      // 实体的几何以模型像素为单位，一格 16 像素
      const lift = kind.over ? kind.over * LIFT * 16 : material.polygonOffset || material.userData.overlay ? LIFT : 0;

      // 按（这一格的不透明度，发光等级）分开，各是一份材质
      const parts = new Map<string, { opacity: number; level: number; corners: number[] }>();
      const from = Math.max(start, group.start);
      const to = Math.min(end, group.start + group.count);
      for (let i = from; i + 2 < to; i += 3) {
        const a = g.index ? g.index.getX(i) : i;
        const b = g.index ? g.index.getX(i + 1) : i + 1;
        const c = g.index ? g.index.getX(i + 2) : i + 2;
        const id = blocks ? Math.round(blockId!.getX(a)) * 8 : 0;
        if (blocks && !(blocks[id + 3]! > 0)) continue;
        const opacity = whole * (blocks ? blocks[id + 7]! * structure : 1);
        if (!(opacity > 1 / 512)) continue;
        const level = bright ? reads(luminance, a, 0) : 0;
        // 不透明度取 1/64 一档，不会一格一份材质
        const o = Math.min(1, Math.max(1, Math.round(opacity * 64)) / 64);
        const key = `${o}|${level}`;
        let part = parts.get(key);
        if (!part) parts.set(key, (part = { opacity: o, level, corners: [] }));
        part.corners.push(a, b, c);
      }

      for (const part of parts.values()) {
        const n = part.corners.length;
        const pos = new Float32Array(n * 3);
        const tex = new Float32Array(n * 2);
        const col = new Float32Array(n * 4).fill(1);
        for (let i = 0; i < n; i++) {
          const v = part.corners[i]!;
          const id = blocks ? Math.round(blockId!.getX(v)) * 8 : 0;
          for (let k = 0; k < 3; k++) {
            const p = reads(position, v, k);
            pos[i * 3 + k] = blocks ? (p - blocks[id + 4 + k]!) * blocks[id + 3]! + blocks[id + 4 + k]! + blocks[id + k]! : p;
            // 实体的顶点颜色着色器不看；方块、物品除掉烘好的明暗
            if (color && !u && basic.vertexColors) {
              const c = reads(color, v, k);
              col[i * 4 + k] = shade ? lin(Math.min(1, srgb(c) / (shade[v] || 1))) : c;
            }
          }
          let x = reads(uv, v, 0) + (scroll?.x ?? 0);
          let y = reads(uv, v, 1) + (scroll?.y ?? 0);
          if (uvMatrix) [x, y] = [uvMatrix[0]! * x + uvMatrix[3]! * y + uvMatrix[6]!, uvMatrix[1]! * x + uvMatrix[4]! * y + uvMatrix[7]!];
          tex[i * 2] = x;
          tex[i * 2 + 1] = y;
        }
        // 变换直接算进顶点：结构的网格离原点很远，留给显卡用单精度去变换，误差会比库给光线留的偏移还大，
        // 原点附近的面就被自己挡住，变成黑的。实例的位移在每个实例自己的矩阵里，没有这个问题
        if (!instanced) {
          const point = new THREE.Vector3();
          for (let i = 0; i < pos.length; i += 3) point.fromArray(pos, i).applyMatrix4(mesh.matrixWorld).toArray(pos, i);
          // 镜像过的，三角形的绕向跟着反
          if (mesh.matrixWorld.determinant() < 0)
            for (const [a, size] of [[pos, 3], [tex, 2], [col, 4]] as const)
              for (let i = 0; i < n; i += 3) for (let k = 0; k < size; k++) [a[(i + 1) * size + k], a[(i + 2) * size + k]] = [a[(i + 2) * size + k]!, a[(i + 1) * size + k]!];
        }
        const lifted = lift * (instanced ? 1 : mesh.matrixWorld.getMaxScaleOnAxis());
        const geometry = new THREE.BufferGeometry();
        geometry.setAttribute('position', new THREE.BufferAttribute(pos, 3));
        geometry.setAttribute('uv', new THREE.BufferAttribute(tex, 2));
        geometry.setAttribute('color', new THREE.BufferAttribute(col, 4));
        geometry.computeVertexNormals();
        if (lifted) {
          const normal = geometry.getAttribute('normal').array;
          for (let i = 0; i < pos.length; i++) pos[i] = pos[i]! + normal[i]! * lifted;
        }
        const { solid, around } = instanced || material.side === THREE.DoubleSide ? { solid: Uint32Array.from({ length: n }, (_, i) => i), around: null } : aroundLamps(pos, light);
        geometry.setIndex(new THREE.BufferAttribute(solid, 1));

        const make = (opacity: number): THREE.MeshPhysicalMaterial => {
          const m = new THREE.MeshPhysicalMaterial({
            color: new THREE.Color(tint[0]!, tint[1]!, tint[2]!),
            map,
            vertexColors: true,
            roughness: shiny ? 0.5 : 0.85,
            metalness: shiny ? 0.35 : 0,
            // 反光带贴图的颜色，暗的地方几乎不反，同实时的 litGloss；不带颜色的话下界合金会发白。
            // 不反光的东西一点也不留：太阳很低时，掠射的反光会把草地的绿色盖成太阳的颜色
            specularIntensity: shiny ? 0.5 : 0,
            specularColorMap: shiny ? map : null,
            side: THREE.DoubleSide,
            // 阈值跟着不透明度缩：淡出时镂空的边不变
            alphaTest: translucent ? 0 : (u ? 0.1 : material.alphaTest) * opacity,
            transparent: translucent || blended || opacity < 1,
            opacity,
          });
          const level = kind.kind === 'unlit' ? 1 : bright ? part.level * emission : kind.luminance ? 0 : emission;
          if (level > 0) {
            // 发光的颜色乘不了顶点颜色：取第一个顶点的（一个面的染色都一样）
            m.emissive.setRGB(tint[0]! * col[0]!, tint[1]! * col[1]!, tint[2]! * col[2]!);
            m.emissiveMap = map;
            m.emissiveIntensity = level;
          } else if (glint && source) {
            const base = pixels(source);
            const shine = pixels((glint.material as THREE.ShaderMaterial).uniforms.glint!.value as THREE.Texture);
            if (base && shine) {
              m.emissive.setRGB(1, 1, 1);
              m.emissiveMap = dataTexture(bakeGlint(base, shine, (glint.material as THREE.ShaderMaterial).uniforms), THREE.LinearFilter);
            }
          }
          if (kind.kind === 'unlit') m.color.setRGB(0, 0, 0);
          return m;
        };

        const add = (material: THREE.Material, matrices: THREE.Matrix4[] | null, shape = geometry) => {
          const o = matrices ? new THREE.InstancedMesh(shape, material, matrices.length) : new THREE.Mesh(shape, material);
          if (o instanceof THREE.InstancedMesh) matrices!.forEach((m, i) => o.setMatrixAt(i, m));
          o.matrixAutoUpdate = false;
          if (instanced) {
            o.matrix.copy(mesh.matrixWorld);
            o.matrixWorld.copy(mesh.matrixWorld);
          }
          scene.add(o);
          if (mirror?.reflect === 'ground' && kind.kind !== 'unlit') collectGround(shape, matrices?.map((m) => m.clone().premultiply(mesh.matrixWorld)) ?? null, mirror.reflectHeight, ground);
          triangles += (shape.index!.count / 3) * (matrices?.length ?? 1);
          return o;
        };
        if (!instanced) {
          const m = make(part.opacity);
          if (solid.length) add(m, null);
          if (around) {
            const shell = new THREE.BufferGeometry();
            for (const name of ['position', 'uv', 'color', 'normal']) shell.setAttribute(name, geometry.getAttribute(name));
            shell.setIndex(new THREE.BufferAttribute(around, 1));
            Object.assign(add(m, null, shell), { visibleToShadowRays: false });
          }
        } else {
          // 库不支持逐实例的不透明度：按不透明度分开
          const by = new Map<number, THREE.Matrix4[]>();
          for (let i = 0; i < instanced.count; i++) {
            const o = part.opacity * (instanceOpacity ? instanceOpacity.getX(i) : 1);
            if (!(o > 1 / 512)) continue;
            const m = new THREE.Matrix4();
            instanced.getMatrixAt(i, m);
            if (Math.abs(m.determinant()) < 1e-12) continue;
            const key = Math.min(1, Math.max(1, Math.round(o * 64)) / 64);
            const batch = by.get(key);
            if (batch) batch.push(m);
            else by.set(key, [m]);
          }
          for (const [opacity, matrices] of by) add(make(opacity), matrices);
        }
      }
    }
  }

  if (mirror) for (const o of reflective(mirror, ground, camera)) scene.add(o);
  const sun = sunOf(light);
  scene.environment = env;
  for (let i = 0; i < light.dirCount; i++) {
    if (i === sun) continue;
    const l = new THREE.DirectionalLight(new THREE.Color(...light.dirColor[i]!.toArray()), Math.PI);
    l.position.copy(light.dir[i]!);
    // 从下往上打的补光在实时渲染里不投影子，照原样追踪会被地面整个挡住：抬到地平线上，竖直的面受光不变
    if (l.position.y < 0) {
      l.position.y = 0;
      l.intensity *= l.position.length();
      l.position.setLength(1).setY(0.05);
    }
    l.position.multiplyScalar(1000);
    scene.add(l, l.target);
  }
  for (let i = 0; i < light.pointCount; i++) {
    const p = light.point[i]!;
    // 实时渲染是 (1 − x²)²（x = 距离 / 范围）；库能给的是不按平方衰减、只在边缘收到零的 (1 − x⁴)²，范围缩到 0.75 倍后两条曲线最接近
    const color = new THREE.Color(...light.pointColor[i]!.toArray());
    const cone = light.cone[i]!;
    if (cone.w > -1.5) {
      const angle = Math.acos(cone.w);
      const l = new THREE.SpotLight(color, Math.PI, p.w * 0.75, angle, 1 - Math.acos(light.inner[i]!) / angle, 0);
      l.position.set(p.x, p.y, p.z);
      l.target.position.set(p.x + cone.x * 100, p.y + cone.y * 100, p.z + cone.z * 100);
      scene.add(l, l.target);
      continue;
    }
    const l = new THREE.PointLight(color, Math.PI, p.w * 0.75, 0);
    l.position.set(p.x, p.y, p.z);
    scene.add(l);
  }
  for (let i = 0; i < light.areaCount; i++) {
    // 发光面的亮度就是颜色 × 强度，和实时渲染的解析解同一个量；发光面自己不画出来，也同实时
    const a = light.area[i]!;
    const l = new THREE.RectAreaLight(new THREE.Color(...a.color.toArray()), 1, a.u.length() * 2, a.v.length() * 2);
    const x = a.u.clone().normalize();
    const z = a.direction.clone().negate();
    l.quaternion.setFromRotationMatrix(new THREE.Matrix4().makeBasis(x, new THREE.Vector3().crossVectors(z, x), z));
    l.position.copy(a.position);
    scene.add(l);
  }
  const tan = Math.tan((camera.fov * Math.PI) / 360) / camera.zoom;
  const blur = look?.on && look.aperture > 0;
  const view: TraceView = {
    width,
    height,
    camera,
    focus: blur ? look.focus : 0,
    bokeh: blur ? (BOKEH * 1000 * look.aperture * unit * look.focus * tan * 2) / height : 0,
  };
  fixOrder(scene);
  return { scene, view, triangles };
}

/** 高度正好、朝上的三角形的 x、z */
function collectGround(g: THREE.BufferGeometry, matrices: THREE.Matrix4[] | null, height: number, out: number[]): void {
  const position = g.getAttribute('position');
  const index = g.index!;
  const v = [new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3()] as const;
  for (const m of matrices ?? [null])
    for (let i = 0; i < index.count; i += 3) {
      for (let k = 0; k < 3; k++) {
        v[k]!.fromBufferAttribute(position, index.getX(i + k));
        if (m) v[k]!.applyMatrix4(m);
      }
      if (v.some((p) => Math.abs(p.y - height) > GROUND_BAND)) continue;
      const [a, b, c] = v;
      const up = (b.z - a.z) * (c.x - a.x) - (b.x - a.x) * (c.z - a.z);
      if (Math.abs(up) < 1e-6) continue;
      for (const p of up > 0 ? [a, b, c] : [a, c, b]) out.push(p.x, p.z);
    }
}

const RIPPLE_SIZE = 512;
/** 和实时渲染同一组波纹烤成的法线贴图：u 朝 +x，v 朝 +z */
function rippleMap(look: LookState): THREE.DataTexture {
  const data = new Uint8Array(RIPPLE_SIZE * RIPPLE_SIZE * 4);
  const step = rippleTile(look) / RIPPLE_SIZE;
  for (let j = 0; j < RIPPLE_SIZE; j++)
    for (let i = 0; i < RIPPLE_SIZE; i++) {
      const [sx, sz] = rippleSlope(look, (i + 0.5) * step, (j + 0.5) * step);
      const l = 1 / Math.hypot(sx, sz, 1);
      data.set([Math.round((0.5 - (sx * l) / 2) * 255), Math.round((0.5 - (sz * l) / 2) * 255), Math.round((0.5 + l / 2) * 255), 255], (j * RIPPLE_SIZE + i) * 4);
    }
  const t = new THREE.DataTexture(data, RIPPLE_SIZE, RIPPLE_SIZE);
  t.magFilter = t.minFilter = THREE.LinearFilter;
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.needsUpdate = true;
  return t;
}

/** 水面铺多大（离镜头），水里分几层 */
const WATER_REACH = 100_000;
const WATER_LAYERS = 8;

/**
 * 反光面：地面是抬高一点点的一层半透明镜子；水是一层只反射、透光的薄面，底下一叠越深越多的水色，最底下不透明。
 * 都只有朝上的一面，也不挡灯光：底下的东西照样亮，和实时渲染一样
 */
function reflective(look: LookState, ground: number[], camera: THREE.Camera): THREE.Mesh[] {
  const tile = rippleTile(look);
  const sheet = (xz: ArrayLike<number>, y: number, material: THREE.MeshPhysicalMaterial): THREE.Mesh => {
    const n = xz.length / 2;
    const pos = new Float32Array(n * 3);
    const uv = new Float32Array(n * 2);
    const normal = new Float32Array(n * 3);
    const tangent = new Float32Array(n * 4);
    for (let i = 0; i < n; i++) {
      pos.set([xz[i * 2]!, y, xz[i * 2 + 1]!], i * 3);
      uv.set([xz[i * 2]! / tile, xz[i * 2 + 1]! / tile], i * 2);
      normal[i * 3 + 1] = 1;
      tangent.set([1, 0, 0, -1], i * 4);
    }
    const g = new THREE.BufferGeometry();
    for (const [name, data, size] of [['position', pos, 3], ['uv', uv, 2], ['normal', normal, 3], ['tangent', tangent, 4]] as const) g.setAttribute(name, new THREE.BufferAttribute(data, size));
    g.setIndex(new THREE.BufferAttribute(Uint32Array.from({ length: n }, (_, i) => i), 1));
    return Object.assign(new THREE.Mesh(g, material), { visibleToShadowRays: false });
  };
  const normalMap = look.reflectRipple > 0 ? rippleMap(look) : null;
  const h = look.reflectHeight;
  if (look.reflect === 'ground') {
    if (!ground.length) return [];
    const opacity = Math.min(1, look.reflectAmount * GROUND_MIRROR);
    return [sheet(ground, h + GROUND_BAND / 2, new THREE.MeshPhysicalMaterial({ color: 0xffffff, metalness: 1, roughness: look.reflectRoughness, normalMap, opacity, transparent: opacity < 1 }))];
  }
  const eye = new THREE.Vector3().setFromMatrixPosition(camera.matrixWorld);
  const [x0, x1, z0, z1] = [eye.x - WATER_REACH, eye.x + WATER_REACH, eye.z - WATER_REACH, eye.z + WATER_REACH];
  const square = [x0, z0, x0, z1, x1, z1, x0, z0, x1, z1, x1, z0];
  const root = Math.sqrt(WATER_F0);
  const out = [sheet(square, h, new THREE.MeshPhysicalMaterial({ color: 0xffffff, metalness: 0, roughness: look.reflectRoughness, normalMap, transmission: 1, ior: (1 + root) / (1 - root), specularIntensity: Math.min(1, look.reflectAmount) }))];
  const water = new THREE.Color(...look.reflectColor.toArray());
  let before = 0;
  for (let i = 1; i <= WATER_LAYERS; i++) {
    // 越深隔得越开；每层补上这一段水该挡住的
    const depth = look.reflectClarity * WATER_FLOOR * (i / WATER_LAYERS) ** 2;
    const opacity = i === WATER_LAYERS ? 1 : 1 - Math.exp(-(depth - before) / look.reflectClarity);
    out.push(sheet(square, h - (depth + before) / 2, new THREE.MeshPhysicalMaterial({ color: water, metalness: 0, roughness: 1, specularIntensity: 0, opacity, transparent: opacity < 1 })));
    before = depth;
  }
  return out;
}

function samePositions(a: THREE.BufferGeometry, b: THREE.BufferGeometry): boolean {
  const p = a.getAttribute('position');
  const q = b.getAttribute('position');
  if (!p || !q || p.count !== q.count) return false;
  for (let i = 0; i < p.count; i++) for (let k = 0; k < 3; k++) if (p.getComponent(i, k) !== q.getComponent(i, k)) return false;
  return true;
}

/** 库按 uuid 排灯和贴图，uuid 是随机的：换成按加入顺序的编号，不然每次启动画出来的噪点不同 */
function fixOrder(scene: THREE.Scene): void {
  let next = 0;
  const done = new Set<object>();
  const id = (o: { uuid: string } | null | undefined) => {
    if (!o || done.has(o)) return;
    done.add(o);
    o.uuid = `trace-${String(next++).padStart(8, '0')}`;
  };
  scene.traverse((o) => {
    id(o);
    if (!(o instanceof THREE.Mesh)) return;
    id(o.geometry as THREE.BufferGeometry);
    const m = o.material as THREE.MeshStandardMaterial;
    id(m);
    for (const t of [m.map, m.emissiveMap, m.normalMap]) {
      id(t);
      id(t?.source);
    }
  });
  id(scene.environment);
  id(scene.environment?.source);
}

export function disposeTraceScene({ scene }: TraceScene): void {
  scene.traverse((o) => {
    if (!(o instanceof THREE.Mesh)) return;
    (o.geometry as THREE.BufferGeometry).dispose();
    const m = o.material as THREE.MeshStandardMaterial;
    m.map?.dispose();
    m.emissiveMap?.dispose();
    m.normalMap?.dispose();
    m.dispose();
  });
}
