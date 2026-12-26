// 面向镜头的立体环廊和成片的队列使用复制器。靠近镜头的玩家保留独立的骨骼和装备。
import { SetBuilder, outdoors, type MakeSet, type Point } from './cover-set';

export const endPrison: MakeSet = (frame, label) => {
  const unit = Math.min(frame.width / 17, 86);
  const s = new SetBuilder(frame, label, {
    fov: 52, unit, aim: { rotX: -13, rotY: -6, x: frame.width * 0.085, y: -86 },
    look: { fog: { color: '#CB26FE', near: 1670, far: 4860 }, bloom: { threshold: 0.87, radius: 0.86 },
      motes: { shape: 'square', spread: 2440, count: 481, seed: 880, size: 3.5, color: '#F296FF' } },
    props: { ao: 1.4, bloom: 0.69, motes: 2.8, vignette: 0.43, fog: 0.77 },
  });
  s.ambient('#B797F8', 0.37);
  s.sun('#AF73FF', 1.18, 48, 28);
  const ring = (material: string, z: number, radius: number, count: number, w: number, h: number, d: number, emission = 0) => {
    const block = s.grid(material, [0, 0, z], [1, 1, 1], 'portal', { scaleX: w, scaleY: h, scaleZ: d, emission });
    block.repeat = { mode: 'radial', radius: radius * unit, count, orient: true };
  };
  for (let i = 0; i < 7; i++) {
    const z = 2 - i * 5.5;
    ring('obsidian', z - 2.4, 11.1, 80, 0.93, 5.7, 5.6);
    ring('deepslate_tiles', z, 8.4, 72, 0.79, 1.95, 0.96);
    ring('purpur_block', z - 0.12, 7.47, 72, 0.68, 0.15, 0.32, 0.41);
    ring('blackstone', z - 2.5, 8.2, 48, 0.58, 0.9, 5.2);
    ring('amethyst_block', z - 2.82, 7.86, 48, 0.34, 0.48, 2.87, 1.46 + i * 0.15);
    ring('magenta_concrete', z, 7.36, 24, 0.2, 0.22, 0.21, 5.8);
    s.lamp('#AF1DFF', 10, [0, 0, z - 4.8], 13);
  }
  s.grid('magenta_concrete', [0, 0, -37], [16, 16, 1], 'portal', { emission: 5.3 });
  for (let i = 1; i <= 7; i++) {
    ring(i < 4 ? 'white_concrete' : 'pink_concrete', -35 - i * 0.12, i - 0.5, 40, 1.15, 1.25, 0.5, 14 - i);
  }
  s.grid('deepslate_tiles', [-9, -6.4, 2.9], [10, 4, 3], 'platform', { rotX: 9 });
  s.grid('polished_deepslate', [-9, -4.4, 2.9], [10, 1, 3], 'platform', { scaleY: 0.44 });
  return s;
};

export const lastStand: MakeSet = (frame, label) => {
  const s = new SetBuilder(frame, label, {
    unit: 43, fov: 47, aim: { rotX: 16, y: -345 },
    look: { fog: { color: '#FFD0CF', near: 1470, far: 4200, scatter: 0.38 }, edge: { width: 1.4 } },
    props: { fog: 0.94, edge: 0.77, bloom: 0.38, vignette: 0.19 },
  });
  s.ambient('#C7E2FF', 0.48);
  s.sun('#FFE2B9', 1.27, 43, -28, true);
  s.sun('#A2E7FF', 1, -58, 45);
  s.grid('dark_prismarine', [0, -1.43, -27], [74, 1, 53], 'floor');
  // 25 × 20 的两翼共用同一格距。头、面罩、胸甲、双臂和靴子各是一个网格图层。
  for (const side of [-1, 1]) {
    const soldier = (material: string, at: Point, [w, h, d]: Point, emission = 0) => {
      const line = s.grid(material, [side * 18 + at[0], at[1], -24 + at[2]], [1, 1, 1], 'formation',
        { scaleX: w, scaleY: h, scaleZ: d, emission });
      line.repeat = { mode: 'grid', cols: 25, rows: 1, layers: 20, spacing: { x: 1.39 * s.scale, y: 0, z: 2.36 * s.scale } };
    };
    soldier('diamond_block', [0, 1.14, 0], [0.81, 0.7, 0.81], 0.11);
    soldier('black_concrete', [0, 1.06, 0.42], [0.69, 0.23, 0.12]);
    soldier('iron_block', [0, 1.09, 0.5], [0.26, 0.07, 0.05], 1.1);
    soldier('diamond_block', [0, 0.31, 0], [0.74, 0.92, 0.54]);
    for (const dx of [-1, 1]) {
      soldier('light_blue_concrete', [dx * 0.51, 0.31, 0], [0.27, 0.79, 0.48]);
      soldier('dark_prismarine', [dx * 0.2, -0.57, 0], [0.34, 0.88, 0.52]);
    }
  }
  for (const z of [0, -48]) {
    s.grid('stone_bricks', [0, -0.86, z], [68, 1, 2], 'bridge');
    s.grid('polished_andesite', [0, -0.19, z], [68, 1, 2], 'steps', { scaleY: 0.35 });
  }
  s.grid('deepslate_bricks', [0, 0.82, 12.2], [46, 2, 18], 'platform');
  s.grid('stone_bricks', [0, 2.18, 12.2], [46, 1, 18], 'platform');
  s.grid('gold_block', [0, 2.71, 4.1], [46, 1, 1], 'rail', { scaleY: 0.16, emission: 0.48 });
  return s;
};

export const jailbreak: MakeSet = (frame, label) => {
  const s = new SetBuilder(frame, label, {
    unit: Math.min(frame.width / 10, 178), fov: 39, aim: { rotX: -5, rotY: -17, y: -82, x: Math.min(0, (frame.width - 1480) * 0.24) },
    look: { bloom: { threshold: 0.71, radius: 0.8 }, fog: { color: '#A489AA', near: 1500, far: 4350 },
      motes: { count: 235, size: 2.4, spread: 2400, color: '#FFE4B9', seed: 75 } },
    props: { ao: 1.65, bloom: 0.71, fog: 0.14, motes: 1.4, vignette: 0.55 },
  });
  s.ambient('#8F92CC', 0.29);
  s.sun('#9A88CD', 0.34, 51, -36);
  // 墙上留出洞口，亮面在窗外，横竖栏杆都可以独立改变间距。
  s.grid('deepslate_bricks', [-6.5, 0, -3], [14, 32, 1], 'brick');
  s.grid('deepslate_bricks', [9, 0, -3], [9, 32, 1], 'brick');
  s.grid('deepslate_bricks', [2.5, -2.5, -3], [4, 6, 1], 'brick');
  s.grid('deepslate_bricks', [2.5, 10.5, -3], [4, 14, 1], 'brick');
  s.grid('stone_bricks', [-5.5, 0, 0.5], [1, 32, 8], 'brick');
  s.grid('deepslate_tiles', [0, -2.77, 7.4], [22, 1, 25], 'floor');
  s.grid('polished_deepslate', [2.5, 0.29, -2.46], [5, 1, 1], 'window', { scaleY: 0.42, scaleZ: 0.7 });
  s.grid('white_concrete', [2.5, 2, -4.15], [6, 5, 1], 'lightRay', { emission: 2.5 });
  const bars = s.grid('black_concrete', [2.5, 2, -2.98], [1, 1, 1], 'window', { scaleX: 0.15, scaleY: 3.39, scaleZ: 0.15 });
  bars.repeat = { mode: 'grid', cols: 7, rows: 1, layers: 1, spacing: { x: s.scale * 0.52, y: 0 } };
  s.grid('black_concrete', [2.5, 1.98, -2.86], [4, 1, 1], 'window', { scaleY: 0.12, scaleZ: 0.12 });
  s.lamp('#FFE5B3', 7.72, [2.6, 1.5, -1.38], 7.1);
  s.lamp('#FF8F42', 2.35, [-0.27, -1.76, -1.66], 5.1);
  s.lamp('#74B9FF', 2.9, [2.5, 3.35, -2.1], 4.8);
  return s;
};

export const parkour: MakeSet = (frame, label) => {
  const unit = Math.min(201, frame.width / 7.2);
  const s = new SetBuilder(frame, label, {
    fov: 60, unit, aim: { rotX: 12, y: -frame.height * 0.49 + (frame.height - 1080) * 0.29, x: -frame.width * 0.02 },
    look: { fog: { near: 1580, far: 6350, color: '#B2E8FF' } }, props: { fog: 0.8, ao: 1.6, bloom: 0.15 },
  });
  outdoors(s);
  for (const [material, y] of [['grass_block', 0], ['dirt', -1]] as const) {
    const block = s.grid(material, [0, y, -18], [1, 1, 1], 'platform');
    block.repeat = { mode: 'grid', cols: 21, rows: 1, layers: 16, spacing: { x: 2.45 * unit, y: 0, z: 2.4 * unit } };
  }
  for (const x of [-2, 2, 4, -4]) {
    const tower = s.grid('oak_log', [x * 2.45, 2, -20.4], [1, 4, 1], 'tower');
    tower.repeat = { mode: 'grid', cols: 1, rows: 4, layers: 8, spacing: { x: 0, y: unit, z: 4.8 * unit } };
  }
  return s;
};

export const crystalArena: MakeSet = (frame, label) => {
  const s = new SetBuilder(frame, label, {
    unit: 111, fov: 39, aim: { rotX: 4, y: -frame.height * 0.425 + (frame.height - 1080) * 0.32 },
    look: { fog: { near: 2400, far: 4360, color: '#BCFFFD' } }, props: { fog: 0.97, ao: 1.3 },
  });
  outdoors(s);
  s.grid('grass_block', [0, -0.5, -5], [48, 1, 51], 'floor');
  for (const side of [-1, 1]) {
    s.grid('grass_block', [side * 14, 0.5, -6.5], [16, 1, 12], 'floor');
    s.grid('oak_log', [side * 8, 2.5, -5], [1, 6, 1], 'tree');
    s.grid('oak_leaves', [side * 8, 6, -5], [5, 4, 5], 'tree');
  }
  s.lamp('#E72DFF', 3.6, [0, 1.2, 1], 4);
  return s;
};
