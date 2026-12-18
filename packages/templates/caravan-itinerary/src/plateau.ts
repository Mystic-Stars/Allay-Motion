import type { SetupContext } from '@allay/template-sdk';

// 地图坐标以第 55 帧画面为基准。取景向西北推进，两端留足最大行程。
type Band = readonly (readonly [number, number, number])[];
const rivers: readonly Band[] = [
  [[-530,-430,-276],[-422,-391,-113],[-388,-350,-49],[-375,-321,-12],[-342,-284,-63],
    [-318,-279,-89],[-290,-256,-146],[-272,-239,-160],[-258,-206,-179]],
  [[-470,320,371],[-390,286,346],[-341,220,289],[-304,157,228],[-264,112,189],[-220,88,160],
    [-174,73,124],[-135,40,92],[-99,36,80],[-66,62,108],[-31,97,144],[1,164,226],[20,212,270],
    [34,263,324],[46,314,350],[63,344,385],[81,378,411],[102,403,432],[129,414,449],[170,411,447],
    [197,414,444],[216,425,464],[258,444,478],[285,451,488],[352,452,497],[452,428,475]],
  [[81,13,65],[93,54,127],[113,116,177],[137,171,204],[167,190,222],[204,176,221],
    [224,172,220],[249,169,209],[276,170,220],[330,174,209],[495,186,239]],
  [[-224,-173,-159],[-202,-228,-196],[-185,-272,-227],[-164,-335,-249],[-124,-298,-201],
    [-84,-255,-157],[-29,-210,-185]],
];
const snow: Band = [[-372,-149,-128],[-335,-238,-96],[-308,-288,-52],[-283,-339,-23],
  [-248,-354,-42],[-214,-332,-49],[-171,-325,-64],[-122,-316,-73],[-90,-256,-111],
  [-53,-206,-131],[-25,-182,-167]];
const ice: readonly Band[] = [
  [[-234,-313,-290],[-219,-307,-235],[-206,-348,-225],[-192,-357,-241],[-177,-342,-197],
    [-162,-303,-169],[-151,-289,-205],[-133,-296,-192],[-115,-269,-214],[-98,-246,-215],[-86,-231,-223]],
  [[-233,-106,-101],[-219,-116,-103],[-205,-122,-105],[-194,-106,-102]],
  [[-222,-188,-182],[-209,-205,-184],[-196,-203,-190]],
];
const rock: Band = [[-141,-96,-42],[-97,-44,-2],[-66,-1,83],[-12,79,122],[24,113,160],
  [57,175,208],[96,198,247],[121,222,261],[140,245,294],[165,256,323],[183,211,257],
  [212,227,278],[258,203,274],[299,219,259],[380,246,284]];

export function plateau(ctx: SetupContext) {
  const width = 1154, height = 1080;
  const pixels = new Uint8Array(width * height * 4);
  const zone = new Uint8Array(width * height);
  const rng = ctx.random('plateau');
  const noise = Float32Array.from({ length: 65536 }, () => rng.range(-1, 1));
  const sample = (x: number, y: number) => noise[(x & 255) + (y & 255) * 256]!;
  const offset = (x: number, y: number) => (y + 594) * width + x + 469;
  function fill(band: Band, id: number, edge = 0) {
    for (let j = 1; j < band.length; j++) {
      const [y0, a, b] = band[j - 1]!, [y1, c, d] = band[j]!;
      for (let y = y0; y < y1; y++) {
        const t = (y - y0) / (y1 - y0);
        const jag = (x: number) => 5 * sample(x, y >> 3) + 3 * sample(x, y >> 1);
        const l = Math.round(a + (c - a) * t + jag(a)), r = Math.round(b + (d - b) * t + jag(b));
        if (edge) zone.fill(edge, offset(l - 6, y), offset(r + 6, y));
        zone.fill(id, offset(l, y), offset(r, y));
      }
    }
  }
  fill(rock, 1);
  fill(snow, 2, 3);
  for (const band of rivers) fill(band, 4, 5);
  for (const band of ice) fill(band, 6, 7);
  const put = (x: number, y: number, color: number, light: number) => {
    const i = 4 * offset(x, -109 - y);
    pixels[i] = Math.min(255, (color >> 16) * light);
    pixels[i + 1] = Math.min(255, ((color >> 8) & 255) * light);
    pixels[i + 2] = Math.min(255, (color & 255) * light);
    pixels[i + 3] = 255;
  };
  for (let y = -594; y < 486; y++) for (let x = -469; x < 685; x++) {
    const terrain = zone[offset(x, y)];
    const grain = sample(x, y), slope = sample(x >> 2, y >> 2), broad = sample(x >> 4, y >> 4);
    const grass = Math.abs(x - 312 - .13 * y) < 72 + 16 * broad || Math.abs(x - 22) < 63 && y < -288;
    const blossom = Math.hypot(x - 97, .72 * (y - 247)) < 61 + 7 * slope;
    const forest = x > 445;
    const ridge = .23 * grain + .37 * slope + .23 * broad + .17 * sample((x - y) >> 1, y >> 3);
    let color = grass ? 0x63834a : blossom ? 0x53624a : forest ? 0x526392 : 0x344631;
    let light = 1 + .13 * slope + .19 * grain + .07 * broad;
    if (terrain === 1) color = ridge < -.2 ? 0x545361 : 0x87868b;
    if (terrain === 2) {
      color = ridge > .39 ? 0x444653 : ridge > .28 ? 0x94949f : 0xf7f9fc;
      light = 1 + .06 * grain + .03 * slope;
    }
    if (terrain === 3) color = ridge > .13 ? 0xbb671e : 0x413432;
    if (terrain === 4) { color = 0x314c89; light = 1 + .2 * broad + .09 * slope + .05 * grain; }
    if (terrain === 5) color = ridge > .2 ? 0xb79b76 : 0x697079;
    if (terrain === 6) color = 0x599ca6;
    if (terrain === 7) color = ridge > 0 ? 0xcc6b1b : 0x372822;
    put(x, y, color, light);
  }
  for (let gy = -583; gy < 475; gy += 8) for (let gx = -458; gx < 674; gx += 8) {
    const x = gx + Math.round(3 * sample(gx >> 2, gy)), y = gy + Math.round(3 * sample(gy >> 2, gx));
    const terrain = zone[offset(x, y)]!;
    const grass = Math.abs(x - 312 - .13 * y) < 67 || Math.abs(x - 22) < 63 && y < -288;
    const blossom = Math.hypot(x - 97, .72 * (y - 247)) < 61;
    const threshold = terrain === 2 ? .92 : terrain === 1 ? .6 : grass ? .88 : -.54;
    if (terrain > 3 || sample(gx >> 3, gy >> 3) < threshold) continue;
    const color = blossom ? 0xd89bb9 : x > 445 ? 0x1f3b43 : sample(x, y) > .55 ? 0x153d2c : 0x11251f;
    const size = terrain === 2 ? 3 : 4.7 + sample(y, x);
    for (let j = -6; j <= 6; j++) for (let i = -6; i <= 6; i++) {
      const grain = sample(x + i, y + j);
      if (i * i + j * j < size * size + 6 * grain) put(x + i, y + j, color, 1 + .18 * grain - .064 * (i + j));
    }
  }
  const map = new ctx.THREE.DataTexture(pixels, width, height, ctx.THREE.RGBAFormat);
  map.colorSpace = ctx.THREE.SRGBColorSpace;
  map.needsUpdate = true;
  return map;
}
