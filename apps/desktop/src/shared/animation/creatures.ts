// 生物图层能放哪些生物、每种有什么（docs/animation-editor.md 6.21）。引擎的模型在 packages/engine/src/entity-models.ts，
// 这里只写编辑器要知道的：部件名、变种、动作、姿势、开关和能带的东西。和引擎对不上时 T-ANIM-121 会失败。

/** 能单独转的部件。每种生物只有其中几个，见 Rig.parts */
export const JOINTS = ['head', 'body', 'rightArm', 'leftArm', 'rightLeg', 'leftLeg', 'rightWing', 'leftWing', 'tail', 'jaw'] as const;
export type Joint = typeof JOINTS[number];
/** 静止时占多大（格）；base 是最低点离地多高，飞着的、泡在水里的不在 0 */
export type Box = readonly [width: number, height: number, depth: number, base?: number];

/**
 * 控制量怎么随时间变，数是常量。n 是动画过了多少刻：
 * every：每刻走 every；loop：每 loop 刻从头来；down：每 down 刻从 down 减到 0；once：从图层入点开始只走一遍；
 * wave：[中间值, 幅度, 每刻多少弧度]
 */
export type Drive = number | { every: number } | { loop: number } | { down: number } | { once: true } | { wave: readonly [number, number, number] };
type Drives = Readonly<Record<string, Drive>>;

export interface Pose {
  key: string;
  set?: Drives;
  /** hold：完全不动，动作和速度不起作用；act：不播放步态，时间照走 */
  mode?: 'hold' | 'act';
  /** 姿势自己定了头朝哪边，头部轨道叠在上面 */
  ownHead?: true;
  /** 盖过 Rig.gait 的快慢和幅度 */
  gait?: readonly [rate: number, amount: number];
  /** 换一张贴图：接在变种名后面 */
  suffix?: string;
}

export const FLAGS = ['aggressive', 'saddle', 'ridden', 'chest', 'holding', 'egg', 'leftHorn', 'rightHorn', 'stinger', 'eyesGlowing', 'shaking', 'arms', 'basePlate'] as const;
export type Flag = typeof FLAGS[number];
export const PICKS = ['armor', 'markings', 'collar', 'baseColor', 'patternColor', 'turn'] as const;
export type Pick = typeof PICKS[number];

export interface Rig {
  parts: Readonly<Partial<Record<Joint, string>>>;
  size: Box;
  /** 有幼年的 */
  baby?: Box;
  /** 幼年的模型里没有的部件 */
  babyLacks?: readonly Joint[];
  /** 大小和 size 不一样的变种 */
  sized?: Readonly<Record<string, Box>>;
  /** 变种名是每一段各取一个接起来；一段里第一个是缺省的 */
  variants: readonly (readonly string[])[];
  /** 第二段起各叫什么 */
  axes?: readonly string[];
  /** 走路的样子。没有的只有静止和待机。rate、amount 让步子和我们的步频、步幅合得上 */
  gait?: { kind: 'walk' | 'swim' | 'fly' | 'hop'; rate?: number; amount?: number; move?: Drives; run?: Drives };
  /** 一直在动的，和只在站着不走时动的 */
  always?: Drives;
  waiting?: Drives;
  /** 待机时头轻轻点 */
  nod?: true;
  /** 头部轨道经控制量给模型：端弓、端弩的手臂和嘴里的东西要跟着头 */
  look?: 'adult' | 'all';
  /** 有手有脚、和玩家一样站着：自带动作片段能用，limbs 是还能弯肘弯膝 */
  human?: true;
  limbs?: true;
  /** 手脚能指定目标（手臂和腿的比例同玩家）：16 个模型像素是几格 */
  reach?: number;
  hands?: true;
  mouth?: true;
  /** 总是正对镜头（经验球） */
  billboard?: true;
  /** 能坐进去的：坐着的人的髋部、站着的动物的脚离原点（身体中心）多高（格） */
  seat?: { readonly hip: number; readonly floor: number };
  armor?: true;
  /** 头上能戴物品 */
  hat?: true;
  /** 开关和不写时的值 */
  flags?: Readonly<Partial<Record<Flag, boolean>>>;
  /** 几选一：选项和不写时选第几个 */
  picks?: Readonly<Partial<Record<Pick, readonly [options: readonly string[], fallback: number]>>>;
  poses?: readonly Pose[];
}
type Entry = Omit<Rig, 'size' | 'sized' | 'baby' | 'variants'> & { baby?: true; variants?: Rig['variants'] };

export const DYES = ['white', 'orange', 'magenta', 'light_blue', 'yellow', 'lime', 'pink', 'gray', 'light_gray', 'cyan', 'purple', 'blue', 'brown', 'green', 'red', 'black'] as const;

const LEGS = { rightLeg: 'right_leg', leftLeg: 'left_leg' };
const ARMS = { rightArm: 'right_arm', leftArm: 'left_arm' };
const FOUR = { rightArm: 'right_front_leg', leftArm: 'left_front_leg', rightLeg: 'right_hind_leg', leftLeg: 'left_hind_leg' };
const HUMAN = { head: 'head', body: 'body', ...ARMS, ...LEGS };
const ANIMAL = { head: 'head', body: 'body', ...FOUR };
const WINGS = { rightWing: 'right_wing', leftWing: 'left_wing' };

const walk = { kind: 'walk' } as const;
const climate = [['temperate', 'cold', 'warm']];
const sizes = (first: string, ...rest: string[]) => [[first, ...rest]];
const stand: Pose = { key: 'stand' };
const flap: Drive = { wave: [0.5, 0.5, 1.8] };

const human = { parts: HUMAN, gait: walk, human: true, limbs: true } as const;
const dressed = { ...human, reach: 1, hands: true, armor: true, hat: true, flags: { aggressive: false } } as const;
const undead: Entry = { ...dressed, baby: true };
const bones: Entry = { ...dressed, look: 'all' };
const piglin: Entry = {
  ...human, reach: 1, hands: true, armor: true, hat: true, look: 'all',
  poses: [stand, { key: 'admire', set: { armPose: 1 }, ownHead: true }, { key: 'dance', set: { armPose: 2 }, ownHead: true }, { key: 'aim', set: { armPose: 3 } }, { key: 'reload', set: { armPose: 4, charge: { wave: [0.5, 0.5, 0.12] } } }, { key: 'attack', set: { armPose: 5 } }],
};
const armsCrossed: Pose = { key: 'armsCrossed', set: { armPose: 2 } };
const armsDown: Pose = { key: 'stand', set: { armPose: 0 } };
const cast: Pose = { key: 'cast', set: { armPose: 3 } };
const cheer: Pose = { key: 'cheer', set: { armPose: 4 } };
const illager: Entry = { ...human, reach: 0.9375, hands: true, hat: true };
const robed: Entry = { parts: { head: 'head', body: 'body', ...LEGS }, gait: walk };
const villager: Entry = { ...robed, hat: true };
const quadruped: Entry = { parts: ANIMAL, gait: walk };
const equine: Entry = {
  parts: { ...ANIMAL, head: 'head_parts', tail: 'tail' }, gait: walk, baby: true, flags: { saddle: false, ridden: false },
  poses: [stand, { key: 'eat', set: { eating: 1 }, mode: 'act' }, { key: 'chew', set: { feeding: 1 } }, { key: 'rear', set: { standing: 1 }, mode: 'act' }, { key: 'wagTail', set: { tailWag: 1 } }],
};
const barding = ['none', 'leather', 'copper', 'iron', 'gold', 'diamond', 'netherite'];
const spider: Entry = { parts: { ...ANIMAL, body: 'body0' }, gait: walk };
const camel: Entry = {
  parts: { ...ANIMAL, tail: 'tail' }, gait: { kind: 'walk', rate: 1.06 }, waiting: { idle: { loop: 160 } }, flags: { saddle: false, ridden: false },
  poses: [stand, { key: 'sit', set: { sitPose: 20 }, mode: 'hold' }, { key: 'dash', set: { dash: { every: 1 } } }],
};
const llama: Entry = { ...quadruped, baby: true, variants: [['creamy', 'white', 'brown', 'gray'], ['', ...DYES.map((d) => `/${d}`)]], axes: ['carpet'], flags: { chest: false } };
const fish = (parts: Entry['parts']): Entry => ({ parts, poses: [{ key: 'swim' }, { key: 'flop', set: { inWater: 0 } }] });
const squid: Entry = { parts: { body: 'body' }, baby: true, always: { tentacles: { wave: [0.35, 0.35, 0.13] } } };
const guardian: Entry = { parts: { head: 'head', tail: 'tail0' }, always: { swim: { every: 0.2 } }, poses: [{ key: 'spikes' }, { key: 'spikesIn', set: { spikes: 0 } }] };
const hoglin: Entry = { ...quadruped, baby: true, poses: [stand, { key: 'attack', set: { headbutt: 1 } }] };
const nautilusPick = [['none', 'copper', 'iron', 'gold', 'diamond', 'netherite'], 0] as const;
// 游泳的关键帧每刻走 100 毫秒，自己已经按 age 在播
const nautilus: Entry = { parts: { body: 'body' }, gait: { kind: 'swim', rate: 0.6, amount: 0.6 }, flags: { saddle: false }, picks: { armor: nautilusPick } };
const villagerVariants = [
  ['plains', 'desert', 'jungle', 'savanna', 'snow', 'swamp', 'taiga'],
  ['', '/armorer', '/butcher', '/cartographer', '/cleric', '/farmer', '/fisherman', '/fletcher', '/leatherworker', '/librarian', '/mason', '/nitwit', '/shepherd', '/toolsmith', '/weaponsmith'],
  ['', '/1', '/2', '/3', '/4', '/5'],
];
const slimeSizes = sizes('small', 'medium', 'big');

/** 船和筏子的木头 */
const BOATS = ['oak', 'spruce', 'birch', 'jungle', 'acacia', 'dark_oak', 'mangrove', 'cherry', 'pale_oak', 'poplar', 'bamboo'];
/** 不是生物的，选择器里另放一组 */
export const OBJECTS = ['minecraft:arrow', 'minecraft:trident', 'minecraft:boat', 'minecraft:minecart', 'minecraft:armor_stand', 'minecraft:item_frame', 'minecraft:tnt', 'minecraft:experience_orb'] as const;
export const isObject = (id: string): id is typeof OBJECTS[number] => OBJECTS.some((o) => o === id);

const table = <K extends string>(rows: Readonly<Record<K, Entry>>) => rows;
const TABLE = table({
  'minecraft:pig': { ...quadruped, baby: true, variants: climate, flags: { saddle: false } },
  'minecraft:cow': { ...quadruped, baby: true, variants: climate },
  'minecraft:sheep': { ...quadruped, baby: true },
  'minecraft:fox': {
    ...quadruped, parts: { ...ANIMAL, tail: 'tail' }, baby: true, variants: [['red', 'snow']], mouth: true, look: 'adult',
    poses: [stand, { key: 'sit', set: { pose: 1 }, mode: 'hold' }, { key: 'sleep', set: { pose: 2 }, mode: 'hold', ownHead: true, suffix: '_sleeping' }, { key: 'crouch', set: { pose: 3 }, ownHead: true }],
  },
  'minecraft:zombie': undead,
  'minecraft:skeleton': { ...bones, baby: true },

  'minecraft:allay': {
    parts: { head: 'head', body: 'body', ...ARMS, ...WINGS }, gait: { kind: 'fly', amount: 0.55 }, flags: { holding: false },
    poses: [{ key: 'fly' }, { key: 'dance', set: { dancing: 1 }, ownHead: true }],
  },
  'minecraft:armadillo': {
    parts: { ...ANIMAL, tail: 'tail' }, baby: true, gait: { kind: 'walk', rate: 0.13 },
    poses: [stand, { key: 'hide', set: { hiding: 1, peek: 50 }, mode: 'hold' }, { key: 'peek', set: { hiding: 1, peek: { loop: 60 } }, mode: 'act' }],
  },
  'minecraft:axolotl': {
    parts: { ...ANIMAL, tail: 'tail' }, baby: true, variants: [['lucy', 'wild', 'gold', 'cyan', 'blue']], gait: { kind: 'swim', move: { moving: 1 } },
    poses: [{ key: 'swim' }, { key: 'land', set: { inWater: 0, onGround: 1 } }, { key: 'playDead', set: { inWater: 0, playingDead: 1 }, mode: 'hold' }],
  },
  'minecraft:bat': { parts: { head: 'head', body: 'body', ...WINGS }, poses: [{ key: 'fly' }, { key: 'hang', set: { resting: 1 } }] },
  'minecraft:bee': { parts: { body: 'body', ...WINGS }, baby: true, variants: [['default', 'angry', 'nectar', 'angry_nectar']], flags: { stinger: true }, poses: [{ key: 'fly' }, { key: 'land', set: { flying: 0 } }] },
  'minecraft:blaze': { parts: { head: 'head' }, always: { spin: { every: 1 } } },
  'minecraft:bogged': bones,
  'minecraft:breeze': { parts: { head: 'head', body: 'body' } },
  'minecraft:camel': { ...camel, baby: true },
  'minecraft:camel_husk': camel,
  'minecraft:cat': {
    ...quadruped, parts: { ...ANIMAL, tail: 'tail1' }, baby: true, gait: { kind: 'walk', run: { sprinting: 1 } },
    variants: [['tabby', 'black', 'red', 'siamese', 'british_shorthair', 'calico', 'persian', 'ragdoll', 'white', 'jellie', 'all_black']],
    picks: { collar: [['none', ...DYES], 0] },
    poses: [stand, { key: 'sit', set: { sitting: 1 }, mode: 'hold' }, { key: 'lie', set: { lieDown: 1, lieDownTail: 1 }, mode: 'hold' }, { key: 'relax', set: { lieDown: 1, lieDownTail: 1, relax: 1 }, mode: 'hold' }, { key: 'crouch', set: { crouching: 1 } }],
  },
  'minecraft:cave_spider': spider,
  'minecraft:chicken': { parts: { head: 'head', body: 'body', ...LEGS, ...WINGS }, gait: walk, baby: true, babyLacks: ['head'], variants: climate, poses: [stand, { key: 'flutter', set: { flap } }] },
  'minecraft:cod': fish({ body: 'body', tail: 'tail_fin' }),
  'minecraft:copper_golem': {
    parts: HUMAN, human: true, gait: { kind: 'walk', rate: 1.06 }, variants: [['unaffected', 'exposed', 'weathered', 'oxidized']], waiting: { idle: { loop: 100 } }, flags: { holding: false },
    poses: [stand, { key: 'takeItem', set: { getItem: { every: 1 } }, mode: 'act' }, { key: 'findNothing', set: { getNoItem: { every: 1 } }, mode: 'act' }, { key: 'putItem', set: { dropItem: { every: 1 } }, mode: 'act' }, { key: 'cannotPut', set: { dropNoItem: { every: 1 } }, mode: 'act' }],
  },
  'minecraft:creaking': {
    parts: HUMAN, human: true, gait: { kind: 'walk', rate: 2.1, amount: 1.8 }, flags: { eyesGlowing: false },
    poses: [stand, { key: 'attack', set: { attack: { every: 1 } } }, { key: 'shrugOff', set: { invulnerable: { loop: 20 } }, mode: 'act' }, { key: 'die', set: { death: { once: true } }, mode: 'act' }],
  },
  'minecraft:creeper': { ...quadruped, variants: [['default', 'charged']] },
  'minecraft:dolphin': { parts: { head: 'head', body: 'body', tail: 'tail' }, baby: true, mouth: true, gait: { kind: 'swim', move: { moving: 1 } } },
  'minecraft:donkey': { ...equine, flags: { ...equine.flags, chest: false } },
  'minecraft:drowned': undead,
  'minecraft:elder_guardian': guardian,
  'minecraft:ender_dragon': { parts: { head: 'head', jaw: 'jaw', body: 'body', ...FOUR, ...WINGS }, always: { flap: { every: 0.02 } }, poses: [{ key: 'fly' }, { key: 'perch', set: { perch: 1 } }] },
  'minecraft:enderman': human,
  'minecraft:endermite': { parts: { head: 'segment0', body: 'segment1' } },
  'minecraft:evoker': { ...illager, poses: [armsCrossed, armsDown, cast, cheer] },
  'minecraft:frog': {
    parts: { head: 'head', body: 'body', ...ARMS, ...LEGS }, variants: [['temperate', 'warm', 'cold']], gait: { kind: 'walk', rate: 1.4 },
    poses: [stand, { key: 'croak', set: { croak: { loop: 80 } } }, { key: 'tongue', set: { tongue: { loop: 40 } } }, { key: 'jump', set: { jump: { loop: 20 } }, mode: 'act' }, { key: 'swim', set: { swimming: 1 }, gait: [2.1, 1] }, { key: 'float', set: { idleWater: { every: 1 } }, mode: 'act' }],
  },
  'minecraft:ghast': { parts: { body: 'body' }, variants: [['default', 'shooting']] },
  'minecraft:giant': { ...human, reach: 6, hands: true, armor: true, flags: { aggressive: false } },
  'minecraft:glow_squid': squid,
  'minecraft:goat': { ...quadruped, baby: true, flags: { leftHorn: true, rightHorn: true }, poses: [stand, { key: 'ram', set: { ram: 0.5236 } }] },
  'minecraft:guardian': guardian,
  'minecraft:happy_ghast': { parts: { body: 'body' }, baby: true, variants: [['default', ...DYES]], flags: { ridden: false } },
  'minecraft:hoglin': hoglin,
  'minecraft:horse': {
    ...equine, variants: [['white', 'creamy', 'chestnut', 'brown', 'black', 'gray', 'darkbrown']],
    picks: { armor: [barding, 0], markings: [['none', 'white', 'whitefield', 'whitedots', 'blackdots'], 0] },
  },
  'minecraft:husk': { ...undead, reach: 1.0625 },
  'minecraft:illusioner': { parts: HUMAN, gait: walk, human: true, hands: true, hat: true, look: 'all', poses: [armsCrossed, armsDown, cast, cheer, { key: 'aimBow', set: { armPose: 5 } }] },
  'minecraft:iron_golem': { parts: HUMAN, human: true, gait: walk, variants: [['intact', 'low', 'medium', 'high']] },
  'minecraft:llama': llama,
  'minecraft:magma_cube': { parts: {}, variants: slimeSizes, poses: [stand, { key: 'bounce', set: { squish: { wave: [0.5, 0.5, 0.4] } } }] },
  'minecraft:mooshroom': { ...quadruped, baby: true, variants: [['red', 'brown']] },
  'minecraft:mule': { ...equine, flags: { ...equine.flags, chest: false } },
  'minecraft:nautilus': { ...nautilus, baby: true },
  'minecraft:ocelot': { ...quadruped, parts: { ...ANIMAL, tail: 'tail1' }, baby: true, gait: { kind: 'walk', run: { sprinting: 1 } }, poses: [stand, { key: 'crouch', set: { crouching: 1 } }] },
  'minecraft:panda': {
    ...quadruped, baby: true, mouth: true, variants: [['normal', 'lazy', 'worried', 'playful', 'brown', 'weak', 'aggressive']],
    poses: [stand, { key: 'sit', set: { sit: 1 }, mode: 'hold' }, { key: 'eat', set: { sit: 1, eating: 1 }, mode: 'act' }, { key: 'scared', set: { sit: 1, scared: 1 }, mode: 'act' }, { key: 'lieOnBack', set: { lieOnBack: 1 }, mode: 'act' }, { key: 'roll', set: { roll: { loop: 32 }, rollAmount: 1 }, mode: 'act' }, { key: 'refuse', set: { unhappy: 1 }, mode: 'act' }, { key: 'sneeze', set: { sneeze: { loop: 60 } } }],
  },
  'minecraft:parched': bones,
  'minecraft:parrot': {
    parts: { head: 'head', body: 'body', tail: 'tail', ...LEGS, ...WINGS }, gait: walk, variants: [['red_blue', 'blue', 'green', 'yellow_blue', 'gray']],
    poses: [stand, { key: 'fly', set: { pose: 1, flap: { wave: [1, 1, 1.2] } }, mode: 'act' }, { key: 'sit', set: { pose: 2 }, mode: 'hold' }, { key: 'dance', set: { pose: 3 }, mode: 'act' }],
  },
  'minecraft:phantom': { parts: { head: 'head', body: 'body', tail: 'tail_base', rightWing: 'right_wing_base', leftWing: 'left_wing_base' } },
  'minecraft:piglin': { ...piglin, baby: true },
  'minecraft:piglin_brute': { ...piglin, poses: [stand, { key: 'attack', set: { armPose: 5 } }] },
  'minecraft:pillager': { ...illager, look: 'all', poses: [armsDown, { key: 'aim', set: { armPose: 1 } }] },
  'minecraft:polar_bear': { ...quadruped, baby: true, poses: [stand, { key: 'rear', set: { stand: 1 }, mode: 'act' }] },
  'minecraft:pufferfish': { parts: { body: 'body' }, variants: [['small', 'mid', 'big']] },
  'minecraft:rabbit': {
    parts: { ...ANIMAL, tail: 'tail' }, baby: true, variants: [['brown', 'white', 'black', 'white_splotched', 'gold', 'salt', 'toast', 'caerbannog']], gait: { kind: 'hop', move: { hop: { every: 1 } } },
    poses: [stand, { key: 'tiltHead', set: { tilt: { loop: 100 } }, ownHead: true }],
  },
  'minecraft:ravager': {
    parts: { ...ANIMAL, jaw: 'mouth' }, gait: walk,
    poses: [stand, { key: 'attack', set: { attack: { down: 10 } } }, { key: 'stunned', set: { stunned: { down: 40 } }, mode: 'act' }, { key: 'roar', set: { roar: 2 }, mode: 'act' }],
  },
  'minecraft:salmon': { ...fish({ head: 'head', body: 'body_front', tail: 'body_back' }), variants: [['medium', 'small', 'large']] },
  'minecraft:shulker': { parts: { head: 'head' }, variants: [['default', ...DYES]], poses: [{ key: 'closed' }, { key: 'peek', set: { peek: 0.3 } }, { key: 'open', set: { peek: 1 } }] },
  'minecraft:silverfish': { parts: { head: 'segment0', body: 'segment2' } },
  'minecraft:skeleton_horse': { ...equine, picks: { armor: [barding, 0] } },
  'minecraft:slime': { parts: {}, variants: slimeSizes },
  'minecraft:sniffer': {
    parts: { ...ANIMAL }, baby: true, gait: { kind: 'walk', rate: 0.24 },
    poses: [stand, { key: 'search', set: { searching: 1 } }, { key: 'dig', set: { dig: { loop: 160 } }, mode: 'act' }, { key: 'sniff', set: { sniffSniff: { every: 1 } } }, { key: 'happy', set: { happy: { every: 1 } } }],
  },
  'minecraft:snow_golem': { parts: { head: 'head', body: 'upper_body', ...ARMS }, nod: true, variants: [['pumpkin', 'sheared']] },
  'minecraft:spider': spider,
  'minecraft:squid': squid,
  'minecraft:stray': bones,
  'minecraft:strider': { parts: { body: 'body', ...LEGS }, baby: true, gait: walk, variants: [['default', 'cold']], flags: { saddle: false, shaking: false } },
  'minecraft:tadpole': { parts: { body: 'body', tail: 'tail' }, poses: [{ key: 'swim' }, { key: 'flop', set: { inWater: 0 } }] },
  'minecraft:trader_llama': llama,
  'minecraft:tropical_fish': {
    ...fish({ body: 'body', tail: 'tail' }), variants: [['kob', 'sunstreak', 'snooper', 'dasher', 'brinely', 'spotty', 'flopper', 'stripey', 'glitter', 'blockfish', 'betty', 'clayfish']],
    picks: { baseColor: [DYES, 1], patternColor: [DYES, 0] },
  },
  'minecraft:turtle': {
    // 在岸上划鳍的步频和幅度游戏里乘了 5 和 8
    ...quadruped, baby: true, gait: { kind: 'walk', rate: 0.13, amount: 0.1 },
    poses: [stand, { key: 'swim', set: { onLand: 0 }, gait: [1.7, 1] }, { key: 'layEgg', set: { layingEgg: 1 } }], flags: { egg: false },
  },
  'minecraft:vex': { parts: { head: 'head', body: 'body', ...ARMS, ...WINGS }, variants: [['default', 'charging']], poses: [{ key: 'fly' }, { key: 'charge', set: { charging: 1 } }] },
  'minecraft:villager': { ...villager, baby: true, variants: villagerVariants, axes: ['profession', 'level'] },
  'minecraft:vindicator': { ...illager, poses: [armsCrossed, armsDown] },
  'minecraft:wandering_trader': { ...villager, poses: [stand, { key: 'refuse', set: { unhappy: 1 }, ownHead: true }] },
  'minecraft:warden': { parts: HUMAN, human: true, gait: walk, always: { heart: { wave: [0.5, 0.5, 0.3] } }, poses: [stand, { key: 'listen', set: { tendrils: 1 } }] },
  'minecraft:witch': robed,
  'minecraft:wither': { parts: { head: 'center_head', body: 'shoulders', tail: 'tail' }, variants: [['default', 'invulnerable']] },
  'minecraft:wither_skeleton': { ...bones, reach: 1.2 },
  'minecraft:wolf': {
    ...quadruped, parts: { ...ANIMAL, tail: 'tail' }, baby: true, axes: ['mood'],
    variants: [['pale', 'ashen', 'black', 'chestnut', 'rusty', 'snowy', 'spotted', 'striped', 'woods'], ['', '_tame', '_angry']],
    picks: { collar: [['none', ...DYES], 0], armor: [['none', 'armadillo_scute'], 0] },
  },
  'minecraft:zoglin': hoglin,
  'minecraft:zombie_horse': { ...equine, picks: { armor: [barding, 0] } },
  'minecraft:zombie_nautilus': { ...nautilus, variants: [['temperate', 'warm']] },
  'minecraft:zombie_villager': { ...undead, variants: villagerVariants, axes: ['profession', 'level'] },
  'minecraft:zombified_piglin': undead,

  // 物体
  'minecraft:arrow': { parts: {}, variants: [['normal', 'spectral', 'tipped']] },
  'minecraft:trident': { parts: {} },
  'minecraft:boat': {
    parts: {}, variants: [BOATS, ['', '/chest']], axes: ['cargo'], seat: { hip: -0.12, floor: -0.22 },
    poses: [stand, { key: 'row', set: { rowLeft: { every: Math.PI / 8 }, rowRight: { every: Math.PI / 8 } } }],
  },
  'minecraft:minecart': { parts: {}, variants: [['empty', 'chest', 'furnace', 'hopper', 'tnt']], seat: { hip: -0.085, floor: -0.19 } },
  'minecraft:armor_stand': { parts: HUMAN, variants: [['normal', 'small']], hands: true, armor: true, hat: true, flags: { arms: true, basePlate: true } },
  'minecraft:item_frame': { parts: {}, variants: [['normal', 'glow']], mouth: true, picks: { turn: [['0', '45', '90', '135', '180', '225', '270', '315'], 0] } },
  'minecraft:tnt': { parts: {}, poses: [{ key: 'lit', set: { lit: { once: true } } }, { key: 'unlit' }] },
  'minecraft:experience_orb': { parts: {}, variants: [['small', 'medium', 'large', 'huge']], always: { age: { every: 1 } }, billboard: true },
});

export type Creature = keyof typeof TABLE;
export const CREATURES = Object.keys(TABLE) as [Creature, ...Creature[]];

/** 静止时量出来的大小，成年和幼年（T-ANIM-121 对着引擎的模型核对）。前六种是估的，改了会挪动旧工程的画面 */
const BOXES: Readonly<Record<Creature, readonly [adult: Box, baby?: Box]>> = {
  'minecraft:pig': [[0.7, 1, 1.6], [0.45, 0.63, 0.85]],
  'minecraft:cow': [[0.9, 1.5, 1.75], [0.55, 1, 1]],
  'minecraft:sheep': [[0.85, 1.4, 1.6], [0.45, 0.82, 0.9]],
  'minecraft:fox': [[0.55, 0.78, 1.9], [0.4, 0.55, 1]],
  'minecraft:zombie': [[1, 2, 1.1], [0.5, 1, 0.55]],
  'minecraft:skeleton': [[0.85, 2, 0.55], [0.425, 1, 0.275]],
  'minecraft:allay': [[0.49, 0.65, 1.24, -0.07]],
  'minecraft:armadillo': [[0.54, 0.64, 1.18], [0.27, 0.32, 0.59]],
  'minecraft:axolotl': [[0.83, 0.73, 2.09], [0.42, 0.37, 1.05]],
  'minecraft:bat': [[0.46, 0.56, 0.94, 0.34]],
  'minecraft:bee': [[1.19, 0.86, 1.09], [0.6, 0.43, 0.54]],
  'minecraft:blaze': [[1.38, 1.5, 1.38, 0.25]],
  'minecraft:bogged': [[1.16, 2.2, 1]],
  'minecraft:breeze': [[1.25, 1.75, 1.19]],
  'minecraft:camel': [[0.94, 2.75, 3.87], [0.47, 1.38, 1.94]],
  'minecraft:camel_husk': [[0.94, 2.75, 3.87]],
  'minecraft:cat': [[0.25, 0.61, 2.19], [0.13, 0.3, 1.09]],
  'minecraft:cave_spider': [[1.44, 0.56, 1.31]],
  'minecraft:chicken': [[0.5, 0.94, 1], [0.38, 0.38, 0.37]],
  'minecraft:cod': [[0.3, 0.34, 1.38]],
  'minecraft:copper_golem': [[0.88, 1.5, 0.75]],
  'minecraft:creaking': [[2, 2.75, 0.62]],
  'minecraft:creeper': [[0.5, 1.62, 0.75]],
  'minecraft:dolphin': [[1.15, 0.86, 2.62], [0.93, 0.48, 1.62]],
  'minecraft:donkey': [[0.55, 1.98, 2.56], [0.27, 0.99, 1.28]],
  'minecraft:drowned': [[1.08, 2.06, 1.34], [0.54, 1.03, 0.67]],
  'minecraft:elder_guardian': [[3.51, 3.5, 9.4, -0.57]],
  'minecraft:ender_dragon': [[12.54, 3.7, 17.76, 0.09]],
  'minecraft:enderman': [[1.1, 2.88, 0.5, -0.06]],
  'minecraft:endermite': [[0.41, 0.25, 0.59]],
  'minecraft:evoker': [[0.94, 1.99, 0.77]],
  'minecraft:frog': [[1.19, 0.5, 1]],
  'minecraft:ghast': [[4.5, 7.49, 7.08, -3.44]],
  'minecraft:giant': [[6.27, 12.19, 7.83]],
  'minecraft:glow_squid': [[0.75, 2.06, 0.75, -1.26], [0.51, 0.98, 0.51, -0.35]],
  'minecraft:goat': [[0.75, 1.62, 1.98], [0.47, 0.8, 1.12]],
  'minecraft:guardian': [[1.5, 1.49, 4, -0.24]],
  'minecraft:happy_ghast': [[4, 5.72, 4.96, -1.71], [2, 2.86, 2.48, -0.86]],
  'minecraft:hoglin': [[1.4, 1.94, 3.41], [0.7, 0.97, 1.7]],
  'minecraft:horse': [[0.69, 2.32, 3.24], [0.35, 1.16, 1.62]],
  'minecraft:husk': [[1.11, 2.16, 1.39], [0.56, 1.08, 0.69]],
  'minecraft:illusioner': [[0.94, 2.02, 0.77]],
  'minecraft:iron_golem': [[1.62, 2.69, 1.19]],
  'minecraft:llama': [[0.75, 2.25, 2], [0.38, 1.12, 1]],
  'minecraft:magma_cube': [[0.5, 0.5, 0.5]],
  'minecraft:mooshroom': [[0.75, 1.56, 1.87], [0.5, 1, 1.38]],
  'minecraft:mule': [[0.58, 2.09, 2.71], [0.29, 1.04, 1.35]],
  'minecraft:nautilus': [[0.88, 1.13, 2.16], [0.44, 0.56, 1.08]],
  'minecraft:ocelot': [[0.31, 0.76, 2.73], [0.16, 0.38, 1.37]],
  'minecraft:panda': [[1.19, 1.28, 2.88], [0.59, 0.64, 1.44]],
  'minecraft:parched': [[1, 2.01, 0.52]],
  'minecraft:parrot': [[0.3, 0.93, 0.72]],
  'minecraft:phantom': [[2.47, 0.64, 1.9, -0.28]],
  'minecraft:piglin': [[1.16, 2.02, 0.62], [0.58, 1.01, 0.31]],
  'minecraft:piglin_brute': [[1.16, 2.02, 0.62]],
  'minecraft:pillager': [[1.02, 1.99, 1.24]],
  'minecraft:polar_bear': [[1.05, 1.43, 3.3], [0.52, 0.63, 1.41]],
  'minecraft:pufferfish': [[0.31, 0.19, 0.56, 0.14]],
  'minecraft:rabbit': [[0.73, 1.06, 1.23], [0.36, 0.53, 0.61]],
  'minecraft:ravager': [[1.5, 2.32, 4.11]],
  'minecraft:salmon': [[0.36, 0.46, 1.85, 0.07]],
  'minecraft:shulker': [[1, 1, 1]],
  'minecraft:silverfish': [[0.64, 0.5, 1.57]],
  'minecraft:skeleton_horse': [[0.63, 2.11, 2.95], [0.32, 1.05, 1.47]],
  'minecraft:slime': [[0.5, 0.5, 0.5]],
  'minecraft:sniffer': [[1.62, 2.09, 5], [0.81, 1.05, 2.5]],
  'minecraft:snow_golem': [[1.28, 1.69, 0.69]],
  'minecraft:spider': [[2.06, 0.79, 1.88]],
  'minecraft:squid': [[0.75, 2.06, 0.75, -1.26], [0.51, 0.98, 0.51, -0.35]],
  'minecraft:stray': [[1.16, 2.06, 0.59]],
  'minecraft:strider': [[1.96, 1.75, 1], [0.98, 0.88, 0.5]],
  'minecraft:tadpole': [[0.19, 0.13, 0.88, 0.06]],
  'minecraft:trader_llama': [[0.81, 2.31, 2.06], [0.41, 1.16, 1.03]],
  'minecraft:tropical_fish': [[0.3, 0.38, 1.13]],
  'minecraft:turtle': [[2.25, 0.56, 2.62], [0.47, 0.19, 0.47]],
  'minecraft:vex': [[1.14, 0.72, 0.31]],
  'minecraft:villager': [[0.94, 2.02, 0.94], [0.47, 1.01, 0.47]],
  'minecraft:vindicator': [[0.94, 1.99, 0.77]],
  'minecraft:wandering_trader': [[0.94, 2.02, 0.94]],
  'minecraft:warden': [[3.18, 3.77, 0.9]],
  'minecraft:witch': [[1.52, 2.56, 1.52]],
  'minecraft:wither': [[3, 2.84, 2.43, 0.66]],
  'minecraft:wither_skeleton': [[1.05, 2.44, 0.68]],
  'minecraft:wolf': [[0.5, 0.97, 1.69], [0.38, 0.69, 1.12]],
  'minecraft:zoglin': [[1.4, 1.94, 3.41], [0.7, 0.97, 1.7]],
  'minecraft:zombie_horse': [[0.63, 2.11, 2.95], [0.32, 1.05, 1.47]],
  'minecraft:zombie_nautilus': [[0.88, 1.13, 2.16]],
  'minecraft:zombie_villager': [[1.05, 2.16, 1.31], [0.52, 1.08, 0.65]],
  'minecraft:zombified_piglin': [[1.08, 2.02, 1.34], [0.54, 1.01, 0.67]],
  'minecraft:arrow': [[0.32, 0.32, 1.35, -0.16]],
  'minecraft:trident': [[0.06, 0.31, 3.38, -0.16]],
  'minecraft:boat': [[2.56, 1.01, 2, -0.09]],
  'minecraft:minecart': [[1, 0.63, 1.25, 0.06]],
  'minecraft:armor_stand': [[0.88, 1.875, 0.75]],
  'minecraft:item_frame': [[0.75, 0.75, 0.06]],
  'minecraft:tnt': [[1, 1, 1]],
  'minecraft:experience_orb': [[0.3, 0.3, 0.01, -0.15]],
};

/** 变种大小不一样的 */
const VARIANT_BOXES: Readonly<Partial<Record<Creature, Readonly<Record<string, Box>>>>> = {
  'minecraft:slime': { medium: [1, 1, 1], big: [2, 2, 2] },
  'minecraft:magma_cube': { medium: [1, 1, 1], big: [2, 2, 2] },
  'minecraft:pufferfish': { mid: [0.56, 0.45, 0.4, 0.12], big: [0.75, 0.62, 0.59, 0.14] },
  'minecraft:armor_stand': { small: [0.44, 0.9375, 0.375] },
  'minecraft:salmon': { small: [0.18, 0.23, 0.93], large: [0.55, 0.7, 2.78, 0.1] },
};

export const CREATURE_RIGS = Object.fromEntries(CREATURES.map((id) => {
  const { baby, variants = [['default']], ...rest }: Entry = TABLE[id];
  const [adult, young] = BOXES[id];
  if (baby !== (young && true)) throw new Error(`${id}: baby size`);
  return [id, { ...rest, variants, size: adult, ...(young && { baby: young }), ...(VARIANT_BOXES[id] && { sized: VARIANT_BOXES[id] }) } satisfies Rig];
})) as Readonly<Record<Creature, Rig>>;

/** 变种名拆成每一段；不是这种生物的变种时为 null */
export function splitVariant(id: Creature, variant: string): string[] | null {
  const { variants } = CREATURE_RIGS[id];
  const cut = (rest: string, i: number): string[] | null => {
    if (i === variants.length) return rest === '' ? [] : null;
    for (const v of variants[i]!) {
      if (!rest.startsWith(v)) continue;
      const tail = cut(rest.slice(v.length), i + 1);
      if (tail) return [v, ...tail];
    }
    return null;
  };
  const parts = cut(variant, 0);
  return parts && joinVariant(parts) === variant ? parts : null;
}

/** 各段接成变种名。没有职业就没有等级，傻子也没有 */
export function joinVariant(parts: readonly string[]): string {
  const end = parts.findIndex((p, i) => i > 0 && (p === '' || p === '/nitwit'));
  return (end < 0 ? parts : parts.slice(0, end + 1)).join('');
}
