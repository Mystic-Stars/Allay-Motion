// 首屏交错展示题材。位置从左上角量，x、y 用画幅百分比，高度按短边百分比，文字大小是字号。
// 角色只记录姿势、装备和镜头内位置。道具都走原生物品选择器，随资源包换装。
import type { CoverPose, CoverSkin } from './cover-poses';
import type { LetteringId } from './cover-type';
import type { AnimProp } from './schema';

export const COVER_GROUPS = ['survival', 'build', 'battle', 'redstone', 'discovery', 'friends'] as const;
export const BACKDROPS = ['valley', 'sunset', 'clash', 'workshop', 'cavern', 'clouds', 'ice', 'forest', 'volcano'] as const;
export type Backdrop = (typeof BACKDROPS)[number];
export type CoverGroup = (typeof COVER_GROUPS)[number];
export type Placement = readonly [x: number, y: number, size: number];
export type CoverProps = Partial<Record<AnimProp, number>>;

interface Kit {
  roll?: number;
  main?: string;
  off?: string;
  armor?: 'iron' | 'diamond' | 'netherite' | 'gold';
  enchanted?: boolean;
  mood?: 'happy' | 'angry' | 'surprised';
  hide?: boolean;
  costume?: boolean;
  props?: CoverProps;
}
export interface Subject extends Kit {
  skin: CoverSkin;
  pose: CoverPose;
  wide: Placement;
  tall: Placement;
  yaw: number;
}
export interface Caption {
  style: LetteringId;
  wide: Placement;
  tall: Placement;
  span: number;
  turn: number;
  copy?: string;
}
export interface CoverLayout {
  group: CoverGroup;
  scene: Backdrop;
  second?: Backdrop;
  actors: readonly Subject[];
  captions?: readonly Caption[];
  blur?: number;
}

const person = (skin: CoverSkin, pose: CoverPose, wide: Placement, tall: Placement, yaw: number, kit: Kit = {}): Subject =>
  ({ skin, pose, wide, tall, yaw, ...kit });
const text = (style: LetteringId, wide: Placement, tall: Placement, span: number, turn = 0, copy?: string): Caption =>
  ({ style, wide, tall, span, turn, copy });

const pick = { headX: 1, headY: -4, rightArmZ: 9, rightArmX: -6, rightElbow: 2, rightLegX: 0, leftLegX: 0, leftArmX: -7, leftArmZ: -8, leftLegZ: 0, mainHandRotX: -12, mainHandScale: 0.93, offHandRotY: 55, offHandRotZ: 96, offHandScale: 0.75 };
const brandish = { rightArmX: -53, rightArmZ: 2, rightElbow: 14, mainHandRotX: 31, mainHandRotY: 8, mainHandRotZ: 12, mainHandScale: 0.96, headZ: 10 };
const shield = { offHandRotY: 55, offHandRotZ: 73, offHandScale: 0.8, leftArmX: -14, leftElbow: 6 };

export const COVER_LAYOUTS = {
  'hundred-days': {
    group: 'survival', scene: 'cavern', actors: [
      person('fern', 'wonder', [78, 85, 145], [63, 77, 138], -18, {
        roll: -6, main: 'diamond_pickaxe', mood: 'surprised', props: { ...brandish, headY: 16, headX: -12, mouthOpen: 0.42, eyeX: -0.4, mouthWide: -0.5 },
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
      person('azure', 'fight', [23, 75, 108], [27, 42, 85], 30, { costume: true, roll: -8, main: 'diamond_sword', props: { rightArmX: -45, rightArmZ: 6, rightElbow: 8, headX: -3, headZ: -4, mainHandRotY: -39, mainHandRotX: 18, mainHandScale: 1.17 } }),
      person('ember', 'fight', [77, 74, 104], [72, 80, 93], -32, { costume: true, roll: 8, main: 'golden_sword', off: 'shield', props: { ...shield, headY: 7, headX: 3, rightArmX: -46, rightElbow: 12, mainHandRotY: 38, mainHandRotX: 26, mainHandRotZ: 19, offHandScale: 0.57, offHandRotY: 37, offHandRotZ: 66 } }),
    ], captions: [text('treasure', [50, 76, 28], [50, 53, 22], 22, 8)],
  },
  vault: {
    group: 'redstone', scene: 'clouds', actors: [
      person('gear', 'point', [14, 87, 72], [16, 83, 72], 40, { main: 'redstone_torch', hide: true }),
    ], captions: [text('snow', [20, 36, 28], [50, 12, 29], 36, 6), text('redstone', [20, 58, 18], [50, 24, 18], 35, 6, 'piston')],
  },
  crystal: {
    group: 'discovery', scene: 'valley', second: 'forest', actors: [
      person('dusk', 'watch', [16, 82, 74], [23, 77, 73], 155, { main: 'diamond_pickaxe' }),
    ], captions: [text('ice', [73, 74, 24], [71, 79, 18], 43, -5)],
  },
  'one-block': {
    group: 'friends', scene: 'clouds', second: 'workshop', actors: [
      person('scout', 'watch', [25, 50, 65], [25, 52, 67], 15, { main: 'wooden_pickaxe', roll: -1, props: pick }),
      person('scout', 'watch', [73, 51, 63], [75, 52, 66], -17, { main: 'diamond_pickaxe', off: 'shield', armor: 'diamond', props: pick }),
    ], captions: [
      text('coin', [50, 12, 17], [50, 24, 18], 52),
      text('snow', [25, 88, 19], [25, 77, 12], 40, 0, 'day-one'),
      text('snow', [75, 88, 19], [75, 77, 12], 40, 0, 'day-end'),
    ],
  },
  'last-heart': {
    group: 'survival', scene: 'volcano', actors: [
      person('azure', 'sprint', [44, 72, 109], [45, 65, 91], 23, { main: 'diamond_axe', armor: 'diamond', mood: 'angry', roll: -12, props: { rightArmX: -64, rightElbow: 6, mainHandRotY: 43, mainHandRotX: 7, headZ: 8 } }),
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
    group: 'build', scene: 'forest', actors: [
      person('gear', 'wave', [88, 29, 46], [83, 20, 46], -28, { roll: -17, costume: true }),
    ], captions: [text('quartz', [14, 59, 11], [19, 63, 12], 24, 0, 'episode'), text('snow', [14, 80, 30], [19, 80, 30], 22)],
  },
  starter: {
    group: 'build', scene: 'valley', actors: [
      person('scout', 'watch', [22, 79, 122], [27, 83, 117], 23, { armor: 'diamond', props: { headY: -20, headZ: 4, headX: 1 } }),
    ], captions: [text('snow', [18, 78, 34], [22, 79, 30], 32, 4)],
  },
  chase: {
    group: 'battle', scene: 'clouds', actors: [
      person('fern', 'watch', [54, 83, 46], [54, 84, 46], -153, { main: 'bread', costume: true }),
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
    group: 'battle', scene: 'forest', actors: [
      person('fern', 'aim', [21, 78, 122], [20, 76, 94], 107, { main: 'bow', props: { headY: -12, rightArmX: -86, rightArmZ: 0, rightElbow: 0, headX: 6, leftArmX: -79, leftArmY: 38, leftElbow: 88, mainHandRotX: 18, mainHandRotY: 21, mainHandScale: 1.04 } }),
      person('ember', 'fight', [76, 56, 56], [76, 45, 46], -39, { main: 'netherite_sword', off: 'shield', armor: 'iron', props: { ...shield, rightArmX: -32, mainHandRotY: 46 } }),
    ],
  },
  farm: {
    group: 'redstone', scene: 'sunset', actors: [
      person('gear', 'point', [10, 99, 78], [14, 90, 64], 39, { main: 'sugar_cane', armor: 'netherite' }),
      person('dusk', 'cheer', [92, 99, 77], [87, 89, 64], -40, { armor: 'netherite' }),
    ], captions: [text('quartz', [50, 11, 17], [50, 13, 18], 74), text('treasure', [50, 85, 22], [50, 79, 22], 59, 0, 'farm-tag')],
  },
  cannon: {
    group: 'redstone', scene: 'valley', actors: [
      person('gear', 'sprint', [79, 72, 102], [67, 79, 92], 21, { main: 'flint_and_steel', mood: 'surprised', costume: true, roll: -18, props: { rightArmX: -40, rightArmZ: 14, rightElbow: 7, mainHandRotX: 10, mainHandRotY: 90, headY: -27 } }),
    ], captions: [text('lava', [20, 20, 27], [47, 16, 25], 40, 6)],
  },
  trap: {
    group: 'redstone', scene: 'forest', actors: [
      person('scout', 'sprint', [55, 20, 38], [61, 25, 45], -40, { main: 'gold_ingot', mood: 'happy', props: { headX: 29 } }),
    ], captions: [text('redstone', [20, 22, 26], [32, 10, 18], 37, 6)],
  },
  chest: {
    group: 'discovery', scene: 'cavern', actors: [
      person('scout', 'reach', [20, 75, 108], [28, 80, 105], 59, { mood: 'surprised', roll: -13, props: { headX: -16, headY: -24 } }),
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
    group: 'friends', scene: 'forest', actors: [
      person('fern', 'watch', [49, 73, 79], [48, 75, 78], 164, { main: 'bread', costume: true }),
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
    group: 'friends', scene: 'forest', second: 'volcano', actors: [
      person('scout', 'wave', [20, 58, 67], [22, 60, 68], 13, { main: 'poppy', mood: 'happy', costume: true }),
      person('ember', 'fight', [76, 58, 75], [74, 61, 70], -20, { main: 'netherite_sword', armor: 'netherite', props: { ...shield, rightArmX: -60, rightArmZ: 10, mainHandRotY: 47 } }),
    ], captions: [text('quartz', [25, 12, 22], [25, 22, 14], 41, 0, 'peace'), text('lava', [75, 12, 25], [75, 22, 15], 41, 0, 'war')],
  },
} as const satisfies Record<string, CoverLayout>;

export type CoverLayoutId = keyof typeof COVER_LAYOUTS;
export const COVER_IDS = Object.keys(COVER_LAYOUTS) as CoverLayoutId[];

/** 索引用到的文案键全部来自目录，和模板实际使用的角色动作、逐行标题保持一致。 */
export function coverSearchKeys(id: CoverLayoutId): string[] {
  const layout: CoverLayout = COVER_LAYOUTS[id];
  return [
    `cover.library.names.${id}`, `cover.library.groups.${layout.group}`, `cover.library.tags.${id}`,
    ...layout.actors.map((a) => `cover.poses.${a.pose}`),
    ...(layout.captions ?? []).map((line) => `cover.library.copy.${line.copy ?? id}`),
  ];
}
