import type { Rng, SetupContext } from '@allay/template-sdk';

// 整卷的原点在西北。逐段给出垂直坐标和左右岸，路线从西北花林向东南岛城推进。
type Band = readonly (readonly [number, number, number])[];
const rivers: readonly Band[] = [
  [[0,182,204],[39,161,180],[76,143,166],[129,118,152],[150,138,160],[187,154,171],[230,177,195],[247,176,211],[268,211,244],[290,226,247],[328,251,268],[350,255,280],[395,258,272]],
  [[218,538,570],[230,526,577],[251,514,545],[274,518,539],[311,510,531],[375,519,535],[430,530,549],[455,541,566],[487,554,596],[522,622,655]],
  [[220,552,568],[260,544,583],[317,564,590],[334,582,607],[346,599,685],[355,627,692],[388,696,714],[435,719,750],[478,744,783],[494,732,825],[518,649,825],[536,632,835],[549,740,836],[575,800,837]],
  // 第 185 帧岛城以北是窄水道。西岸为背阴山脚，到岛南端才汇入东侧的水面。
  [[391,1398,1411],[417,1372,1420],[435,1342,1402],[452,1322,1370],[473,1318,1343],[490,1284,1333],[512,1262,1292],[530,1246,1266],[549,1226,1276],[567,1195,1288],[591,1224,1276],[611,1254,1411],[633,1291,1402],[659,1296,1395],[686,1326,1376],[717,1349,1364]],
  [[430,1540,1600],[468,1481,1600],[489,1358,1566],[510,1380,1526],[532,1387,1495],[552,1390,1471],[573,1430,1457]],
  [[568,1374,1389],[590,1365,1395],[611,1330,1411]],
];
const ranges: readonly Band[] = [
  [[235,99,101],[271,97,109],[303,74,97],[328,75,141],[354,125,177]],
  [[236,980,996],[258,927,1002],[281,889,1008],[309,855,975],[332,848,932],[351,828,869],[362,825,836]],
  [[436,898,906],[455,884,944],[483,892,965],[510,912,965],[522,936,944]],
  [[242,1062,1170],[279,1052,1287],[319,1067,1340],[343,1079,1378],[370,1111,1363],[397,1109,1292],[428,1100,1283],[454,1097,1237],[476,1123,1213],[485,1166,1182]],
  [[535,1053,1090],[551,1030,1116],[594,1012,1141],[623,1024,1173],[650,1027,1163],[691,1041,1147],[725,1100,1133]],
];
const groves: readonly Band[] = [
  [[0,451,526],[34,394,514],[52,393,531],[87,390,510],[128,397,489],[167,372,468],[187,352,450],[211,331,466],[235,312,401],[258,329,348]],
  [[111,239,242],[135,222,251],[164,225,241]],
  [[67,659,701],[109,610,703],[146,634,712],[184,641,782],[212,661,744],[252,670,743],[272,664,806],[311,717,794],[352,749,779]],
  [[144,758,765],[178,724,807],[201,776,846],[220,824,838]],
  [[287,987,989],[314,969,993],[335,978,1007],[366,990,1021],[386,1001,1008]],
];
const rock: readonly Band[] = [
  [[0,40,339],[34,62,331],[72,78,156],[146,51,146],[231,87,142]],
  [[0,274,402],[75,277,389],[159,301,389],[261,393,509],[334,414,512],[451,376,540]],
  [[175,585,671],[225,532,603],[316,535,578],[376,557,591]],
  [[227,808,896],[304,788,905],[390,944,1035],[462,983,1081],[536,982,1034]],
  [[354,994,1096],[422,1006,1102],[482,1050,1104],[513,1017,1070]],
  [[532,1132,1210],[607,1112,1204],[663,1074,1235],[738,1059,1341]],
  [[526,1511,1599],[577,1432,1577],[617,1420,1510],[660,1495,1596]],
];

const width = 1600, height = 750;
export function valleyPixels(rng: Rng) {
  const pixels = new Uint8Array(width * height * 4);
  const zone = new Uint8Array(width * height);
  function paint(bands: readonly Band[], id: number) {
    for (const band of bands) for (let i = 1; i < band.length; i++) {
      const [y0, a, b] = band[i - 1]!;
      const [y1, c, d] = band[i]!;
      for (let y = y0; y < y1; y++) {
        const k = (y - y0) / (y1 - y0);
        const start = Math.round(a + (c - a) * k);
        const end = Math.round(b + (d - b) * k);
        if (id === 4) {
          const bank = start > 1100 ? 19 : 8;
          zone.fill(3, y * width + Math.max(0, start - bank), y * width + Math.min(width, end + bank));
        }
        zone.fill(id, y * width + start, y * width + end);
      }
    }
  }
  paint(rock, 1);
  paint(groves, 2);
  paint(rivers, 4);
  paint(ranges, 5);
  const set = (x: number, y: number, color: number, shade = 1) => {
    if (x < 0 || x >= width || y < 0 || y >= height) return;
    const i = ((height - y - 1) * width + x) * 4;
    pixels[i] = Math.min(255, (color >> 16) * shade);
    pixels[i + 1] = Math.min(255, ((color >> 8) & 255) * shade);
    pixels[i + 2] = Math.min(255, (color & 255) * shade);
    pixels[i + 3] = 255;
  };
  const tones = Float32Array.from({ length: 256 * 256 }, () => rng.range(-1, 1));
  const sample = (x: number, y: number) => tones[(x & 255) + (y & 255) * 256]!;
  // 各条山脊的背阴侧留出连续的深灰岩壁，向光一侧为亮雪，山脚碎雪过渡到林地。
  const peaks = [[100,304,55,68],[145,344,39,37],[920,327,40,15],[934,498,19,9],
    [1144,308,106,122],[1182,320,40,59],[1205,391,76,46],[1189,422,89,26],
    [1101,668,56,104],[1148,617,52,24],[1066,616,18,16]] as const;
  for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) {
    const grain = sample(x, y);
    const block = sample(x >> 2, y >> 2);
    const slope = sample(x >> 4, y >> 4);
    const edge = Math.round(block * 4 + grain * 2 + slope * 6);
    const z = zone[Math.max(0, Math.min(height - 1, y + (edge >> 1))) * width + Math.max(0, Math.min(width - 1, x + edge))];
    const meadow = (x > 258 && x < 624 && y < 229 && z !== 1) || (x > 276 && x < 398 && y > 322 && y < 460);
    let color = slope + block > 1.18 ? 0x805940 : meadow ? 0x74805f : 0x4c5d45;
    let shade = 1 + .09 * grain + .09 * block + .07 * slope;
    if (z === 1 && !meadow) color = slope + block > 1.35 ? 0x775643 : 0x75767a;
    if (z === 2) color = slope + block > .4 ? 0x88936b : 0xa48b8a;
    if (z === 3 || z === 4) {
      color = z === 3 ? (x < 1000 ? 0x505961 : 0x3b424d) : x < 300 ? 0x3d507f : x < 1000 ? 0x354776 : 0x30437a;
      shade = 1 + grain * .023 + block * .036 + slope * .045;
    } else if (z === 5) {
      let ridge = 0;
      for (const [cx, cy, w, h] of peaks) {
        const dx = x - cx, dy = y - cy + .25 * dx;
        ridge = Math.max(ridge, 1 - Math.abs(dx / w) - Math.abs(dy / h));
      }
      const facing = ridge + .15 * slope + .24 * block + .26 * grain;
      color = facing > .43 ? 0x464c56 : facing > .19 ? 0x8c909b : 0xe3e7ef;
      shade = 1 + grain * .12;
    }
    set(x, y, color, shade);
  }
  // 松林、花林、红花与少量橙叶树的树冠用明暗分层的方块组成。
  for (let y = 4; y < height; y += 6) for (let x = 5; x < width; x += 6) {
    const cx = x + Math.round(sample(x, y) * 2), cy = y + Math.round(sample(y, x) * 2);
    const z = zone[cy * width + cx];
    const v = sample(x + 1, y);
    const red = x > 246 && x < 671 && y < 247;
    if (z === 3 || z === 4 || z === 5 || v < (z === 2 ? -.42 : red ? -.1 : z === 1 ? .6 : -.34)) continue;
    const color = z === 2 ? 0xe2bad9 : v > .81 ? red ? 0x962335 : 0x865b37 : v > .26 ? 0x314733 : 0x40573f;
    const r = v > .72 && z !== 2 ? 2 : 3;
    for (let b = -r; b <= r; b++) for (let a = -r; a <= r; a++) {
      if (Math.abs(a) + Math.abs(b) > r + 1) continue;
      const shade = 1 - .076 * (a + b) + .16 * sample(cx + a, cy + b);
      set(cx + a, cy + b, color, shade);
    }
  }
  // 东南湾的聚落，按建筑位置分别绘制屋檐、屋面和梁。
  for (let y = -64; y <= 64; y++) for (let x = -64; x <= 64; x++) {
    const r = Math.hypot(x, y);
    if (r > 63 + 2 * sample(x >> 2, y >> 2)) continue;
    const path = Math.abs(x + y) <= 2 || Math.abs(x - y) <= 2 || Math.abs(r - 42) < 2;
    const lamp = r > 55 && r < 61 && Math.cos(44 * Math.atan2(y, x)) > .73;
    const color = lamp ? 0xb8ac8a : path ? 0x785438 : sample(x >> 3, y >> 3) < -.08 ? 0x465939 : 0x624a37;
    set(1326 + x, 545 + y, color, 1 + .28 * sample(x, y));
  }
  for (const [cx, cy, w, h] of [[0,0,7,7],[0,16,5,5],[7,-40,7,4],[28,-27,8,5],[-28,-20,5,6],[-34,14,6,4],[-21,29,6,4],[21,30,7,5],[30,10,5,5]] as const) {
    for (let x = -w; x <= w; x++) for (let y = -h; y <= h; y++) {
      const beam = Math.abs(x) === w || Math.abs(y) === h || Math.abs(x) === Math.abs(y);
      set(1326 + cx + x, 545 + cy + y, beam ? 0x685335 : 0xa58e64, 1 + .19 * sample(x, y));
    }
  }
  return pixels;
}

export function valley(ctx: SetupContext) {
  const map = new ctx.THREE.DataTexture(valleyPixels(ctx.random('stone')), width, height, ctx.THREE.RGBAFormat);
  map.colorSpace = ctx.THREE.SRGBColorSpace;
  map.minFilter = map.magFilter = ctx.THREE.LinearFilter;
  map.needsUpdate = true;
  return map;
}
