// 封面里的三维布景。一个景是一组普通图层，相同的方块用网格复制器铺开。只记录资源 ID，
// 实际材质由用户已启用的原版层、资源包提供。摄像机、灯、矿脉、地板等均可独立调整。
import type { z } from 'zod';
import type { LayerSchema, SceneLookSchema } from './schema';
import type { CoverLayoutId } from './cover-layouts';
import type { FrameSize } from './cover-framing';

type Part = z.input<typeof LayerSchema>;
type Look = z.input<typeof SceneLookSchema>;
type Point = [x: number, y: number, z: number];
type Count = [columns: number, rows: number, depth: number];
type Numbers = Record<string, number>;
interface Options {
  fov: number;
  unit: number;
  look?: Look;
  props?: Numbers;
  right?: boolean;
  aim?: Numbers;
}

class SetBuilder {
  readonly layers: Part[] = [];
  readonly id: string;
  readonly span: number;
  readonly scale: number;
  readonly root: string;

  constructor(readonly frame: FrameSize, readonly label: (key: string) => string, options: Options) {
    this.id = options.right ? 'environment-b' : 'environment';
    this.root = this.id + '-blocks';
    this.scale = Math.min(options.unit, 1024);
    this.span = frame.width / this.scale;
    // 竖构图的相机按长边退后，雾的起止位置要同步退，避免中景和主体一起变灰。
    const fog = options.look?.fog;
    const shift = Math.min(80_000, (frame.height - 1080) / (2 * Math.tan(options.fov * Math.PI / 360)));
    this.layers.push({
      id: this.id, name: this.text(options.right ? 'room' : 'environment'), type: 'group', composite: true, scene3d: true,
      camera: { type: 'perspective', fov: options.fov },
      look: { ao: { radius: 90 }, bloom: { threshold: 0.88, radius: 0.55 }, ...options.look,
        ...(fog && { fog: { ...fog, near: (fog.near ?? 600) + shift, far: (fog.far ?? 8000) + shift } }) },
      props: { ao: 1.2, bloom: 0.3, ...options.props },
    });
    this.layers.push({ id: this.root, name: this.text('environment'), parent: this.id, type: 'group', props: options.aim ?? {} });
  }

  text(key: string) { return this.label('cover.library.layers.' + key); }
  next() { return this.id + '-' + this.layers.length; }
  pos([x, y, z]: Point) { return { x: x * this.scale, y: y * this.scale, z: z * this.scale }; }

  grid(material: string, point: Point, count: Count = [1, 1, 1], role = 'rocks', props: Numbers = {}, size = 1, state?: Record<string, string>) {
    const [cols, rows, layers] = count;
    const k = size * this.scale;
    const repeat = cols * rows * layers > 1 ? { mode: 'grid' as const, cols, rows, layers, spacing: { x: k, y: k, z: k } } : undefined;
    this.layers.push({
      id: this.next(), parent: this.root, name: this.text(role) + ' ' + this.layers.length, type: 'block',
      block: 'minecraft:' + material, size: k, repeat, ...(state && { state }), props: { ...this.pos(point), ...props },
    });
  }

  item(item: string, point: Point, size: number, props: Numbers = {}) {
    this.layers.push({ id: this.next(), name: this.text('prop') + ' ' + this.layers.length, parent: this.root, type: 'item',
      item: 'minecraft:' + item, size: this.scale * size, props: { ...this.pos(point), ...props } });
  }

  ambient(color: string, intensity: number) {
    this.layers.push({ id: this.next(), parent: this.id, name: this.label('anim.scene3d.kinds.ambient'), type: 'light', kind: 'ambient', color, props: { intensity } });
  }

  sun(color: string, intensity: number, rotX: number, rotY: number, castShadow = false) {
    this.layers.push({ id: this.next(), parent: this.id, name: this.label('anim.scene3d.kinds.directional'), type: 'light', kind: 'directional',
      castShadow, shadowDistance: 5200, color, props: { intensity, rotX, rotY } });
  }

  lamp(color: string, intensity: number, point: Point, radius: number) {
    this.layers.push({ id: this.next(), parent: this.root, name: this.text('shine') + ' ' + this.layers.length, type: 'light',
      kind: 'point', color, range: radius * this.scale, props: { ...this.pos(point), intensity } });
  }
}

type MakeSet = (frame: FrameSize, label: (key: string) => string) => SetBuilder;

// 左侧留空看天空。木屋从 X=0 开始，后墙、右墙、楼板、陈列架各有自己的透视。
const storeroom: MakeSet = (frame, label) => {
  const s = new SetBuilder(frame, label, {
    right: true, fov: 48, unit: frame.height / 6.3, props: { bloom: 0.26, warmth: 0.03, vignette: 0.14 },
  });
  s.ambient('#CADCFF', 0.38);
  s.sun('#FFF0DA', 0.78, 56, -33, true);
  s.lamp('#FFCB76', 2.2, [3.8, 2.9, -2], 8.3);
  s.lamp('#FFAF42', 1.75, [0.76, 1.62, -5.2], 5.1);
  s.grid('oak_planks', [8, -2.44, -2.5], [16, 1, 15], 'floor');
  s.grid('spruce_planks', [8, 3.56, -8.5], [16, 11, 1], 'room');
  s.grid('stone_bricks', [2, -0.44, -7.5], [4, 3, 1], 'room');
  s.grid('spruce_log', [4.5, 2.06, -7.5], [1, 8, 1], 'room');
  s.grid('spruce_log', [9.5, 2.06, -7.5], [1, 8, 1], 'room');
  s.grid('dark_oak_planks', [7.5, 3.56, -7.5], [15, 1, 1], 'room');
  s.grid('bookshelf', [1.5, 2.06, -7.5], [3, 2, 1], 'rack');
  s.grid('furnace', [1.5, -0.93, -6.5], [3, 2, 1], 'room');
  s.grid('crafting_table', [3.5, -1.44, -6.5], [1, 1, 1], 'room');
  s.grid('lantern', [3.5, -0.44, -6.5], [1, 1, 1], 'room', { emission: 2 });
  s.grid('barrel', [7, 0.56, -7.5], [4, 5, 1], 'rack');
  const shelf = ['iron_ingot', 'diamond', 'emerald', 'gold_ingot', 'carrot', 'apple', 'bread', 'coal'];
  for (let i = 0; i < shelf.length; i++) {
    const x = 5.5 + i % 4, y = 1.56 - Math.floor(i / 4);
    s.grid('gold_block', [x, y, -6.97], [1, 1, 1], 'frame', { scaleZ: 0.08 }, 0.82);
    s.grid('terracotta', [x, y, -6.92], [1, 1, 1], 'frame', { scaleZ: 0.07 }, 0.71);
    s.item(shelf[i]!, [x, y, -6.85], 0.53, { rotZ: (i % 3 - 1) * 12 });
  }
  s.grid('oak_planks', [10.5, 2.06, -2], [1, 8, 12], 'room');
  for (const z of [-6.5, -2.5, 1.5]) s.grid('spruce_log', [9.5, 2.06, z], [1, 8, 1], 'room');
  s.grid('bookshelf', [9.5, 0.56, -4.5], [1, 5, 3], 'rack');
  s.grid('stone_bricks', [9.5, -0.44, -0.5], [1, 3, 3], 'room');
  s.grid('glowstone', [9.5, 2.56, -0.5], [1, 1, 3], 'room', { emission: 1.5 });
  return s;
};

// 镜头前方是熔岩河，远处的高台和裂隙被冷雾分开。暖光从下方照亮石面。
const mine: MakeSet = (frame, label) => {
  const s = new SetBuilder(frame, label, {
    fov: 50, unit: 167, aim: { rotY: -12 },
    look: { fog: { color: '#232440', near: 1400, far: 5900, scatter: 0.3 },
      motes: { count: 380, seed: 361, size: 2.4, shape: 'square', spread: 2700, color: '#FF9428' } },
    props: { fog: 0.61, motes: 2.3, vignette: 0.52, bloom: 0.56, exposure: -0.32 },
  });
  s.ambient('#8385CE', 0.38);
  s.sun('#C9C5FF', 0.4, 69, -36);
  s.grid('deepslate', [0, 0, -15], [40, 24, 1]);
  s.grid('cobbled_deepslate', [0, 7, -7], [32, 1, 17]);
  s.grid('magma_block', [0, -3.8, -6], [25, 1, 19], 'lava', { emission: 0.78 });
  s.grid('lava', [0, -3.56, -6], [25, 1, 19], 'lava', { emission: 2.4 });
  for (const [x, y, z, w, h, d] of [
    [-9, -1, -6, 3, 12, 11], [7, -1, -5, 4, 13, 11], [-5, 5.4, -5, 5, 3, 6],
    [-7, 4, -1, 3, 3, 6], [3, 6.5, -3, 6, 4, 4], [-3, 6, 1, 7, 4, 5],
    [-6, -2, -4, 5, 2, 5], [0, -2.8, -10, 8, 3, 5], [4, -3.4, -3, 4, 3, 9],
    [-7, -2.6, 1, 4, 2, 3], [-3, -3.6, 2, 4, 2, 2], [2, -2.9, 1, 4, 2, 3],
  ] as const) s.grid('deepslate', [x, y, z], [w, h, d]);
  for (let i = 0; i < 9; i++) {
    const x = 2 * i - 10;
    s.grid(i % 3 === 1 ? 'basalt' : 'cobbled_deepslate', [x, 5.5 - Math.sin(i * 4.7), -9 - 2.2 * Math.sin(i * 2)], [2, 6 + i % 4, 2]);
  }
  s.grid('lava', [-3.4, 1.5, -8.8], [1, 10, 1], 'lava', { emission: 2.4 });
  s.grid('lava', [3.1, 1.5, -10.2], [1, 11, 1], 'lava', { emission: 1.85 });
  s.grid('deepslate_diamond_ore', [4.2, -0.7, -2.3], [2, 2, 1], 'ore', { emission: 0.39 });
  s.grid('deepslate_gold_ore', [-5.8, -0.9, -1.25], [2, 1, 2], 'ore');
  s.lamp('#FF6206', 7.5, [-2.6, -1.4, -6.8], 6.8);
  s.lamp('#FF5C08', 4.3, [0.2, -2.4, 0], 6);
  s.lamp('#26F8FF', 1.7, [3.3, 1.2, -1.3], 5);
  s.lamp('#FF7308', 4, [3.7, 2.6, -9], 6);
  return s;
};

// 室外共用一套透视和太阳。不同的地形可选输出原版天空或透出独立的图片层。
function outdoors(s: SetBuilder, dusk = false) {
  s.ambient(dusk ? '#A9BAFF' : '#D3E6FF', dusk ? 0.48 : 0.65);
  s.sun(dusk ? '#FFBC67' : '#FFEFCE', dusk ? 2.2 : 1.35, 47, -32, true);
  s.sun(dusk ? '#FF6881' : '#B8EBFF', dusk ? 1.55 : 0.63, -51, 17);
}

function pines(s: SetBuilder, x: number, y: number, z: number, height = 7, snow = false) {
  s.grid('spruce_log', [x, y + height / 2, z], [1, height, 1], 'tree');
  for (let n = 0; n < 3; n++) {
    const span = 5 - 2 * n;
    s.grid(snow ? 'snow_block' : 'spruce_leaves', [x, y + height - 3 + n * 1.85, z], [span, 2, span], 'tree');
  }
}

function cottage(s: SetBuilder, x: number, y: number, z: number, roof: string, large = false) {
  const w = large ? 11 : 7, d = large ? 7 : 5, h = large ? 6 : 4;
  const fw = (w - 1) / 2, front = z + d / 2;
  s.grid('cobblestone', [x, y + 0.5, z], [w + 2, 1, d + 2], 'floor');
  s.grid('oak_planks', [x, y + 1 + h / 2, z], [w, h, d], 'house');
  for (const dx of [-fw, fw]) {
    s.grid('spruce_log', [x + dx, y + h / 2 + 1.5, front], [1, h + 1, 1], 'house');
    s.grid('spruce_log', [x + dx, y + h / 2 + 1.5, z - d / 2], [1, h + 1, 1], 'house');
    s.grid('honeycomb_block', [x + Math.sign(dx) * (fw - 1.5), y + 3.6, front], [2, 2, 1], 'window', { emission: 1.4, scaleZ: 0.32 }, 0.7);
    s.grid('dark_oak_planks', [x + Math.sign(dx) * (fw - 1.5), y + 2.65, front + 0.2], [2, 1, 1], 'window', { scaleY: 0.4 });
  }
  s.grid('dark_oak_planks', [x, y + 2.5, front + 0.18], [1, 3, 1], 'gate');
  s.grid('oak_door', [x, y + 1.5, front + 0.85], [1, 1, 1], 'gate', {}, 1, { half: 'lower', facing: 'south' });
  s.grid('oak_door', [x, y + 2.5, front + 0.85], [1, 1, 1], 'gate', {}, 1, { half: 'upper', facing: 'south' });
  s.grid('lantern', [x, y + 4.4, front + 0.63], [1, 1, 1], 'house', { emission: 2 });
  for (let i = 0; i <= fw + 1; i++) {
    const level = y + h + 1.2 + i;
    const span = w + 2 - i * 2;
    if (span > 2) s.grid('stripped_oak_log', [x, level, z], [span - 2, 1, d], 'house');
    for (const side of i === fw + 1 ? [0] : [-1, 1]) {
      const dx = (fw + 1 - i) * side;
      s.grid(roof, [x + dx, level, z], [1, 1, d + 4], 'roof');
      s.grid('dark_oak_planks', [x + dx, level - 0.28, front + 2], [1, 1, 1], 'roof');
    }
  }
  s.grid('stone_bricks', [x - fw + 1, y + h + 3, z - 1], [1, 6, 1], 'tower');
  if (large) {
    s.grid('spruce_planks', [x, y + 0.5, front + 2], [5, 1, 2], 'steps');
    s.grid('dark_oak_log', [x, y + 6.62, front], [w + 1, 1, 1], 'house');
    s.grid('shroomlight', [x, y + h + 2.3, front - 0.2], [2, 2, 1], 'window', { emission: 0.7 });
    s.grid('oak_trapdoor', [x - 1, y + h + 2.3, front + 0.45], [1, 2, 1], 'window', {}, 1, { open: 'true', facing: 'south' });
    s.grid('oak_fence', [x, y + h + 1.75, front + 1.08], [4, 1, 1], 'window', {}, 1, { east: 'true', west: 'true' });
    for (const side of [-1, 1]) {
      const u = x + side * 3.5;
      s.grid('spruce_fence', [u, y + 4.2, front + 0.6], [1, 6, 1], 'house');
      s.grid('oak_leaves', [u, y + 1, front + 1.2], [3, 1, 1], 'garden');
      s.grid('lantern', [x + side * 2, y + 4.8, front + 1.2], [1, 1, 1], 'house', { emission: 1.8 });
    }
    s.grid('spruce_slab', [x, y + 6.1, front + 1.26], [9, 1, 2], 'house');
    s.lamp('#FFAC2A', 3, [x, y + h + 2.4, front + 1.3], 4.5);
  }
}

const villageScene = (overview: boolean): MakeSet => (frame, label) => {
  const s = new SetBuilder(frame, label, {
    fov: overview ? 29 : 38, unit: overview ? 29 : 57,
    aim: overview ? { rotX: 38, rotY: -16, y: -85 } : { rotX: 7, rotY: -17, x: frame.width * 0.12, y: -332 },
    look: { fog: { color: '#DEEAFF', near: 2450, far: 5600 }, motes: { count: 185, size: 1.7, color: '#FFF6AE', seed: 307 } },
    props: { bloom: 0.27, fog: 0.57, motes: 1.8, vignette: 0.18 },
  });
  outdoors(s);
  const w = overview ? 92 : 46;
  s.grid('grass_block', [0, -0.5, -6], [w, 1, overview ? 44 : 42], 'floor');
  s.grid('grass_block', [0, -0.5, overview ? 35 : 25], [w, 1, 40], 'floor');
  s.grid('grass_block', [0, -0.5, overview ? -44 : -40], [w, 1, 38], 'floor');
  s.grid('dirt_path', [0, -0.36, 6], [w, 1, 3], 'floor');
  s.grid('dirt_path', [-5, -0.35, -6], [3, 1, 45], 'floor');
  if (overview) {
    s.grid('grass_block', [-55, -0.5, -28], [18, 1, 72], 'floor');
    for (const [x, z, roof] of [[-19, -12, 'spruce_planks'], [6, -15, 'bricks'], [21, -9, 'spruce_planks'], [-15, 0, 'oak_planks'], [4, 0, 'dark_oak_planks'], [18, 1, 'oak_planks'], [-17, 16, 'dark_oak_planks']] as const) {
      cottage(s, x, 0, z, roof);
    }
    for (const x of [4, 14]) {
      s.grid('oak_log', [x, 0.1, 13], [9, 1, 7], 'garden');
      s.grid('farmland', [x, 0.3, 13], [7, 1, 5], 'garden');
      s.grid('wheat', [x, 1.25, 13], [7, 1, 5], 'garden', {}, 1, { age: '7' });
      s.grid('water', [x, 1.32, 13], [1, 1, 5], 'water');
    }
    s.grid('water', [24, 0.12, -14], [9, 1, 37], 'water');
    s.grid('water', [2, 0.09, -24], [61, 1, 8], 'water');
    for (let i = 0; i < 20; i++) pines(s, -40 + i * 4, 0, -24 - Math.cos(i * 18) * 4, 8 + i % 6);
    for (let i = 0; i < 12; i++) pines(s, -34 - i % 4 * 2, 0, -29 + i * 4, 8 + i % 4);
    for (let i = 0; i < 7; i++) {
      const h = 4 + i % 3 * 2;
      const x = -33 + i * 10;
      const z = -37 - (i % 3) * 4;
      s.grid('stone', [x, h / 2 - 0.5, z], [12, h, 14], 'rocks');
      s.grid('grass_block', [x, h, z], [12, 1, 14], 'floor');
      pines(s, x + 2, h, z, 9);
    }
    s.grid('cobblestone', [-6, 0, -10], [4, 1, 40], 'floor');
    s.grid('cobblestone', [18, 0.4, 6], [19, 1, 4], 'bridge');
    s.grid('oak_fence', [18, 1.4, 4], [19, 1, 1], 'bridge', {}, 1, { east: 'true', west: 'true' });
    s.grid('stone_bricks', [-27, 0, -1], [11, 2, 7], 'floor');
    tower(s, -27, 0, -1, 9, 'spruce_planks', false);
  } else {
    cottage(s, 3, 0, -3, 'spruce_planks', true);
    s.grid('poppy', [2, 0.5, 3.7], [9, 1, 1], 'garden');
    s.grid('oak_leaves', [9, 1, 1], [6, 2, 2], 'tree');
    s.grid('oak_leaves', [-3, 0, 0], [4, 2, 4], 'tree');
  }
  for (const [x, z] of [[-12, -5], [-5, -12], [12, -1], [9, -13], [-21, -4], [18, -16], [-12, 13], [-30, 1], [27, -7]] as const) pines(s, x, 0, z, 7 + Math.abs(x) % 5);
  return s;
};

function tower(s: SetBuilder, x: number, y: number, z: number, h: number, roof: string, ice: boolean) {
  const stone = ice ? 'quartz_bricks' : 'stone_bricks';
  s.grid(stone, [x, y + h / 2, z], [5, h, 5], 'tower');
  for (const side of [-1, 1]) {
    s.grid(ice ? 'calcite' : 'andesite', [x + side * 2, y + h / 2, z + 2.5], [1, h, 1], 'tower');
    s.grid('blackstone', [x + side * 2.5, y + h - 3.64, z], [1, 3, 1], 'window', { scaleX: 0.23 });
  }
  s.grid('polished_deepslate', [x, y + h - 3, z + 2.5], [1, 3, 1], 'window', { scaleZ: 0.3 });
  s.grid('shroomlight', [x, y + h - 3.5, z + 2.69], [1, 2, 1], 'window', { scaleZ: 0.11, emission: 1.65 }, 0.64);
  s.grid('polished_andesite', [x, y + 1, z], [6, 2, 6], 'tower');
  s.grid('stone_bricks', [x, y + h - 0.5, z], [7, 1, 7], 'tower');
  for (let level = 0; level < 4; level++) {
    const span = 7 - level * 2;
    s.grid(roof, [x, y + h + 1 + level * 2, z], [span, 2, span], 'roof');
  }
  s.grid('gold_block', [x, y + h + 8.5, z], [1, 1, 1], 'roof');
  s.grid('dark_oak_fence', [x, y + h + 10, z], [1, 2, 1], 'roof');
  s.grid(ice ? 'red_wool' : 'orange_wool', [x + 1.55, y + h + 10, z], [3, 2, 1], 'roof', { scaleZ: 0.22 });
}

const fortress = (wide: boolean): MakeSet => (frame, label) => {
  const s = new SetBuilder(frame, label, {
    unit: wide ? 23 : 24, fov: wide ? 27 : 34, aim: { rotX: wide ? 10 : -5, rotY: wide ? -13 : 24, x: wide ? 0 : -frame.width * 0.08, y: -235 },
    look: { fog: { color: wide ? '#BED3EA' : '#FFE0CA', near: 1550, far: 4200 }, edge: { width: 1.9 } },
    props: { fog: 0.52, bloom: 0.46, edge: 0.76, vignette: 0.23 },
  });
  outdoors(s, !wide);
  const roof = wide ? 'dark_prismarine' : 'warped_planks';
  s.grid('stone_bricks', [0, 6.5, -6], [23, 13, 11], 'brick');
  s.grid('polished_andesite', [0, 7, -5], [23, 1, 13], 'brick');
  s.grid(roof, [0, 13, -6], [23, 1, 12], 'roof');
  s.grid('stone_bricks', [0, 4, 4], [26, 8, 3], 'brick');
  s.grid('dark_oak_planks', [0, 2, 5.6], [5, 6, 1], 'gate');
  s.grid('blackstone', [0, 5, 5.6], [3, 2, 1], 'gate');
  for (const x of [-8, -4, 0, 4, 8]) {
    s.grid('shroomlight', [x, 10.3, -0.35], [1, 3, 1], 'window', { emission: 1.4 });
    s.grid('polished_deepslate', [x, 8.45, 0], [2, 1, 1], 'window', { scaleY: 0.42 });
  }
  for (let x = -12; x <= 12; x += 2) s.grid('stone_bricks', [x, 8.5, 5], [1, 1, 1], 'brick');
  for (const side of [-1, 1]) {
    tower(s, 11 * side, 0, 5, wide ? 14 : 12, roof, !wide);
    tower(s, 8 * side, 0, -9, 17, roof, !wide);
    if (wide) tower(s, 18 * side, 0, 3, 11, roof, false);
    s.grid('shroomlight', [side * 3.5, 4.5, 6], [1, 1, 1], 'window', { emission: 2 });
    s.lamp('#FF7E18', 5, [side * 3.5, 5, 7], 5);
  }
  tower(s, 0, 10, -5, 10, wide ? 'oxidized_copper' : 'blue_terracotta', true);
  s.grid('grass_block', [0, -0.5, -2], [wide ? 54 : 34, 1, 24], 'floor');
  if (wide) {
    s.grid('grass_block', [0, -0.5, -24], [120, 1, 20], 'floor');
    for (const sign of [-1, 1]) {
      s.grid('grass_block', [sign * 43.5, -0.5, -2], [33, 1, 24], 'floor');
      for (let i = 0; i < 4; i++) pines(s, sign * (33 + i * 4), 0, 2 - 3 * (i % 2), 9 + i % 3);
    }
    s.grid('grass_block', [0, -0.5, 24], [104, 1, 28], 'floor');
    if (frame.height > 1080) s.grid('grass_block', [0, -0.5, 60], [76, 1, 44], 'floor');
    s.grid('stone_bricks', [0, 0.1, 24], [6, 1, 36], 'bridge');
    for (const side of [-1, 1]) {
      s.grid('stone_bricks', [side * 24, 2, 5], [10, 4, 6], 'brick');
      tower(s, side * 29, 0, 5, 8, roof, false);
      for (const z of [13, 22, 31]) pines(s, side * 11, 0, z, 8);
    }
  } else {
    for (let i = 0; i < 6; i++) s.grid(i < 1 ? 'dirt' : 'stone', [0, -i * 2 - 2, -2], [33 - i * 4, 2, 21 - i * 2], 'floor');
    for (let i = 0; i < 31; i++) {
      const n = Math.round(1 + (0.5 + 0.5 * Math.sin(i * 6.71 + 3)) * 6 + i % 4);
      s.grid(i % 4 === 0 ? 'tuff' : 'andesite', [i - 15, -1 - n / 2, 8 - Math.abs(i - 15) * 0.05], [1, n, 2], 'rocks');
    }
    for (const x of [-4, 7]) s.grid('water', [x, -10, 10], [1, 20, 1], 'water');
    for (const x of [-11, -7, 8, 13]) pines(s, x, 0, 8.25, 4);
  }
  for (const side of [-1, 1]) pines(s, 15 * side, 0, 4, 7);
  return s;
};

// 正面机构：每排活塞、导线、面板可以换方块或整排移动。
const pistonDoor: MakeSet = (frame, label) => {
  const narrow = frame.width < 1500;
  const s = new SetBuilder(frame, label, { unit: narrow ? 86 : 108, fov: 18, aim: { x: frame.width * (narrow ? 0.04 : 0.127), y: narrow ? -154 : 0, rotY: -14, rotX: 9 }, props: { bloom: 0.2 } });
  outdoors(s);
  s.grid('iron_block', [0, 0, 0], [3, 3, 1], 'gate');
  for (const side of [-1, 1]) {
    s.grid('smooth_quartz', [side * 2, 0, 0.35], [1, 5, 1], 'gate');
    s.grid('sticky_piston', [side * 3, 0, -0.2], [1, 3, 1], 'machine', {}, 1, { facing: side < 0 ? 'east' : 'west' });
    s.grid('observer', [side * 3, side * 2, -0.2], [1, 1, 1], 'machine', {}, 1, { facing: 'north' });
    s.grid('redstone_block', [side * 2, side * 3, -0.2], [1, 1, 1], 'machine', { emission: 0.28 });
    s.grid('smooth_quartz', [0, 2 * side, 0.35], [3, 1, 1], 'gate');
    s.grid('piston', [0, 3 * side, -0.23], [3, 1, 1], 'machine', {}, 1, { facing: side > 0 ? 'down' : 'up' });
    s.grid('deepslate_tiles', [0, 3.76 * side, -0.25], [5, 1, 1], 'machine', { scaleY: 0.54 });
    s.grid('redstone_torch', [side * 2, 4.53, -0.25], [1, 1, 1], 'machine', { emission: 1.3 });
    s.lamp('#FF4731', 2.8, [side * 2.4, side * 2.4, 1], 2.3);
  }
  return s;
};

const island: MakeSet = (frame, label) => {
  const s = new SetBuilder(frame, label, { fov: 25, unit: frame.width > 1300 ? 215 : 172, aim: { rotY: -41, rotX: 26, y: -170 } });
  outdoors(s);
  s.grid('grass_block', [0, 0, 0], [1, 1, 1], 'platform');
  s.grid('sand', [-1, 0, 0], [1, 1, 1], 'platform');
  s.grid('ice', [0, 0, -1], [1, 1, 1], 'platform');
  s.grid('mycelium', [1, 0, 0], [1, 1, 1], 'platform');
  s.grid('red_mushroom', [1, 1, 0], [1, 1, 1], 'garden');
  s.grid('lava', [0, 0, 1], [1, 1, 1], 'lava', { emission: 0.88 });
  s.layers.push({ id: 'chicken', name: label('anim.layerTypes.entity'), parent: s.root, type: 'entity',
    entity: 'minecraft:chicken', action: 'still', size: 211, props: { ...s.pos([-1, 0.9, 0]), rotY: 71 } });
  return s;
};

const autoFarm: MakeSet = (frame, label) => {
  const s = new SetBuilder(frame, label, { fov: 27, unit: 46, aim: { rotY: -29, rotX: 8 }, look: { fog: { near: 2400, far: 5400, color: '#8772A5' } } });
  outdoors(s, true);
  for (let l = 0; l < 3; l++) {
    const y = 4.9 - l * 5;
    s.grid('stone_bricks', [0, y - 1.7, 0], [13, 1, 6], 'floor');
    s.grid('grass_block', [0, y - 1.1, 1.5], [11, 1, 2], 'garden');
    for (const x of [-4, -1, 2, 4]) s.grid('water', [x, y - 1.07, 1], [1, 1, 1], 'water');
    s.grid('sugar_cane', [0, y + 0.84, 2], [11, 3, 1], 'garden');
    s.grid('piston', [0, y + 0.35, 0], [11, 1, 1], 'machine', {}, 1, { facing: 'south' });
    s.grid('observer', [0, y + 1.35, 0], [11, 1, 1], 'machine', {}, 1, { facing: 'south' });
    s.grid('shroomlight', [0, y + 2.46, 0], [11, 1, 1], 'shine', { emission: 0.95 });
    s.grid('glass', [0, y + 0.93, 3], [11, 3, 1], 'window');
    s.lamp('#FFCB44', 1.72, [2, y + 1.95, 5], 8);
    s.grid('redstone_block', [0, y + 0.35, -1.1], [11, 1, 1], 'machine');
  }
  for (const x of [-6, 6]) for (const z of [-2, 3]) s.grid('gold_block', [x, 0.2, z], [1, 17, 1], 'machine');
  s.grid('slime_block', [7, -0.2, 3], [1, 15, 1], 'machine');
  s.grid('grass_block', [0, -9.4, 0], [50, 1, 40], 'floor');
  if (frame.height > 1080) s.grid('grass_block', [0, -9.4, 40], [64, 1, 40], 'floor');
  return s;
};

const cannon: MakeSet = (frame, label) => {
  const s = new SetBuilder(frame, label, { fov: 40, unit: 114, aim: { x: -frame.width * 0.15, y: -153, rotY: 31, rotX: 12 } });
  outdoors(s);
  s.grid('grass_block', [0, -2, 2], [34, 1, 20], 'floor');
  s.grid('cobblestone', [0, -1, -1], [5, 1, 10], 'floor');
  s.grid('water', [0, 0, -1.5], [1, 1, 9], 'water');
  for (const x of [-1, 1]) {
    s.grid('dispenser', [x, 0, -1], [1, 1, 8], 'machine', {}, 1, { facing: x > 0 ? 'west' : 'east' });
    s.grid('redstone_wire', [x, 1, -1], [1, 1, 8], 'machine', {}, 1, { north: 'side', south: 'side', power: '15' });
    s.grid('redstone_block', [x, 0, 3.5], [1, 1, 1], 'machine');
    s.grid('tnt', [x * 2, 0, -3.5], [1, 2, 2], 'machine');
  }
  s.grid('tnt', [0, 1.7, 3.7], [1, 1, 1], 'machine', { rotZ: 23, emission: 0.33 }, 1.6);
  s.grid('tnt', [0, 2.9, 1.4], [1, 1, 1], 'machine', { rotX: 18, rotY: 38 });
  s.lamp('#FF4711', 4, [0, 1.4, 3], 4);
  return s;
};

// 侧视剖面：地上追兵和地下密室同时露在镜头里。坑口不是一张贴图，墙和地面都能移动。
const cutaway = (trap: boolean): MakeSet => (frame, label) => {
  const s = new SetBuilder(frame, label, {
    unit: frame.height / 7.5, fov: 20, aim: { y: frame.height * (trap ? -0.16 : -0.27) },
    props: { bloom: trap ? 0.46 : 0.2 },
  });
  s.ambient('#C4C9ED', 0.56);
  s.sun('#FFEBCE', 0.7, 48, 24);
  const m = Math.max(1, Math.min(3, Math.floor(s.span * 0.2)));
  for (const side of [-1, 1]) {
    s.grid('dirt', [side * (m + 5), -0.5, -1], [10, 4, 3], 'rocks');
    s.grid('grass_block', [side * (m + 5), 2, -1], [10, 1, 3], 'floor');
  }
  s.grid('stone', [0, -2, -1], [22, 1, 3], 'floor');
  s.grid('dirt', [0, 0, -3], [2 * m, 5, 1], 'rocks');
  if (trap) {
    s.grid('tnt', [0, -0.51, -1], [m * 2, 2, 3], 'machine');
    s.grid('sand', [0, 1.76, -1], [m * 2, 1, 3], 'floor');
    s.grid('stone_pressure_plate', [0, 2.71, -0.25], [2, 1, 1], 'machine');
    s.grid('redstone_torch', [0, 0.96, -1], [m * 2, 1, 1], 'machine', { emission: 2 });
    s.lamp('#FF2A0A', 6, [0, 0.29, 0.7], 5);
  } else {
    s.grid('grass_block', [0, 2, -1], [m * 2, 1, 3], 'floor');
    s.grid('crafting_table', [-1, -1, 0], [1, 1, 1], 'rack');
    s.grid('furnace', [-1, 0, 0], [1, 1, 1], 'rack', {}, 1, { lit: 'true', facing: 'south' });
    s.lamp('#FFC04D', 2.7, [-1, -0.3, 0.64], 3.7);
  }
  for (const x of [-7, 5]) pines(s, x, 2, -6, 7);
  return s;
};

// 山谷、悬桥和雪山：近处的脚下平台、中景与远山有不同的 Z，切换机位能看到纵深。
function valley(s: SetBuilder, cold = false) {
  const grass = cold ? 'snow_block' : 'grass_block';
  for (const side of [-1, 1]) {
    for (let i = 0; i < 6; i++) {
      const u = (5 + i * 1.7) * side;
      const y = -3.5 + i * 0.83;
      s.grid('stone', [u, y - 4, -6 - i * 1.5], [4, 7, 8], 'rocks');
      s.grid(grass, [u, y, -6 - i * 1.5], [4, 1, 8], 'floor');
      if (i % 2) pines(s, u, y + 0.5, -5 - i * 1.6, 5 + i % 3, cold);
    }
  }
  s.grid(cold ? 'ice' : 'water', [0, -5, 2], [28, 1, 44], 'water');
}

const ravine: MakeSet = (frame, label) => {
  const s = new SetBuilder(frame, label, { unit: 110, fov: 44, aim: { rotX: 4, rotY: -5, y: 107 },
    look: { fog: { near: 1370, far: 3750, color: '#B3E5F8' }, focus: {}, motes: { count: 230, size: 2.7, color: '#D1FAFF', seed: 105 } },
    props: { aperture: 4, motes: 1.25, fog: 0.93, vignette: 0.15 } });
  outdoors(s);
  valley(s);
  for (const side of [-1, 1]) {
    s.grid('spruce_planks', [side * 6.4, -5.7, 1], [7, 1, 3], 'bridge');
    s.grid('stripped_spruce_log', [side * 6.4, -6.54, 2], [7, 1, 1], 'bridge');
    s.grid('dark_oak_fence', [side * 6.6, -4.6, -0.1], [7, 1, 1], 'bridge', {}, 1, { east: 'true', west: 'true' });
    s.grid('oak_planks', [side * 2.1, -6.3, 0.8], [1, 1, 3], 'bridge', { rotZ: side * 29, rotX: side * 12 });
  }
  return s;
};

const blizzard: MakeSet = (frame, label) => {
  const s = new SetBuilder(frame, label, {
    unit: 86, fov: 43, aim: { rotX: 3, y: 90, rotY: -11 },
    look: { fog: { near: 1570, far: 4170, color: '#678FED' }, motes: { count: 1100, color: '#DBF4FF', spread: 2350, shape: 'square', size: 6, seed: 129, stretch: 0.01, drift: { x: -222, y: -890, z: -51 } } },
    props: { motes: 2.1, fog: 0.78, warmth: -0.19, bloom: 0.45 },
  });
  s.ambient('#A9EEFF', 0.7);
  s.sun('#68DEFF', 1.56, -27, 41, true);
  s.sun('#5E94FF', 0.8, 39, -30);
  valley(s, true);
  for (let i = 0; i < 13; i++) {
    const h = 1.5 + i * 1.61;
    const n = 13 - i;
    s.grid(i > 8 ? 'snow_block' : 'blue_ice', [0.6, h - 8, -16], [n, 2, n], 'rocks');
    s.grid('packed_ice', [0.6 + n / 2, h - 7.75, -13], [1, 2, 2], 'rocks');
  }
  s.grid('snow_block', [-6, -6, 8], [12, 1, 20], 'platform');
  s.grid('campfire', [-1.5, -5, 1], [1, 1, 1], 'shine', { emission: 2.7 });
  s.lamp('#FF7D14', 4, [-1.5, -4.6, 0.75], 6);
  return s;
};

const forest: MakeSet = (frame, label) => {
  const s = new SetBuilder(frame, label, { unit: 108, fov: 50, aim: { rotY: 12, rotX: 4 },
    look: { fog: { near: 1320, far: 3100, color: '#B5E6AC', scatter: 0.66 }, motes: { seed: 62, count: 155, size: 2.8, color: '#FFFBD0' } },
    props: { bloom: 0.43, fog: 0.83, motes: 2, vignette: 0.41 } });
  outdoors(s);
  s.grid('grass_block', [0, -4.3, 0], [35, 1, 29], 'floor');
  s.grid('grass_block', [0, -3.3, -6], [35, 1, 9], 'floor');
  for (let i = 0; i < 14; i++) {
    const x = (i % 2 ? 1 : -1) * (4 + i * 0.9);
    const z = -7 - 5 * Math.cos(i * 5.42);
    s.grid(i % 3 ? 'oak_log' : 'birch_log', [x, 1.2, z], [1, 8, 1], 'tree');
    s.grid('oak_leaves', [x, 4.2, z], [6, 2, 6], 'tree');
    s.grid('oak_leaves', [x, 6.17, z], [4, 2, 4], 'tree');
    s.grid('short_grass', [x, -2.3, z + 1], [3, 1, 2], 'garden');
  }
  s.grid('poppy', [5, -2.32, -2], [4, 1, 1], 'garden');
  s.lamp('#F4FF7C', 4.6, [1, 1, -5], 7);
  return s;
};

const siege: MakeSet = (frame, label) => {
  const s = new SetBuilder(frame, label, { unit: 172, fov: 42, aim: { y: 22, rotX: -8 } });
  outdoors(s);
  s.grid('dirt', [0, -0.86, -3], [28, 4, 1], 'rocks');
  s.grid('grass_block', [0, 1.64, -3.4], [28, 1, 3], 'floor');
  for (const x of [-5, 5]) {
    s.grid('dirt', [x, -0.86, 0], [4, 4, 6], 'rocks');
    s.grid('grass_block', [x, 1.64, -0.67], [4, 1, 5], 'floor');
    pines(s, x * 1.55, 2.14, -6, 6);
  }
  s.grid('lava', [0, -3.4, 4], [7, 1, 17], 'lava', { emission: 1.6 });
  s.grid('furnace', [-1.6, 0, -1], [1, 2, 1], 'rack', {}, 1, { lit: 'true', facing: 'south' });
  s.grid('crafting_table', [-1.6, -1.5, -1], [1, 1, 1], 'rack');
  s.lamp('#FF7019', 3, [-1.2, -1.7, 0.3], 4.7);
  return s;
};

const pyre: MakeSet = (frame, label) => {
  const s = new SetBuilder(frame, label, { unit: 122, fov: 37, aim: { rotY: 13, rotX: 9, rotZ: 3 },
    look: { fog: { color: '#FC4015', near: 1800, far: 3980 }, motes: { count: 870, size: 3.6, spread: 2800, color: '#FF761E', seed: 70, shape: 'square' } },
    props: { fog: 0.7, bloom: 0.58, motes: 3, vignette: 0.36 } });
  s.ambient('#AF9AD5', 0.49);
  s.sun('#FF702A', 1.5, 42, -51);
  s.grid('lava', [0, -4.6, -3], [32, 1, 26], 'lava', { emission: 1.54 });
  s.grid('polished_blackstone_bricks', [0, -3.1, 0], [4, 1, 19], 'bridge');
  for (let i = 0; i < 9; i++) {
    const sign = i % 2 ? 1 : -1, x = sign * (4.2 + (i % 4) * 2.8), z = 1.1 - 2.35 * i;
    s.grid('basalt', [x, -0.25, z], [2, 10, 2], 'rocks');
    s.grid('magma_block', [x, 0.38, z], [2, 1, 2], 'lava', { emission: 0.76, scaleX: 1.04, scaleZ: 1.04 });
    if (i > 2) s.grid('lava', [x - sign * 2, 2, z], [1, 14, 1], 'lava', { emission: 2.1 });
  }
  s.lamp('#FF5B0F', 4.5, [-2.7, -1.5, 0], 7.7);
  return s;
};

// 信标单独成景，背景保持在另一层，方便换成用户自己的存档截图。
const beacon: MakeSet = (frame, label) => {
  const s = new SetBuilder(frame, label, { fov: 21, unit: Math.min(frame.width / 13, 110), aim: { rotX: 22, rotY: -33, y: -97 },
    props: { bloom: 0.37, ao: 1.15, vignette: 0.21 } });
  outdoors(s);
  s.grid('grass_block', [0, -2.63, 0], [32, 1, 29], 'floor');
  for (let i = 0; i < 4; i++) s.grid('netherite_block', [0, -1.63 + i, 0], [9 - 2 * i, 1, 9 - 2 * i], 'platform');
  s.grid('beacon', [0, 2.37, 0], [1, 1, 1], 'shine', { emission: 0.8 });
  s.grid('sea_lantern', [0, 6.9, 0], [1, 9, 1], 'beam', { scaleX: 0.42, scaleZ: 0.42, emission: 16 });
  s.lamp('#54EFF8', 4.75, [0, 2.95, 0], 4);
  for (const x of [-11, -6, 5, 10]) pines(s, x, -2.1, -9, 5 + Math.abs(x) % 3);
  return s;
};

// 工地与晶体、改造前后、贫富两极都按左右半幅搭建。每边各有三维组和图片，换图能独立隐去那边的布景。
const halfScene = (theme: 'dig' | 'raw' | 'rebuilt' | 'slum' | 'town' | 'peace' | 'war'): MakeSet => (frame, label) => {
  const right = ['rebuilt', 'town', 'war'].includes(theme);
  const close = theme === 'peace' || theme === 'war';
  const unit = Math.min(frame.width / (close ? 16 : 38), 1024);
  const s = new SetBuilder(frame, label, { fov: 26, unit, right, aim: { rotX: theme === 'dig' ? 39 : close ? 9 : 14, y: -frame.height * (theme === 'dig' ? 0 : 0.24) },
    props: { vignette: 0.2, bloom: theme === 'war' ? 0.5 : 0.25 } });
  outdoors(s, theme === 'war' || theme === 'town');
  const x = s.span / (right ? 4 : -4);
  const t = right ? 1 : -1;
  const length = close ? 18 : 44;
  const ground = theme === 'war' ? 'blackstone' : theme === 'slum' ? 'sand' : theme === 'raw' ? 'end_stone' : 'grass_block';
  s.grid(ground, [length / 2 * t, -0.5, -4], [length, 1, length], 'floor');
  if (frame.height > 1080) s.grid(ground, [length / 2 * t, -0.5, length - 4], [length, 1, length], 'floor');
  if (theme === 'dig') {
    for (const dir of [-1, 1]) {
      s.grid('white_concrete', [x, 0.12, dir * 7], [11, 1, 1], 'frame', { scaleY: 0.24, scaleZ: 0.4 });
      s.grid('white_concrete', [x + dir * 5.5, 0.12, 0], [1, 1, 14], 'frame', { scaleY: 0.24, scaleX: 0.4 });
    }
    for (let i = 0; i < 7; i++) pines(s, -4 - i * 3, 0, -10 - i % 3, 3 + i % 2);
  } else if (theme === 'raw') {
    for (let i = 0; i < 6; i++) {
      const h = 6 + i % 3 * 2;
      s.grid('obsidian', [-3 - i * 3, h / 2, -7 + i % 3], [2, h, 2], 'tower');
      s.grid('amethyst_block', [-3 - i * 3, h + 0.66, -7 + i % 3], [1, 1, 1], 'crystal', { emission: 1.45, rotY: 40, rotZ: 42 });
    }
  } else if (theme === 'rebuilt' || theme === 'town') {
    const gold = theme === 'town';
    const roof = gold ? 'gold_block' : 'purpur_block';
    tower(s, 11, 0, -6, 7, roof, true);
    for (const u of [5, 17]) {
      tower(s, u, 0, -2, 4, roof, true);
      s.grid('chiseled_quartz_block', [u, 1, 3], [4, 2, 5], 'steps');
    }
    s.grid('quartz_bricks', [11, 2.5, 0], [9, 5, 3], 'brick');
    s.grid('dark_oak_planks', [11, 1.5, 1.6], [3, 3, 1], 'gate');
    s.grid(roof, [11, 5.5, 0], [9, 1, 4], 'roof');
    s.lamp(gold ? '#FFD625' : '#D04CFF', 4, [10, 3, 4], 8);
  } else if (theme === 'slum') {
    cottage(s, -12, 0, -6, 'oak_planks');
    s.grid('dead_bush', [-2, 0.5, 5], [1, 1, 1], 'garden');
    s.grid('barrel', [-5, 0.5, 0], [2, 1, 1], 'rack');
  } else if (theme === 'peace') {
    pines(s, -7, 0, -6, 5);
    s.grid('dandelion', [-4, 0.5, 0], [6, 1, 1], 'garden');
    s.layers.push({ id: 'sheep', type: 'entity', entity: 'minecraft:sheep', parent: s.root, name: label('anim.layerTypes.entity'), size: 146, action: 'still', props: { ...s.pos([-1.5, 0.8, 1]), rotY: -46 } });
  } else {
    for (let i = 0; i < 4; i++) {
      s.grid('polished_blackstone_bricks', [2 + i * 2, 2.3, -5], [1, 5, 1], 'tower');
      s.grid('lava', [2.96 + i * 2, 1.67, -5], [1, 4, 1], 'lava', { emission: 2.2 });
      s.grid('soul_fire', [2 + i * 2, 5.25, -5], [1, 1, 1], 'shine', { emission: 1.74 });
    }
    s.lamp('#FF4B13', 2.8, [3, 2.8, -3], 7);
  }
  return s;
};

const buried: MakeSet = (frame, label) => {
  const s = new SetBuilder(frame, label, { fov: 47, unit: 174, aim: { rotY: -16, rotX: 10 },
    look: { fog: { near: 1750, far: 4000, color: '#3F1357' }, motes: { seed: 504, color: '#FFA227', spread: 1830, size: 3, count: 266 } },
    props: { bloom: 0.62, vignette: 0.38, motes: 4 } });
  s.ambient('#7995E5', 0.36);
  s.sun('#846BEF', 0.54, 45, -31);
  s.grid('deepslate_tiles', [0, -2.8, 1], [18, 1, 24], 'floor');
  s.grid('chiseled_deepslate', [0, 3.37, -7], [23, 19, 1]);
  for (let i = 0; i < 5; i++) {
    s.grid('deepslate_bricks', [-8 + 4 * i, 0.5, -5], [2, 10, 2], 'tower');
    s.grid('amethyst_block', [-8 + 4 * i, 2, -5], [2, 1, 2], 'crystal', { scaleX: 1.06, scaleZ: 1.06, emission: 0.5 });
  }
  s.grid('gold_block', [2, -2, -1.3], [5, 1, 3], 'platform');
  s.grid('polished_blackstone_bricks', [2, -1.6, -1.3], [4, 1, 3], 'platform');
  s.lamp('#FFA613', 5, [1, -0.5, 0], 6);
  s.lamp('#C563FF', 3, [-2, 1.5, -2], 6);
  return s;
};

const SETS: Partial<Record<CoverLayoutId, MakeSet>> = { 'one-block': storeroom, 'hundred-days': mine, 'sky-castle': fortress(false), mansion: fortress(true), village: villageScene(true), starter: villageScene(false), vault: pistonDoor, 'first-day': island, farm: autoFarm, cannon, trap: cutaway(true), chase: cutaway(false), bridge: ravine, whiteout: blizzard, archer: forest, team: siege, 'last-heart': pyre, beacon, chest: buried, crystal: halfScene('dig') };

export function setFor(id: CoverLayoutId, frame: FrameSize, label: (key: string) => string): Part[] {
  const pair = id === 'makeover' ? ['raw', 'rebuilt'] as const : id === 'rich-poor' ? ['slum', 'town'] as const : id === 'build-off' ? ['peace', 'war'] as const : null;
  if (pair) return pair.flatMap((theme) => halfScene(theme)(frame, label).layers);
  return SETS[id]?.(frame, label).layers ?? [];
}
