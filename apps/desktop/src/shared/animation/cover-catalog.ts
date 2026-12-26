// 首屏交错展示题材。位置从左上角量，x、y 用画幅百分比，高度按短边百分比，文字大小是字号。
// 角色只记录姿势、装备和镜头内位置。道具都走原生物品选择器，随资源包换装。
import type { CoverPose } from './cover-poses';
import type { LetteringId } from './cover-type';
import type { AnimProp } from './schema';

export const COVER_GROUPS = ['survival', 'build', 'battle', 'redstone', 'discovery', 'friends'] as const;
export const BACKDROPS = ['valley', 'sunset', 'clash', 'workshop', 'cavern', 'clouds', 'ice', 'forest', 'volcano', 'highlands', 'lagoon', 'midnight', 'spectrum'] as const;
export type Backdrop = (typeof BACKDROPS)[number];
export type CoverGroup = (typeof COVER_GROUPS)[number];
export type Placement = readonly [x: number, y: number, size: number];
export type CoverProps = Partial<Record<AnimProp, number>>;

interface Kit {
  square?: Placement;
  roll?: number;
  main?: string;
  off?: string;
  armor?: 'iron' | 'diamond' | 'netherite' | 'gold';
  enchanted?: boolean;
  hide?: boolean;
  props?: CoverProps;
}
export interface Subject extends Kit {
  cape: 'scout' | 'azure' | 'ember' | 'dusk' | 'gear' | 'fern';
  pose: CoverPose;
  wide: Placement;
  tall: Placement;
  yaw: number;
}
export interface Caption {
  style: LetteringId;
  wide: Placement;
  tall: Placement;
  square?: Placement;
  span: number;
  turn: number;
  copy?: string;
}
export interface CoverLayout {
  group: CoverGroup;
  scene: Backdrop;
  second?: Backdrop;
  actors: readonly Subject[];
  lead?: 'steve' | 'mystic_stars';
  captions?: readonly Caption[];
  stackInPortrait?: boolean;
  blur?: number;
  lighting?: { fill: string; rim: string; key: string; intensity: number };
}

const person = (cape: Subject['cape'], pose: CoverPose, wide: Placement, tall: Placement, yaw: number, kit: Kit = {}): Subject =>
  ({ cape, pose, wide, tall, yaw, ...kit });
const text = (style: LetteringId, wide: Placement, tall: Placement, span: number, turn = 0, copy?: string): Caption =>
  ({ style, wide, tall, span, turn, copy });

const pick = { headX: 1, headY: -4, rightArmZ: 9, rightArmX: -6, rightElbow: 2, rightLegX: 0, leftLegX: 0, leftArmX: -7, leftArmZ: -8, leftLegZ: 0, mainHandRotX: -12, mainHandScale: 0.93, offHandRotY: 55, offHandRotZ: 96, offHandScale: 0.75 };
const brandish = { rightArmX: -53, rightArmZ: 2, rightElbow: 14, mainHandRotX: 31, mainHandRotY: 8, mainHandRotZ: 12, mainHandScale: 0.96, headZ: 10 };
const shield = { offHandRotY: 55, offHandRotZ: 73, offHandScale: 0.8, leftArmX: -14, leftElbow: 6 };

// 热门构图仍按六种题材检索。站位分开记录，重排竖屏时不拉伸人物。
const POPULAR_LAYOUTS = {
  'sky-chest': {
    group: 'survival', scene: 'highlands', blur: 2.5, actors: [
      person('scout', 'sit', [55, 51, 81], [51, 51, 83], -21, { main: 'diamond_pickaxe', props: {
        headX: -12, headY: 16, rightArmX: -23, rightElbow: 25, leftArmX: -14, mainHandRotX: 20, mainHandRotY: 40, mainHandScale: 0.83,
      } }),
    ], captions: [{ ...text('snow', [18, 13, 21], [32, 15, 23], 34), square: [18, 11, 15] }],
  },
  'blossom-cottage': {
    group: 'build', scene: 'valley', actors: [
      person('fern', 'wave', [18, 78, 58], [22, 74, 62], 26, { hide: true, main: 'cherry_sapling' }),
    ],
  },
  'six-hunters': {
    group: 'battle', scene: 'valley', actors: [
      person('fern', 'watch', [50, 85, 93], [50, 82, 88], 180, { props: { headX: -6, headY: 0, headZ: 0 } }),
      ...(['ember', 'dusk', 'gear', 'azure', 'scout', 'ember'] as const).map((cape, i) => {
        const n = Math.min(i, 5 - i), side = i < 3 ? 1 : -1;
        return person(cape, i % 2 ? 'jump' : 'fight',
          [50 - side * (42 - n * 15), [56, 38, 27][n]!, 55 - n * 10],
          [50 - side * (41 - n * 15), [51, 34, 20][n]!, 45 - n * 7],
          side * (33 - n * 9), { armor: 'iron', main: i % 2 ? 'iron_axe' : 'iron_sword', roll: -side * (27 - n * 9),
            square: [50 - side * (42 - n * 15), [57, 37, 21][n]!, 44 - n * 7],
            props: { headX: 12, headY: 0, rightArmX: -61, rightArmZ: 36, rightElbow: 12, mainHandRotX: 3, mainHandRotY: 41, mainHandScale: 0.89 } });
      }),
    ],
  },
  'secret-recipe': {
    group: 'redstone', scene: 'workshop', blur: 6, actors: [
      person('gear', 'present', [87, 77, 89], [73, 80, 85], -24, { hide: true, main: 'redstone' }),
    ], captions: [text('quartz', [22, 11, 18], [50, 10, 20], 38)],
  },
  'end-prison': {
    group: 'discovery', scene: 'midnight', actors: [
      person('fern', 'watch', [15, 74, 76], [23, 78, 78], 136, { main: 'diamond_pickaxe', enchanted: true,
        props: { rotX: 28, headX: 25, headY: -11, rightArmX: -25, mainHandRotY: 52 } }),
    ], lighting: { fill: '#CBAEFF', rim: '#F582FF', key: '#9AD4FF', intensity: 0.77 },
  },
  'last-stand': {
    group: 'friends', scene: 'sunset', actors: [
      person('dusk', 'watch', [50, 80, 89], [50, 79, 87], 155, { armor: 'netherite', main: 'mace', enchanted: true,
        props: { headX: 6, headY: 14, headZ: 0, rightArmX: -13, rightArmZ: 17, mainHandRotY: 46 } }),
    ], lighting: { fill: '#B0ADFF', rim: '#FFC8A3', key: '#DEACFF', intensity: 0.91 },
  },
  castaway: {
    lead: 'steve', group: 'survival', scene: 'lagoon', actors: [
      person('scout', 'sit', [34, 55, 77], [34, 54, 71], 22, {
        props: { headY: -19, headX: -6, headZ: -5, leftArmX: -12, rightArmX: -12 } }),
    ], captions: [text('snow', [81, 13, 23], [64, 13, 23], 34, -3)],
  },
  'tiny-planet': {
    lead: 'steve', group: 'build', scene: 'clouds', actors: [
      person('azure', 'present', [15, 80, 78], [25, 82, 70], 17, { hide: true, main: 'grass_block' }),
    ], captions: [text('snow', [9, 12, 13], [15, 11, 14], 11)],
  },
  'crystal-fight': {
    group: 'battle', scene: 'clouds', actors: [
      person('azure', 'sprint', [20, 61, 81], [21, 61, 66], 118, { main: 'diamond_sword', armor: 'iron', roll: -13,
        props: { headX: -7, headY: -12, rightArmX: -59, rightElbow: 12, mainHandRotY: 25, mainHandRotX: 32 } }),
      person('dusk', 'jump', [83, 45, 65], [78, 36, 60], -35, { main: 'netherite_sword', off: 'golden_apple', armor: 'iron', enchanted: true, roll: 21,
        props: { headX: 14, rightArmX: -66, mainHandRotX: 25, mainHandRotY: 9, mainHandScale: 0.93 } }),
    ],
  },
  'nested-vault': {
    lead: 'steve', group: 'redstone', scene: 'valley', actors: [
      person('gear', 'wonder', [82, 71, 62], [78, 78, 63], -131, { props: { headX: -22, headY: -4, headZ: -12 } }),
    ], captions: [{ ...text('acid', [84, 24, 28], [78, 53, 21], 21, -12), square: [86, 26, 19] }],
  },
  'lucky-chunk': {
    group: 'discovery', scene: 'clouds', actors: [
      person('scout', 'watch', [14, 58, 107], [23, 77, 85], 125, { main: 'tnt',
        props: { headX: -15, headY: 0, rightArmX: -32, rightArmZ: 8, rightElbow: 0, mainHandRotY: 39, mainHandScale: 0.86 } }),
    ],
  },
  squad: {
    group: 'friends', scene: 'spectrum', actors: [
      person('scout', 'fight', [50, 63, 92], [50, 67, 82], -15, { main: 'diamond_sword', square: [50, 71, 76],
        props: { headY: 14, headX: -4, rightArmX: -28, rightArmZ: 16, mainHandRotY: 13, mainHandRotX: -18, mainHandScale: 0.97, z: 116 } }),
      person('ember', 'fold', [30, 64, 79], [28, 43, 66], 24, { main: 'crossbow', roll: 6, square: [27, 46, 63], props: { mainHandScale: 0.66, rightArmX: -22, rightArmY: 0, rightArmZ: 18, rightElbow: 20, mainHandRotY: 29 } }),
      person('fern', 'guard', [70, 64, 79], [72, 43, 66], -26, { main: 'iron_axe', off: 'shield', roll: -6, square: [73, 46, 63], props: { ...shield, offHandScale: 0.59, mainHandScale: 0.8 } }),
      person('dusk', 'jump', [10, 72, 68], [11, 68, 62], 23, { main: 'trident', roll: -9, square: [13, 78, 52], props: { rightArmX: -58, rightArmZ: -18, mainHandRotY: 24, mainHandScale: 0.69 } }),
      person('azure', 'sprint', [90, 73, 69], [90, 69, 62], -22, { main: 'bow', roll: 10, square: [87, 78, 52] }),
    ],
  },
  'heart-wall': {
    lead: 'steve', group: 'survival', scene: 'midnight', actors: [
      person('ember', 'guard', [50, 54, 97], [50, 56, 109], -20, { main: 'diamond_sword', enchanted: true,
        props: { headX: 3, headY: 18, rightArmX: -32, rightElbow: 12, mainHandRotY: 42, mainHandRotX: 28 } }),
    ], captions: [text('quartz', [50, 82, 31], [50, 79, 31], 88)],
    lighting: { fill: '#CEAEFF', rim: '#FF4941', key: '#FFDBAD', intensity: 1.21 },
  },
  'ocean-factory': {
    group: 'build', scene: 'lagoon', second: 'lagoon', actors: [
      person('gear', 'point', [11, 80, 69], [16, 81, 64], 35, { hide: true, main: 'bricks' }),
    ], captions: [text('treasure', [11, 12, 17], [22, 16, 23], 22, 6)],
  },
  jailbreak: {
    group: 'battle', scene: 'midnight', actors: [
      person('dusk', 'watch', [33, 66, 82], [35, 71, 84], 132, { main: 'amethyst_shard', enchanted: true,
        props: { headY: 8, headX: -22, headZ: 0, rightArmX: 1, rightArmZ: 6, rightElbow: 8, mainHandRotY: 34, mainHandScale: 0.84 } }),
    ], lighting: { fill: '#7C70AE', rim: '#FFCD84', key: '#A598E7', intensity: 0.36 },
  },
  'heart-press': {
    group: 'redstone', scene: 'valley', actors: [
      person('gear', 'point', [16, 79, 98], [23, 81, 78], 137, { main: 'redstone_torch',
        props: { headX: -8, headY: -9, rightArmX: -65, rightArmZ: 18 } }),
    ],
  },
  'loot-stash': {
    group: 'discovery', scene: 'midnight', actors: [
      person('azure', 'present', [15, 66, 108], [23, 81, 79], 18, { main: 'tnt', square: [17, 71, 79],
        props: { headX: -6, headY: -12, leftArmX: -38, leftArmZ: -35, rightArmX: -27, rightElbow: 12 } }),
    ], captions: [text('quartz', [44, 13, 16], [31, 14, 21], 32, 4)],
  },
  parkour: {
    lead: 'steve', group: 'friends', scene: 'clouds', stackInPortrait: true, actors: [
      person('fern', 'balance', [48, 63, 60], [48, 61, 69], 29, { main: 'iron_sword',
        props: { headX: -4, headY: -11, leftArmZ: -62, rightArmZ: 53, rightLegX: 4, rightKnee: 5 } }),
    ], captions: [
      { ...text('lava', [28, 15, 23], [50, 11, 25], 43, 2), square: [25, 14, 16] },
      { ...text('ore', [70, 15, 22], [50, 24, 22], 47, 2, 'civilization'), square: [71, 14, 15] },
    ],
  },
} as const satisfies Record<string, CoverLayout>;

export const COVER_LAYOUTS = {
  'hundred-days': {
    lead: 'steve', group: 'survival', scene: 'cavern', actors: [
      person('fern', 'wonder', [78, 85, 145], [63, 77, 138], -18, {
        roll: -6, main: 'diamond_pickaxe', props: { ...brandish, headY: 16, headX: -12 },
      }),
    ], captions: [text('treasure', [25, 17, 40], [50, 13, 32], 46), text('quartz', [25, 43, 24], [50, 26, 22], 43, 0, 'caves')],
  },
  'sky-castle': {
    group: 'build', scene: 'sunset', actors: [
      person('scout', 'watch', [82, 84, 88], [73, 85, 94], -130, { main: 'diamond_pickaxe', armor: 'diamond', props: { headY: 8, rightArmX: -32, rightElbow: 16, mainHandRotY: 36 } }),
    ],
  },
  duel: {
    group: 'battle', scene: 'clash', actors: [
      person('azure', 'fight', [23, 75, 108], [27, 42, 85], 30, { roll: -8, main: 'diamond_sword', props: { rightArmX: -45, rightArmZ: 6, rightElbow: 8, headX: -3, headZ: -4, mainHandRotY: -39, mainHandRotX: 18, mainHandScale: 1.17 } }),
      person('ember', 'fight', [77, 74, 104], [72, 80, 93], -32, { roll: 8, main: 'golden_sword', off: 'shield', props: { ...shield, headY: 7, headX: 3, rightArmX: -46, rightElbow: 12, mainHandRotY: 38, mainHandRotX: 26, mainHandRotZ: 19, offHandScale: 0.57, offHandRotY: 37, offHandRotZ: 66 } }),
    ], captions: [text('treasure', [50, 76, 28], [50, 53, 22], 22, 8)],
  },
  vault: {
    group: 'redstone', scene: 'clouds', actors: [
      person('gear', 'point', [14, 87, 72], [16, 83, 72], 40, { main: 'redstone_torch', hide: true }),
    ], captions: [text('snow', [20, 36, 28], [50, 12, 29], 36, 6), text('redstone', [20, 58, 18], [50, 24, 18], 35, 6, 'piston')],
  },
  crystal: {
    lead: 'steve', group: 'discovery', scene: 'valley', second: 'forest', actors: [
      person('dusk', 'watch', [16, 82, 74], [23, 77, 73], 155, { main: 'diamond_pickaxe' }),
    ], captions: [text('ice', [73, 74, 24], [71, 79, 18], 43, -5)],
  },
  'one-block': {
    lead: 'steve', group: 'friends', scene: 'clouds', second: 'workshop', actors: [
      person('scout', 'watch', [25, 50, 65], [25, 52, 67], 15, { main: 'wooden_pickaxe', roll: -1, props: pick }),
      person('scout', 'watch', [73, 51, 63], [75, 52, 66], -17, { main: 'diamond_pickaxe', off: 'shield', armor: 'diamond', props: pick }),
    ], captions: [
      text('coin', [50, 12, 17], [50, 24, 18], 52),
      text('snow', [25, 88, 19], [25, 77, 12], 40, 0, 'day-one'),
      text('snow', [75, 88, 19], [75, 77, 12], 40, 0, 'day-end'),
    ],
  },
  ...POPULAR_LAYOUTS,
  'last-heart': {
    group: 'survival', scene: 'volcano', actors: [
      person('azure', 'sprint', [44, 72, 109], [45, 65, 91], 23, { main: 'diamond_axe', armor: 'diamond', roll: -12, props: { rightArmX: -64, rightElbow: 6, mainHandRotY: 43, mainHandRotX: 7, headZ: 8 } }),
    ],
  },
  'first-day': {
    group: 'survival', scene: 'clouds', actors: [
      person('scout', 'balance', [50, 34, 48], [50, 42, 55], -19, { main: 'wooden_sword', props: { headX: 9, rightArmZ: 17, mainHandRotY: 55 } }),
    ], captions: [text('snow', [77, 15, 21], [60, 14, 20], 38, 2)],
  },
  whiteout: {
    group: 'survival', scene: 'ice', actors: [
      person('dusk', 'watch', [23, 70, 77], [30, 73, 73], 137, { main: 'lantern', armor: 'netherite', props: { headY: -14, leftArmX: -28 } }),
    ], captions: [text('ice', [68, 20, 30], [50, 16, 31], 53, 3)],
  },
  village: {
    group: 'build', scene: 'valley', actors: [
      person('gear', 'watch', [84, 90, 71], [75, 86, 70], -146, { main: 'oak_planks', hide: true }),
    ],
  },
  mansion: {
    lead: 'steve', group: 'build', scene: 'forest', actors: [
      person('gear', 'wave', [88, 29, 46], [83, 20, 46], -28, { roll: -17 }),
    ], captions: [text('quartz', [14, 59, 11], [19, 63, 12], 24, 0, 'episode'), text('snow', [14, 80, 30], [19, 80, 30], 22)],
  },
  starter: {
    lead: 'steve', group: 'build', scene: 'valley', actors: [
      person('scout', 'watch', [22, 79, 122], [27, 83, 117], 23, { armor: 'diamond', props: { headY: -20, headZ: 4, headX: 1 } }),
    ], captions: [text('snow', [18, 78, 34], [22, 79, 30], 32, 4)],
  },
  chase: {
    lead: 'steve', group: 'battle', scene: 'clouds', actors: [
      person('fern', 'watch', [54, 83, 46], [54, 84, 46], -153, { main: 'bread' }),
      ...[16, 32, 49, 66, 84].map((x, i) => person(i % 2 ? 'gear' : 'scout', 'point', [x, 24, 35], [x, 35, 28], 45 - i * 24, {
        main: i % 2 ? 'iron_axe' : 'iron_sword', armor: 'iron', props: { headX: 24, leftArmX: -30, leftArmZ: 4, rightArmX: -15, mainHandRotY: 42 + i * 13 },
      })),
    ],
  },
  bridge: {
    group: 'battle', scene: 'valley', actors: [
      person('scout', 'sprint', [23, 58, 94], [25, 68, 80], 132, { main: 'diamond_sword', armor: 'diamond', roll: -10, props: { rightArmX: -59, rightElbow: 10, mainHandRotY: 5, mainHandRotX: 23 } }),
      person('fern', 'jump', [76, 48, 66], [74, 37, 66], -37, { main: 'diamond_sword', off: 'golden_apple', armor: 'diamond', roll: 19, props: { rightArmX: -85, rightArmZ: -8, headY: 12, headX: 16, mainHandRotX: 51, mainHandRotY: 64, offHandRotY: 49 } }),
    ],
  },
  archer: {
    lead: 'steve', group: 'battle', scene: 'forest', actors: [
      person('fern', 'aim', [21, 78, 122], [20, 76, 94], 107, { main: 'bow', props: { headY: -12, rightArmX: -86, rightArmZ: 0, rightElbow: 0, headX: 6, leftArmX: -79, leftArmY: 38, leftElbow: 88, mainHandRotX: 18, mainHandRotY: 21, mainHandScale: 1.04 } }),
      person('ember', 'fight', [76, 56, 56], [76, 45, 46], -39, { main: 'netherite_sword', off: 'shield', armor: 'iron', props: { ...shield, rightArmX: -32, mainHandRotY: 46 } }),
    ],
  },
  farm: {
    lead: 'steve', group: 'redstone', scene: 'sunset', actors: [
      person('gear', 'point', [10, 99, 78], [14, 90, 64], 39, { main: 'sugar_cane', armor: 'netherite' }),
      person('dusk', 'cheer', [92, 99, 77], [87, 89, 64], -40, { armor: 'netherite' }),
    ], captions: [text('quartz', [50, 11, 17], [50, 13, 18], 74), text('treasure', [50, 85, 22], [50, 79, 22], 59, 0, 'farm-tag')],
  },
  cannon: {
    lead: 'steve', group: 'redstone', scene: 'valley', actors: [
      person('gear', 'sprint', [79, 72, 102], [67, 79, 92], 21, { main: 'flint_and_steel', roll: -18, props: { rightArmX: -40, rightArmZ: 14, rightElbow: 7, mainHandRotX: 10, mainHandRotY: 90, headY: -27 } }),
    ], captions: [text('lava', [20, 20, 27], [47, 16, 25], 40, 6)],
  },
  trap: {
    group: 'redstone', scene: 'forest', actors: [
      person('scout', 'sprint', [55, 20, 38], [61, 25, 45], -40, { main: 'gold_ingot', props: { headX: 29 } }),
    ], captions: [text('redstone', [20, 22, 26], [32, 10, 18], 37, 6)],
  },
  chest: {
    group: 'discovery', scene: 'cavern', actors: [
      person('scout', 'reach', [20, 75, 108], [28, 80, 105], 59, { roll: -13, props: { headX: -16, headY: -24 } }),
    ], captions: [text('treasure', [63, 26, 41], [55, 33, 34], 21, -9)],
  },
  makeover: {
    group: 'discovery', scene: 'cavern', second: 'sunset', actors: [
      person('gear', 'point', [88, 86, 65], [78, 85, 78], -46, { main: 'iron_axe', hide: true }),
    ], captions: [text('lava', [10, 13, 19], [17, 17, 18], 18, 4)],
  },
  beacon: {
    group: 'discovery', scene: 'valley', blur: 5, actors: [
      person('azure', 'cheer', [15, 79, 73], [20, 81, 67], 30, { armor: 'netherite', hide: true }),
    ],
  },
  team: {
    lead: 'steve', group: 'friends', scene: 'forest', actors: [
      person('fern', 'watch', [49, 73, 79], [48, 75, 78], 164, { main: 'bread' }),
      ...[9, 28, 72, 91].map((x, i) => person(i % 2 ? 'ember' : 'dusk', 'fight', [x, i % 3 ? 45 : 44, i % 3 ? 58 : 64], [x, 42, i % 3 ? 49 : 59], 54 - 36 * i, {
        main: i % 2 ? 'iron_axe' : 'iron_sword', armor: 'iron', roll: x < 50 ? -5 : 5, props: { headX: 20, rightLegX: 0, leftLegX: 0, leftKnee: 0, rightArmX: -28, rightArmZ: 9, rightElbow: 5, mainHandRotX: 16, mainHandRotY: 35 },
      })),
    ],
  },
  'rich-poor': {
    group: 'friends', scene: 'clouds', second: 'sunset', actors: [
      person('scout', 'watch', [23, 57, 74], [23, 59, 70], 15, { main: 'wooden_sword', props: { ...pick, mainHandRotY: -66 } }),
      person('dusk', 'wave', [77, 68, 45], [74, 64, 49], -35, { main: 'golden_sword', armor: 'gold' }),
    ], captions: [text('snow', [25, 12, 21], [25, 24, 15], 41, 0, 'poor'), text('treasure', [75, 12, 21], [75, 24, 15], 41, 0, 'rich')],
  },
  'build-off': {
    lead: 'steve', group: 'friends', scene: 'forest', second: 'volcano', actors: [
      person('scout', 'wave', [20, 58, 67], [22, 60, 68], 13, { main: 'poppy' }),
      person('ember', 'fight', [76, 58, 75], [74, 61, 70], -20, { main: 'netherite_sword', armor: 'netherite', props: { ...shield, rightArmX: -60, rightArmZ: 10, mainHandRotY: 47 } }),
    ], captions: [text('quartz', [25, 12, 22], [25, 22, 14], 41, 0, 'peace'), text('lava', [75, 12, 25], [75, 22, 15], 41, 0, 'war')],
  },
} as const satisfies Record<string, CoverLayout>;

export type CoverLayoutId = keyof typeof COVER_LAYOUTS;
export const COVER_IDS = Object.keys(COVER_LAYOUTS) as CoverLayoutId[];
export const isPopularCover = (id: CoverLayoutId) => Object.hasOwn(POPULAR_LAYOUTS, id);

/** 索引用到的文案键全部来自目录，和模板实际使用的角色动作、逐行标题保持一致。 */
export function coverSearchKeys(id: CoverLayoutId): string[] {
  const layout: CoverLayout = COVER_LAYOUTS[id];
  return [
    `cover.library.names.${id}`, `cover.library.groups.${layout.group}`, `cover.library.tags.${id}`,
    ...(isPopularCover(id) ? ['cover.library.groups.popular'] : []),
    `cover.skins.${layout.lead ?? 'mystic_stars'}`,
    ...(layout.actors.length > 1 && layout.lead !== 'steve' ? ['cover.skins.steve'] : []),
    ...layout.actors.map((a) => `cover.poses.${a.pose}`),
    ...(layout.captions ?? []).map((line) => `cover.library.copy.${line.copy ?? id}`),
  ];
}
