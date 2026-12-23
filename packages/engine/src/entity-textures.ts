// 实体贴图在各版本之间改过名、换过布局：引擎的模型数据按 26.1.2 的名字和布局写，用户的素材可能是 1.20.1 到 26.3 的任何一个。
// 这里按资源栈里实际有的贴图取：新名字没有时依次试旧名字，布局不同的把像素搬到新布局的位置。只搬像素，不带任何素材（硬性规则 1）。
// 在 EngineResources 取贴图的地方统一处理，所以 entity()、结构里的方块实体、刷怪笼里的生物、物品里的实体模型都走同一份。
// 对照表是用 1.20.1、1.21.1、1.21.8、1.21.11、26.1.2、26.2、26.4 的素材逐张比对像素得出的，见 docs/decisions.md。

/** 一张贴图的像素（RGBA、直通 alpha，同 TexturePayload） */
export interface TexturePixels {
  width: number;
  height: number;
  data: Uint8Array;
  mcmeta?: string | undefined;
}
export type TextureLoader = (id: string) => Promise<TexturePixels | null>;

/** 矩形 [x, y, 宽, 高]，单位是布局里的像素（贴图是高清包时按倍数放大） */
type Rect = readonly [number, number, number, number];
/** 搬一块：to 的左上角放 from；flipX、flipY、swap（行列互换）按目标里的坐标算来源 */
interface Copy {
  from: Rect;
  to: readonly [number, number];
  flipX?: boolean;
  flipY?: boolean;
  swap?: boolean;
}
type Convert = (source: TexturePixels) => TexturePixels | null;

function blank(width: number, height: number): TexturePixels {
  return { width, height, data: new Uint8Array(width * height * 4) };
}

function copyRect(source: TexturePixels, sourceUnit: number, target: TexturePixels, targetUnit: number, c: Copy): void {
  const [sx, sy, fw, fh] = c.from;
  const w = (c.swap ? fh : fw) * targetUnit;
  const h = (c.swap ? fw : fh) * targetUnit;
  for (let j = 0; j < h; j++) {
    for (let i = 0; i < w; i++) {
      let a = c.flipX ? w - 1 - i : i;
      let b = c.flipY ? h - 1 - j : j;
      if (c.swap) [a, b] = [b, a];
      const x = Math.floor(((sx * targetUnit + a) * sourceUnit) / targetUnit);
      const y = Math.floor(((sy * targetUnit + b) * sourceUnit) / targetUnit);
      if (x >= source.width || y >= source.height) continue;
      const p = (y * source.width + x) * 4;
      target.data.set(source.data.subarray(p, p + 4), ((c.to[1] * targetUnit + j) * target.width + c.to[0] * targetUnit + i) * 4);
    }
  }
}

/** 宽高比是不是 w : h（高清包同比例放大） */
const isShape = (t: TexturePixels, w: number, h: number) => t.width * h === t.height * w && t.width % w === 0;

/** 64 × 32 的旧布局补成 64 × 64：原来的部分坐标没变，下半张留空（猪、牛、哞菇、猪的鞍）。已经是 64 × 64 的原样返回 */
const padTo64: Convert = (t) => {
  if (!isShape(t, 64, 32)) return t;
  const out = blank(t.width, t.height * 2);
  out.data.set(t.data);
  return out;
};

/** 只留这些矩形，其余透明（旧版的鞍画在马、骆驼的本体贴图上） */
const keep =
  (w: number, h: number, rects: readonly Rect[]): Convert =>
  (t) => {
    if (!isShape(t, w, h)) return null;
    const unit = t.width / w;
    const out = blank(t.width, t.height);
    for (const r of rects) copyRect(t, unit, out, unit, { from: r, to: [r[0], r[1]] });
    return out;
  };

/** 一个长方体六个面在贴图里占的两块矩形（标准展开：上下面一排、四个侧面一排） */
const boxRects = (u: number, v: number, w: number, h: number, d: number): Rect[] => [
  [u + d, v, 2 * w, d],
  [u, v + d, 2 * (w + d), h],
];

/** 马、驴、骡、骷髅马、僵尸马的鞍和笼头、缰绳（同 entity-models.ts 的 equineSaddleBoxes） */
const equineSaddle = keep(64, 64, [
  ...boxRects(26, 0, 10, 9, 9),
  ...boxRects(29, 5, 1, 2, 2),
  ...boxRects(1, 1, 6, 5, 6),
  ...boxRects(19, 0, 4, 5, 2),
  ...boxRects(32, 2, 0, 3, 16),
]);
/** 骆驼的鞍、笼头、缰绳（同 camelSaddleBoxes） */
const camelSaddle = keep(128, 128, [
  ...boxRects(74, 64, 9, 5, 11),
  ...boxRects(92, 114, 7, 3, 11),
  ...boxRects(0, 89, 15, 12, 27),
  ...boxRects(98, 42, 0, 7, 15),
  ...boxRects(84, 57, 7, 7, 0),
  ...boxRects(60, 87, 7, 8, 19),
  ...boxRects(21, 64, 7, 14, 7),
  ...boxRects(50, 64, 5, 5, 6),
  ...boxRects(74, 70, 1, 2, 2),
]);

/** 岩浆怪：旧布局 64 × 32，第 i 片在 (0, i)（第 2、3 片在 (24, 10)、(24, 19)），核在 (0, 16)；新布局见 entity-models.ts */
const magmaCube: Convert = (t) => {
  if (!isShape(t, 64, 32)) return t;
  const unit = t.width / 64;
  const out = blank(t.width, t.height * 2);
  const move = (from: readonly [number, number], to: readonly [number, number], w: number, h: number, d: number) => {
    const src = boxRects(from[0], from[1], w, h, d);
    const dst = boxRects(to[0], to[1], w, h, d);
    src.forEach((r, k) => copyRect(t, unit, out, unit, { from: r, to: [dst[k]![0], dst[k]![1]] }));
  };
  for (let i = 0; i < 8; i++) move(i === 2 ? [24, 10] : i === 3 ? [24, 19] : [0, i], i < 4 ? [0, 9 * i] : [32, 9 * i - 36], 8, 1, 8);
  move([0, 16], [24, 40], 4, 4, 4);
  return out;
};

/** 旧名字和要做的转换 */
interface Older {
  id: string;
  convert?: Convert;
}

const PREFIX = 'minecraft:entity/';
const older = (path: string, convert?: Convert): Older => ({ id: PREFIX + path, ...(convert ? { convert } : {}) });

/** 原来直接放在 entity/ 下、后来挪进同名目录的 */
const FLAT: Readonly<Record<string, string>> = Object.fromEntries(
  [
    'armadillo/armadillo', 'banner/banner_base', 'bat/bat', 'blaze/blaze', 'dolphin/dolphin', 'endermite/endermite', 'guardian/guardian', 'guardian/guardian_elder',
    'phantom/phantom', 'phantom/phantom_eyes', 'shield/shield_base', 'shield/shield_base_nopattern', 'silverfish/silverfish', 'snow_golem/snow_golem',
    'spider/spider_eyes', 'wandering_trader/wandering_trader', 'witch/witch',
  ].map((p) => [p, p.slice(p.indexOf('/') + 1)]),
);

/** 一一对应的改名 */
const RENAMED: Readonly<Record<string, readonly Older[]>> = {
  'sheep/sheep_wool': [older('sheep/sheep_fur')],
  'turtle/turtle': [older('turtle/big_sea_turtle')],
  'fox/fox_snow': [older('fox/snow_fox')],
  'fox/fox_snow_sleep': [older('fox/snow_fox_sleep')],
  // 分地区之前只有一种（温带的样子）
  'pig/pig_temperate': [older('pig/temperate_pig'), older('pig/pig', padTo64)],
  'cow/cow_temperate': [older('cow/temperate_cow'), older('cow/cow', padTo64)],
  'chicken/chicken_temperate': [older('chicken/temperate_chicken'), older('chicken')],
  // 装备层：1.21.2 以前各在各的目录，马和骆驼的鞍画在本体贴图上
  'equipment/pig_saddle/saddle': [older('pig/pig_saddle', padTo64)],
  'equipment/strider_saddle/saddle': [older('strider/strider_saddle')],
  'equipment/horse_saddle/saddle': [older('horse/horse_white', equineSaddle)],
  'equipment/donkey_saddle/saddle': [older('horse/donkey', equineSaddle)],
  'equipment/mule_saddle/saddle': [older('horse/mule', equineSaddle)],
  'equipment/skeleton_horse_saddle/saddle': [older('horse/horse_skeleton', equineSaddle)],
  'equipment/zombie_horse_saddle/saddle': [older('horse/horse_zombie', equineSaddle)],
  'equipment/camel_saddle/saddle': [older('camel/camel', camelSaddle)],
  'equipment/wolf_body/armadillo_scute': [older('wolf/wolf_armor')],
  'equipment/wolf_body/armadillo_scute_overlay': [older('wolf/wolf_armor_overlay')],
};

/** 按规律改的名：新名字的样式 → 旧名字 */
const PATTERNS: readonly (readonly [RegExp, (...m: string[]) => Older])[] = [
  [/^cat\/cat_(tabby|black|red|siamese|british_shorthair|calico|persian|ragdoll|white|jellie|all_black)$/, (k) => older(`cat/${k}`)],
  [/^llama\/llama_(creamy|white|brown|gray)$/, (k) => older(`llama/${k}`)],
  [/^panda\/panda_(lazy|worried|playful|brown|weak|aggressive)$/, (k) => older(`panda/${k}_panda`)],
  [/^frog\/frog_(temperate|warm|cold)$/, (k) => older(`frog/${k}_frog`)],
  [/^(pig|cow|chicken)\/\1_(cold|warm)$/, (kind, k) => older(`${kind}/${k}_${kind}`)],
  // 旧的哞菇和牛一样是 64 × 32
  [/^cow\/mooshroom_(red|brown)$/, (k) => older(`cow/${k}_mooshroom`, padTo64)],
  [/^copper_golem\/copper_golem(_eyes)?_(exposed|weathered|oxidized)$/, (eyes, k) => older(`copper_golem/${k}_copper_golem${eyes ?? ''}`)],
  [/^equipment\/llama_body\/([a-z_]+)$/, (k) => older(`llama/decor/${k}`)],
  [/^equipment\/horse_body\/(leather|iron|gold|diamond)$/, (k) => older(`horse/armor/horse_armor_${k}`)],
];

/** 旧名字，按先新后旧；没有改过名的是空表 */
export function olderEntityTextures(id: string): readonly Older[] {
  if (!id.startsWith(PREFIX)) return [];
  const path = id.slice(PREFIX.length);
  const flat = Object.hasOwn(FLAT, path) ? FLAT[path] : undefined;
  if (flat) return [older(flat)];
  if (Object.hasOwn(RENAMED, path)) return RENAMED[path]!;
  for (const [re, make] of PATTERNS) {
    const m = re.exec(path);
    if (m) return [make(...m.slice(1))];
  }
  return [];
}

/**
 * 26.2 起床是普通的方块模型，entity/bed/ 没有了：用床的方块贴图（每面一张 16 × 16）拼回实体模型的布局。
 * 每一项是 [方块贴图, 搬法]；拼出来的结果和 26.1.2 的床贴图逐像素相同（贴着床垫、看不见的床腿顶面除外）
 */
const BED_PIECES: readonly (readonly [string, Copy])[] = [
  ['head_up', { from: [0, 0, 16, 16], to: [6, 6] }],
  ['bed_head_north', { from: [0, 7, 16, 6], to: [6, 0], flipX: true, flipY: true }],
  ['head_west', { from: [0, 7, 16, 6], to: [0, 6], swap: true, flipX: true }],
  ['head_east', { from: [0, 7, 16, 6], to: [22, 6], swap: true, flipY: true }],
  ['bed_down', { from: [0, 0, 16, 16], to: [28, 6], flipX: true, flipY: true }],
  ['foot_up', { from: [0, 0, 16, 16], to: [6, 28] }],
  ['foot_south', { from: [0, 7, 16, 6], to: [22, 22], flipY: true }],
  ['foot_west', { from: [0, 7, 16, 6], to: [0, 28], swap: true, flipX: true }],
  ['foot_east', { from: [0, 7, 16, 6], to: [22, 28], swap: true, flipY: true }],
  ['bed_down', { from: [0, 0, 16, 16], to: [28, 28], flipX: true, flipY: true }],
  // 四条床腿一样
  ...[0, 6, 12, 18].flatMap((v): (readonly [string, Copy])[] => [
    ['foot_south', { from: [13, 13, 3, 3], to: [50, v + 3] }],
    ['foot_south', { from: [0, 13, 3, 3], to: [53, v + 3] }],
    ['foot_south', { from: [3, 13, 3, 3], to: [56, v + 3] }],
    ['foot_south', { from: [10, 13, 3, 3], to: [59, v + 3] }],
    ['head_east', { from: [7, 13, 3, 3], to: [56, v], flipX: true }],
    ['head_east', { from: [7, 13, 3, 3], to: [53, v], flipX: true }],
  ]),
];

async function bedFromBlocks(color: string, load: TextureLoader): Promise<TexturePixels | null> {
  const images = new Map<string, TexturePixels>();
  for (const [name] of BED_PIECES) {
    if (images.has(name)) continue;
    const t = await load(name.startsWith('bed_') ? `minecraft:block/${name}` : `minecraft:block/${color}_bed_${name}`);
    if (!t || !isShape(t, 16, 16)) return null;
    images.set(name, t);
  }
  const unit = Math.max(...[...images.values()].map((t) => t.width / 16));
  const out = blank(64 * unit, 64 * unit);
  for (const [name, copy] of BED_PIECES) {
    const t = images.get(name)!;
    copyRect(t, t.width / 16, out, unit, copy);
  }
  return out;
}

/** 名字没变、布局变了的 */
const RELAID: Readonly<Record<string, Convert>> = { 'minecraft:entity/slime/magmacube': magmaCube };

/** 取一张贴图：先按原来的名字；实体贴图没有时试旧名字，布局不同的换成新布局。都没有时为 null */
export async function loadWithOlderNames(id: string, load: TextureLoader): Promise<TexturePixels | null> {
  const own = await load(id);
  if (own) return Object.hasOwn(RELAID, id) ? RELAID[id]!(own) : own;
  for (const o of olderEntityTextures(id)) {
    const t = await load(o.id);
    const converted = t && (o.convert ? o.convert(t) : t);
    if (converted) return converted;
  }
  const bed = /^minecraft:entity\/bed\/([a-z_]+)$/.exec(id);
  return bed ? bedFromBlocks(bed[1]!, load) : null;
}
