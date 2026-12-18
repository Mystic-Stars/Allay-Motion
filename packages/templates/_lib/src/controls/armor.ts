// 穿在身上的盔甲模型（C103：参考片里的盔甲是穿上身的立体样子，不是物品图标）。
// 照原版人形盔甲的长方体（头盔包住头，胸甲包住身体和两条胳膊，护腿包住腰和两条腿，靴子包住脚）：参考片是它自己做的盔甲，
// 这里是原版的同一种盔甲（胸甲对胸甲、头盔对头盔），不去仿它的形状。
// 贴图用资源栈里的 entity/equipment/humanoid(_leggings)/<材质>，按游戏的长方体展开图取 UV；只用公开的模板接口。
import type { SetupContext } from '@allay/template-sdk';

type Group = InstanceType<SetupContext['THREE']['Group']>;
type Texture = InstanceType<SetupContext['THREE']['Texture']>;

export type ArmorSlot = 'head' | 'chest' | 'legs' | 'feet';

/** 物品 ID → 盔甲的槽位和材质（贴图名）；不是盔甲时为 null */
export function armorOf(id: string): { slot: ArmorSlot; material: string } | null {
  const m = /^minecraft:(leather|chainmail|iron|golden|diamond|netherite|copper)_(helmet|chestplate|leggings|boots)$/.exec(id.trim());
  if (m) {
    const slot = ({ helmet: 'head', chestplate: 'chest', leggings: 'legs', boots: 'feet' } as const)[m[2] as 'helmet' | 'chestplate' | 'leggings' | 'boots'];
    return { slot, material: m[1] === 'golden' ? 'gold' : m[1]! };
  }
  if (id.trim() === 'minecraft:turtle_helmet') return { slot: 'head', material: 'turtle_scute' };
  return null;
}

/** 贴图 ID：护腿用 humanoid_leggings，其余用 humanoid */
export function armorTextureId(slot: ArmorSlot, material: string): string {
  return `minecraft:entity/equipment/${slot === 'legs' ? 'humanoid_leggings' : 'humanoid'}/${material}`;
}

/** 一个长方体：游戏模型坐标（像素，y 朝下，z 朝后），贴图展开图的左上角、往外胀多少、是否左右镜像 */
export interface ArmorBox {
  /** 部件的枢轴（游戏模型坐标） */
  pivot: readonly [number, number, number];
  from: readonly [number, number, number];
  size: readonly [number, number, number];
  uv: readonly [number, number];
  grow: number;
  mirror?: boolean;
}

const BODY = { pivot: [0, 0, 0], from: [-4, 0, -2], size: [8, 12, 4], uv: [16, 16] } as const;
const RIGHT_ARM = { pivot: [-5, 2, 0], from: [-3, -2, -2], size: [4, 12, 4], uv: [40, 16] } as const;
const LEFT_ARM = { pivot: [5, 2, 0], from: [-1, -2, -2], size: [4, 12, 4], uv: [40, 16], mirror: true } as const;
const RIGHT_LEG = { pivot: [-1.9, 12, 0], from: [-2, 0, -2], size: [4, 12, 4], uv: [0, 16] } as const;
const LEFT_LEG = { pivot: [1.9, 12, 0], from: [-2, 0, -2], size: [4, 12, 4], uv: [0, 16], mirror: true } as const;
const HEAD = { pivot: [0, 0, 0], from: [-4, -8, -4], size: [8, 8, 8], uv: [0, 0] } as const;
const HAT = { pivot: [0, 0, 0], from: [-4, -8, -4], size: [8, 8, 8], uv: [32, 0] } as const;

/** 各槽位的长方体（胀出的量同游戏：头盔 1、帽层 1.5；胸甲 1；护腿 0.5 / 0.4；靴子 0.9） */
export function armorBoxes(slot: ArmorSlot): ArmorBox[] {
  switch (slot) {
    case 'head':
      return [{ ...HEAD, grow: 1 }, { ...HAT, grow: 1.5 }];
    case 'chest':
      return [{ ...BODY, grow: 1 }, { ...RIGHT_ARM, grow: 1 }, { ...LEFT_ARM, grow: 1 }];
    case 'legs':
      return [{ ...BODY, grow: 0.5 }, { ...RIGHT_LEG, grow: 0.4 }, { ...LEFT_LEG, grow: 0.4 }];
    case 'feet':
      return [{ ...RIGHT_LEG, grow: 0.9 }, { ...LEFT_LEG, grow: 0.9 }];
  }
}

type V3 = [number, number, number];

/**
 * 一个长方体的六个面（纯函数，供测试和建网格用）：返回每个面的四个角（模板坐标：x 朝右、y 朝上、z 朝镜头，正面朝镜头）和
 * 贴图上的像素坐标（左上、右上、右下、左下），法线。展开图同游戏：上 (u+d, v)、下 (u+d+w, v)，侧面一排是右、前、左、后
 */
export function boxFaces(b: ArmorBox): { corners: [V3, V3, V3, V3]; uv: [[number, number], [number, number], [number, number], [number, number]]; normal: V3 }[] {
  const [w, h, d] = b.size;
  const [u, v] = b.uv;
  const g = b.grow;
  const x0 = b.pivot[0] + b.from[0] - g;
  const x1 = b.pivot[0] + b.from[0] + w + g;
  // 游戏的 y 朝下、z 朝后，换成 y 朝上、z 朝前（绕 x 轴转 180°）
  const yTop = -(b.pivot[1] + b.from[1] - g);
  const yBot = -(b.pivot[1] + b.from[1] + h + g);
  const zFront = -(b.pivot[2] + b.from[2] - g);
  const zBack = -(b.pivot[2] + b.from[2] + d + g);
  const rect = (ru: number, rv: number, rw: number, rh: number, flip: boolean): [[number, number], [number, number], [number, number], [number, number]] => {
    const l = flip ? ru + rw : ru;
    const r = flip ? ru : ru + rw;
    return [[l, rv], [r, rv], [r, rv + rh], [l, rv + rh]];
  };
  const m = b.mirror === true;
  // 镜像：左右两个侧面的贴图对调，每个面的贴图左右翻
  const rightRect = m ? rect(u + d + w, v + d, d, h, true) : rect(u, v + d, d, h, false);
  const leftRect = m ? rect(u, v + d, d, h, true) : rect(u + d + w, v + d, d, h, false);
  const faces: ReturnType<typeof boxFaces> = [
    { corners: [[x0, yTop, zFront], [x1, yTop, zFront], [x1, yBot, zFront], [x0, yBot, zFront]], uv: rect(u + d, v + d, w, h, m), normal: [0, 0, 1] },
    { corners: [[x1, yTop, zBack], [x0, yTop, zBack], [x0, yBot, zBack], [x1, yBot, zBack]], uv: rect(u + 2 * d + w, v + d, w, h, m), normal: [0, 0, -1] },
    { corners: [[x0, yTop, zBack], [x0, yTop, zFront], [x0, yBot, zFront], [x0, yBot, zBack]], uv: rightRect, normal: [-1, 0, 0] },
    { corners: [[x1, yTop, zFront], [x1, yTop, zBack], [x1, yBot, zBack], [x1, yBot, zFront]], uv: leftRect, normal: [1, 0, 0] },
    { corners: [[x0, yTop, zBack], [x1, yTop, zBack], [x1, yTop, zFront], [x0, yTop, zFront]], uv: rect(u + d, v, w, d, m), normal: [0, 1, 0] },
    { corners: [[x0, yBot, zFront], [x1, yBot, zFront], [x1, yBot, zBack], [x0, yBot, zBack]], uv: rect(u + d + w, v, w, d, m), normal: [0, -1, 0] },
  ];
  return faces;
}

/** 一件盔甲所有面，挪到以包围盒中心为原点（模型像素，模板坐标）；buildArmor 和光晕的剪影都用它 */
export function armorFaces(slot: ArmorSlot): ReturnType<typeof boxFaces> {
  const faces = armorBoxes(slot).flatMap((b) => boxFaces(b));
  const lo = [Infinity, Infinity, Infinity];
  const hi = [-Infinity, -Infinity, -Infinity];
  for (const f of faces) {
    for (const p of f.corners) {
      for (let i = 0; i < 3; i++) {
        lo[i] = Math.min(lo[i]!, p[i]!);
        hi[i] = Math.max(hi[i]!, p[i]!);
      }
    }
  }
  const c = [0, 1, 2].map((i) => (lo[i]! + hi[i]!) / 2);
  const move = (p: V3): V3 => [p[0] - c[0]!, p[1] - c[1]!, p[2] - c[2]!];
  return faces.map((f) => ({ corners: [move(f.corners[0]), move(f.corners[1]), move(f.corners[2]), move(f.corners[3])], uv: f.uv, normal: f.normal }));
}

/**
 * 建一件盔甲的网格：一个 Group，原点在这件盔甲的包围盒中心（armorFaces），1 单位 = 1 个模型像素；材质受光（Lambert）、双面、按透明度裁掉。
 * texture 是 64 × 32 的盔甲贴图；tint 是皮革这类的染色（sRGB）
 */
export function buildArmor(ctx: SetupContext, slot: ArmorSlot, texture: Texture, tint: string | null, own: { dispose(): void }[]): Group {
  const { THREE } = ctx;
  const pos: number[] = [];
  const uv: number[] = [];
  const nor: number[] = [];
  const index: number[] = [];
  const TW = 64;
  const TH = 32;
  for (const f of armorFaces(slot)) {
    const base = pos.length / 3;
    for (let i = 0; i < 4; i++) {
      pos.push(...f.corners[i]!);
      uv.push(f.uv[i]![0] / TW, 1 - f.uv[i]![1] / TH);
      nor.push(...f.normal);
    }
    index.push(base, base + 2, base + 1, base, base + 3, base + 2);
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(pos), 3));
  geo.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(uv), 2));
  geo.setAttribute('normal', new THREE.BufferAttribute(new Float32Array(nor), 3));
  geo.setIndex(index);
  const mat = new THREE.MeshLambertMaterial({ map: texture, side: THREE.DoubleSide, alphaTest: 0.1, color: tint ?? '#FFFFFF' });
  own.push(geo, mat);
  const g = new THREE.Group();
  g.add(new THREE.Mesh(geo, mat));
  return g;
}
