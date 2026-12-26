// 可替换背景时需要跟着人物一起移动的道具。标注是二维图层，实物共用人物的相机和灯光。
import type { CoverLayoutId } from './cover-catalog';
import type { FrameSize } from './cover-framing';
import { arrow, heartPoints } from './cover-marks';
import { studioSet } from './cover-materials';
import type { Part } from './cover-set';

interface Props {
  frame: FrameSize;
  text(key: string): string;
  mix(wide: number, tall: number): number;
  X(percent: number): number;
  Y(percent: number): number;
  vanilla: boolean;
  cast: Part[];
  under: Part[];
  over: Part[];
}

function hearts(id: string, name: string, step: number, x: number, y: number, cols = 1, rows = 1): Part {
  return {
    type: 'shape', id, name, closed: true, points: heartPoints(step), color: '#F3293A',
    gradient: { type: 'linear', from: '#B20623', to: '#FF5351' }, stroke: { color: '#2C0717', width: step * 0.05 },
    ...(cols * rows > 1 && { repeat: { mode: 'grid', cols, rows, layers: 1, spacing: { x: step, y: step * 0.78 } } }),
    props: { x, y },
  };
}

function recipe({ frame, X, Y, mix, under, text, over }: Props, props: Part[]) {
  // 宽屏从左向右合成，窄屏把结果移至九宫格下面。方块、凹槽、箭头互相独立。
  const stacked = frame.width < frame.height * 1.16;
  const x = X(stacked ? 50 : 26);
  const y = Y(stacked ? mix(38, 36) : 56);
  const u = Math.min(stacked ? frame.height * 0.122 : frame.width * 0.137, 248);
  const rx = X(stacked ? 50 : 81), ry = Y(stacked ? 82 : 56);
  const tile = (id: string, name: string, atX: number, atY: number, size: number, color: string, edge: string, count: number): Part => ({
    id, name: text(name), type: 'rect', width: size, height: size, radius: 0.052 * size, color,
    stroke: { width: size * 0.046, color: edge }, props: { x: atX, y: atY },
    repeat: { mode: 'grid', cols: count, rows: count, layers: 1, spacing: { x: u, y: u } },
  });
  under.push(tile('craft-board', 'frame', x, y, u * 3.18, '#CCD4E3', '#55516B', 1),
    tile('craft-slots', 'slot', x, y, u * 0.965, '#504F67', '#FFF7E7', 3),
    tile('craft-output', 'result', rx, ry, u * 2.08, '#423954', '#FFDF79', 1));
  for (let i = 0; i < 9; i++) {
    const mat = i < 3 ? 'grass_block' : i === 4 ? 'chest' : 'diamond_block';
    props.push({ id: 'ingredient-' + i, type: 'block', parent: 'cast', name: text('ingredient') + ' ' + (i + 1),
      block: 'minecraft:' + mat, size: u * (i === 4 ? 0.66 : 0.57), ...(i === 4 && { state: { facing: 'south' } }),
      props: { x: x + ((i % 3) - 1) * u, y: y + (1 - Math.floor(i / 3)) * u, rotX: 24, rotY: -29,
        ...(i === 4 && { open: 0 }) } });
  }
  const k = u * 0.225;
  props.push({ type: 'group', id: 'result', name: text('result'), parent: 'cast', props: { x: rx, y: ry, rotX: 17, rotY: -24 } });
  const boxes = [
    ['grass_block', 0, 2, 0, 5, 1, 5], ['dirt', 0, 0, 0, 5, 3, 5], ['diamond_block', 0, -2, 0, 5, 1, 5],
    ['diamond_block', -2, 0, 2.68, 1, 5, 1], ['diamond_block', 2, 0, 2.68, 1, 5, 1],
    ['diamond_block', 0, 2, 2.68, 3, 1, 1], ['diamond_block', 0, -2, 2.68, 3, 1, 1],
    ['dark_oak_planks', 0, 0, 2.51, 3, 3, 1], ['gold_block', 0.76, 0, 3.04, 1, 1, 1],
  ] as const;
  for (const [i, [mat, dx, dy, z, cols, rows, layers]] of boxes.entries()) {
    props.push({ type: 'block', id: 'result-' + i, parent: 'result', name: text('result') + ' ' + (i + 1),
      block: 'minecraft:' + mat, size: k, repeat: { mode: 'grid', cols, rows, layers, spacing: { x: k, y: k, z: k } },
      props: { x: dx * k, y: dy * k, z: z * k, scale: mat === 'gold_block' ? 0.62 : 1 } });
  }
  over.push(arrow('arrow', text('arrow'), stacked ? x : X(56), stacked ? (y - u * 1.59 + ry + u * 1.04) / 2 : y,
    u * (stacked ? 0.00165 : 0.0028), stacked ? -90 : 0, '#FFE628'));
}

function stash({ frame, X, Y, mix, text, vanilla, under }: Props, props: Part[]) {
  const cols = 8;
  const x = X(mix(65, 50)), y = Y(mix(57, 39));
  const u = Math.min(frame.width * mix(0.074, 0.106), 152);
  // 整盘物品与底板共用倾角。每一行一层，可批量替换一排物品。
  const w = u * (cols + 0.55), h = u * 5.62, rotZ = 4;
  under.push({ id: 'inventory', type: 'group', name: text('frame'), props: { x, y, rotZ } },
    { id: 'inventory-frame', type: 'rect', parent: 'inventory', name: text('frame'), width: w, height: h,
      color: '#DBD6EE', stroke: { width: 13, color: '#261A44' }, radius: 24, props: {} },
    { id: 'slots', type: 'rect', parent: 'inventory', name: text('slot'), width: u * 0.96, height: u * 0.96,
      color: '#423754', stroke: { width: 6, color: '#928AA8' }, props: {},
      repeat: { mode: 'grid', cols, rows: 5, layers: 1, spacing: { x: u, y: u } } });
  props.push({ id: 'prizes', type: 'group', name: text('prize'), parent: 'cast', props: { x, y, rotZ } });
  const rows = [['diamond', 'diamond_block'], ['gold_ingot', 'gold_block'], ['emerald', 'emerald_block'], ['amethyst_shard', 'amethyst_block'], ['golden_apple', 'tnt']] as const;
  for (const [i, [item, block]] of rows.entries()) {
    props.push({ id: 'prize-' + i, parent: 'prizes', name: text('prize') + ' ' + (i + 1),
      ...(vanilla ? { type: 'item', item: 'minecraft:' + item, size: u * 0.87 }
        : { type: 'block', block: 'minecraft:' + block, size: u * 0.57 }),
      repeat: { mode: 'grid', cols, rows: 1, layers: 1, spacing: { x: u, y: 0 } },
      props: { y: (2 - i) * u, rotY: vanilla ? 12 : -26, rotX: vanilla ? 0 : 19, emission: 0.22 } });
  }
}

export function addCoverProps(id: CoverLayoutId, options: Props) {
  const { frame, text, X, Y, mix, vanilla, cast, under, over } = options;
  const props: Part[] = [];
  if (id === 'sky-chest') {
    const size = mix(354, 399);
    props.push({ type: 'block', id: 'chest', block: 'minecraft:chest', state: { facing: 'south' },
      size: size * (vanilla ? 1.14 : 1), parent: 'cast', name: text('platform'),
      props: { x: X(mix(53, 50)), y: Y(51) - mix(249, 275), z: -189, rotX: 12, rotY: -22, open: 0 } });
  } else if (id === 'secret-recipe') recipe(options, props);
  else if (id === 'loot-stash') stash(options, props);
  else if (id === 'heart-wall') {
    const count = frame.width > 1500 ? 9 : 6;
    const step = Math.min(245, frame.width / count);
    under.push(hearts('life-wall', text('heart'), step, 0, Y(mix(43, 49)), count, Math.round(mix(5, 9))));
  } else if (id === 'tiny-planet') {
    over.push(hearts('episode-heart', text('heart'), 301, X(mix(9, 15)), Y(mix(12, 11))));
  } else if (id === 'heart-press') {
    const step = Math.min(134, frame.width / 12);
    under.push(hearts('life-belt', text('heart'), step, X(62), Y(mix(86, 74)), 9, 2));
    over.push(hearts('life-core', text('heart'), step * 1.29, X(61), Y(mix(33, 43))));
  } else if (id === 'ocean-factory') {
    over.push(arrow('arrow', text('arrow'), X(50), Y(mix(78, 69)), mix(0.84, 0.67), 14));
  } else if (id === 'crystal-fight') {
    const size = mix(307, 221);
    const x = X(mix(53, 51)), y = Y(mix(43, 51));
    props.push({ type: 'block', id: 'plinth', parent: 'cast', name: text('platform'), block: 'minecraft:obsidian',
      size, props: { x, y: Y(mix(80, 70)), rotY: 16, rotX: 8 } });
    for (const [index, material] of ['magenta_concrete', 'glass', 'glass'].entries()) {
      props.push({ type: 'block', id: 'prism-' + index, parent: 'cast', name: text('crystal') + ' ' + (index + 1),
        block: 'minecraft:' + material, size: size * [0.52, 0.83, 1.04][index]!,
        props: { x, y, rotX: 27, rotY: 23 + index * 31, rotZ: 37 - index * 8, emission: index ? 0.75 : 1.18 } });
    }
    props.push({ type: 'light', kind: 'point', id: 'crystal-glow', parent: 'cast', name: text('shine'),
      color: '#FA42FF', range: size * 3, props: { x, y, z: 170, intensity: 3.4 } });
    under.push({ type: 'image', id: 'impact', name: text('effect'), image: 'cover:art/impact', width: size * 2, height: size * 2, props: { x, y } });
  }
  cast.push(...(vanilla ? props : studioSet(props)));
}
