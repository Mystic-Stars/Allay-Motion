import type { Gui } from '../../_lib/src/gui-kit';

// 以 8 格为边长的自绘小头像。分别使用耳朵、刘海、风镜、发带和帽子区分队员。
const swatches = [
  ['#EE995B','#FCDEA1','#763E24'], ['#545D3C','#F3D1BA','#29202E'],
  ['#F8C423','#FBD953','#713717'], ['#D5858A','#F1BD9F','#2E233E'],
  ['#51565D','#3F4348','#282A36'], ['#25212C','#FFE1D8','#12121A'],
  ['#BA1723','#FFF9F3','#F3CE25'], ['#452018','#B28856','#362124'],
  ['#CE9463','#F5D3AB','#278FBD'], ['#9D704F','#C89770','#573329'],
  ['#554C44','#B7ADA6','#302E30'], ['#261E1A','#F6D5AB','#121118'],
  ['#98A62B','#C8CA3C','#47521E'], ['#251A19','#99513D','#180F12'],
] as const;

export function portrait(gui: Gui, i: number) {
  const tile = gui.quads(32, null, 1);
  const [top, face, accent] = swatches[i]!;
  const dark = '#18131A';
  const white = '#FEFBF3';
  let j = 0;
  const rect = (x: number, y: number, w: number, h: number, color: string, alpha = 1) => {
    tile.rect(j, x - 4, y - 4, w, h);
    tile.color(j++, color, alpha);
  };
  rect(0, 0, 8, 8, face);
  rect(0, 0, 8, 3, top);
  rect(0, 0, 1, 8, accent, .16);
  rect(0, 7, 8, 1, dark, .15);
  const eyes = (y: number, color = dark) => {
    for (const x of [1, 5]) {
      rect(x, y, 2, 1, white);
      rect(x + (x === 1 ? 1 : 0), y, 1, 1, color);
    }
  };
  if (i === 0) {
    rect(0, 3, 8, 2, top);
    rect(2, 4, 4, 2, top);
    eyes(5, accent);
    rect(3, 6, 2, 1, accent);
  } else if (i === 2 || i === 12) {
    rect(3, 0, 2, 5, top);
    rect(1, 3, 1, 2, accent);
    rect(6, 3, 1, 2, accent);
    rect(2, 5, 4, 1, dark);
    rect(3, 6, 2, 1, '#CB3436');
  } else if (i === 3) {
    ['#266ABE','#43A872','#F5C12A','#DE3338','#FFACBC','#FBE6DA'].forEach((c, x) => rect(x + 1, 0, 1, 5, c));
    eyes(5);
    rect(3, 6, 2, 1, top);
  } else if (i === 4) {
    rect(0, 2, 8, 3, accent);
    rect(1, 2, 6, 1, '#78828A');
    rect(1, 3, 2, 1, '#5A6971');
    rect(0, 7, 8, 1, white);
  } else if (i === 6) {
    eyes(3);
    rect(0, 5, 8, 3, accent);
    for (let y = 5; y < 8; y++) for (let x = y % 2; x < 8; x += 2) rect(x, y, 1, 1, dark);
  } else if (i === 10) {
    rect(0, 0, 3, 5, top);
    rect(5, 1, 3, 5, top);
    rect(3, 0, 1, 4, white);
    eyes(3);
    rect(1, 5, 6, 3, accent);
    rect(2, 6, 4, 2, face);
    for (const x of [2, 5]) rect(x, 6, 1, 1, dark);
  } else {
    rect(0, 3, 1, 5, top);
    rect(7, 3, 1, 5, top);
    rect(1, 2, i % 2 ? 2 : 4, 2, top);
    rect(i % 2 ? 5 : 6, 3, 1, 2, top);
    if (i === 5 || i === 7 || i === 9) {
      const band = i === 9 ? '#C3251B' : '#EDD082';
      rect(0, 1, 8, 1, band);
      if (i === 9) rect(0, 2, 8, 1, white);
      else for (const x of [0, 3, 7]) rect(x, 0, 1, 1, band);
    }
    if (i === 7 || i === 9) rect(2, 6, 4, 1, accent);
    if (i === 13) for (const x of [1, 4]) rect(x, 1, 1, 3, face);
    eyes(i === 9 ? 4 : 5, i === 1 ? '#AA4051' : i === 8 ? accent : dark);
  }
  tile.commit();
  return tile;
}
