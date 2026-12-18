import type { Gui } from '../../_lib/src/gui-kit';

// 九个原创像素头像和一枚灰色队标，各自使用独立的替图槽。
const colors = [
  ['#57402D','#FFE0CE','#40799F'], ['#445468','#69B6BB','#191C2D'],
  ['#A4B526','#AEBF36','#E5302C'], ['#BA091A','#6C3927','#341C19'],
  ['#FFC832','#FFE24A','#36231C'], ['#EF965D','#FFE4A2','#8E4931'],
  ['#E5A4AB','#E9ADB9','#311E36'], ['#11121C','#090910','#1C1D27'],
  ['#F4C2A7','#FFD2B1','#65403A'], ['#53525B','#39383E','#E0E2EF'],
] as const;

export function member(gui: Gui, index: number) {
  const icon = gui.quads(24, null, 1);
  const [top, face, accent] = colors[index]!;
  let n = 0;
  function rect(x: number, y: number, w: number, h: number, color: string, opacity = 1) {
    icon.rect(n, x - 4, y - 4, w, h);
    icon.color(n++, color, opacity);
  }
  rect(.55, .65, 8, 8, '#100C10', .44);
  rect(0, 0, 8, 8, face);
  rect(0, 0, 8, index === 0 ? 5 : 3, top);
  rect(0, 0, 1, 8, '#160D0A', .12);
  if (index === 9) {
    rect(0, 7, 8, 1, accent);
    rect(1, 1, 6, 2, '#62616B');
    rect(1, 3, 6, 2, '#474753');
    rect(2, 0, 1, 6, '#FFFFFF', .08);
  } else if (index === 7) {
    for (const x of [0, 5]) {
      rect(x, 4, 3, 1, x ? '#1448CD' : '#C84018');
      rect(x + 1, 4, 1, 1, x ? '#27E9EC' : '#F8D923');
    }
  } else if (index === 8) {
    rect(2, 5, 4, 2, '#E7D7C9');
    for (const x of [0, 7]) rect(x, 3, 1, 1, accent);
  } else {
    if (index === 6) ['#2274CB','#54A863','#F0D334','#C73947','#DB7B96'].forEach((c, j) => rect(j, 0, 1, 5, c));
    if (index === 3) {
      rect(0, 2, 8, 1, '#561716');
      rect(2, 6, 4, 1, '#FFFAE1');
      rect(3, 7, 2, 1, '#FFFAE1');
    }
    if (index === 0 || index === 1 || index === 5) {
      rect(0, 2, 2, 4, top);
      rect(6, 2, 2, 4, top);
      rect(3, 2, 1, 3, top);
    }
    if (index === 2 || index === 4) {
      rect(3, 1, 2, 4, top);
      rect(2, 5, 4, 1, '#291A14');
      rect(3, 6, 2, 1, '#C53922');
    }
    const ey = index === 0 || index === 6 ? 5 : index === 2 ? 3 : 4;
    for (const x of [1, 5]) {
      rect(x, ey, 2, 1, '#FFFBEC');
      rect(x + (x === 1 ? 1 : 0), ey, 1, index === 0 ? 2 : 1, accent);
    }
  }
  icon.commit();
  return icon;
}
