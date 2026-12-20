import type { ParamValue, TemplateModule } from '@allay/template-sdk';
import { createGui, fontOf, num, str } from '../../_lib/src/gui-kit';
import { trackedItem } from '../../_lib/src/item-track';
import { recipeClock } from '../../_lib/src/recipe-grid';
import {
  abilityTypeAt, BODY, CORNER, cornerAt, CUES, GRID, bladeAt, haloAt, HEAD, headingScaleAt, ICON_START, iconPopAt, irisAt, ITEM_UNIT, loreTypeAt,
  page1ShiftAt, page2ShiftAt, page3OffsetAt, ratingOf, SEG, SLOT_START, slotPopAt, statBarAt, statTypeAt, SUN, sunAt,
} from './layout';

// 舞台坐标换成参考单位（1920×1080 铺满，原点在中心，y 向下）
const VERTEX = /* glsl */ `
uniform float uScale;
varying vec2 vP;
void main() {
  vP = vec2(position.x, -position.y) / uScale;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}
`;
const CIRCLES = /* glsl */ `
uniform vec2 uSun;
uniform float uSunR;
uniform float uIris;
uniform float uHalo;
uniform float uAA;
varying vec2 vP;
`;
// 背景：参考片是一幅失焦的夕照街景——上面是亮橙的天，中间一条暗红的屋脊带（大小不一的方块屋顶，边缘很虚），
// 左上有几道斜光，太阳是一个白色圆盘带一圈暖光。这里用方块噪声和平滑噪声原创拼出同样的结构，不搬原片画面。
// 太阳在圆窗外也画（开场先只有太阳）。
const BACKDROP = /* glsl */ `
${CIRCLES}
// 散列按浮点数的位模式做整数运算（lowbias32）：sin 的精度随显卡不同，软件渲染上整片噪声会变样
uint hashBits(uint x) { x ^= x >> 16u; x *= 0x7feb352du; x ^= x >> 15u; x *= 0x846ca68bu; x ^= x >> 16u; return x; }
float hash(vec2 p) { uvec2 b = floatBitsToUint(p + 0.0); return float(hashBits(b.x ^ hashBits(b.y)) >> 8u) * (1.0 / 16777216.0); }
float noise(vec2 p) {
  vec2 i = floor(p), f = fract(p);
  vec2 u = f * f * (3.0 - 2.0 * f);
  return mix(mix(hash(i), hash(i + vec2(1.0, 0.0)), u.x), mix(hash(i + vec2(0.0, 1.0)), hash(i + vec2(1.0, 1.0)), u.x), u.y);
}
float blk(vec2 p) {
  vec2 i = floor(p), f = fract(p);
  vec2 u = smoothstep(0.15, 0.85, f);
  return mix(mix(hash(i), hash(i + vec2(1.0, 0.0)), u.x), mix(hash(i + vec2(0.0, 1.0)), hash(i + vec2(1.0, 1.0)), u.x), u.y);
}
float fbm(vec2 p) {
  float v = 0.0, a = 0.5;
  for (int i = 0; i < 4; i++) { v += a * noise(p); p = p * 2.03 + vec2(7.0, 3.0); a *= 0.5; }
  return v;
}
// 软边矩形，坐标按原片像素。失焦半径同时作用于近处墙带和远处窗格。
float band(float d, float halfW, float blur) {
  return 1.0 - smoothstep(halfW - blur, halfW + blur, abs(d));
}
float softRect(vec2 p, vec2 center, vec2 size, float blur) {
  vec2 d = abs(p - center) - size;
  return 1.0 - smoothstep(-blur, blur, max(d.x, d.y));
}
void main() {
  vec2 p = vP + vec2(960.0, 540.0);
  float ds = length(vP - uSun);
  float softness = min(25.0, uSunR * 0.17);
  float sun = uSunR > 0.0 ? 1.0 - smoothstep(-softness, softness, ds - uSunR - 5.0) : 0.0;
  float inIris = uHalo > 0.0 ? clamp(0.5 - (ds - uHalo) / uAA, 0.0, 1.0) : 0.0;
  float a = max(sun, inIris);
  if (a <= 0.0) discard;
  float cloud = fbm(p / vec2(185.0, 142.0));
  float mottled = blk(p / 45.0) - 0.5;
  float horizon = smoothstep(130.0, 755.0, p.y);
  vec3 c = mix(vec3(0.925, 0.49, 0.133), vec3(0.807, 0.323, 0.134), horizon);
  c += (cloud - 0.5) * vec3(0.082, 0.114, 0.076);
  // 左侧背光屋檐、斜墙和路面，向右收束。
  float left = 1.0 - smoothstep(120.0, 790.0, p.x);
  float wall = band(p.y - 389.0 - 0.105 * p.x, 40.0, 10.0);
  float eaves = band(p.y - 178.0 - 0.27 * p.x, 130.0, 18.0);
  float ridge = band(p.y + 70.0 - 0.29 * p.x, 33.0, 10.0) * (1.0 - smoothstep(420.0, 770.0, p.x));
  c -= vec3(0.049, 0.083, 0.014) * (eaves * left + ridge);
  c -= vec3(0.115, 0.147, 0.023) * wall * left;
  float street = p.y + 0.36 * p.x;
  float nearWall = band(p.y - 735.0 + 0.14 * p.x, 168.0, 57.0);
  c = mix(c, vec3(0.936, 0.493, 0.142), left * band(p.y - 501.0, 57.0, 22.0));
  c = mix(c, vec3(0.928, 0.265, 0.125) + vec3(0.08, 0.12, 0.046) * (cloud - 0.46), nearWall * left);
  c -= vec3(0.069, 0.0, 0.032) * left * band(street - 855.0, 32.0, 22.0);
  c = mix(c, vec3(0.941, 0.485, 0.124), left * smoothstep(898.0, 920.0, street));
  c -= vec3(0.072, 0.099, 0.013) * left * band(street - 1074.0, 17.0, 9.0);
  c -= vec3(0.023, 0.052, 0.007) * left * band(street - 1178.0, 66.0, 22.0);
  // 远景从左向右升高，树枝短横与竖干交错，树冠下有两处背光的窗孔。
  vec2 q = p + vec2(15.0 * mottled, 24.0 * (cloud - 0.5));
  float woods = softRect(q, vec2(863.0, 469.0), vec2(205.0, 249.0), 95.0);
  float branches = blk(q / vec2(55.0, 38.0) + vec2(4.2, 7.1));
  float trunk = 0.0;
  for (int i = 0; i < 5; i++) {
    float j = float(i);
    vec2 t = q - vec2(693.0 + 61.0 * j + 12.0 * sin(j * 2.0), 329.0 - j * 28.0);
    float fork = band(t.y + 0.51 * t.x - 59.0, 9.0, 16.0) * band(t.x - 11.0, 43.0, 14.0);
    fork += band(t.y - 0.91 * t.x - 140.0, 13.0, 17.0) * band(t.x + 26.0, 33.0, 11.0);
    trunk += fork + band(t.x - t.y * 0.045, 7.0 + 0.024 * max(t.y, 0.0), 17.0) * smoothstep(-20.0, 34.0, t.y);
  }
  float roof = smoothstep(436.0, 539.0, q.y + 127.0 * blk(vec2(q.x / 86.0, 1.0))) * (1.0 - smoothstep(705.0, 772.0, q.y));
  c -= vec3(0.103, 0.099, 0.006) * woods * (0.61 * min(1.6, trunk) + 0.68 * smoothstep(0.37, 0.9, branches) + 0.39 * roof);
  c -= vec3(0.075, 0.048, 0.009) * roof * (0.16 + 0.68 * blk(q / vec2(104.0, 80.0))) * (1.0 - left);
  // 横梁下方是两段错开的红色阴影。路面整体比屋脊偏暖。
  c -= vec3(0.046, 0.051, 0.008) * band(q.y - 723.0, 24.0, 28.0) * smoothstep(500.0, 765.0, q.x);
  c += vec3(0.017, 0.089, 0.01) * smoothstep(730.0, 861.0, p.y) * (1.0 - left);
  c -= vec3(0.036, 0.152, 0.022) * softRect(q, vec2(1850.0, 984.0), vec2(220.0, 54.0), 42.0);
  c += vec3(0.103, 0.092, 0.063) * (mottled * 0.45 + cloud - 0.52) * (0.22 + 0.78 * horizon);
  float trees = smoothstep(0.33, 0.76, fbm(q / vec2(98.0, 132.0)));
  c -= vec3(0.085, 0.074, 0.018) * trees * smoothstep(1300.0, 1710.0, q.x);
  c += vec3(0.145, 0.069, 0.141) * softRect(q, vec2(699.0, 533.0), vec2(11.0), 41.0);
  c += vec3(0.234, 0.217, 0.134) * softRect(q, vec2(850.0, 539.0), vec2(3.0), 13.0);
  c -= vec3(0.04, 0.17, 0.028) * softRect(q, vec2(858.0, 880.0), vec2(93.0, 37.0), 45.0) * (0.48 + branches);
  // 日轮上沿的金雾偏左，右上被一片较暗的云层挡住。
  c += vec3(0.0, 0.112, 0.061) * softRect(q, vec2(1170.0, 214.0), vec2(98.0, 52.0), 100.0);
  // 右上金雾在白芯之外向树冠漫开，斑驳的暗边保留原来的枝干纹理。
  c += vec3(0.0, 0.064, 0.019) * softRect(q, vec2(1340.0, 159.0), vec2(118.0, 70.0), 86.0);
  c += vec3(0.05, 0.019, 0.0) * softRect(q, vec2(1790.0, 842.0), vec2(127.0, 51.0), 54.0);
  float glow = exp(-max(ds - uSunR, 0.0) / 133.0);
  float haze = clamp(0.47 + 1.6 * (cloud - 0.46) + 0.34 * mottled, 0.18, 1.2);
  c = mix(c, vec3(0.944, 0.803, 0.411), min(1.0, glow * haze));
  c += vec3(0.12, 0.14, 0.19) * exp(-max(ds - uSunR, 0.0) / 38.0);
  c -= vec3(0.112, 0.108, 0.082) * softRect(q, vec2(1462.0, 186.0), vec2(67.0, 54.0), 60.0);
  // 夕照下沿比上沿暖，路面在日轮下方有一道横向散光。
  c += vec3(.048,.082,.015) * softRect(q,vec2(1320.,871.),vec2(330.,61.),114.);
  c -= vec3(.059,.044,.003) * softRect(q,vec2(1745.,665.),vec2(126.,97.),81.);
  c = mix(clamp(c, 0.0, 1.0), vec3(1.0), sun);
  // 圆窗外只有太阳
  c = mix(vec3(1.0), c, inIris);
  // 上面的颜色都按 sRGB 取自参考片；输出前换回线性（colorspace_fragment 会再换成 sRGB），否则整幅发白
  c = mix(c / 12.92, pow((c + 0.055) / 1.055, vec3(2.4)), step(0.04045, c));
  gl_FragColor = vec4(c, a);
  #include <colorspace_fragment>
}
`;
// 只写深度：圆窗外挡住面板和物品
const MASK = /* glsl */ `
${CIRCLES}
void main() {
  if (length(vP - uSun) < uIris) discard;
  gl_FragColor = vec4(0.0);
}
`;
// 一行字：位图墨迹，左边起 uCut 格以内显示（逐字打出），世界坐标 y 不在 [uClipBottom, uClipTop] 里的不画（面板裁切）
const LINE_VERTEX = /* glsl */ `
varying vec2 vUv;
varying float vWorldY;
void main() {
  vUv = uv;
  vec4 w = modelMatrix * vec4(position, 1.0);
  vWorldY = w.y;
  gl_Position = projectionMatrix * viewMatrix * w;
}
`;
const LINE_FRAGMENT = /* glsl */ `
uniform sampler2D map;
uniform sampler2D uBounds;
uniform float uReveal;
uniform float uSettle;
uniform vec3 uColor;
uniform float uCut;
uniform float uCells;
uniform float uOpacity;
uniform float uClipTop;
uniform float uClipBottom;
varying vec2 vUv;
varying float vWorldY;
void main() {
  if (vUv.x * uCells > uCut || vWorldY > uClipTop || vWorldY < uClipBottom) discard;
  // 每列存本字素的左右边界。窄笔画从字心展开，字间位置固定，不会切到相邻字。
  vec4 span = texture2D(uBounds, vec2(vUv.x, 0.5)) * 255.0;
  float lo = dot(span.rg, vec2(256.0, 1.0));
  float hi = dot(span.ba, vec2(256.0, 1.0));
  float mid = (lo + hi) * 0.5;
  float settled = smoothstep(0.0, uSettle, uReveal - mid);
  float x = mid + (vUv.x * uCells - mid) / mix(0.34, 1.0, settled);
  if (x < lo || x >= hi || texture2D(map, vec2(x / uCells, vUv.y)).r < 0.5) discard;
  gl_FragColor = vec4(uColor, uOpacity * mix(0.8, 1.0, settled));
  #include <colorspace_fragment>
}
`;

// 说明段的一行：解码前沿（uCut）左边是正文；右边是乱码字，按“格”（平均字宽）各自往下错开、离前沿越远越稀，
// 前沿走近时升回本行（参考片第 24–44 帧：乱码字散在下面几行，随前沿从左到右逐字落定）。网格往下多出 uDrop 像素
const SCRAMBLE_FRAGMENT = /* glsl */ `
uniform sampler2D map;
uniform sampler2D uScramble;
uniform vec3 uColor;
uniform float uCut;
uniform float uCells;
uniform float uScrambleCells;
uniform float uChar;
uniform float uLineH;
uniform float uDrop;
uniform float uSeed;
uniform float uTick;
uniform float uOpacity;
uniform float uClipTop;
uniform float uClipBottom;
varying vec2 vUv;
varying float vWorldY;
// 散列按浮点数的位模式做整数运算（lowbias32）：sin 的精度随显卡不同，软件渲染上整片噪声会变样
uint hashBits(uint x) { x ^= x >> 16u; x *= 0x7feb352du; x ^= x >> 15u; x *= 0x846ca68bu; x ^= x >> 16u; return x; }
float hash(vec2 p) { uvec2 b = floatBitsToUint(p + 0.0); return float(hashBits(b.x ^ hashBits(b.y)) >> 8u) * (1.0 / 16777216.0); }
void main() {
  if (vWorldY > uClipTop || vWorldY < uClipBottom) discard;
  float x = vUv.x * uCells;
  float yt = (1.0 - vUv.y) * (uLineH + uDrop);
  float ink = 0.0;
  if (x <= uCut) {
    if (yt < uLineH) ink = texture2D(map, vec2(vUv.x, 1.0 - yt / uLineH)).r;
  } else {
    float cell = floor(x / uChar);
    float ahead = max(0.0, (cell * uChar - uCut) / uChar);
    // 每格两层乱码，各自往下错开（多半落在前沿下面一两行，少数掉得更深）
    for (int layer = 0; layer < 2; layer++) {
      float sd = uSeed + float(layer) * 51.3;
      float h1 = hash(vec2(cell, sd)), h2 = hash(vec2(sd, cell + 17.0));
      if (h1 > clamp(0.56 - ahead / 72.0, 0.0, 1.0)) continue;
      float ys = yt - floor(h2 * h2 * uDrop * clamp(ahead / 30.0, 0.1, 1.0));
      // 乱码贴图一格一个整字：按格取，不切开字形
      float k = mod(cell + floor(uTick * (1.0 + h2)) + floor(h1 * 7.0) + float(layer) * 3.0, uScrambleCells);
      float sx = (k + (x - cell * uChar) / uChar) / uScrambleCells;
      if (ys >= 0.0 && ys < uLineH) ink = max(ink, texture2D(uScramble, vec2(sx, 1.0 - ys / uLineH)).r);
    }
  }
  if (ink < 0.5) discard;
  gl_FragColor = vec4(uColor, uOpacity);
  #include <colorspace_fragment>
}
`;

const hexOf = (v: unknown, d: string) => (typeof v === 'string' && /^#[0-9a-fA-F]{6}$/.test(v) ? v : d);

const template: TemplateModule = {
  async setup(ctx) {
    const { THREE, stage, params, scene } = ctx;
    const clock = recipeClock(ctx, SEG);
    const fit = num(params.scale, 1) * Math.min(stage.width / 1920, stage.height / 1080);
    const cover = Math.max(stage.width / 1920, stage.height / 1080);
    const gui = createGui(ctx, 1);
    gui.root.scale.setScalar(fit);
    const own: { dispose(): void }[] = [];
    const keep = <T extends { dispose(): void }>(x: T) => (own.push(x), x);

    // ---- 背景和圆窗遮罩（舞台坐标，铺满） ----
    const circles = { uScale: { value: cover }, uSun: { value: new THREE.Vector2(SUN.x, SUN.y) }, uSunR: { value: 0 }, uIris: { value: 0 }, uHalo: { value: 0 }, uAA: { value: 1 / (cover * stage.pixelScale) } };
    const sheet = keep(new THREE.PlaneGeometry(stage.width, stage.height));
    const backdrop = new THREE.Mesh(sheet, keep(new THREE.ShaderMaterial({ uniforms: circles, vertexShader: VERTEX, fragmentShader: BACKDROP, transparent: true, depthWrite: false, depthTest: false })));
    backdrop.position.z = -2000;
    backdrop.renderOrder = -200;
    scene.add(backdrop);
    const mask = new THREE.Mesh(sheet, keep(new THREE.ShaderMaterial({ uniforms: circles, vertexShader: VERTEX, fragmentShader: MASK, colorWrite: false, depthWrite: true })));
    mask.position.z = 1500;
    mask.renderOrder = -100;
    scene.add(mask);

    // ---- 物品 ----
    const id = str(params.result, 'minecraft:netherite_sword').trim();
    const handle = id ? await ctx.resources.item(id, { optional: true }) : null;
    const item = handle ? keep(trackedItem(ctx, handle, { spriteTilt: 45, unit: ITEM_UNIT * fit, thickness: 1.35, shadow: 0, restYaw: 30 })) : null;

    // ---- 文字行 ----
    type Line = { mesh: InstanceType<typeof THREE.Mesh>; cuts: number[]; drop: number; uniforms: { uCut: { value: number }; uReveal: { value: number }; uOpacity: { value: number } } };
    const clipTop = { value: 1e9 }, clipBottom = { value: -1e9 };
    const bodyClip = { top: { value: -BODY.y * fit }, bottom: { value: -(BODY.y + BODY.h) * fit } };
    const plane = keep(new THREE.PlaneGeometry(1, 1));
    const inkTexture = (bmp: { width: number; height: number; data: ArrayLike<number> }) => {
      const w = Math.max(1, bmp.width), h = Math.max(1, bmp.height);
      const pixels = new Uint8Array(w * h);
      // 位图第一行在顶部，贴图第 0 行在底部
      for (let y = 0; y < bmp.height; y++) for (let x = 0; x < bmp.width; x++) pixels[(h - 1 - y) * w + x] = bmp.data[y * bmp.width + x] ? 255 : 0;
      const tex = keep(new THREE.DataTexture(pixels, w, h, THREE.RedFormat));
      tex.magFilter = tex.minFilter = THREE.NearestFilter;
      tex.needsUpdate = true;
      return { tex, w, h };
    };
    const tick = { value: 0 };
    const SCRAMBLE_CHARS = 'abcdefghijklnopqrstuvxyzABCDEFGHIJKLNOPRSTUVXYZ0123456789/<>?!';
    // 原片用窄粗字。字宽单独缩放，测宽、折行、逐字裁切共享同一字重。
    const segments = new Intl.Segmenter('en', { granularity: 'grapheme' });
    const letters = (text: string) => Array.from(segments.segment(text), (part) => part.segment);
    const styleFor = (font: ParamValue | undefined, size: number, scaleX: number) => {
      const selected = fontOf(font);
      const vector = selected.family.startsWith('user:') || selected.family === 'system:sans' || selected.family === 'embedded:sans';
      return { style: { font: selected, size }, unit: size / 2, widthScale: vector ? 0.56 : scaleX };
    };
    /** scramble：乱码往下最多错开多少像素（只给说明段用，0 是普通的逐字打出） */
    const makeLine = (text: string, font: ParamValue | undefined, size: number, color: string, clip: { top: { value: number }; bottom: { value: number } }, scaleX = 0.61, scramble = 0, seed = 0, settle = 120): Line | null => {
      if (!text) return null;
      const { style, unit, widthScale } = styleFor(font, size, scaleX);
      const bmp = ctx.text.rasterize({ text, ...style, cells: 2 });
      const { tex, w, h } = inkTexture(bmp);
      // 第 k 个字打完时露出的宽度（格）：量前 k 个字的墨迹宽度
      const chars = letters(text);
      const cuts = [0, ...chars.map((_, k) => k + 1 === chars.length ? w : ctx.text.rasterize({ text: chars.slice(0, k + 1).join(''), ...style, cells: 2 }).width)];
      const uniforms = {
        map: { value: tex }, uColor: { value: new THREE.Color(color) }, uCut: { value: w }, uReveal: { value: w + 120 }, uSettle: { value: settle }, uCells: { value: w }, uOpacity: { value: 1 },
        uClipTop: clip.top, uClipBottom: clip.bottom,
      };
      if (scramble > 0) {
        // 乱码：同样多个字的随机串（按行号定种子，每次一样）
        const rng = ctx.random(`lore-scramble-${seed}`);
        // 每格放一个随机字（格宽 = 这一行的平均字宽，字居中、宽了就裁掉两边），空格照留
        const cw = Math.max(1, Math.round(w / Math.max(1, chars.length)));
        const n = chars.length;
        const cellBmp = { width: cw * n, height: h, data: new Uint8Array(cw * n * h) };
        chars.forEach((c, k) => {
          if (c === ' ') return;
          const g = ctx.text.rasterize({ text: rng.pick(Array.from(SCRAMBLE_CHARS)), ...style, cells: 2 });
          const ox = Math.floor((cw - g.width) / 2);
          for (let y = 0; y < Math.min(h, g.height); y++) for (let x = 0; x < g.width; x++) {
            const tx = ox + x;
            if (tx >= 0 && tx < cw && g.data[y * g.width + x]) cellBmp.data[y * cellBmp.width + k * cw + tx] = 1;
          }
        });
        const sc = inkTexture(cellBmp);
        const drop = scramble / unit;
        Object.assign(uniforms, {
          uScramble: { value: sc.tex }, uScrambleCells: { value: n }, uChar: { value: w / Math.max(1, n) }, uLineH: { value: h }, uDrop: { value: drop },
          uSeed: { value: seed * 13.7 + 1 }, uTick: tick,
        });
        const mesh = new THREE.Mesh(plane, keep(new THREE.ShaderMaterial({ uniforms, vertexShader: LINE_VERTEX, fragmentShader: SCRAMBLE_FRAGMENT, transparent: true, depthWrite: false })));
        mesh.scale.set(w * unit * widthScale, (h + drop) * unit, 1);
        return { mesh, cuts, drop: scramble, uniforms };
      }
      const spans = new Uint8Array(4 * w);
      for (let k = 1; k < cuts.length; k++) {
        const lo = cuts[k - 1]!, hi = cuts[k]!;
        for (let col = lo; col < Math.min(w, hi); col++) spans.set([lo >>> 8, lo & 255, hi >>> 8, hi & 255], col * 4);
      }
      const bounds = keep(new THREE.DataTexture(spans, w, 1, THREE.RGBAFormat));
      bounds.magFilter = bounds.minFilter = THREE.NearestFilter;
      bounds.needsUpdate = true;
      const mesh = new THREE.Mesh(plane, keep(new THREE.ShaderMaterial({ uniforms: { ...uniforms, uBounds: { value: bounds } }, vertexShader: LINE_VERTEX, fragmentShader: LINE_FRAGMENT, transparent: true, depthWrite: false })));
      mesh.scale.set(w * unit * widthScale, h * unit, 1);
      return { mesh, cuts, drop: 0, uniforms };
    };
    /** 左对齐放一行：x 是左边，y 是这一行的中线（界面坐标） */
    const place = (line: Line | null, parent: InstanceType<typeof THREE.Object3D>, x: number, y: number, z: number, maxWidth = Infinity) => {
      if (!line) return;
      line.mesh.scale.x = Math.min(line.mesh.scale.x, maxWidth);
      line.mesh.position.set(x + line.mesh.scale.x / 2, -y - line.drop / 2, z);
      parent.add(line.mesh);
    };
    const typeTo = (line: Line | null, chars: number) => {
      if (!line) return;
      const n = line.cuts.length - 1;
      const k = Math.min(n, Math.max(0, Math.floor(chars)));
      const cut = line.cuts[k]!;
      line.uniforms.uCut.value = cut;
      line.uniforms.uReveal.value = cut + Math.max(0, chars - k) * (k < n ? line.cuts[k + 1]! - cut : cut / Math.max(1, n));
    };
    /** 按宽度折行：拉丁文按空格断，中日韩按字断 */
    const wrap = (text: string, font: ParamValue | undefined, size: number, maxWidth: number, scaleX = 0.61) => {
      const { style, unit, widthScale } = styleFor(font, size, scaleX);
      const out: string[] = [];
      for (const para of text.split('\n')) {
        const tokens = para.match(/[⺀-鿿豈-﫿＀-￯]|[^\s⺀-鿿豈-﫿＀-￯]+|\s+/g) ?? [];
        let cur = '';
        for (const tok of tokens) {
          const next = cur + tok;
          const width = ctx.text.rasterize({ text: next.trimEnd(), ...style, cells: 2 }).width * unit * widthScale;
          if (width > maxWidth && cur.trim()) { out.push(cur.trimEnd()); cur = tok.trimStart(); } else cur = next;
        }
        if (cur.trim()) out.push(cur.trimEnd());
      }
      return out;
    };

    // ---- 面板 ----
    // 页头和正文独立绘制，翻页时正文被上下两块只写深度的遮罩裁切。
    const panel = gui.quads(2, null, 105);
    panel.rect(0, HEAD.x, HEAD.y, HEAD.w, HEAD.h);
    panel.color(0, '#D50923', 0.86);
    panel.rect(1, HEAD.x + 9, HEAD.y + 56, HEAD.w - 18, HEAD.h - 65);
    panel.color(1, '#620C19', 0.4);
    panel.commit();
    const body = gui.quads(2, null, -40);
    body.rect(0, BODY.x, BODY.y, BODY.w, BODY.h);
    body.color(0, '#DA1025', 0.69);
    body.rect(1, BODY.x + 10, BODY.y + 10, BODY.w - 20, BODY.h - 20);
    body.color(1, '#591526', 0.26);
    body.commit();
    const crop = keep(new THREE.MeshBasicMaterial({ colorWrite: false, depthWrite: true }));
    for (const y of [BODY.y - 325, BODY.y + BODY.h + 325]) {
      const coverPage = new THREE.Mesh(plane, crop);
      coverPage.scale.set(BODY.w, 650, 1);
      coverPage.renderOrder = -90;
      gui.put(coverPage, BODY.x + BODY.w / 2, y, 95);
    }
    // 第一页的分区：标题条、属性区（上浅下深）、说明区；跟着第一页滑
    const page1 = new THREE.Group();
    gui.root.add(page1);
    const zones = gui.quads(4, null, -30);
    page1.add(zones.object);
    zones.rect(0, BODY.x + 10, BODY.y + 10, BODY.w - 20, 57); zones.color(0, '#5A0A10', 0.22);
    zones.rect(1, BODY.x + 10, BODY.y + 75, BODY.w - 20, 245); zones.color(1, '#630A18', 0.29);
    zones.rect(2, BODY.x + 10, BODY.y + 333, BODY.w - 20, 177); zones.color(2, '#420D18', 0.33);
    // 读数区从左到右加深，右侧透出一块弧形暗影。
    const shade = new THREE.Mesh(plane, keep(new THREE.ShaderMaterial({
      uniforms: { uClipTop: bodyClip.top, uClipBottom: bodyClip.bottom },
      vertexShader: LINE_VERTEX, transparent: true, depthWrite: false,
      fragmentShader: `
        varying vec2 vUv;
        varying float vWorldY;
        uniform float uClipTop;
        uniform float uClipBottom;
        void main() {
          if (vWorldY > uClipTop || vWorldY < uClipBottom) discard;
          float r = length((vUv - vec2(0.96, 0.41)) * vec2(1.95, 1.0));
          float a = 0.09 * smoothstep(0.1, 0.86, vUv.x) + 0.31 * (1.0 - smoothstep(0.34, 0.54, r));
          gl_FragColor = vec4(0.029, 0.009, 0.014, a);
          #include <colorspace_fragment>
        }`,
    })));
    shade.position.set(BODY.x + BODY.w / 2, -(BODY.y + 197.5), -25);
    shade.scale.set(BODY.w - 20, 245, 1);
    page1.add(shade);
    zones.commit();
    const corners = gui.quads(4, null, 132);
    const white = '#FFFFFF';

    // 页头：小名字、星级方块、大标题
    const nameLine = makeLine(str(params.name, ''), params.nameFont, 3.95, white, { top: clipTop, bottom: clipBottom });
    place(nameLine, gui.root, HEAD.x + 12, HEAD.y + 28, 120, 231);
    const stars = gui.quads(5, null, 120);
    const rating = ratingOf(num(params.rating, 5));
    for (let i = 0; i < 5; i++) {
      stars.rect(i, HEAD.x + 253 + i * 30, HEAD.y + 16, 23, 23);
      stars.color(i, white, i < rating ? 1 : 0.3);
    }
    stars.commit();
    const titleText = str(params.title, '').trim();
    const title = letters(titleText).map((ch) => ctx.text.create({ text: ch, font: fontOf(params.titleFont), size: 15.3, color: white, align: 'center' }));
    const titleW = title.reduce((w, letter) => w + letter.width, 0);
    const titleFit = Math.min(1, (HEAD.w - 40) / Math.max(1, titleW));
    let titleX = HEAD.x + (HEAD.w - titleW * titleFit) / 2 + 12;
    for (const letter of title) {
      gui.put(letter.object, titleX + letter.width * titleFit / 2, HEAD.y + 125, 120);
      titleX += letter.width * titleFit;
    }

    // 第一页：标题条、四项属性（标签 + 白条读数）、说明段
    const statsHead = makeLine(str(params.statsHeading, ''), params.font, 5.14, white, bodyClip, 0.635);
    place(statsHead, page1, BODY.x + 18, BODY.y + 40, 5, BODY.w - 36);
    const labels = [1, 2, 3, 4].map((i) => makeLine(str(params[`stat${i}`], ''), params.font, 3.52, white, bodyClip, [0.607, 0.681, 0.627, 0.626][i - 1]!, 0, 0, 60));
    labels.forEach((l, i) => place(l, page1, BODY.x + 20, BODY.y + [100, 164, 228, 285][i]!, 5, BODY.w - 40));
    const bars = gui.quads(4, null, 5);
    page1.add(bars.object);
    const scores = [1, 2, 3, 4].map((i) => Math.min(100, Math.max(0, num(params[`score${i}`], 50))));
    const loreFont = params.font;
    // 参考片第 70 帧按字宽量：标题条 365 像素宽、“Attack Damage”172、说明段一个字约 8.6 像素，折行和实际栅格使用相同的横向缩放
    const lore = wrap(str(params.lore, ''), loreFont, 2.56, BODY.w - 36).slice(0, 7).map((t, i) => makeLine(t, loreFont, 2.56, white, bodyClip, 0.61, 110, i));
    lore.forEach((l, i) => place(l, page1, BODY.x + 18, BODY.y + 357 + 20.8 * i, 5, BODY.w - 36));
    const loreStart = lore.reduce<number[]>((acc, l) => [...acc, acc[acc.length - 1]! + (l ? l.cuts.length - 1 : 0)], [0]);

    // 第二页：三段能力说明（左边一道白竖线）、四个图标
    const page2 = new THREE.Group();
    gui.root.add(page2);
    // 参考片第 250 帧：每段字比属性页大（一个字约 14 像素宽），左边起 30，三段第一行中线相隔 137、行距 36.5
    const abilities = [1, 2, 3].map((i) => {
      const scaleX = i === 3 ? 0.61 : 0.621;
      return wrap(str(params[`ability${i}`], ''), params.font, 3.75, BODY.w - 40, scaleX).slice(0, 3).map((t) => makeLine(t, params.font, 3.75, white, bodyClip, scaleX));
    });
    const abilityY = [BODY.y + 46, BODY.y + 182, BODY.y + 319];
    abilities.forEach((lines, i) => lines.forEach((l, j) => place(l, page2, BODY.x + 30, abilityY[i]! + 36.5 * j, 5, BODY.w - 40)));
    const rules = gui.quads(4, null, 4);
    rules.rect(3, BODY.x + 10, BODY.y + 15, BODY.w - 20, 127);
    rules.color(3, '#450613', 0.38);
    page2.add(rules.object);
    const iconStrip = gui.quads(5, null, 2);
    page2.add(iconStrip.object);
    iconStrip.rect(0, BODY.x + 12, BODY.y + 385, BODY.w - 24, 122); iconStrip.color(0, '#3A0508', 0.3);
    // 四个图标格各自跟着图标弹出（参考片没有先摆好的空格）
    for (let i = 0; i < 4; i++) iconStrip.color(i + 1, '#1A0204', 0.65);
    iconStrip.commit();
    const icons = await Promise.all([1, 2, 3, 4].map(async (i) => {
      const sid = str(params[`icon${i}`], '').trim();
      const h = sid ? await ctx.resources.item(sid, { optional: true }) : null;
      if (!h) return null;
      const holder = new THREE.Group();
      const icon = h.single({ view: 'gui', glint: false });
      icon.scale.setScalar(102);
      holder.add(icon);
      holder.position.set(BODY.x + 80 + (i - 1) * 112, -(BODY.y + 447), 10);
      page2.add(holder);
      return holder;
    }));

    // 第三页：九格配方，每格白框、右下角编号
    const page3 = new THREE.Group();
    gui.root.add(page3);
    const slotQuads = gui.quads(45, null, 2);
    page3.add(slotQuads.object);
    const slotItems = await Promise.all(Array.from({ length: 9 }, async (_, k) => {
      const sid = str(params[`slot${k + 1}`], '').trim();
      const h = sid ? await ctx.resources.item(sid, { optional: true }) : null;
      const holder = new THREE.Group();
      const cx = GRID.x + (k % 3 - 1) * GRID.pitch, cy = GRID.y + (Math.floor(k / 3) - 1) * GRID.pitch;
      holder.position.set(cx, -cy, 10);
      page3.add(holder);
      if (h) {
        const icon = h.single({ view: 'gui', glint: false });
        icon.scale.setScalar(GRID.item);
        icon.position.set(-5, 0, 0);
        holder.add(icon);
      }
      const n = ctx.text.create({ text: String(k + 1), font: fontOf(params.numberFont), size: 7.6, color: white, align: 'right' });
      n.object.scale.x = 0.8;
      n.object.position.set(GRID.slot / 2 - 4, -GRID.slot / 2 + 37, GRID.item / 2 + 2);
      holder.add(n.object);
      return holder;
    }));

    // 右上角的小字
    const tag = makeLine(str(params.tag, ''), params.font, 2.8, white, { top: clipTop, bottom: clipBottom });
    if (tag) place(tag, gui.root, 920 - tag.mesh.scale.x, -486, 5);

    clock.cue(CUES.open, 'moveSound', 'moveVolume');
    clock.cue(CUES.seal);
    clock.cue(CUES.page, 'pageSound', 'pageVolume');
    clock.cue(CUES.recipe, 'pageSound', 'pageVolume');
    clock.cue(CUES.close, 'moveSound', 'moveVolume');

    const accent = hexOf(params.barColor, '#FFFFFF');
    return {
      duration: clock.duration, cutTime: null,
      update(t) {
        const { f, frame, visible } = clock.sample(t);
        circles.uSunR.value = sunAt(f);
        circles.uIris.value = frame < 12 ? 0 : irisAt(f);
        circles.uHalo.value = haloAt(f);
        const on = visible && (circles.uSunR.value > 0 || circles.uIris.value > 0);
        backdrop.visible = on;
        mask.visible = on;
        gui.root.visible = on && circles.uIris.value > 0;

        if (item) {
          const blade = bladeAt(f);
          item.update({ ...blade, x: blade.x * fit, y: -blade.y * fit, scale: on && frame >= 12 ? 1 : 0 });
        }

        title.forEach((letter, i) => {
          const sc = headingScaleAt(f, i) * titleFit;
          letter.object.visible = sc > 0;
          letter.object.scale.set(sc, sc, 1);
        });
        // 第一页
        const s1 = page1ShiftAt(f);
        page1.position.y = s1;
        page1.visible = s1 < BODY.h;
        typeTo(statsHead, statTypeAt(f, -1) * 1.4);
        labels.forEach((l, i) => typeTo(l, statTypeAt(f, i)));
        scores.forEach((s, i) => {
          bars.rect(i, BODY.x + 20, BODY.y + [121, 185, 249, 306][i]!, statBarAt(f, i, s), 6);
          bars.color(i, accent, 1);
        });
        bars.commit();
        tick.value = Math.floor(f / 2);
        lore.forEach((l, i) => typeTo(l, loreTypeAt(f) - loreStart[i]!));

        // 第二页
        const s2 = page2ShiftAt(f);
        page2.position.y = s2;
        page2.visible = frame >= 96 && s2 < 517;
        abilities.forEach((lines, i) => {
          let left = abilityTypeAt(f, i);
          for (const l of lines) { typeTo(l, left); left -= l ? l.cuts.length - 1 : 0; }
          const rows = Math.max(1, lines.length);
          const k = Math.min(1, Math.max(0, abilityTypeAt(f, i) / 2));
          rules.rect(i, BODY.x + 10, abilityY[i]! - 24, 8, (36.5 * rows + 17) * k);
          rules.color(i, white, 1);
        });
        rules.commit();
        icons.forEach((h, i) => {
          const k = iconPopAt(f, frame, ICON_START[i]!);
          const cx = BODY.x + 80.5 + i * 112, cy = BODY.y + 447.5;
          iconStrip.rect(i + 1, cx - 48.5 * k, cy - 47.5 * k, 97 * k, 95 * k);
          if (!h) return;
          h.visible = k > 0;
          h.scale.setScalar(k);
        });
        iconStrip.commit();
        iconStrip.setOpacity(Math.min(1, Math.max(0, (f - 96) / 6)));

        // 第三页
        page3.visible = frame >= SLOT_START[0]! - 1;
        page3.position.y = -page3OffsetAt(f);
        slotItems.forEach((h, k) => {
          const p = slotPopAt(f, frame, SLOT_START[k]!);
          h.visible = p > 0;
          h.scale.setScalar(p);
          const cx = GRID.x + (k % 3 - 1) * GRID.pitch, cy = GRID.y + (Math.floor(k / 3) - 1) * GRID.pitch, s = (GRID.slot / 2) * p, l = 3 * p;
          slotQuads.rect(36 + k, cx - s + l, cy - s + l, 2 * (s - l), 2 * (s - l));
          slotQuads.color(36 + k, '#2C080D', 0.39);
          slotQuads.rect(4 * k, cx - s, cy - s, 2 * s, l);
          slotQuads.rect(4 * k + 1, cx - s, cy + s - l, 2 * s, l);
          slotQuads.rect(4 * k + 2, cx - s, cy - s, l, 2 * s);
          slotQuads.rect(4 * k + 3, cx + s - l, cy - s, l, 2 * s);
          for (let j = 0; j < 4; j++) slotQuads.color(4 * k + j, white, 0.85);
        });
        slotQuads.commit();

        const phase = cornerAt(f);
        const hx = HEAD.w * phase, by = 526 * phase;
        const points = [[HEAD.x + hx, HEAD.y - 2], [HEAD.x + HEAD.w - hx, HEAD.y + HEAD.h - 2],
          [BODY.x, BODY.y + 522 - by], [BODY.x + BODY.w, BODY.y - 4 + by]];
        points.forEach(([x, y], i) => { corners.rect(i, x! - CORNER / 2, y! - CORNER / 2, CORNER, CORNER); corners.color(i, white, 1); });
        corners.commit();
      },
      dispose() {
        for (const o of own) o.dispose();
        panel.dispose(); body.dispose(); zones.dispose(); corners.dispose(); stars.dispose(); bars.dispose(); rules.dispose(); iconStrip.dispose(); slotQuads.dispose();
      },
    };
  },
};
export default template;
