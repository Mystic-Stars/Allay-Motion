import type { SetupContext } from '@allay/template-sdk';

// 以全展时的舞台为坐标系。沿河道中心给出各段半宽，斜岸用线段法向距离求交。
type Bank = readonly (readonly [number, number, number])[];
const melt: readonly Bank[] = [
  [[112,187,6],[139,190,11],[153,173,6],[171,160,6],[181,150,5],[202,145,5],[219,135,7],
    [235,125,6],[249,126,7],[265,123,6],[282,126,6],[296,125,5],[305,136,7],[317,141,8]],
  [[119,232,5],[126,218,6],[133,201,7],[142,196,6],[158,200,5],[175,210,6],[191,216,5],
    [208,220,5],[229,224,5],[244,232,6],[256,232,5],[268,218,6],[280,207,6],[291,199,8],[303,201,6]],
  [[216,136,5],[222,120,6],[226,108,7],[231,94,11],[240,84,8],[247,72,4]],
  [[420,204,3],[425,219,5],[431,219,3],[442,211,4],[455,207,5],[462,210,4]],
];
const rivers: readonly Bank[] = [
  [[321,69,9],[339,75,15],[356,78,10],[364,85,10],[378,71,5],[385,58,4]],
  [[381,65,4],[373,89,5],[366,96,4],[375,108,4],[397,119,4],[409,137,4],[405,152,4],
    [411,165,4],[413,186,4],[411,207,3],[419,218,3]],
  [[520,102,5],[499,106,3],[493,114,2],[496,132,3],[493,143,4],[495,154,4],[490,175,5],
    [482,184,4],[469,193,4],[460,201,4]],
  [[518,191,5],[507,199,5],[502,213,4],[491,222,3],[483,237,2],[472,247,3]],
  [[318,143,7],[335,149,5],[350,157,4],[355,171,4],[355,192,4],[348,206,4],[335,215,4],
    [322,216,4],[300,205,4]],
];
const ice: readonly Bank[] = [
  [[313,284,4],[319,276,9],[329,271,5],[337,271,1]],
  [[404,281,2],[418,282,7],[431,279,12],[441,281,16],[454,294,7],[463,303,3]],
  [[438,269,5],[455,263,7],[468,257,5],[477,245,2],[486,236,2]],
  [[425,231,2],[437,230,2],[449,229,2]],
];
// 南部雪线和林地缺口，按由西到东的顺序记录。
const snowline = [[117,335],[151,303],[168,298],[188,282],[198,274],[205,246],[224,238],
  [243,240],[261,251],[278,249],[297,242],[324,244],[343,251],[368,246],[394,246],
  [403,236],[418,228],[432,225],[443,220],[453,228],[468,221],[483,233],[506,217],[522,209]] as const;
const mesa = [[129,187,7,9],[140,230,9,17],[152,145,11,8],[178,128,7,6],[207,124,5,8],
  [190,243,8,7],[197,208,8,5],[214,193,8,11],[238,173,7,6],[219,117,6,10],
  [267,195,5,11],[267,218,6,7],[282,117,4,5],[455,210,8,9],[295,239,6,5]] as const;

export function highlands(ctx: SetupContext) {
  const width = 404, height = 266;
  const pixels = new Uint8Array(width * height * 4);
  const zones = new Uint8Array(width * height);
  const rng = ctx.random('highlands');
  const noise = Float32Array.from({ length: 65536 }, () => rng.range(-1, 1));
  const sample = (x: number, y: number) => noise[(x & 255) + 256 * (y & 255)]!;
  const offset = (x: number, y: number) => (y - 47) * width + x - 117;
  const inside = (x: number, y: number) => x >= 117 && x <= 520 && y >= 47 && y <= 312;
  function set(x: number, y: number, color: number, light = 1) {
    if (!inside(x,y)) return;
    const i = 4 * offset(x, 359 - y);
    pixels[i] = Math.min(255, (color >> 16) * light);
    pixels[i + 1] = Math.min(255, ((color >> 8) & 255) * light);
    pixels[i + 2] = Math.min(255, (color & 255) * light);
    pixels[i + 3] = 255;
  }
  function channel(path: Bank, id: number, rim: number) {
    for (let j = 1; j < path.length; j++) {
      const [x0,y0,r0] = path[j-1]!, [x1,y1,r1] = path[j]!;
      const dx = x1 - x0, dy = y1 - y0;
      const pad = Math.max(r0,r1) + 5;
      for (let y = Math.min(y0,y1)-pad; y <= Math.max(y0,y1)+pad; y++) {
        for (let x = Math.min(x0,x1)-pad; x <= Math.max(x0,x1)+pad; x++) {
          if (!inside(x,y)) continue;
          const t = Math.min(1,Math.max(0,((x-x0)*dx+(y-y0)*dy)/(dx*dx+dy*dy)));
          const d = Math.hypot(x-x0-dx*t,y-y0-dy*t)-r0-(r1-r0)*t + sample(x>>1,y>>1)*1.2 + sample(x,y)*.6;
          const k = offset(x,y);
          if (d < 0) zones[k] = id;
          else if (d < rim && zones[k] !== id) zones[k] = id + 1;
        }
      }
    }
  }
  for (const path of melt) channel(path, 1, 2.2);
  for (const path of rivers) channel(path, 3, 1.6);
  for (const path of ice) channel(path, 5, 0);
  for (const [cx,cy,w,h] of mesa) {
    for (let y=cy-h-2; y<=cy+h+2; y++) for (let x=cx-w-2; x<=cx+w+2; x++) {
      const d = Math.hypot((x-cx)/w,(y-cy)/h) + .19*sample(x>>1,y>>1) + .14*sample(x,y);
      if (d < 1.16 && inside(x,y)) zones[offset(x,y)] = d < .84 ? 6 : 2;
    }
  }
  for (let x=117; x<521; x++) {
    const j = snowline.findIndex(pt => pt[0] > x);
    const [x0,y0] = snowline[j-1]!, [x1,y1] = snowline[j]!;
    const snow = y0 + (y1-y0)*(x-x0)/(x1-x0);
    for (let y=47; y<313; y++) {
      const k = offset(x,y), zone = zones[k]!;
      const grain = sample(x,y), block = sample(x>>1,y>>1), slope = sample(x>>3,y>>3);
      const rough = 3*block + 2*grain + 4*slope;
      const south = y >= snow + rough*.66;
      const west = x < 300 + rough;
      const peak = Math.abs(x-273+.14*(y-180)) < 16+rough || Math.abs(y-127+.38*(x-231)) < 21+rough ||
        Math.hypot((x-249)*.78,y-87) < 41+rough || Math.abs(y-219-.24*(x-199)) < 14+rough;
      const ridge = west && (peak || x<129+rough || y<70+rough || (x<195&&y>124+rough&&y<146+rough));
      const green = x>338+rough && x<396+rough && Math.abs(y-157-(x-365)*.3)<78+rough;
      const north = y<82+rough && x>398+rough && x<473+rough;
      const east = x>387+rough && x<493+rough && !north;
      const island = Math.hypot(x-321,y-177);
      let color = west ? 0x58482d : east ? 0x545e4f : green ? 0x435431 : 0x544d39;
      let light = 1 + .23*grain + .15*block + .12*slope;
      if (ridge || south || (Math.hypot(x-431,y-203)<11+rough)) {
        color = south ? 0xedeae5 : 0xf9f7f3;
        light = 1 + .041*block + .06*grain;
        if (grain + .4*block > (south ? 1.18 : .79)) color = south ? 0xc5c1b9 : 0x5d4c3c;
        zones[k] = south ? 8 : 9;
      } else if (north) {
        color = 0x617633;
        zones[k] = 8;
      } else if (green && x>360+rough && x<391+rough) zones[k] = 9;
      if (zone) {
        zones[k] = zone;
        if (zone === 1) { color = 0x4c7069; light = 1 + .10*block + .17*slope + .06*grain; }
        if (zone === 2) color = grain > .07 ? 0x80421c : 0x31231a;
        if (zone === 3) color = 0x232942;
        if (zone === 4) color = 0x424048;
        if (zone === 5) { color = x<370 ? 0x939ccc : 0x727fb2; light = 1 + .09*slope + .05*block; }
        if (zone === 6) color = grain+block*.5 > .47 ? 0x686332 : 0xaa5927;
      } else if (island < 21 + rough*.32) {
        zones[k] = 8;
        color = island < 11 ? 0x374924 : island < 13 ? 0xa68b60 : 0x8a685f;
        if (island < 11 && ((x-1)%5 === 0 || y%5 === 0)) color = 0xcac29a;
        if (island >= 13 && grain > .07) color = 0xd7a2a1;
      }
      set(x,y,color,light);
    }
  }
  // 坡面上的针叶林、河谷中的碎雪与阴影。入场显影与树冠位置无关。
  for (let y=49; y<312; y+=3) for (let x=118; x<520; x+=3) {
    const cx = x+Math.round(sample(x,y)), cy = y+Math.round(sample(y,x));
    const zone = zones[offset(cx,cy)]!;
    if (zone !== 0 && zone !== 9) continue;
    const cluster = sample(cx>>3,cy>>3);
    if (sample(y>>1,x>>1) < (zone===9 ? .87 : -.57) + .35*cluster) continue;
    const east = cx>389 && cx<497;
    const color = east ? 0x293332 : cx < 275 ? 0x211e14 : 0x182016;
    const radius = zone===9 ? 1.3 : 2+sample(y,x)*.72;
    for (let v=-3; v<=3; v++) for (let u=-3; u<=3; u++) {
      const grain = sample(cx+u,cy+v);
      if (Math.hypot(u,v)<radius+.5*grain) set(cx+u,cy+v,color,1+.32*grain-.14*(u+v));
    }
  }
  const map = new ctx.THREE.DataTexture(pixels, width, height, ctx.THREE.RGBAFormat);
  map.colorSpace = ctx.THREE.SRGBColorSpace;
  map.needsUpdate = true;
  return map;
}
