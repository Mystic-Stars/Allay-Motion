// 原创角色服装。用标准 64×64 展开图画六个身体部位和外层，交给编辑器原有的玩家骨骼摆姿势。
// 避免把示例皮肤写进用户的皮肤库；导入自己的皮肤后，动作、表情和灯光都不变。
import { bitmap, random, rgb, shade } from './blocks';

export const OUTFITS = {
  scout: [0xffac17, 0xe43e23, 0x442036, 0x14bbc8, 0xffb477],
  azure: [0x1468ec, 0x31f3ff, 0x11163b, 0x24dafa, 0xf8a361],
  ember: [0xde143a, 0xff7e0a, 0x27132d, 0xff4d1b, 0xdb865b],
  fern: [0x188678, 0xa8f934, 0x172642, 0x1bcb7a, 0xc87848],
  gear: [0xd32221, 0xffb71a, 0x3e1922, 0x688cf2, 0xfaaa6a],
  dusk: [0x7731ef, 0xff5ead, 0x292044, 0xce61ff, 0xf1ab87],
} as const;

export function skin(id: keyof typeof OUTFITS) {
  const [coat, trim, hair, eye, face] = OUTFITS[id];
  const map = bitmap(64, 64);
  const rand = random(817);
  const dark = 0x191830, gold = 0xffc334, leather = 0x713622;
  const paint = (x: number, y: number, w: number, h: number, color: number, noise = 0.12) => {
    for (let j = y; j < y + h; j++) for (let i = x; i < x + w; i++) {
      map.data.set([...rgb(shade(color, 1 + (rand() - 0.5) * noise)), 255], 4 * (j * 64 + i));
    }
  };
  // 头和五官。眼睛、嘴的位置与编辑器的表情控制对齐。
  paint(0, 0, 32, 16, hair);
  paint(7, 10, 10, 6, face);
  paint(6, 12, 1, 2, face);
  paint(17, 12, 1, 2, face);
  paint(8, 15, 8, 1, shade(face, 0.85));
  const goggles = id === 'scout' || id === 'gear';
  const masked = id === 'azure' || id === 'ember';
  for (const x of [9, 13]) {
    paint(x, 12, 2, 1, 0xfffcf9);
    paint(x === 9 ? 10 : 13, 12, 1, 1, eye);
    paint(x, 13, 2, 1, 0xe8755b);
    paint(x, 11, 2, 1, hair);
  }
  paint(11, 14, 2, 1, 0x64242c);
  for (let i = 0; i < 8; i++) paint(40 + i, 8, 1, [4, 2, 3, 1, 2, 1, 2, 4][i]!, shade(hair, 1 + 0.12 * (i % 4)));
  if (goggles) {
    paint(32, 9, 32, 2, dark);
    for (const x of [40, 45]) {
      paint(x, 8, 3, 3, gold);
      paint(x, 8, 3, 2, 0x1268ac);
      paint(x + 1, 8, 1, 1, 0xffffff);
      paint(x, 9, 2, 1, 0x3edfff);
    }
  } else {
    paint(40, 0, 8, 8, coat);
    paint(32, 8, 8, 8, coat);
    paint(48, 8, 16, 8, coat);
    paint(40, 8, 8, 1, coat);
    paint(40, 9, 8, 1, trim);
    for (const x of [34, 50]) {
      paint(x, 10, 4, 4, dark);
      paint(x + 1, 11, 2, 2, trim);
    }
    if (masked) {
      paint(40, 14, 8, 2, dark);
      paint(43, 13, 2, 2, 0x343047);
      paint(43, 15, 2, 1, trim);
    }
  }
  // 夹克、围巾、背包、肩带、搭扣
  paint(16, 16, 24, 16, coat);
  paint(22, 20, 4, 12, dark);
  paint(24, 22, 1, 8, shade(trim, 0.9));
  paint(16, 30, 24, 2, leather);
  paint(23, 30, 2, 2, gold);
  paint(16, 36, 24, 2, trim);
  paint(21, 38, 4, 1, shade(trim, 0.8));
  paint(21, 39, 2, 2, shade(trim, 0.78));
  for (const x of [20, 27]) paint(x, 38, 1, 7, leather);
  paint(32, 38, 8, 9, leather);
  paint(33, 39, 6, 4, 0xac5834);
  paint(33, 44, 6, 2, 0x89442e);
  paint(35, 42, 2, 2, gold);
  for (const [x, y, u, v] of [[40, 16, 40, 32], [32, 48, 48, 48]] as const) {
    paint(x, y, 16, 16, coat);
    paint(x, y + 10, 16, 2, dark);
    paint(x, y + 12, 16, 4, face);
    paint(u, v + 4, 16, 2, shade(coat, 1.16));
    paint(u, v + 6, 16, 1, trim);
    paint(u, v + 12, 16, 1, leather);
    paint(u, v + 13, 16, 1, 0x3f2532);
    paint(u + 5, v + 12, 1, 1, gold);
  }
  for (const [x, y, u, v] of [[0, 16, 0, 32], [16, 48, 0, 48]] as const) {
    paint(x, y, 16, 16, 0x28283d);
    paint(x + 4, y + 8, 4, 3, 0x3a3e5d);
    paint(x, y + 12, 16, 4, 0x492936);
    paint(u, v + 12, 16, 1, coat);
    paint(u, v + 15, 16, 1, dark);
  }
  return map;
}
