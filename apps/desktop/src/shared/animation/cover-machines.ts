// 机关和挑战场景。按实际格距复制，不把机关或数字贴成背景图片。
import { SetBuilder, outdoors, type MakeSet } from './cover-set';

export const nestedVault: MakeSet = (frame, label) => {
  const unit = Math.min(frame.width / 16, 85);
  const s = new SetBuilder(frame, label, {
    unit, fov: 31, aim: { rotX: frame.height > frame.width ? 7 : -4, rotY: 12, rotZ: -3, x: -frame.width * 0.1, y: (frame.height - 1080) * 0.14 },
    props: { ao: 1.45, bloom: 0.38, vignette: 0.18 },
  });
  outdoors(s);
  s.grid('grass_block', [0, -5.4, 19], [52, 1, 67], 'floor');
  for (const sign of [-1, 1]) {
    s.grid('dirt', [sign * 12, 0, -2], [12, 11, 4], 'rocks');
    s.grid('grass_block', [sign * 12, 5.78, -2], [12, 1, 4], 'garden');
    s.grid('oak_leaves', [sign * 8.1, 6.68, -2], [4, 2, 5], 'tree');
    s.grid('stone_bricks', [sign * 5.5, 0, -1], [2, 11, 3], 'brick');
  }
  s.grid('stone_bricks', [0, 5, -1], [10, 1, 3], 'brick');
  // 四重门洞向后收。每边的警示灯是独立的复制器，避免一层门做几十个小图层。
  for (let i = 0; i < 4; i++) {
    const z = -i * 1.26, span = 9 - 2 * i;
    const half = (span - 1) / 2;
    // 上下和两边分开，留下贯通的内孔。
    for (const sign of [-1, 1]) {
      const material = i % 2 === 0 ? 'iron_block' : 'polished_andesite';
      s.grid(material, [0, sign * half, z], [span, 1, 1], 'gate');
      s.grid(material, [sign * half, 0, z], [1, span - 2, 1], 'gate');
      s.grid('yellow_concrete', [0, sign * half, z + 0.51], [span, 1, 1], 'shine', { scaleX: 0.73, scaleY: 0.16, scaleZ: 0.11, emission: 1.13 });
      s.grid('yellow_concrete', [sign * half, 0, z + 0.51], [1, span - 2, 1], 'shine', { scaleX: 0.16, scaleY: 0.73, scaleZ: 0.11, emission: 1.13 });
    }
  }
  s.grid('gold_block', [0, 0, -4.33], [1, 1, 1], 'machine', { emission: 0.6 });
  s.lamp('#FFF69A', 1.18, [0, 0, -1.3], 4.6);
  return s;
};

export const heartPress: MakeSet = (frame, label) => {
  const unit = Math.min(110, frame.width / 12.7);
  const s = new SetBuilder(frame, label, {
    unit, fov: 32, aim: { rotX: 9, rotY: -18, x: frame.width * 0.135, y: -unit * 0.79 },
    look: { fog: { near: 2120, far: 4950, color: '#FFE3BD' } }, props: { fog: 0.8, bloom: 0.53, ao: 1.45 },
  });
  outdoors(s);
  s.grid('sand', [0, -1.96, 7], [54, 1, 49], 'floor');
  for (let i = 0; i < 7; i++) {
    s.grid('sand', [0, i - 1, -11 - i * 1.8], [55, 1, 6], 'rocks');
    s.grid('sand', [9 - 0.5 * i, i - 1, -9 - i], [12, 1, 7], 'rocks');
    s.grid('sand', [-13, i - 1, -8 - i], [12, 1, 7], 'rocks');
  }
  s.grid('stone_bricks', [0, -1, 0], [7, 1, 4], 'machine');
  s.grid('iron_block', [0, 0, 0], [5, 1, 3], 'machine');
  s.grid('dispenser', [0, 0.63, 1.5], [1, 1, 1], 'machine', {}, 1, { facing: 'south' });
  s.grid('redstone_block', [0, 1.6, 0], [1, 2, 1], 'machine', { emission: 0.45 });
  for (const side of [-1, 1]) {
    s.grid('slime_block', [side * 2, 2, 0], [1, 3, 2], 'machine');
    s.grid('sticky_piston', [side * 2, 1.1, 1.28], [1, 1, 1], 'machine', {}, 1, { facing: 'south' });
    s.grid('magma_block', [side, 2, 0], [1, 4, 1], 'lava', { emission: 1.27 });
    s.grid('glass', [side, 2, 1], [1, 4, 1], 'frame');
    s.grid('redstone_torch', [3 * side, 0, 1], [1, 1, 1], 'shine', { emission: 2 });
    s.grid('observer', [2 * side, 4, 0], [1, 1, 2], 'machine');
  }
  s.grid('iron_block', [0, 4.3, 0], [3, 1, 2], 'machine');
  s.grid('piston', [0, 3.3, 0.68], [1, 1, 1], 'machine', {}, 1, { facing: 'down' });
  s.grid('redstone_block', [0, 2.26, 1.2], [1, 1, 1], 'machine', { emission: 0.64 });
  s.lamp('#FF431B', 3.8, [0, 1.4, 2.3], 4);
  return s;
};

export const luckyChunk: MakeSet = (frame, label) => {
  const unit = Math.min(frame.width / 21, 79);
  const s = new SetBuilder(frame, label, {
    unit, fov: 29, aim: { rotY: -38, rotX: -5, x: frame.width * 0.168, y: 0.1 * (frame.height - 1080) },
    props: { bloom: 0.21, ao: 1.5, saturation: 0.14, vignette: 0.17 },
  });
  outdoors(s);
  const colors = ['lime', 'yellow', 'orange', 'red', 'magenta', 'purple', 'blue', 'cyan', 'lime', 'yellow', 'orange', 'red'];
  for (const [row, color] of colors.entries()) {
    const block = s.grid(color + '_concrete', [0, 5.5 - row, 0], [11, 1, 7], 'lucky', { scale: 0.964 });
    block.name = s.text('lucky') + ' ' + (row + 1);
  }
  // 两面文字各自放进旋转过的组，在自己的坐标中复制，改一次符号即可整面替换。
  for (const [side, cols, x, z, rotY] of [['front', 11, 0, 3.51, 0], ['side', 7, 5.51, 0, 90]] as const) {
    const parent = 'symbols-' + side;
    s.layers.push({ id: parent, type: 'group', parent: s.root, name: s.text('lucky'), props: { ...s.pos([x, 0, z]), rotY } });
    s.layers.push({ type: 'text', id: 'mark-' + side, name: s.text('caption'), parent,
      text: '?', color: '#FFFFFF', font: { family: 'embedded:russo' }, shadow: false, depth: 0.48, size: unit / 11,
      repeat: { mode: 'grid', cols, rows: 12, layers: 1, spacing: { x: unit, y: unit } }, props: { emission: 0.55 } });
  }
  return s;
};
