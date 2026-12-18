// 生物模型（F5，主控 2026-12-10 的“剩下的全部”）：鱼和水里的、常见的动物和怪……按 docs/entity-models.md 的清单。
// 期望值按游戏 26.1.2 反编译核对的几何另写（仓库里不放代码原文）。
import { createRequire } from 'node:module';
import { pathToFileURL } from 'node:url';
import { describe, expect, it } from 'vitest';
import type { ModelBox, ModelPart } from '../../packages/engine/src/box-model';
import { createEntityHandle, rootOpsMatrix } from '../../packages/engine/src/entity';
import { ALL_ENTITY_MODELS } from '../../packages/engine/src/entity-models';
import type { SetupContext } from '../../packages/template-sdk/src/index';

const THREE = (await import(pathToFileURL(createRequire(new URL('../../packages/engine/package.json', import.meta.url)).resolve('three')).href)) as SetupContext['THREE'];
const def = (id: string) => ALL_ENTITY_MODELS[id]!;
const flat = (b: ModelBox) => [b.uv[0], b.uv[1], [...b.from], [...b.size], b.grow ?? 0, b.mirror ?? false];
function find(parts: readonly ModelPart[], name: string): ModelPart {
  let found: ModelPart | undefined;
  const walk = (p: ModelPart) => {
    if (p.name === name) found = p;
    for (const c of p.children ?? []) walk(c);
  };
  for (const p of parts) walk(p);
  if (!found) throw new Error(`no ${name}`);
  return found;
}
const tex = (w = 64, h = 64) => new THREE.DataTexture(new Uint8Array(4 * w * h), w, h);
const handle = async (id: string, variant?: string) => (await createEntityHandle({ texture: async () => tex() }, id, variant ? { variant } : undefined, () => undefined))!;
const obj = (h: Awaited<ReturnType<typeof handle>>, n: string) => h.object.getObjectByName(n)!;
const closeMatrix = (a: InstanceType<typeof THREE.Matrix4>, b: InstanceType<typeof THREE.Matrix4>) => a.elements.forEach((v, i) => expect(v).toBeCloseTo(b.elements[i]!, 6));

describe('鳕鱼（CodModel、CodRenderer）', () => {
  it('部件都挂在根上，胸鳍斜 ±π/4，背鳍是 0 厚的片', () => {
    const p = def('minecraft:cod').parts;
    expect(find(p, 'body').boxes.map(flat)).toEqual([[0, 0, [-1, -2, 0], [2, 4, 7], 0, false]]);
    expect(find(p, 'right_fin').rotation).toEqual([0, 0, -Math.PI / 4]);
    expect(find(p, 'top_fin').boxes.map(flat)).toEqual([[20, -6, [0, -1, -1], [0, 1, 6], 0, false]]);
    expect(find(p, 'tail_fin').pivot).toEqual([0, 22, 7]);
  });

  it('摆尾、身子绕 y 摆；离开水时摆得更厉害并侧躺', async () => {
    const h = await handle('minecraft:cod');
    h.setPose({ controls: { age: 2 } });
    expect(obj(h, 'tail_fin').rotation.y).toBeCloseTo(-0.45 * Math.sin(1.2), 6);
    closeMatrix(obj(h, 'root_pose').matrix, rootOpsMatrix([{ ry: 4.3 * Math.sin(1.2) }]));
    h.setPose({ controls: { age: 2, inWater: 0 } });
    expect(obj(h, 'tail_fin').rotation.y).toBeCloseTo(-1.5 * 0.45 * Math.sin(1.2), 6);
    closeMatrix(obj(h, 'root_pose').matrix, rootOpsMatrix([{ ry: 4.3 * Math.sin(1.2) }, { t: [0.1, 0.1, -0.1] }, { rz: 90 }]));
  });
});

describe('鲑鱼（SalmonModel、SalmonRenderer）', () => {
  it('前后两节，后半节带尾鳍；三种大小是网格缩放', () => {
    const d = def('minecraft:salmon');
    expect(find(d.parts, 'body_back').pivot).toEqual([0, 20, 0.8000002]);
    expect(find(d.parts, 'back_fin').boxes.map(flat)).toEqual([[20, 10, [0, -2.5, 0], [0, 5, 6], 0, false]]);
    expect(find(d.parts, 'right_fin').boxes.map(flat)).toEqual([[-4, 0, [-2, 0, 0], [2, 0, 2], 0, false]]);
    const small = find(d.variantParts!.small!, 'head');
    expect(small.scale).toBe(0.5);
    expect(small.pivot[1]).toBeCloseTo(20 * 0.5 + 24.016 * 0.5, 6);
    expect(Object.keys(d.variants)[0]).toBe('medium');
  });

  it('后半节摆，离开水时摆得更快更大、侧躺', async () => {
    const h = await handle('minecraft:salmon');
    h.setPose({ controls: { age: 3 } });
    expect(obj(h, 'body_back').rotation.y).toBeCloseTo(-0.25 * Math.sin(1.8), 6);
    h.setPose({ controls: { age: 3, inWater: 0 } });
    expect(obj(h, 'body_back').rotation.y).toBeCloseTo(-1.3 * 0.25 * Math.sin(1.7 * 1.8), 6);
    closeMatrix(obj(h, 'root_pose').matrix, rootOpsMatrix([{ ry: 1.3 * 4.3 * Math.sin(1.7 * 1.8) }, { t: [0.2, 0.1, 0] }, { rz: 90 }]));
  });
});

describe('河豚（PufferfishSmall/Mid/BigModel、PufferfishRenderer）', () => {
  it('三档三套网格：没鼓 3×2×3、一半 5×5×5、鼓满 8×8×8 加 13 个部件', () => {
    const d = def('minecraft:pufferfish');
    expect(find(d.parts, 'body').boxes.map(flat)).toEqual([[0, 27, [-1.5, -2, -1.5], [3, 2, 3], 0, false]]);
    expect(find(d.variantParts!.mid!, 'body').boxes.map(flat)).toEqual([[12, 22, [-2.5, -5, -2.5], [5, 5, 5], 0, false]]);
    expect(d.variantParts!.big!.length).toBe(13);
    expect(find(d.variantParts!.big!, 'top_middle_fin').boxes.map(flat)).toEqual([[14, 16, [-4, -1, 0], [8, 1, 1], 0, false]]);
    expect(find(d.variantParts!.mid!, 'right_front_fin').rotation).toEqual([0, -Math.PI / 4, 0]);
  });

  it('胸鳍扇、上下浮；鼓起来的扇的是蓝色那两片', async () => {
    const h = await handle('minecraft:pufferfish');
    h.setPose({ controls: { age: 5 } });
    expect(obj(h, 'right_fin').rotation.z).toBeCloseTo(-0.2 + 0.4 * Math.sin(1), 6);
    expect(obj(h, 'left_fin').rotation.z).toBeCloseTo(0.2 - 0.4 * Math.sin(1), 6);
    closeMatrix(obj(h, 'root_pose').matrix, rootOpsMatrix([{ t: [0, Math.cos(0.25) * 0.08, 0] }]));
    const big = await handle('minecraft:pufferfish', 'big');
    big.setPose({ controls: { age: 5 } });
    expect(obj(big, 'left_blue_fin').rotation.z).toBeCloseTo(0.2 - 0.4 * Math.sin(1), 6);
  });
});

describe('热带鱼（TropicalFishSmall/LargeModel、TropicalFishPatternLayer）', () => {
  it('小的、大的两套网格，花纹层外扩 0.008；12 种花纹各用各的贴图', () => {
    const d = def('minecraft:tropical_fish');
    expect(Object.keys(d.variants)).toHaveLength(12);
    expect(d.variants.kob).toBe('minecraft:entity/fish/tropical_a');
    expect(d.variants.clayfish).toBe('minecraft:entity/fish/tropical_b');
    expect(find(d.parts, 'tail').boxes.map(flat)).toEqual([[22, -6, [0, -1.5, 0], [0, 3, 6], 0, false]]);
    expect(find(d.variantParts!.betty!, 'bottom_fin').boxes.map(flat)).toEqual([[20, 21, [0, 0, 0], [0, 4, 6], 0, false]]);
    expect(d.layers![0]!.boxes.body![0]!.grow).toBe(0.008);
    expect((d.layers![0]!.texture as Record<string, string>).dasher).toBe('minecraft:entity/fish/tropical_a_pattern_4');
    expect((d.layers![1]!.texture as Record<string, string>).glitter).toBe('minecraft:entity/fish/tropical_b_pattern_3');
  });

  it('底色、花纹色按染料序号染；尾巴摆', async () => {
    const d = def('minecraft:tropical_fish');
    expect(d.tint!({ baseColor: 14 })).toBe(d.layers![0]!.tintOf!({ patternColor: 14 }));
    expect(d.tint!({ baseColor: 99 })).toBe(d.tint!({ baseColor: 15 }));
    const h = await handle('minecraft:tropical_fish', 'kob');
    h.setPose({ controls: { age: 1 } });
    expect(obj(h, 'tail').rotation.y).toBeCloseTo(-0.45 * Math.sin(0.6), 6);
    // 本体的乘色跟着 baseColor 变（橙 → 红）
    const mat = (obj(h, 'body').children.find((c) => c instanceof THREE.Mesh) as InstanceType<typeof THREE.Mesh>).material as InstanceType<typeof THREE.ShaderMaterial>;
    const tint = () => (mat.uniforms.tint!.value as InstanceType<typeof THREE.Vector3>).toArray();
    const orange = tint();
    h.setPose({ controls: { baseColor: 14 } });
    expect(tint()).not.toEqual(orange);
  });
});

describe('美西螈（AdultAxolotlModel）', () => {
  it('身子两块（8×4×10 和 0 厚的背鳍），头、腮外扩 0.001，左右腿同一块贴图', () => {
    const p = def('minecraft:axolotl').parts;
    expect(find(p, 'body').boxes.map(flat)).toEqual([
      [0, 11, [-4, -2, -9], [8, 4, 10], 0, false],
      [2, 17, [0, -3, -8], [0, 5, 9], 0, false],
    ]);
    expect(find(p, 'right_gills').boxes.map(flat)).toEqual([[11, 40, [0, -5, 0], [3, 7, 0], 0.001, false]]);
    expect(find(p, 'left_front_leg').boxes.map(flat)).toEqual([[2, 13, [-1, 0, 0], [3, 5, 0], 0.001, false]]);
    expect(find(p, 'tail').pivot).toEqual([0, 0, 1]);
  });

  it('水里悬着（默认）：age 0 时身子 xRot −0.075、左后腿 3π/4 − 0.11，右腿镜像', async () => {
    const h = await handle('minecraft:axolotl');
    h.setPose({ controls: { age: 0 } });
    expect(obj(h, 'body').rotation.x).toBeCloseTo(-0.075, 6);
    expect(obj(h, 'head').rotation.x).toBeCloseTo(0.075, 6);
    expect(obj(h, 'left_hind_leg').rotation.x).toBeCloseTo((3 * Math.PI) / 4 - 0.11, 6);
    expect(obj(h, 'right_hind_leg').rotation.x).toBeCloseTo((3 * Math.PI) / 4 - 0.11, 6);
    expect(obj(h, 'right_hind_leg').rotation.z).toBeCloseTo(-1.7278761, 6);
  });

  it('装死：身子侧翻 0.35；地上爬时右腿不镜像', async () => {
    const h = await handle('minecraft:axolotl');
    h.setPose({ controls: { inWater: 0, playingDead: 1 } });
    expect(obj(h, 'body').rotation.z).toBeCloseTo(0.35, 6);
    expect(obj(h, 'right_hind_leg').rotation.y).toBeCloseTo(-1.0995574, 6);
    h.setPose({ controls: { inWater: 0, onGround: 1, moving: 1, age: 0 } });
    expect(obj(h, 'right_front_leg').rotation.y).toBeCloseTo(-Math.PI / 2 - 0.7, 6);
    expect(obj(h, 'left_front_leg').rotation.y).toBeCloseTo(Math.PI / 2 - 0.7, 6);
  });
});

describe('蝌蚪（TadpoleModel）', () => {
  it('身子 3×2×3、尾巴 0×2×7，尾巴摆', async () => {
    const p = def('minecraft:tadpole').parts;
    expect(find(p, 'body').boxes.map(flat)).toEqual([[0, 0, [-1.5, -1, 0], [3, 2, 3], 0, false]]);
    expect(find(p, 'tail').boxes.map(flat)).toEqual([[0, 0, [0, -1, 0], [0, 2, 7], 0, false]]);
    const h = await handle('minecraft:tadpole');
    h.setPose({ controls: { age: 5, inWater: 0 } });
    expect(obj(h, 'tail').rotation.y).toBeCloseTo(-1.5 * 0.25 * Math.sin(1.5), 6);
  });
});

describe('青蛙（FrogModel、FrogAnimation）', () => {
  it('部件挂在 root（y = 24）下，后腿挂在 root 上，下巴内缩 0.1', () => {
    const p = def('minecraft:frog').parts;
    expect(p.map((x) => x.name)).toEqual(['root']);
    expect(find(p, 'root').children!.map((x) => x.name)).toEqual(['body', 'left_leg', 'right_leg']);
    expect(find(p, 'body').boxes.map(flat)).toEqual([
      [3, 1, [-3.5, -2, -8], [7, 3, 9], 0, false],
      [23, 22, [-3.5, -1, -8], [7, 0, 9], 0, false],
    ]);
    expect(find(p, 'croaking_body').boxes.map(flat)).toEqual([[26, 5, [-3.5, -0.1, -2.9], [7, 2, 3], -0.1, false]]);
    expect(find(p, 'right_foot').pivot).toEqual([-2, 3, 0]);
  });

  it('叫：下巴只在叫的时候显示，0.5417 秒时鼓到 1.3 × 2.1 × 1.6', async () => {
    const h = await handle('minecraft:frog');
    h.setPose({});
    expect(obj(h, 'croaking_body').visible).toBe(false);
    h.setPose({ controls: { croak: 0.5417 * 20 } });
    expect(obj(h, 'croaking_body').visible).toBe(true);
    const sc = obj(h, 'croaking_body').scale;
    expect(sc.x).toBeCloseTo(1.3, 4);
    expect(sc.y).toBeCloseTo(2.1, 4);
    expect(sc.z).toBeCloseTo(1.6, 4);
    h.setPose({});
    expect(obj(h, 'croaking_body').scale.x).toBe(1);
  });

  it('伸舌头：0.1667 秒时舌头 0.5 × 1 × 5，头抬 −60°；走路按 applyWalk 的时间和幅度', async () => {
    const h = await handle('minecraft:frog');
    h.setPose({ controls: { tongue: 0.1667 * 20 } });
    expect(obj(h, 'tongue').scale.z).toBeCloseTo(5, 4);
    expect(obj(h, 'tongue').scale.x).toBeCloseTo(0.5, 4);
    expect(obj(h, 'head').rotation.x).toBeCloseTo((-60 * Math.PI) / 180, 6);
    expect(obj(h, 'head').scale.x).toBeCloseTo(1 + (0.998 * Math.PI) / 180, 6);
    h.setPose({ controls: { walk: 0, walkAmount: 0 } });
    const rest = obj(h, 'left_leg').rotation.x;
    h.setPose({ controls: { walk: 3, walkAmount: 1 } });
    expect(obj(h, 'left_leg').rotation.x).not.toBeCloseTo(rest, 3);
  });
});

describe('鹦鹉（ParrotModel）', () => {
  it('身子前倾 0.4937，翅膀转半圈挂着，头上有 0 厚的羽毛', () => {
    const p = def('minecraft:parrot').parts;
    expect(find(p, 'body').rotation).toEqual([0.4937, 0, 0]);
    expect(find(p, 'left_wing').rotation).toEqual([-0.6981, -Math.PI, 0]);
    expect(find(p, 'feather').boxes.map(flat)).toEqual([[2, 18, [0, -4, -2], [0, 5, 4], 0, false]]);
    expect(def('minecraft:parrot').variants.gray).toBe('minecraft:entity/parrot/parrot_grey');
  });

  it('飞：腿收 2π/9，翅膀张开 0.0873 + flap，身子上下 flap·0.3；坐着往下 1.9', async () => {
    const h = await handle('minecraft:parrot');
    h.setPose({ controls: { pose: 1, flap: 1 } });
    expect(obj(h, 'left_leg').rotation.x).toBeCloseTo(-0.0299 + (2 * Math.PI) / 9, 6);
    expect(obj(h, 'right_wing').rotation.z).toBeCloseTo(1.0873, 6);
    expect(obj(h, 'body').position.y).toBeCloseTo(16.5 + 0.3, 6);
    h.setPose({ controls: { pose: 2 } });
    expect(obj(h, 'head').position.y).toBeCloseTo(15.69 + 1.9, 6);
    expect(obj(h, 'left_wing').rotation.z).toBeCloseTo(-0.0873, 6);
  });
});

describe('豹猫（AdultOcelotModel = AdultFelineModel）', () => {
  it('网格同猫，不缩放', () => {
    expect(def('minecraft:ocelot').parts).toBe(def('minecraft:cat').parts);
    expect(def('minecraft:ocelot').space).toEqual({ kind: 'entity' });
    expect(def('minecraft:cat').space).toEqual({ kind: 'entity', scale: 0.8 });
  });

  it('蹲：身子往下 1、头往下 2，尾巴放平；跑：尾巴末节跟首节一样高、往后 2', async () => {
    const h = await handle('minecraft:ocelot');
    h.setPose({ controls: { crouching: 1 } });
    expect(obj(h, 'head').position.y).toBeCloseTo(17, 6);
    expect(obj(h, 'tail1').rotation.x).toBeCloseTo(Math.PI / 2, 6);
    expect(obj(h, 'tail2').position.y).toBeCloseTo(16, 6);
    h.setPose({ controls: { sprinting: 1, walk: 1, walkAmount: 1 } });
    expect(obj(h, 'tail2').position.y).toBeCloseTo(15, 6);
    expect(obj(h, 'tail2').position.z).toBeCloseTo(16, 6);
    expect(obj(h, 'right_hind_leg').rotation.x).toBeCloseTo(Math.cos(0.6662 + 0.3), 6);
  });
});

describe('雪傀儡（SnowGolemModel、SnowGolemHeadLayer）', () => {
  it('全部内缩 0.5，右手转半圈；南瓜挂在头上', () => {
    const d = def('minecraft:snow_golem');
    expect(find(d.parts, 'lower_body').boxes.map(flat)).toEqual([[0, 36, [-6, -12, -6], [12, 12, 12], -0.5, false]]);
    expect(find(d.parts, 'right_arm').rotation).toEqual([0, Math.PI, -1]);
    expect(d.blocks!.block).toEqual({ pumpkin: 'minecraft:carved_pumpkin' });
    expect(d.blocks!.at[0]!.part).toBe('head');
  });

  it('头转 40°：上半身转 10°，手跟着绕到 (cos·5, −sin·5)', async () => {
    const h = await handle('minecraft:snow_golem');
    h.setPose({ controls: { headYaw: 40 } });
    const y = (10 * Math.PI) / 180;
    expect(obj(h, 'upper_body').rotation.y).toBeCloseTo(y, 6);
    expect(obj(h, 'right_arm').rotation.y).toBeCloseTo(y + Math.PI, 6);
    expect(obj(h, 'left_arm').position.x).toBeCloseTo(Math.cos(y) * 5, 6);
    expect(obj(h, 'left_arm').position.z).toBeCloseTo(-Math.sin(y) * 5, 6);
  });
});

describe('末影螨（EndermiteModel）', () => {
  it('四节底面贴地、前后挨着：z = −3.5、0、3、4', () => {
    const p = def('minecraft:endermite').parts;
    expect(p.map((x) => x.pivot)).toEqual([
      [0, 21, -3.5],
      [0, 20, 0],
      [0, 21, 3],
      [0, 22, 4],
    ]);
    expect(find(p, 'segment1').boxes.map(flat)).toEqual([[0, 5, [-3, 0, -2.5], [6, 4, 5], 0, false]]);
  });

  it('按 age 扭：第 0 节 x = sin(0)·0.2π = 0、yRot = 0.03π', async () => {
    const h = await handle('minecraft:endermite');
    h.setPose({ controls: { age: 0 } });
    expect(obj(h, 'segment0').rotation.y).toBeCloseTo(0.03 * Math.PI, 6);
    expect(obj(h, 'segment3').position.x).toBeCloseTo(Math.sin(0.45 * Math.PI) * 0.1 * Math.PI, 6);
  });
});

describe('流浪商人（VillagerModel）', () => {
  it('网格同村民，没有层；unhappy 时摇头', async () => {
    expect(def('minecraft:wandering_trader').parts).toBe(def('minecraft:villager').parts);
    expect(def('minecraft:wandering_trader').space).toEqual(def('minecraft:villager').space);
    expect(def('minecraft:wandering_trader').layers).toBeUndefined();
    const h = await handle('minecraft:wandering_trader');
    h.setPose({ controls: { unhappy: 1, age: 2 } });
    expect(obj(h, 'head').rotation.z).toBeCloseTo(0.3 * Math.sin(0.9), 6);
    expect(obj(h, 'head').rotation.x).toBeCloseTo(0.4, 6);
  });
});

describe('犰狳（AdultArmadilloModel、ArmadilloAnimation）', () => {
  it('身子两层（甲外扩 0.3），头是空的父部件，缩成球用 cube', () => {
    const p = def('minecraft:armadillo').parts;
    expect(find(p, 'body').boxes.map(flat)).toEqual([
      [0, 20, [-4, -7, -10], [8, 8, 12], 0.3, false],
      [0, 40, [-4, -7, -10], [8, 8, 12], 0, false],
    ]);
    expect(find(p, 'head').boxes).toEqual([]);
    expect(find(p, 'left_ear_cube').rotation).toEqual([0.1886, 0.3864, 0.0718]);
    expect(find(p, 'cube').boxes.map(flat)).toEqual([[0, 0, [-5, -10, -6], [10, 10, 10], 0, false]]);
  });

  it('缩在壳里：身子自己不画、头照画，后腿、尾巴藏起来，cube 显示；头有限位', async () => {
    const h = await handle('minecraft:armadillo');
    const own = (n: string) => obj(h, n).children.filter((m) => m instanceof THREE.Mesh).every((m) => m.visible);
    h.setPose({});
    expect(obj(h, 'cube').visible).toBe(false);
    expect(own('body')).toBe(true);
    h.setPose({ controls: { hiding: 1 } });
    expect(own('body')).toBe(false);
    expect(own('head_cube')).toBe(true);
    expect(obj(h, 'head').visible).toBe(true);
    expect(obj(h, 'tail').visible).toBe(false);
    expect(obj(h, 'left_front_leg').visible).toBe(true);
    expect(obj(h, 'cube').visible).toBe(true);
    h.setPose({ controls: { headYaw: 90, headPitch: -90 } });
    expect(obj(h, 'head').rotation.y).toBeCloseTo((32.5 * Math.PI) / 180, 6);
    expect(obj(h, 'head').rotation.x).toBeCloseTo((-22.5 * Math.PI) / 180, 6);
  });
});

describe('马类的动作（AbstractEquineModel）', () => {
  it('吃草：脖子低到 2.1816616、往下 7；立起来：身子后仰 π/4，前腿抬起 12、往后 4', async () => {
    const h = await handle('minecraft:horse');
    h.setPose({ controls: { eating: 1 } });
    expect(obj(h, 'head_parts').rotation.x).toBeCloseTo(2.1816616, 6);
    expect(obj(h, 'head_parts').position.y).toBeCloseTo(4 + 7, 6);
    h.setPose({ controls: { standing: 1, age: 0 } });
    expect(obj(h, 'body').rotation.x).toBeCloseTo(-Math.PI / 4, 6);
    expect(obj(h, 'right_front_leg').position.y).toBeCloseTo(14 - 12, 6);
    expect(obj(h, 'right_front_leg').position.z).toBeCloseTo(-10 + 4, 6);
    expect(obj(h, 'left_front_leg').rotation.x).toBeCloseTo(-Math.PI / 3 + Math.cos(Math.PI), 6);
    expect(obj(h, 'head_parts').position.z).toBeCloseTo(-4, 6);
  });
  it('甩尾巴按 age；走路同以前', async () => {
    const h = await handle('minecraft:horse');
    h.setPose({ controls: { tailWag: 1, age: 2 } });
    expect(obj(h, 'tail').rotation.y).toBeCloseTo(Math.cos(1.4), 6);
    h.setPose({ controls: { walk: 1, walkAmount: 0.5 } });
    const l = Math.cos(0.6662 + Math.PI);
    expect(obj(h, 'left_front_leg').rotation.x).toBeCloseTo(l * 0.8 * 0.5, 6);
    expect(obj(h, 'left_hind_leg').rotation.x).toBeCloseTo(-l * 0.5 * 0.5, 6);
  });
});

describe('驴（DonkeyModel）', () => {
  it('长耳朵 2×7×1、歪 π/12，两侧箱子，整体缩小 0.87', () => {
    const p = def('minecraft:donkey').parts;
    expect(find(p, 'left_ear').boxes.map(flat)).toEqual([[0, 12, [-1, -7, 0], [2, 7, 1], 0, false]]);
    expect(find(p, 'right_ear').rotation).toEqual([Math.PI / 12, 0, -Math.PI / 12]);
    expect(find(p, 'left_chest').rotation).toEqual([0, -Math.PI / 2, 0]);
    expect(def('minecraft:donkey').space).toEqual({ kind: 'entity', scale: 0.87 });
    expect(find(p, 'body').pivot).toEqual([0, 11, 5]);
  });
  it('箱子只在 chest 时显示', async () => {
    const h = await handle('minecraft:donkey');
    h.setPose({});
    expect(obj(h, 'left_chest').visible).toBe(false);
    h.setPose({ controls: { chest: 1 } });
    expect(obj(h, 'right_chest').visible).toBe(true);
  });
});

describe('骡（DonkeyModel）', () => {
  it('长耳朵 2×7×1、歪 π/12，两侧箱子，整体缩小 0.92', () => {
    const p = def('minecraft:mule').parts;
    expect(find(p, 'left_ear').boxes.map(flat)).toEqual([[0, 12, [-1, -7, 0], [2, 7, 1], 0, false]]);
    expect(find(p, 'right_ear').rotation).toEqual([Math.PI / 12, 0, -Math.PI / 12]);
    expect(find(p, 'left_chest').rotation).toEqual([0, -Math.PI / 2, 0]);
    expect(def('minecraft:mule').space).toEqual({ kind: 'entity', scale: 0.92 });
    expect(find(p, 'body').pivot).toEqual([0, 11, 5]);
  });
  it('箱子只在 chest 时显示', async () => {
    const h = await handle('minecraft:mule');
    h.setPose({});
    expect(obj(h, 'left_chest').visible).toBe(false);
    h.setPose({ controls: { chest: 1 } });
    expect(obj(h, 'right_chest').visible).toBe(true);
  });
});

describe('骷髅马（UndeadHorseRenderer：HorseModel，没有 1.1 的缩放）', () => {
  it('网格同马、不缩放，动作同马', () => {
    expect(def('minecraft:skeleton_horse').parts).toBe(def('minecraft:horse').parts);
    expect(def('minecraft:skeleton_horse').space).toEqual({ kind: 'entity' });
    expect(def('minecraft:skeleton_horse').apply).toBe(def('minecraft:horse').apply);
    expect(def('minecraft:skeleton_horse').variants.default).toBe('minecraft:entity/horse/horse_skeleton');
  });
});

describe('僵尸马（UndeadHorseRenderer：HorseModel，没有 1.1 的缩放）', () => {
  it('网格同马、不缩放，动作同马', () => {
    expect(def('minecraft:zombie_horse').parts).toBe(def('minecraft:horse').parts);
    expect(def('minecraft:zombie_horse').space).toEqual({ kind: 'entity' });
    expect(def('minecraft:zombie_horse').apply).toBe(def('minecraft:horse').apply);
    expect(def('minecraft:zombie_horse').variants.default).toBe('minecraft:entity/horse/horse_zombie');
  });
});

describe('骆驼（AdultCamelModel、CamelAnimation）', () => {
  it('身子 15×12×27、头三块、尾巴 0 厚，128 × 128', () => {
    const d = def('minecraft:camel');
    expect(d.texSize).toEqual([128, 128]);
    expect(find(d.parts, 'head').boxes.map(flat)).toEqual([
      [60, 24, [-3.5, -7, -15], [7, 8, 19], 0, false],
      [21, 0, [-3.5, -21, -15], [7, 14, 7], 0, false],
      [50, 0, [-2.5, -21, -21], [5, 5, 6], 0, false],
    ]);
    expect(find(d.parts, 'tail').boxes.map(flat)).toEqual([[122, 0, [-1.5, 0, 0], [3, 14, 0], 0, false]]);
  });

  it('头的限位，jumpCooldown 时低头；坐着的动画在 1 秒末把身子放低', async () => {
    const h = await handle('minecraft:camel');
    h.setPose({ controls: { headYaw: 90, headPitch: 90 } });
    expect(obj(h, 'head').rotation.y).toBeCloseTo((30 * Math.PI) / 180, 6);
    expect(obj(h, 'head').rotation.x).toBeCloseTo((45 * Math.PI) / 180, 6);
    h.setPose({ controls: { headPitch: 40, jumpCooldown: 55 } });
    expect(obj(h, 'head').rotation.x).toBeCloseTo((70 * Math.PI) / 180, 6);
    h.setPose({});
    const y0 = obj(h, 'body').position.y;
    h.setPose({ controls: { sitPose: 20 } });
    expect(obj(h, 'body').position.y).toBeGreaterThan(y0);
  });
});

describe('骆驼尸壳（CamelHuskRenderer：AdultCamelModel）', () => {
  it('网格、动作同骆驼，贴图 camel_husk', () => {
    expect(def('minecraft:camel_husk').parts).toBe(def('minecraft:camel').parts);
    expect(def('minecraft:camel_husk').apply).toBe(def('minecraft:camel').apply);
    expect(def('minecraft:camel_husk').variants.default).toBe('minecraft:entity/camel/camel_husk');
  });
});

describe('嗅探兽（SnifferModel、SnifferAnimation）', () => {
  it('部件挂在 bone 下，身子三块（苔藓外扩 0.5、肚皮 0 厚），六条腿', () => {
    const p = def('minecraft:sniffer').parts;
    expect(p.map((x) => x.name)).toEqual(['bone']);
    expect(find(p, 'body').boxes.map(flat)).toEqual([
      [62, 68, [-12.5, -14, -20], [25, 29, 40], 0, false],
      [62, 0, [-12.5, -14, -20], [25, 24, 40], 0.5, false],
      [87, 68, [-12.5, 12, -20], [25, 0, 40], 0, false],
    ]);
    expect(find(p, 'bone').children!.length).toBe(7);
    expect(find(p, 'head').pivot).toEqual([0, 6.5, -19.48]);
  });

  it('头跟着转；走路和挖的关键帧会动腿和头', async () => {
    const h = await handle('minecraft:sniffer');
    h.setPose({ controls: { headYaw: 20 } });
    expect(obj(h, 'head').rotation.y).toBeCloseTo((20 * Math.PI) / 180, 6);
    h.setPose({});
    const leg0 = obj(h, 'left_front_leg').rotation.x;
    h.setPose({ controls: { walk: 0.1, walkAmount: 0.05 } });
    expect(obj(h, 'left_front_leg').rotation.x).not.toBeCloseTo(leg0, 3);
    h.setPose({ controls: { dig: 40 } });
    expect(obj(h, 'head').rotation.x).not.toBeCloseTo(0, 3);
  });
});

describe('炽足兽（AdultStriderModel）', () => {
  it('身子 16×14×16，鬃毛 12×0×16、右边镜像', () => {
    const p = def('minecraft:strider').parts;
    expect(find(p, 'body').boxes.map(flat)).toEqual([[0, 0, [-8, -6, -8], [16, 14, 16], 0, false]]);
    expect(find(p, 'right_top_bristle').boxes.map(flat)).toEqual([[16, 33, [-12, 0, 0], [12, 0, 16], 0, true]]);
    expect(find(p, 'left_bottom_bristle').pivot).toEqual([8, 3, -8]);
    expect(def('minecraft:strider').texSize).toEqual([64, 128]);
  });

  it('站着：身子 y = 2，鬃毛按 age 飘；冻着抖在整体变换里', async () => {
    const h = await handle('minecraft:strider');
    h.setPose({ controls: { age: 5 } });
    expect(obj(h, 'body').position.y).toBeCloseTo(2, 6);
    expect(obj(h, 'left_top_bristle').rotation.z).toBeCloseTo(0.87266463 + 0.1 * Math.sin(2), 6);
    expect(obj(h, 'right_bottom_bristle').rotation.z).toBeCloseTo(-1.2217305 + 0.05 * Math.sin(-2), 6);
    h.setPose({ controls: { age: 5, shaking: 1 } });
    closeMatrix(obj(h, 'root_pose').matrix, rootOpsMatrix([{ ry: -Math.cos(5 * 3.25) * Math.PI * 0.4 }]));
  });
});

describe('快乐恶魂（HappyGhastModel、HappyGhastHarnessModel）', () => {
  it('放大 4 倍，九条触手；套挽具的变种身子缩到 0.9375、多一层挽具', () => {
    const d = def('minecraft:happy_ghast');
    expect(d.space).toEqual({ kind: 'entity', scale: 4 });
    expect(find(d.parts, 'body').children!.length).toBe(9);
    expect(find(d.parts, 'tentacle7').boxes.map(flat)).toEqual([[0, 0, [-1, 0, -1], [2, 8, 2], 0, false]]);
    expect(find(d.parts, 'body').scale).toBeUndefined();
    expect(find(d.variantParts!.red!, 'body').scale).toBe(0.9375);
    expect((d.layers![0]!.texture as Record<string, string>).red).toBe('minecraft:entity/equipment/happy_ghast_body/red_harness');
    expect(d.layers![0]!.boxes.goggles![0]!.grow).toBe(0.15);
  });

  it('护目镜：没人骑时翻上去，ridden 时放下来；触手按 age', async () => {
    const h = await handle('minecraft:happy_ghast', 'blue');
    h.setPose({ controls: { age: 1 } });
    expect(obj(h, 'goggles').rotation.x).toBeCloseTo(-0.7854, 6);
    expect(obj(h, 'goggles').position.y).toBeCloseTo(9, 6);
    expect(obj(h, 'tentacle2').rotation.x).toBeCloseTo(0.2 * Math.sin(2.3) + 0.4, 6);
    expect(obj(h, 'body').scale.x).toBeCloseTo(0.9375, 6);
    h.setPose({ controls: { ridden: 1 } });
    expect(obj(h, 'goggles').position.y).toBeCloseTo(14, 6);
  });
});

describe('allay（AllayModel）', () => {
  it('部件挂在 root（y = 23.5）下，身子两层、翅膀 0 厚', () => {
    const p = def('minecraft:allay').parts;
    const L = def('minecraft:allay').layers![0]!;
    expect(p.map((x) => x.name)).toEqual(['root']);
    expect(L.kind).toBe('translucent');
    expect(L.texture).toBe('minecraft:entity/allay/allay');
    expect(find(p, 'body').boxes).toEqual([]);
    expect(L.boxes.body!.map(flat)).toEqual([
      [0, 10, [-1.5, 0, -1], [3, 4, 2], 0, false],
      [0, 16, [-1.5, 0, -1], [3, 5, 2], -0.2, false],
    ]);
    expect(L.boxes.left_wing!.map(flat)).toEqual([[16, 14, [0, 1, 0], [0, 5, 8], 0, false]]);
    expect(find(p, 'head').pivot).toEqual([0, -3.99, 0]);
  });

  it('悬着：上下浮、翅膀张开；飞：身子前倾 π/4；跳舞转圈：root 绕 y 转 4π·spinning', async () => {
    const h = await handle('minecraft:allay');
    h.setPose({ controls: { age: 10 } });
    expect(obj(h, 'root').position.y).toBeCloseTo(23.5 + Math.cos((90 * Math.PI) / 180) * 0.25, 6);
    expect(obj(h, 'right_wing').rotation.x).toBeCloseTo(0.43633232, 6);
    expect(obj(h, 'left_wing').rotation.y).toBeCloseTo(Math.PI / 4 - Math.cos((200 * Math.PI) / 180) * Math.PI * 0.15, 6);
    h.setPose({ controls: { walkAmount: 0.6 } });
    expect(obj(h, 'body').rotation.x).toBeCloseTo(Math.PI / 4, 6);
    expect(obj(h, 'right_wing').rotation.x).toBeCloseTo(0, 6);
    h.setPose({ controls: { dancing: 1, spinning: 0.25 } });
    expect(obj(h, 'root').rotation.y).toBeCloseTo(Math.PI, 6);
    h.setPose({ controls: { holding: 1 } });
    expect(obj(h, 'right_arm').rotation.x).toBeCloseTo(-Math.PI / 3, 6);
    expect(obj(h, 'left_arm').rotation.y).toBeCloseTo(-0.27925268, 6);
  });
});

describe('铜傀儡（CopperGolemModel、CopperGolemAnimation）', () => {
  it('网格同雕像的站姿，根上的部件往下挪 24；四种氧化程度，眼睛层不受光', () => {
    const d = def('minecraft:copper_golem');
    expect(find(d.parts, 'body').pivot).toEqual([0, 19, 0]);
    expect(find(d.parts, 'right_leg').pivot).toEqual([0, 19, 0]);
    expect(find(d.parts, 'head').pivot).toEqual([0, -6, 0]);
    expect(find(d.parts, 'head').boxes[0]!.grow).toBe(0.015);
    expect(Object.keys(d.variants)).toEqual(['unaffected', 'exposed', 'weathered', 'oxidized']);
    expect(d.layers![0]!.kind).toBe('eyes');
    expect((d.layers![0]!.texture as Record<string, string>).oxidized).toBe('minecraft:entity/copper_golem/copper_golem_eyes_oxidized');
  });

  it('拿着东西时手臂至少抬到 −0.87266463；开箱子的关键帧会动', async () => {
    const h = await handle('minecraft:copper_golem');
    h.setPose({ controls: { holding: 1 } });
    expect(obj(h, 'right_arm').rotation.x).toBeLessThanOrEqual(-0.87266463 + 1e-6);
    expect(obj(h, 'left_arm').rotation.z).toBeGreaterThanOrEqual(0.064577185 - 1e-6);
    h.setPose({});
    const x0 = obj(h, 'head').rotation.x;
    h.setPose({ controls: { getItem: 20 } });
    const moved = ['head', 'body', 'right_arm', 'left_arm'].some((n) => Math.abs(obj(h, n).rotation.x - (n === 'head' ? x0 : 0)) > 1e-3);
    expect(moved).toBe(true);
  });
});

describe('嘎枝（CreakingModel、CreakingAnimation）', () => {
  it('root → upper_body → 头；头上两片 0 厚的枝杈；眼睛层只有头', () => {
    const d = def('minecraft:creaking');
    expect(find(d.parts, 'upper_body').pivot).toEqual([-1, -19, 0]);
    expect(find(d.parts, 'head').boxes.map(flat)[3]).toEqual([34, 12, [-12, -14, 0], [9, 14, 0], 0, false]);
    expect(Object.keys(d.layers![0]!.boxes)).toEqual(['head']);
    expect(d.layers![0]!.kind).toBe('eyes');
    expect(d.layers![0]!.opacity!({})).toBe(0);
    expect(d.layers![0]!.opacity!({ eyesGlowing: 1 })).toBe(1);
  });

  it('canMove 为 0 时走路不动腿；攻击的关键帧会动胳膊', async () => {
    const h = await handle('minecraft:creaking');
    h.setPose({});
    const leg0 = obj(h, 'left_leg').rotation.x;
    h.setPose({ controls: { walk: 0.3, walkAmount: 1, canMove: 0 } });
    expect(obj(h, 'left_leg').rotation.x).toBeCloseTo(leg0, 6);
    h.setPose({ controls: { walk: 0.3, walkAmount: 1 } });
    expect(obj(h, 'left_leg').rotation.x).not.toBeCloseTo(leg0, 3);
    h.setPose({ controls: { attack: 6 } });
    expect(Math.abs(obj(h, 'right_arm').rotation.x) + Math.abs(obj(h, 'upper_body').rotation.x)).toBeGreaterThan(1e-3);
  });
});

describe('鹦鹉螺（NautilusModel、NautilusAnimation）', () => {
  it('root（0, 29, −6）下挂壳和身子，嘴朝 +z', () => {
    const p = def('minecraft:nautilus').parts;
    expect(p[0]!.pivot).toEqual([0, 29, -6]);
    expect(find(p, 'shell').boxes.map(flat)).toEqual([
      [0, 0, [-7, -10, -7], [14, 10, 16], 0, false],
      [0, 26, [-7, 0, -7], [14, 8, 20], 0, false],
      [48, 26, [-7, 0, 6], [14, 8, 0], 0, false],
    ]);
    expect(find(p, 'upper_mouth').boxes[0]!.grow).toBe(-0.001);
    expect(find(p, 'shell').children).toBeUndefined();
  });

  it('身子转向限 ±10°；游的关键帧按 age 一直在播', async () => {
    const h = await handle('minecraft:nautilus');
    h.setPose({ controls: { headYaw: 40, headPitch: -5 } });
    expect(obj(h, 'body').rotation.y).toBeCloseTo((10 * Math.PI) / 180, 3);
    h.setPose({ controls: { age: 0 } });
    const a = obj(h, 'upper_mouth').rotation.x;
    h.setPose({ controls: { age: 1 } });
    expect(obj(h, 'upper_mouth').rotation.x).not.toBeCloseTo(a, 4);
  });
});

describe('僵尸鹦鹉螺（ZombieNautilusRenderer、ZombieNautilusCoralModel）', () => {
  it('temperate 同鹦鹉螺的网格；warm 壳上多一组珊瑚（0 厚的面）', () => {
    const d = def('minecraft:zombie_nautilus');
    expect(find(d.parts, 'shell').children).toBeUndefined();
    const w = d.variantParts!.warm!;
    expect(find(w, 'corals').pivot).toEqual([8, 4.5, -8]);
    expect(find(w, 'pink_coral').boxes.map(flat)).toEqual([[-8, 94, [-4.5, 4.5, 0], [6, 0, 8], 0, false]]);
    expect(find(w, 'red_coral_second').rotation).toEqual([0, -0.829, 0]);
    expect(d.variants.warm).toBe('minecraft:entity/nautilus/zombie_nautilus_coral');
    expect(d.apply).not.toBe(def('minecraft:nautilus').apply); // 多了“套护甲时珊瑚不画”，见鹦鹉螺护甲
  });
});

describe('焦骸（SkeletonModel.createSingleModelDualBodyLayer）', () => {
  it('细条的骷髅身子外面套一层，64 × 64；动作同骷髅', () => {
    const d = def('minecraft:parched');
    expect(d.texSize).toEqual([64, 64]);
    expect(find(d.parts, 'left_arm').boxes.map(flat)).toEqual([
      [56, 16, [-1, -2, -1], [2, 12, 2], 0, false],
      [40, 48, [-1.45, -2.025, -1.5], [3, 12, 3], 0, false],
    ]);
    expect(find(d.parts, 'head').boxes[1]!.grow).toBe(0.2);
    expect(find(d.parts, 'right_arm').pivot).toEqual([-5.5, 2, 0]);
    expect(d.apply).toBe(def('minecraft:skeleton').apply);
  });
});

describe('幻术师（IllusionerRenderer：IllagerModel，帽子层显示）', () => {
  it('掠夺者的网格，头上多一层帽子（8×12×8，外扩 0.45）', () => {
    const p = def('minecraft:illusioner').parts;
    expect(find(p, 'hat').boxes.map(flat)).toEqual([[32, 0, [-4, -10, -4], [8, 12, 8], 0.45, false]]);
    expect(find(p, 'nose').pivot).toEqual([0, -2, 0]);
    expect(def('minecraft:illusioner').space).toEqual({ kind: 'entity', scale: 0.9375 });
  });

  it('默认交叉双手；5 是拉弓', async () => {
    const h = await handle('minecraft:illusioner');
    h.setPose({});
    expect(obj(h, 'arms').visible).toBe(true);
    h.setPose({ controls: { armPose: 5, headPitch: 10 } });
    expect(obj(h, 'arms').visible).toBe(false);
    expect(obj(h, 'right_arm').rotation.x).toBeCloseTo(-Math.PI / 2 + (10 * Math.PI) / 180, 6);
    expect(obj(h, 'left_arm').rotation.z).toBeCloseTo(Math.PI / 2, 6);
  });
});

describe('巨人（GiantMobRenderer）', () => {
  it('僵尸的网格和贴图，整体放大 6 倍', () => {
    const d = def('minecraft:giant');
    expect(d.parts).toBe(def('minecraft:zombie').parts);
    expect(d.space).toEqual({ kind: 'entity', scale: 6 });
    expect(d.variants.default).toBe('minecraft:entity/zombie/zombie');
  });
});

describe('鞍层（SimpleEquipmentLayer：各生物的 *_SADDLE）', () => {
  it('猪：猪的网格整体外扩 0.5；saddle 时才画', async () => {
    const d = def('minecraft:pig');
    expect(d.layers![0]!.texture).toBe('minecraft:entity/equipment/pig_saddle/saddle');
    expect(d.layers![0]!.boxes.head![0]!.grow).toBe(0.5);
    expect(d.layers![0]!.opacity!({})).toBe(0);
    expect(d.layers![0]!.opacity!({ saddle: 1 })).toBe(1);
  });

  it('马类：整套网格加鞍、笼头，缰绳挂在空部件上、ridden 时才显示', async () => {
    const d = def('minecraft:horse');
    const b = d.layers!.find((l) => l.texture === 'minecraft:entity/equipment/horse_saddle/saddle')!.boxes;
    expect(b.body!.map(flat)).toContainEqual([26, 0, [-5, -8, -9], [10, 9, 9], 0.5, false]);
    expect(b.head_parts!.map(flat)).toContainEqual([1, 1, [-3, -11, -1.9], [6, 5, 6], 0.22, false]);
    expect(b.left_saddle_line!.map(flat)).toEqual([[32, 2, [3.1, -6, -8], [0, 3, 16], 0, false]]);
    expect(find(d.parts, 'left_saddle_line').rotation).toEqual([-Math.PI / 6, 0, 0]);
    expect(d.space).toEqual({ kind: 'entity', scale: 1.1 });
    expect(def('minecraft:mule').layers![0]!.texture).toBe('minecraft:entity/equipment/mule_saddle/saddle');
    expect(def('minecraft:donkey').layers![0]!.boxes.left_ear).toBeDefined();
    const h = await handle('minecraft:zombie_horse');
    h.setPose({ controls: { saddle: 1 } });
    expect(obj(h, 'left_saddle_line').visible).toBe(false);
    h.setPose({ controls: { saddle: 1, ridden: 1 } });
    expect(obj(h, 'right_saddle_line').visible).toBe(true);
  });

  it('骆驼：鞍三块外扩 0.05，缰绳 reins ridden 时才显示；炽足兽、鹦鹉螺各有鞍', async () => {
    const d = def('minecraft:camel');
    expect(d.layers![0]!.boxes.body!.length).toBe(1 + 3);
    expect(d.layers![0]!.boxes.reins!.length).toBe(3);
    expect(def('minecraft:camel_husk').layers![0]!.texture).toBe('minecraft:entity/equipment/camel_husk_saddle/saddle');
    const h = await handle('minecraft:camel');
    h.setPose({});
    expect(obj(h, 'reins').visible).toBe(false);
    h.setPose({ controls: { ridden: 1 } });
    expect(obj(h, 'reins').visible).toBe(true);
    expect(def('minecraft:strider').layers![0]!.texture).toBe('minecraft:entity/equipment/strider_saddle/saddle');
    expect(def('minecraft:nautilus').layers!.find((l) => l.texture === 'minecraft:entity/equipment/nautilus_saddle/saddle')!.boxes.shell![0]!.grow).toBe(0.2);
  });
});

describe('猫的坐、躺、放松（AdultFelineModel、CatRenderer.setupRotations）', () => {
  it('坐：身子斜 π/4、往上 4 往后 5，后腿收到 −π/2', async () => {
    const h = await handle('minecraft:cat');
    h.setPose({ controls: { sitting: 1 } });
    expect(obj(h, 'body').rotation.x).toBeCloseTo(Math.PI / 4, 6);
    expect(obj(h, 'body').position.y).toBeCloseTo(12 - 4, 6);
    expect(obj(h, 'body').position.z).toBeCloseTo(-10 + 5, 6);
    expect(obj(h, 'left_hind_leg').rotation.x).toBeCloseTo(-Math.PI / 2, 6);
    expect(obj(h, 'left_hind_leg').position.z).toBeCloseTo(5 - 4, 6);
    expect(obj(h, 'tail2').rotation.x).toBeCloseTo(2.670354, 6);
  });

  it('侧躺：头歪、腿摊开，整个挪一下绕 z 转 90°·lieDown；放松时头往后仰', async () => {
    const h = await handle('minecraft:cat');
    h.setPose({ controls: { lieDown: 1, lieDownTail: 1 } });
    expect(obj(h, 'head').rotation.z).toBeCloseTo(-1.2707963, 6);
    expect(obj(h, 'right_hind_leg').position.y).toBeCloseTo(18 + 2, 6);
    expect(obj(h, 'tail1').rotation.x).toBeCloseTo(0.8, 6);
    closeMatrix(obj(h, 'root_pose').matrix, rootOpsMatrix([{ t: [0.4, 0.15, 0.1] }, { rz: 90 }]));
    h.setPose({ controls: { lieDown: 0.5 } });
    closeMatrix(obj(h, 'root_pose').matrix, rootOpsMatrix([{ t: [0.2, 0.075, 0.05] }, { rz: 45 }]));
    h.setPose({ controls: { relax: 1 } });
    expect(obj(h, 'head').rotation.x).toBeCloseTo(-0.58177644, 6);
  });

  it('豹猫也走 felineApply，坐和躺的控制量不在它的控制量里', () => {
    expect(def('minecraft:cat').apply).toBe(def('minecraft:ocelot').apply);
    expect('sitting' in def('minecraft:ocelot').controls).toBe(false);
  });
});

describe('马铠（SimpleEquipmentLayer HORSE_BODY）', () => {
  it('马的网格外扩 0.1；armor 选材料，皮革两层（染色的底层、不染色的 overlay）', () => {
    const d = def('minecraft:horse');
    const armor = d.layers!.filter((l) => String(l.texture).includes('horse_body'));
    expect(armor.map((l) => l.texture)).toEqual(['leather', 'leather_overlay', 'copper', 'iron', 'gold', 'diamond', 'netherite'].map((m) => 'minecraft:entity/equipment/horse_body/' + m));
    expect(armor[0]!.tint).toBe('#A06540');
    expect(armor[1]!.tint).toBeUndefined();
    expect(armor[0]!.boxes.body![0]!.grow).toBeCloseTo(0.15, 9);
    expect(armor[0]!.boxes.head_parts![0]!.grow).toBeCloseTo(0.1, 9);
    expect(armor.map((l) => l.opacity!({ armor: 1 }))).toEqual([1, 1, 0, 0, 0, 0, 0]);
    expect(armor.map((l) => l.opacity!({ armor: 5 }))).toEqual([0, 0, 0, 0, 0, 1, 0]);
    expect(armor.every((l) => l.opacity!({}) === 0)).toBe(true);
    expect(def('minecraft:zombie_horse').layers!.length).toBe(1 + 7);
    expect('armor' in def('minecraft:skeleton_horse').controls).toBe(true);
    expect('armor' in def('minecraft:donkey').controls).toBe(false);
  });
});

describe('狼铠（WolfArmorLayer）', () => {
  it('狼的网格外扩 0.2；底层、染色的 overlay、三种裂纹', () => {
    const l = def('minecraft:wolf').layers!.filter((x) => String(x.texture).includes('armadillo') || String(x.texture).includes('crackiness'));
    expect(l.map((x) => x.texture)).toEqual([
      'minecraft:entity/equipment/wolf_body/armadillo_scute',
      'minecraft:entity/equipment/wolf_body/armadillo_scute_overlay',
      'minecraft:entity/wolf/wolf_armor_crackiness_low',
      'minecraft:entity/wolf/wolf_armor_crackiness_medium',
      'minecraft:entity/wolf/wolf_armor_crackiness_high',
    ]);
    expect(l[0]!.boxes.real_head![0]!.grow).toBeCloseTo(0.2, 9);
    expect(l.map((x) => x.opacity!({ armor: 1 }))).toEqual([1, 0, 0, 0, 0]);
    expect(l.map((x) => x.opacity!({ armor: 1, armorDyed: 1, armorCracks: 2 }))).toEqual([1, 1, 0, 1, 0]);
    expect(l.map((x) => x.opacity!({ armorCracks: 2 }))).toEqual([0, 0, 0, 0, 0]);
    expect(l[2]!.kind).toBe('translucent');
  });
});

describe('项圈（WolfCollarLayer、CatCollarLayer）', () => {
  it('collar 是染料序号 + 1，按 textureDiffuseColor 染；猫的项圈网格外扩 0.01（尾巴末节不变）', () => {
    const w = def('minecraft:wolf').layers!.find((x) => x.texture === 'minecraft:entity/wolf/wolf_collar')!;
    expect(w.opacity!({})).toBe(0);
    expect(w.opacity!({ collar: 15 })).toBe(1);
    expect(w.tintOf!({ collar: 15 })).toBe('#B02E26');
    expect(w.tintOf!({ collar: 1 })).toBe('#F9FFFE');
    const c = def('minecraft:cat').layers![0]!;
    expect(c.texture).toBe('minecraft:entity/cat/cat_collar');
    expect(c.boxes.body![0]!.grow).toBeCloseTo(0.01, 9);
    expect(c.boxes.tail2![0]!.grow).toBe(-0.02);
    expect(def('minecraft:cat').apply).toBe(def('minecraft:ocelot').apply);
  });
});

describe('鹦鹉螺护甲（NautilusArmorModel）', () => {
  it('只有壳（外扩 0.01），armor 选五种材料；僵尸鹦鹉螺套了护甲时珊瑚不画', async () => {
    const l = def('minecraft:nautilus').layers!.filter((x) => String(x.texture).includes('nautilus_body'));
    expect(l.map((x) => String(x.texture).split('/').pop())).toEqual(['copper', 'iron', 'gold', 'diamond', 'netherite']);
    expect(l[0]!.boxes.shell!.map((b) => b.grow ?? 0)).toEqual([0.01, 0.01, 0]);
    expect(l.map((x) => x.opacity!({ armor: 4 }))).toEqual([0, 0, 0, 1, 0]);
    const h = await handle('minecraft:zombie_nautilus', 'warm');
    h.setPose({});
    expect(obj(h, 'corals').visible).toBe(true);
    h.setPose({ controls: { armor: 2 } });
    expect(obj(h, 'corals').visible).toBe(false);
    const t = await handle('minecraft:zombie_nautilus', 'temperate');
    t.setPose({ controls: { armor: 2 } });
  });
});

describe('快乐恶魂的绳子（RopesLayer）', () => {
  it('网格外扩 0.2，只有套挽具的变种有，ropes 时才画', () => {
    const l = def('minecraft:happy_ghast').layers![1]!;
    expect((l.texture as Record<string, string>).red).toBe('minecraft:entity/ghast/happy_ghast_ropes');
    expect((l.texture as Record<string, string>).default).toBeUndefined();
    expect(l.boxes.body![0]!.grow).toBeCloseTo(0.2, 9);
    expect(l.boxes.tentacle8![0]!.size).toEqual([2, 5, 2]);
    expect(l.opacity!({})).toBe(0);
    expect(l.opacity!({ ropes: 1 })).toBe(1);
  });
});

describe('马的花纹（HorseMarkingLayer）', () => {
  it('本体同一套网格、半透明，markings 选四种', () => {
    const l = def('minecraft:horse').layers!.filter((x) => String(x.texture).includes('markings'));
    expect(l.map((x) => x.texture)).toEqual(['white', 'whitefield', 'whitedots', 'blackdots'].map((m) => 'minecraft:entity/horse/horse_markings_' + m));
    expect(l.every((x) => x.kind === 'translucent')).toBe(true);
    expect(l.map((x) => x.opacity!({ markings: 3 }))).toEqual([0, 0, 1, 0]);
    expect(l[0]!.boxes.body).toEqual(def('minecraft:horse').parts.find((p) => p.name === 'body')!.boxes);
  });
});

describe('幻术师的分身（IllusionerRenderer、EntityModelDef.copies）', () => {
  it('不隐身照常一份；invisible 时四份，位移加上按 age 的晃动，不随朝向转', async () => {
    const h = await handle('minecraft:illusioner');
    h.setPose({});
    expect(obj(h, 'copy0').visible).toBe(true);
    expect(obj(h, 'copy1').visible).toBe(false);
    h.setPose({ yaw: 90, controls: { invisible: 1, age: 2, clone1x: 3, clone1z: -1, headYaw: 30 } });
    expect(obj(h, 'copy3').visible).toBe(true);
    // 世界里的位移：object 绕 y 转了 −90°，slot 的位置反着转回来，合起来还是 (3, 0, −1) 加晃动
    const w = new THREE.Vector3();
    h.object.updateMatrixWorld(true);
    obj(h, 'copy1').getWorldPosition(w);
    expect(w.x).toBeCloseTo(3 + Math.cos(1 + 1) * 0.025, 6);
    expect(w.y).toBeCloseTo(Math.cos(1 + 1.5) * 0.0125, 6);
    expect(w.z).toBeCloseTo(-1 + Math.cos(1 + 1.4) * 0.025, 6);
    // 复制的姿势同步：头的转角一样
    const heads: number[] = [];
    obj(h, 'copy2').traverse((o) => {
      if (o.name === 'head') heads.push(o.rotation.y);
    });
    expect(heads[0]).toBeCloseTo((30 * Math.PI) / 180, 6);
  });
});
