// 近景建筑按短边搭建。背景图只提供天空、水和远山，布景里的层可以单独换方块或重新取景。
import { SetBuilder, outdoors, type MakeSet, type Point } from './cover-set';

export const castaway: MakeSet = (frame, label) => {
  const unit = Math.min(frame.width / 9.5, 154);
  const s = new SetBuilder(frame, label, {
    unit, fov: 28, aim: { rotX: 29, rotY: -24, y: -frame.height * 0.046 },
    props: { bloom: 0.24, ao: 1.7, vignette: 0.11 },
  });
  outdoors(s);
  // 从沙滩到苔地依次升高。靠镜头一侧的平台给坐姿留出悬空的小腿。
  s.grid('sand', [0.5, -0.9, 0], [6, 1, 5], 'floor');
  s.grid('sand', [3.5, -0.65, 0], [1, 1, 3], 'floor');
  s.grid('sand', [2, -0.12, -0.5], [2, 1, 4], 'floor');
  s.grid('grass_block', [-1, -0.23, -0.5], [4, 1, 4], 'floor');
  s.grid('grass_block', [-1, -0.23, 2], [2, 1, 1], 'platform');
  s.grid('grass_block', [0, 0.36, -1.5], [3, 1, 2], 'floor');
  s.grid('sand', [1, -0.46, 2], [1, 1, 1], 'floor');
  s.grid('chest', [2.02, 0.91, -0.1], [1, 1, 1], 'prop', { rotY: 12, open: 0 }, 1.08, { facing: 'south' });
  s.grid('dead_bush', [2.7, 0.35, 1.4], [1, 1, 1], 'garden');
  s.grid('poppy', [0.26, 0.68, 0.93], [1, 1, 1], 'garden');
  s.grid('oak_log', [0.6, 2.86, -1.6], [1, 4, 1], 'tree');
  for (const sign of [-1, 1]) {
    s.grid('jungle_leaves', [0.6 + sign * 1.6, 4.54, -1.6], [3, 1, 2], 'tree');
    s.grid('jungle_leaves', [0.6, 4.54, -1.6 + sign * 1.6], [2, 1, 3], 'tree');
    s.grid('jungle_leaves', [0.6 + sign * 3.4, 3.72, -1.6], [2, 1, 1], 'tree');
  }
  s.grid('jungle_leaves', [0.6, 5.52, -1.6], [3, 1, 3], 'tree');
  s.layers.push({ id: 'companion', type: 'entity', name: label('anim.layerTypes.entity'), entity: 'minecraft:wolf',
    variant: 'pale_tame', parent: s.root, action: 'still', size: unit * 1.21, props: { ...s.pos([0.69, 0.91, 0.33]), rotY: 8, headZ: 9 } });
  return s;
};

// 前后都搭树，不把花和屋顶画进同一张图。近枝比远枝深，露出中间的门廊。
function cherry(s: SetBuilder, x: number, y: number, z: number, h: number) {
  s.grid('dark_oak_log', [x, y + h / 2, z], [1, h, 1], 'tree');
  for (const side of [-1, 1]) {
    s.grid('dark_oak_log', [x + side * 1.3, y + h - 2, z], [2, 1, 1], 'tree');
    s.grid('cherry_leaves', [x + side * 2.8, y + h - 0.6, z], [4, 2, 5], 'petals');
    s.grid('cherry_leaves', [x + side * 3.8, y + h - 1.9, z + side], [2, 1, 2], 'petals');
    s.grid('cherry_leaves', [x + side, y + h, z + side * 2.6], [5, 2, 3], 'petals');
  }
  s.grid('cherry_leaves', [x, y + h + 1, z], [6, 2, 6], 'petals');
}

export const blossomCottage: MakeSet = (frame, label) => {
  const unit = Math.min(frame.width / 19, 61);
  const s = new SetBuilder(frame, label, {
    unit, fov: 35, aim: { rotX: 6, rotY: -24, y: -unit * 6.05, x: unit * 0.6 },
    look: { fog: { color: '#FFA6D6', near: 1770, far: 3760, scatter: 0.27 },
      motes: { shape: 'square', size: 5.8, count: 585, spread: 2350, color: '#FFC2EB', seed: 675 } },
    props: { fog: 0.69, motes: 2.34, bloom: 0.47, vignette: 0.26 },
  });
  s.ambient('#FFE0FF', 0.64);
  s.sun('#FFF0C6', 1.87, 41, -29, true);
  s.sun('#FF83AF', 1.91, -45, 29);
  s.grid('grass_block', [0, -0.5, 5], [52, 1, 62], 'floor');
  for (const [x, z, height] of [[-14, -3, 9], [-8, -10, 12], [1, -13, 9], [7, -11, 12], [12, 0, 10], [14, 6, 9], [-9, 6, 10]] as const) {
    cherry(s, x, 0, z, height);
  }
  s.grid('cherry_planks', [0, 0.5, 0], [13, 1, 10], 'floor');
  s.grid('oak_planks', [0, 3, -1], [11, 4, 7], 'house');
  s.grid('cherry_planks', [0, 5.3, -0.4], [13, 1, 10], 'floor');
  for (let level = 0; level < 6; level++) {
    const x = 6 - level;
    s.grid('cherry_planks', [0, 6 + level, -1], [2 * x - 1, 1, 7], 'house');
    for (const sign of [-1, 1]) {
      s.grid('crimson_planks', [x * sign, 6 + level, -1], [1, 1, 11], 'roof');
      s.grid('cherry_planks', [x * sign, 6.25 + level, 4.61], [1, 1, 1], 'roof');
      s.grid('dark_oak_planks', [x * sign, 5.6 + level, 4.68], [1, 1, 1], 'roof', { scaleY: 0.36 });
    }
  }
  s.grid('crimson_planks', [0, 12, -1], [1, 1, 12], 'roof');
  s.grid('birch_log', [0, 12.47, -1], [1, 1, 13], 'roof', { scaleY: 0.22 });
  for (const sign of [-1, 1]) {
    const x = sign * 5.5;
    for (const z of [4, -4]) s.grid('spruce_log', [x, 2.5, z], [1, 5, 1], 'house');
    s.grid('spruce_log', [sign * 2, 5.47, 3], [1, 9, 1], 'house');
    s.grid('oak_fence', [sign * 4, 6.24, 4.13], [4, 1, 1], 'rail', {}, 1, { east: 'true', west: 'true' });
    s.grid('oak_leaves', [x, 1.36, 4.95], [4, 1, 2], 'garden');
    s.grid('cherry_leaves', [x, 2.3, 5.4], [3, 1, 1], 'petals', { scaleY: 0.65 });
    s.grid('shroomlight', [sign * 3.82, 3.1, 2.67], [2, 2, 1], 'window', { emission: 0.83, scaleZ: 0.26 });
    s.grid('spruce_planks', [sign * 3.82, 3.1, 2.85], [2, 1, 1], 'window', { scaleZ: 0.1, scaleY: 0.17 });
    s.grid('spruce_planks', [sign * 3.82, 3.1, 2.86], [1, 2, 1], 'window', { scaleZ: 0.1, scaleX: 0.17 });
    s.grid('dark_oak_planks', [sign * 3.82, 2.05, 2.88], [3, 1, 1], 'window', { scaleY: 0.16 });
    s.grid('oak_fence', [sign * 4.41, 1.58, 4.48], [4, 1, 1], 'rail', {}, 1, { east: 'true', west: 'true' });
    s.grid('lantern', [sign * 1.88, 4.11, 3.92], [1, 1, 1], 'shine', { emission: 1.67 });
    s.lamp('#FF8528', 2, [sign * 1.9, 3.98, 4.06], 3.4);
    s.grid('cherry_leaves', [sign * 5.7, 6.7, -1.6], [2, 1, 7], 'petals');
  }
  s.grid('shroomlight', [0, 7.8, 2.65], [3, 3, 1], 'window', { scaleZ: 0.22, emission: 1.04 });
  s.grid('dark_oak_planks', [0, 7.8, 2.87], [1, 3, 1], 'window', { scaleZ: 0.18, scaleX: 0.25 });
  s.grid('dark_oak_planks', [0, 7.8, 2.87], [3, 1, 1], 'window', { scaleZ: 0.18, scaleY: 0.21 });
  s.grid('dark_oak_planks', [0, 2.56, 2.6], [2, 3, 1], 'gate');
  s.grid('cherry_planks', [0, 2.44, 3.11], [2, 3, 1], 'gate', { scaleZ: 0.19 });
  s.grid('gold_block', [0.43, 2.52, 3.34], [1, 1, 1], 'gate', {}, 0.29);
  s.grid('spruce_planks', [0, 0.18, 5.46], [5, 1, 1], 'steps', { scaleY: 0.62 });
  s.grid('dirt_path', [0, -0.38, 21], [4, 1, 30], 'floor');
  for (let i = 0; i < 26; i++) {
    s.grid(i % 3 ? 'poppy' : 'dandelion', [(i % 2 ? 1 : -1) * (2.5 + i % 6), 0.41, 6.2 + (i * 7) % 9], [1, 1, 1], 'garden', {}, 0.78);
  }
  return s;
};

// 按球体的水平截面计算各行长度，每行是一个可编辑的方块复制器。
export const tinyPlanet: MakeSet = (frame, label) => {
  const unit = Math.min(37, frame.width / 25);
  const s = new SetBuilder(frame, label, { fov: 22, unit, aim: { rotX: 18, rotY: -24, y: -30, rotZ: -9 },
    look: { edge: { width: 1.5 } }, props: { ao: 1.9, edge: 0.7, bloom: 0.32 } });
  outdoors(s);
  const radius = 10.25;
  for (let y = -10; y <= 10; y++) {
    const r = Math.sqrt(radius * radius - y * y);
    for (let z = -Math.floor(r); z <= r; z++) {
      const x = Math.floor(Math.sqrt(r * r - z * z));
      const rock = y <= -4 ? 'deepslate' : y <= 0 ? 'stone' : 'terracotta';
      const field = y > 7 ? (z > 1 && z < 5 ? 'blue_ice' : 'grass_block') : y >= 6 ? 'dirt' : rock;
      s.grid(field, [0, y, z], [2 * x + 1, 1, 1], 'planet');
    }
  }
  for (const [x, z, h] of [[-5, -1, 3], [-2, -4, 4], [4, -2, 4], [5, 2, 3], [0, -1, 3]] as const) {
    const y = Math.floor(Math.sqrt(radius * radius - x * x - z * z)) + 0.5;
    s.grid('oak_log', [x, y + h * 0.35, z], [1, h, 1], 'tree', {}, 0.7);
    s.grid('oak_leaves', [x, y + h * 0.7, z], [3, 2, 3], 'tree', {}, 0.78);
    s.grid('oak_leaves', [x, y + h * 0.7 + 0.88, z], [2, 1, 2], 'tree', {}, 0.78);
  }
  for (const [x, y, material] of [[-5, 3, 'gold_block'], [2, 1, 'blackstone'], [5, 2, 'deepslate_diamond_ore'],
    [1, -3, 'amethyst_block'], [-3, -4, 'deepslate_diamond_ore'], [6, -4, 'magma_block']] as const) {
    const z = Math.floor(Math.sqrt(radius * radius - x * x - y * y));
    s.grid(material, [x, y, z + 0.28], [2, 2, 1], 'ore', { emission: 0.37 });
  }
  for (let i = 0; i < 7; i++) {
    const x = i * 2 - 6, y = -7.5 + Math.abs(i - 3) * 0.39;
    s.grid(i % 3 ? 'magma_block' : 'lava', [x, y, 6.8 - Math.abs(i - 3) * 0.68], [2, 3 + i % 2, 1], 'lava', { emission: 1.21 });
  }
  return s;
};

// 蓝图与实景共用同一组体积和相机，蓝图只画每个长方体的十二条棱。
export const oceanFactory = (built: boolean): MakeSet => (frame, label) => {
  const unit = Math.min(44, frame.width / 40);
  const s = new SetBuilder(frame, label, {
    right: built, name: built ? 'landmark' : 'blueprint', unit, fov: 18,
    aim: { rotX: 12, rotY: -16, x: frame.width * (built ? 0.244 : -0.244), y: -unit * 4.5 },
    props: { ao: 1, bloom: 0.23, vignette: 0.13 },
  });
  outdoors(s);
  const box = (material: string, at: Point, size: Point, name: string) => {
    if (built) {
      s.grid(material, at, size, name);
      return;
    }
    const [w, h, d] = size;
    for (const axis of [0, 1, 2]) {
      const line = s.grid('white_concrete', at, [1, 1, 1], 'blueprint', {
        scaleX: axis === 0 ? w : 0.14, scaleY: axis === 1 ? h : 0.14, scaleZ: axis === 2 ? d : 0.14, emission: 0.94,
      });
      line.repeat = { mode: 'grid', cols: axis === 0 ? 1 : 2, rows: axis === 1 ? 1 : 2, layers: axis === 2 ? 1 : 2,
        spacing: { x: w * unit, y: h * unit, z: d * unit } };
    }
  };
  for (const x of [-5, 5]) for (const z of [-3, 3]) box('bricks', [x, -2, z], [2, 6, 2], 'tower');
  box('iron_block', [0, 1.5, 0], [15, 1, 10], 'floor');
  box('bricks', [0, 5, 0], [11, 6, 7], 'house');
  box('smooth_quartz', [0, 8, 0], [12, 1, 8], 'roof');
  box('blue_concrete', [-2.5, 10, 0], [5, 4, 5], 'machine');
  box('iron_block', [3.5, 11, -1], [2, 6, 2], 'tower');
  box('orange_concrete', [1, 14.5, -1], [11, 1, 1], 'beam');
  if (built) {
    for (const x of [-5, 5]) for (const z of [-3, 3]) {
      s.grid('dark_prismarine', [x, -1.1, z], [3, 1, 3], 'tower');
      s.grid('iron_block', [x, 0.34, z], [3, 1, 3], 'tower');
    }
    for (const x of [-4, -1, 2, 5]) {
      s.grid('smooth_quartz', [x - 1, 5, 3.61], [1, 6, 1], 'house');
      s.grid('blue_ice', [x + 0.46, 4, 3.61], [2, 4, 1], 'window', { scaleZ: 0.4 });
      s.grid('sea_lantern', [x + 0.46, 6.22, 3.61], [2, 1, 1], 'shine', { emission: 1.4, scaleY: 0.57 });
    }
    s.grid('iron_block', [0, 8, 0], [13, 1, 9], 'roof');
    s.grid('smooth_quartz', [-2.5, 12.5, 0], [6, 1, 6], 'rail');
    s.grid('red_concrete', [3.5, 12.5, -1], [2, 1, 2], 'tower', { scaleX: 1.07, scaleZ: 1.07 });
    s.grid('black_concrete', [6, 12.5, -1], [1, 4, 1], 'rail', { scaleX: 0.16, scaleZ: 0.16 });
    s.grid('gold_block', [6, 10, -1], [1, 1, 1], 'machine');
  }
  return s;
};
