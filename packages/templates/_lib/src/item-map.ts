// 地图（第 6 批加入，docs/templates/batch-6.md）：地图的纸面和上面的标记，map-unfold、map-route 共用。
// 纸面照游戏手持地图的画法：map_background 铺满 142 × 142（内容区 128 × 128，四周各 7 的边）；
// 标记 1.20.5 起每个一张 8 × 8 的 map/decorations/<名字>，之前在 128 × 128 的图集 map/map_icons 里按序号排（16 个一行）。
// 只用 ctx 给的东西；建对象的函数在 setup 里用，update 里只改它们给的对象。
import type { SetupContext } from '@allay/template-sdk';

type Three = SetupContext['THREE'];
type Texture = InstanceType<Three['Texture']>;
type Mesh = InstanceType<Three['Mesh']>;
type Object3D = InstanceType<Three['Object3D']>;
type Material = InstanceType<Three['Material']>;
type Geometry = InstanceType<Three['BufferGeometry']>;

/** 地图内容区的像素数 */
export const MAP_INNER = 128;
/** 手持地图时纸面的总宽：内容区外每边多 7（ItemInHandRenderer 画 map_background 的 −7 到 135，凭记忆） */
export const MAP_BORDER = 7;
export const MAP_FULL = MAP_INNER + 2 * MAP_BORDER;
/** 标记的大小：地图像素 8 × 8（MapRenderer 把 −1 到 1 的方片放大 4 倍，凭记忆） */
export const DECORATION_SIZE = 8;
/** 没有素材时纸面的颜色（取 map_background 中间的米色，凭记忆） */
export const PAPER_PLAIN = '#D6C7A1';
/** 没有素材时地图内容上墨线、标记的颜色 */
export const INK_PLAIN = '#4A3A26';

/**
 * 1.20.5 之前图集 map/map_icons 里各标记的序号（MapDecoration.Type 的顺序，凭记忆）。
 * 键是 1.20.5 起 map/decorations/ 下的文件名
 */
export const LEGACY_ICON_INDEX: Readonly<Record<string, number>> = {
  player: 0,
  frame: 1,
  red_marker: 2,
  blue_marker: 3,
  target_x: 4,
  target_point: 5,
  player_off_map: 6,
  player_off_limits: 7,
  woodland_mansion: 8,
  ocean_monument: 9,
  red_x: 26,
};

/** 旧图集里第 index 个标记的贴图坐标（0–1，v 从上往下）：128 × 128 的图，一格 8 × 8，16 个一行 */
export function legacyIconUv(index: number): [number, number, number, number] {
  const x = (index % 16) * 8;
  const y = Math.floor(index / 16) * 8;
  return [x / 128, y / 128, (x + 8) / 128, (y + 8) / 128];
}

/** 标记的朝向：游戏里按 16 个方向存（每格 22.5°），角度先对齐到最近的一格 */
export const snapRotation = (deg: number): number => Math.round(deg / 22.5) * 22.5;

export interface Decoration {
  texture: Texture;
  /** 贴图坐标 [u0, v0, u1, v1]，0–1，v 从上往下 */
  uv: [number, number, number, number];
}

/** 取一个标记：先试 1.20.5 起的单张，再试旧图集里的那一格；都没有时 null（不记警告） */
export async function loadDecoration(ctx: SetupContext, name: string): Promise<Decoration | null> {
  const single = await ctx.resources.texture(`minecraft:map/decorations/${name}`, { optional: true });
  if (single) return { texture: single, uv: [0, 0, 1, 1] };
  const index = LEGACY_ICON_INDEX[name];
  if (index === undefined) return null;
  const atlas = await ctx.resources.texture('minecraft:map/map_icons', { optional: true });
  return atlas ? { texture: atlas, uv: legacyIconUv(index) } : null;
}

/** 方片的 uv 改成贴图里的一块（PlaneGeometry 的四个顶点：左上、右上、左下、右下） */
function setPlaneUv(THREE: Three, geometry: Geometry, uv: readonly number[]): void {
  const [u0 = 0, v0 = 0, u1 = 1, v1 = 1] = uv;
  geometry.setAttribute('uv', new THREE.BufferAttribute(new Float32Array([u0, 1 - v0, u1, 1 - v0, u0, 1 - v1, u1, 1 - v1]), 2));
}

export interface MapParts {
  geometries: Geometry[];
  materials: Material[];
  dispose(): void;
}

export function mapParts(): MapParts {
  const geometries: Geometry[] = [];
  const materials: Material[] = [];
  return {
    geometries,
    materials,
    dispose() {
      for (const g of geometries) g.dispose();
      for (const m of materials) m.dispose();
    },
  };
}

export interface MapPaper {
  /** 纸面：中心在原点，边长 size（整张纸，含边），正对 +z */
  object: Object3D;
  /** 纸面贴图在不在（不在时是纯色） */
  textured: boolean;
  /** 地图像素 → 纸面上的局部坐标（原点在中心、y 向上）：地图内容区左上角是 (0, 0) */
  at(px: number, py: number): { x: number; y: number };
  /** 一个地图像素是多少设计单位 */
  unit: number;
}

/**
 * 地图纸面：一层不透明的底（纸色乘 tint）上铺 map_background（乘 tint）。
 * opaque 为 true 时底不透明，用来盖住画面（转场的剪辑点）
 */
export async function mapPaper(ctx: SetupContext, parts: MapParts, size: number, tint: string, opaque: boolean): Promise<MapPaper> {
  const { THREE } = ctx;
  const object = new THREE.Object3D();
  const texture = await ctx.resources.texture('minecraft:map/map_background', { optional: true });
  const base = new THREE.Color(PAPER_PLAIN);
  const tintColor = new THREE.Color(tint);
  base.setRGB(base.r * tintColor.r, base.g * tintColor.g, base.b * tintColor.b);
  const backGeometry = new THREE.PlaneGeometry(size, size);
  const backMaterial = new THREE.MeshBasicMaterial({ color: base, transparent: !opaque });
  parts.geometries.push(backGeometry);
  parts.materials.push(backMaterial);
  object.add(new THREE.Mesh(backGeometry, backMaterial));
  if (texture) {
    const geometry = new THREE.PlaneGeometry(size, size);
    const material = new THREE.MeshBasicMaterial({ map: texture, color: tintColor, transparent: true, depthWrite: false });
    parts.geometries.push(geometry);
    parts.materials.push(material);
    const mesh = new THREE.Mesh(geometry, material);
    mesh.position.z = 0.01 * size;
    object.add(mesh);
  }
  const unit = size / MAP_FULL;
  return {
    object,
    textured: texture !== null,
    unit,
    at: (px, py) => ({ x: (px + MAP_BORDER - MAP_FULL / 2) * unit, y: (MAP_FULL / 2 - MAP_BORDER - py) * unit }),
  };
}

/** 一个标记的方片（边长 size，中心在原点）；deco 为 null 时是 fallback 颜色的小方块。返回的网格由调用方摆放、转向 */
export function decorationMesh(ctx: SetupContext, parts: MapParts, deco: Decoration | null, size: number, fallback: string): Mesh {
  const { THREE } = ctx;
  const geometry = new THREE.PlaneGeometry(deco ? size : size * 0.6, deco ? size : size * 0.6);
  if (deco) setPlaneUv(THREE, geometry, deco.uv);
  const material = deco ? new THREE.MeshBasicMaterial({ map: deco.texture, transparent: true, depthWrite: false }) : new THREE.MeshBasicMaterial({ color: new THREE.Color(fallback), transparent: true, depthWrite: false });
  parts.geometries.push(geometry);
  parts.materials.push(material);
  return new THREE.Mesh(geometry, material);
}
