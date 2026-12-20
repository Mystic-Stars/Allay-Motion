import type { SetupContext } from '@allay/template-sdk';

// 第 90 帧纸窗里的雪线、河岸和山脊。坐标以 640 × 360 的画面左上角为原点。
type Course = readonly (readonly [number, number, number])[];
const river: Course = [
  [307,98,11],[330,98,7],[351,101,8],[373,110,9],[389,116,7],[395,137,6],
  [394,156,9],[401,170,7],[394,184,10],[392,201,11],[385,217,7],[383,238,8],
  [374,247,6],[355,258,7],[347,266,9],[331,267,8],[314,261,6],[293,252,5],[271,237,9],
];
const east: Course = [
  [465,56,6],[482,68,6],[498,75,7],[517,93,7],[525,112,7],[523,133,8],
  [527,150,7],[528,175,8],[537,200,7],[532,219,7],[536,244,6],
];
const fjords: Course[] = [
  [[102,61,8],[126,62,4],[162,67,3],[181,52,3]],
  [[212,59,7],[238,62,9],[254,78,10],[268,67,6],[283,92,11],[303,100,13],[313,93,4],[318,69,3]],
  [[260,231,17],[247,237,13],[233,251,6],[218,259,5],[210,278,3]],
  [[100,293,8],[115,287,6],[141,296,5],[162,299,6],[174,294,4]],
  [[537,296,9],[528,289,6],[528,280,3]],
];
const badlands: Course[] = [
  [[130,105,4],[145,100,5],[155,103,6],[164,95,6],[171,107,4]],
  [[115,155,5],[128,151,5],[117,169,8],[133,167,7],[143,180,4]],
  [[214,179,6],[204,188,6],[223,185,4],[215,195,5],[206,210,6],[202,229,4],
   [201,245,5],[190,266,8],[205,270,8],[212,257,6]],
  [[212,206,4],[222,213,3]], [[234,184,3],[239,189,3]], [[284,298,7],[293,290,4]],
];
const peaks: Course[] = [
  [[103,88,25],[129,85,16],[147,78,9],[161,85,7],[186,83,21],[226,86,19],[243,98,16],
   [259,115,16],[276,124,27],[266,155,19],[254,187,18],[242,207,11],[226,222,11],[220,242,4]],
  [[288,132,15],[281,165,20],[278,204,13],[295,214,9]],
  [[221,194,7],[195,207,7],[184,237,8],[174,250,7],[160,280,6]],
  [[236,305,23],[249,276,21],[265,267,13],[285,282,6]],
  [[285,60,11],[303,60,6]], [[440,303,9],[477,299,7],[507,296,7],[518,273,4]],
];
const ridges: Course[] = [
  [[392,58,11],[427,107,12],[425,143,16],[421,182,11],[413,216,8],[406,240,10],
   [383,258,12],[362,279,14],[352,304,15]],
  [[486,171,5],[494,219,8],[484,253,13],[463,277,17],[502,290,12]],
  [[232,110,8],[238,145,10],[218,168,10],[196,172,7]],
];

export function gardenPixels() {
  const width = 432, height = 244;
  const pixels = new Uint8Array(width * height * 4), zones = new Uint8Array(width * height);
  const inside = (x: number, y: number) => x >= 104 && x < 536 && y >= 58 && y < 302;
  const index = (x: number, y: number) => (301 - y) * width + x - 104;
  // 固定整数散列，供地形、林冠和碎石使用。换图和重新取帧不会改变地貌。
  const noise = (x: number, y: number) => {
    let a = Math.imul(x, 73856093) ^ Math.imul(y, 19349663);
    a = Math.imul(a ^ (a >>> 16), 0x7feb352d);
    return ((a ^ (a >>> 15)) & 65535) / 32768 - 1;
  };
  function paint(x: number, y: number, color: number, light: number) {
    const i = 4 * index(x, y);
    pixels[i] = Math.min(255, (color >> 16) * light);
    pixels[i+1] = Math.min(255, ((color >> 8) & 255) * light);
    pixels[i+2] = Math.min(255, (color & 255) * light);
    pixels[i+3] = 255;
  }
  function trace(path: Course, zone: number, edge: number, rough: number) {
    for (let i = 1; i < path.length; i++) {
      const [ax,ay,ar] = path[i-1]!, [bx,by,br] = path[i]!;
      const dx = bx-ax, dy = by-ay, pad = Math.ceil(Math.max(ar,br)+edge+rough*2);
      for (let y=Math.min(ay,by)-pad; y<=Math.max(ay,by)+pad; y++) {
        for (let x=Math.min(ax,bx)-pad; x<=Math.max(ax,bx)+pad; x++) {
          if (!inside(x,y)) continue;
          const t = Math.max(0,Math.min(1,((x-ax)*dx+(y-ay)*dy)/(dx*dx+dy*dy)));
          const d = Math.hypot(x-ax-t*dx,y-ay-t*dy) - ar - t*(br-ar)
            + rough*(.6*noise(x>>2,y>>2)+.52*noise(x>>1,y>>1)+.43*noise(x,y));
          const k = index(x,y);
          if (d < 0) zones[k] = zone;
          else if (d < edge && zones[k] !== zone) zones[k] = zone+1;
        }
      }
    }
  }
  for (const path of ridges) trace(path,1,0,7);
  for (const path of peaks) trace(path,2,3,6);
  for (const path of badlands) trace(path,4,3,3.6);
  for (const path of [river,east]) trace(path,6,3,2.7);
  for (const path of fjords) trace(path,8,2,2);
  for (let y=58; y<302; y++) for (let x=104; x<536; x++) {
    const k = index(x,y), zone = zones[k]!;
    const grain = noise(x,y), turf = noise(x>>1,y>>1), hill = noise(x>>3,y>>3);
    const dx = x-318, dy = y-180, r = Math.hypot(dx,dy);
    const meadow = x > 451 - .29*(y-151) + 8*hill && x < 493 - .23*(y-155)+8*turf && y>138+8*hill;
    const north = x>410 && y<115+14*turf;
    const west = x < 246 && y < 242;
    let color = x<250 ? (west ? 0x969083 : 0x867f64) : north ? 0x5c714e : meadow ? 0x5c804d : 0x625e49;
    let light = 1 + .22*grain + .18*turf + .13*hill;
    if (zone===1) color = grain+turf*.5 > .51 ? 0x999899 : 0x726f75;
    if (zone===2) {
      light = 1 + .052*grain + .03*turf;
      color = grain+.42*turf+.2*hill>.97 ? 0x5e564e : 0xf6f8ff;
    }
    if (zone===3) color = grain > .23 ? 0xc3c6c9 : 0x595353;
    if (zone===4) color = turf > .37 ? 0x80401c : grain>.22 ? 0xde8022 : 0x986236;
    if (zone===5) color = grain>0 ? 0x383340 : 0x575566;
    if (zone===6 || zone===8) {
      light = 1+.06*grain+.08*turf+.1*hill;
      color = zone===8 ? 0x578696 : x<326 && y>225 ? 0x414f69 : 0x40577c;
    }
    if (zone===7) color = 0x464754;
    if (zone===9) color = grain>.18 ? 0xb67935 : 0x423127;
    // 西坡雪谷夹杂裸岩，林间留出浅色碎石带，避免形成连续的黄褐色底。
    if (west && !zone && (x<144 || y<130 || x>192) && turf+.45*hill>.56) color=0xc2c1bd;
    if (meadow || north) {
      if (!zone) {
        zones[k] = 10;
        light *= 1+.12*Math.cos((x+.35*y+3*hill)*.35);
        if (grain>.964) color = 0xb89f5c;
      }
    }
    if (r<51+2*turf) {
      zones[k] = 10;
      // 中央庭园沿石路分成八片粉色林冠，雪坡伸到西侧花坛底下。
      const path = Math.abs(Math.sin(Math.atan2(dy,dx)*4))*r;
      color = dx < -22+hill*4 ? 0xf2f4fb : path<2 ? 0xb2a28c : 0x4a714d;
      if (r<43+4*turf && r>27+3*hill && path>9+6*turf) color = grain>.32 ? 0xbd88ac : 0x865879;
      if (r>48 && dx>-25) color = grain>0 ? 0x715d49 : 0xae8970;
      if (r>26 && r<42 && path>10 && turf+grain>.92) color=0xe4aecf;
      if (r<25) {
        const wall = Math.max(Math.abs(dx),Math.abs(dy));
        color = wall<11 ? 0x724a31 : 0x38644e;
        if (wall===12 || wall===21 || wall>12 && (dx%8===0 || dy%8===0)) color = 0xe1d49e;
        if (r>22.5) color = 0x655d44;
      }
    }
    paint(x,y,color,light);
  }
  // 深林以偏移的格点作树心，林冠有暗侧和亮边。先画北侧，避免把前排阴影压在后排上。
  for (let j=10; j<=60; j++) for (let i=20; i<=107; i++) {
    const cx=5*i+Math.round(noise(i,j)*2), cy=5*j+Math.round(noise(j,i)*2);
    if (!inside(cx,cy)) continue;
    const ground=zones[index(cx,cy)]!;
    if (ground>1 || noise(i+94,j)<(ground ? .58 : -.34)) continue;
    const radius=2.32+1.03*noise(i,j+94);
    for (let y=cy-4; y<=cy+4; y++) for (let x=cx-4; x<=cx+4; x++) {
      if (!inside(x,y) || zones[index(x,y)]!>=6) continue;
      const d = Math.hypot(x-cx,y-cy)+.64*noise(x,y);
      if (d>radius+.5) continue;
      const shade = d>radius-.32 || y>cy+1;
      const pine = cx>275 && cy<162;
      paint(x,y,shade ? 0x1f1b18 : pine ? 0x18392c : 0x293728,1+.24*noise(y,x)-.11*(y-cy));
    }
  }
  // 林地间的亮瓦、河上的窄桥、草甸的两条山道。
  for (const [cx,cy,len] of [[400,172,10],[446,204,10],[453,267,11],[163,148,5]] as const) {
    for (let dx=-len; dx<=len; dx++) for (let dy=-2; dy<=2; dy++) {
      const y=cy+dy+Math.round(dx*(cy===267?.41:.06));
      const hut=Math.abs(dx)<3;
      if (hut || !dy) paint(cx+dx,y,cy===148 ? 0x578f79 : hut ? 0x3d291b : 0x72684f,1+.19*noise(dx,y));
    }
  }
  // 同一地形的半格覆盖。浅灰的雪线仍保留高反差，细碎树冠只在一格内合色。
  const result = pixels.slice(), stride = width*4;
  for (let y=1; y<height-1; y++) for (let x=1; x<width-1; x++) for (let c=0;c<3;c++) {
    const k = y*stride+4*x+c;
    const adjacent=pixels[k-4]!+pixels[k+4]!+pixels[k-stride]!+pixels[k+stride]!;
    const diagonal=pixels[k-stride-4]!+pixels[k-stride+4]!+pixels[k+stride-4]!+pixels[k+stride+4]!;
    result[k]=Math.round((pixels[k]!*7+adjacent*2+diagonal)/19);
  }
  return result;
}

export function garden(ctx: SetupContext) {
  const T = ctx.THREE;
  const texture = new T.DataTexture(gardenPixels(),432,244,T.RGBAFormat);
  texture.colorSpace = T.SRGBColorSpace;
  texture.needsUpdate = true;
  return texture;
}
