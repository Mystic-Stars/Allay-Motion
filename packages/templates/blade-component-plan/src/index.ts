import type { ParamValue, SetupContext, TemplateModule } from '@allay/template-sdk';
import { clipGlyph, type ClipGlyph } from '../../_lib/src/clip-glyph';
import { materialCopies } from '../../_lib/src/material-copies';
import { TONE, tintDirection, toned } from './tone';
import { alphaOf, createGui, fontOf, num, rgbOf, str } from '../../_lib/src/gui-kit';
import { trackedItem } from '../../_lib/src/item-track';
import { recipeClock, recipeInk } from '../../_lib/src/recipe-grid';
import {
  blockAt, bowLift, itemScaleAt, BOX, boxAt, charAt, CUES, focusOffset, FRAME, frameAt, irisAt, ITEM, letterAt, saturationAt, SEG, shiftAt, SLOT_START,
  LINK_Y, slotPopAt, starAt, starBarAt, STAR_ROWS, STARS, starFill, SUBTITLE, TABLE, tableAt, TITLE,
} from './layout';

type Object3D = InstanceType<SetupContext['THREE']['Object3D']>;
type Material = InstanceType<SetupContext['THREE']['Material']>;

// 底图和遮罩共用：舞台坐标按“铺满”换成参考单位（y 向下），圆形开合，圆边按马赛克格子取整
const COVERAGE = /* glsl */ `
// 60 列、60 行在横屏下是 32×18，不能用正方形的纹理采样格兼作圆窗遮罩。
float windowAlpha(vec2 p,float r) {
  vec2 size=vec2(32.,18.);
  vec2 center=(floor(p/size)+.5)*size;
  float d=length(center);
  float w=length(size*center/max(1.,d));
  return clamp(.5+(r-d)/w,0.,1.);
}`;
const IRIS = /* glsl */ `
uniform float uScale;
uniform float uRadius;
uniform float uBlock;
${COVERAGE}
varying vec2 vP;
vec2 cell(vec2 p) { return uBlock > 1.0 ? (floor(p / uBlock) + 0.5) * uBlock : p; }

`;
const VERTEX = /* glsl */ `
uniform float uScale;
varying vec2 vP;
void main() {
  vP = vec2(position.x, -position.y) / uScale;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}
`;
// 紫色的虚化底：参考片是一幅失焦的方块场景——横向的层、大小不一的方块团、零星的亮紫晶簇和几处暗窗洞，
// 这里用边缘柔化的方块噪声（每格一个值，格边按 smoothstep 过渡，像镜头失焦）原创拼出同样的结构，四周压暗；开合时一格一格（马赛克）
const BACKDROP = /* glsl */ `
${IRIS}
uniform vec3 uDark;
uniform vec3 uMid;
uniform vec3 uGlow;
${TONE}
// 散列按浮点数的位模式做整数运算（lowbias32）：sin 的精度随显卡不同，软件渲染上整片噪声会变样
uint hashBits(uint x) { x ^= x >> 16u; x *= 0x7feb352du; x ^= x >> 15u; x *= 0x846ca68bu; x ^= x >> 16u; return x; }
float hash(vec2 p) { uvec2 b = floatBitsToUint(p + 0.0); return float(hashBits(b.x ^ hashBits(b.y)) >> 8u) * (1.0 / 16777216.0); }
float noise(vec2 p) {
  vec2 i = floor(p), f = fract(p);
  vec2 u = f * f * (3.0 - 2.0 * f);
  return mix(mix(hash(i), hash(i + vec2(1.0, 0.0)), u.x), mix(hash(i + vec2(0.0, 1.0)), hash(i + vec2(1.0, 1.0)), u.x), u.y);
}
// 方块噪声：格内一个值，格边约四分之三宽度内过渡（失焦得很厉害的方块边）
float blk(vec2 p) {
  vec2 i = floor(p), f = fract(p);
  vec2 u = smoothstep(0.12, 0.88, f);
  return mix(mix(hash(i), hash(i + vec2(1.0, 0.0)), u.x), mix(hash(i + vec2(0.0, 1.0)), hash(i + vec2(1.0, 1.0)), u.x), u.y);
}
float fbm(vec2 p) {
  float v = 0.0, a = 0.5;
  for (int i = 0; i < 4; i++) { v += a * noise(p); p = p * 2.07 + vec2(11.0, 5.0); a *= 0.5; }
  return v;
}
// 在 640×360 的取景框内定位虚焦的窗格和亮带。边沿的过渡宽度独立于窗口尺寸。
float softBox(vec2 p, vec2 center, vec2 halfSize, float blur) {
  vec2 edge = abs(p - center) - halfSize;
  vec2 weight = 1. - smoothstep(vec2(-blur), vec2(blur), edge);
  return weight.x * weight.y;
}
float cluster(vec2 p, vec2 center, vec2 radius) {
  vec2 v = (p - center) / radius;
  return exp(-dot(v, v));
}
void main() {
  float a = windowAlpha(vP,uRadius);
  if (a <= 0.0) discard;
  vec2 q = cell(vP);
  // 层：一条条 170 高的横带，带内按 260 宽分段；再叠 130 见方的方块团和一层大尺度起伏，对比都压得很低
  float n = 0.4 * blk(q / vec2(260.0, 170.0) + vec2(2.3, 7.1)) + 0.25 * blk(q / 130.0 + vec2(5.7, 1.9)) + 0.35 * fbm(q / 360.0 + vec2(2.3, 7.1));
  vec2 p = q / 3. + vec2(320., 180.);
  float grain = fbm(p / 28. + 2.7);
  vec3 c = mix(uDark, uMid, smoothstep(.12, .64, n)) * (.74 + .55 * grain);
  // 第 90 帧能看到左侧的深窗、底部横梁和右侧的台阶，透视方向在中间转折。
  float shelf = p.y + min(p.x - 390., 0.) * .097 - max(p.x - 420., 0.) * .19;
  // 左窗上方是窄横梁，右下台阶在折角处留下透光的竖缝。
  c *= 1. - .76 * softBox(p, vec2(222., 155.), vec2(79., 33.), 13.);
  c *= 1. - .64 * softBox(p, vec2(245., 87.), vec2(51., 7.), 9.);
  c *= 1. - .44 * softBox(vec2(p.x, shelf), vec2(320., 284.), vec2(351., 9.), 8.);
  c *= 1. - .87 * softBox(p, vec2(102., 253.), vec2(20., 10.), 12.);
  c *= 1. - .94 * softBox(p, vec2(573., 137.), vec2(30., 25.), 10.);
  c *= 1. - .56 * softBox(p, vec2(585., 189.), vec2(19., 30.), 15.);
  c *= 1. - .52 * softBox(p, vec2(475., 169.), vec2(21., 60.), 12.);
  c += uMid * (.57 * softBox(p, vec2(61., 104.), vec2(11., 37.), 15.)
    + .52 * softBox(p, vec2(452., 316.), vec2(11., 34.), 10.)
    + .38 * softBox(p, vec2(525., 268.), vec2(46., 13.), 9.));
  c += uMid * (.42 * softBox(p, vec2(255., 108.), vec2(110., 9.), 11.)
    + .48 * softBox(p, vec2(160., 240.), vec2(39., 25.), 11.)
    + .54 * softBox(p, vec2(520., 244.), vec2(50., 25.), 13.));
  // 光团由柔边块和低频雾光叠出，最亮的两处在左上角和展示框右上方。
  float sparkle = blk((p + vec2(7., 13.)) / 22.);
  float glow = .84 * cluster(p, vec2(183., 20.), vec2(45., 36.))
    + 1.05 * cluster(p, vec2(367., 159.), vec2(46., 57.))
    + .32 * cluster(p, vec2(519., 78.), vec2(46., 28.))
    + .71 * cluster(p, vec2(553., 197.), vec2(30., 42.))
    + .52 * cluster(p, vec2(353., 336.), vec2(49., 28.))
    + .25 * cluster(p, vec2(215., 353.), vec2(37., 28.));
  float streak = .4 * cluster(p, vec2(54., 89.), vec2(14., 18.))
    + .31 * cluster(p, vec2(56., 208.), vec2(15., 11.))
    + .57 * softBox(p, vec2(374., 158.), vec2(24., 41.), 20.) * (.38 + .62 * sparkle);
  c = mix(c, uGlow, clamp(glow * (.16 + .54 * sparkle + .39 * grain) + streak, 0., .97));
  // 两侧暗角比上下边缘深。保留右侧台阶的反光和左下横梁上方的亮面。
  float side = smoothstep(174., 320., abs(p.x - 320.));
  float rim = smoothstep(90., 180., abs(p.y - 180.));
  float bounce = cluster(p, vec2(552., 233.), vec2(90., 61.));
  float v = length(q / vec2(1050., 640.));
  c *= (1. - .76 * smoothstep(.67, 1.32, v))
    * (1. - .76 * side * (1. - bounce)) * (1. - .21 * rim)
    * (1. - .33 * cluster(p, vec2(112., 40.), vec2(71., 71.)));
  // f92 横梁下侧比实拍更暗，展台左上和中缝保留紫晶反光。
  c *= 1. - .28 * softBox(vec2(p.x, shelf),vec2(227.,284.),vec2(212.,23.),16.);
  c *= 1. - .27 * cluster(p,vec2(562.,145.),vec2(75.,61.));
  c += uMid * (.52*cluster(p,vec2(225.,24.),vec2(36.,42.))
    + .5*cluster(p,vec2(301.,142.),vec2(52.,34.)));
  c = toneAt(c);
  gl_FragColor = vec4(c, a);
  #include <colorspace_fragment>
}
`;
// 描述框、工单和展品均随退场圆窗收起。开场标题则在圆窗之外独立出场。
const CLOSE = /* glsl */ `
${COVERAGE}
uniform float opening;
uniform vec2 span;
vec4 post(vec2 uv) {
  return texture(sceneColor,uv)*windowAlpha((uv-.5)*span,opening);
}`;

const hexOf = (v: unknown, d: string) => (typeof v === 'string' && /^#[0-9a-fA-F]{6}$/.test(v) ? v : d);
function mixHex(a: string, b: string, k: number) {
  const pa = parseInt(a.slice(1), 16), pb = parseInt(b.slice(1), 16);
  const ch = (s: number) => Math.round(((pa >> s) & 255) * (1 - k) + ((pb >> s) & 255) * k);
  return `#${((ch(16) << 16) | (ch(8) << 8) | ch(0)).toString(16).padStart(6, '0')}`;
}

const ACCENTS = ['#5FE6E6', '#E65FE6', '#8FA8FF', '#FFE45F'];

const template: TemplateModule = {
  async setup(ctx) {
    const { THREE, stage, params, scene } = ctx;
    const clock = recipeClock(ctx, SEG);
    const gui = createGui(ctx, 1);
    const fit = num(params.scale, 1) * Math.min(stage.width / 1920, stage.height / 1080);
    const cover = Math.max(stage.width / 1920, stage.height / 1080);
    const own: { dispose(): void }[] = [];
    const keep = <T extends { dispose(): void }>(x: T) => (own.push(x), x);
    const sat = { value: 1 };
    const strength = num(params.fadeStrength, 1) * alphaOf(params.fadeColor);
    const tint = tintDirection(new THREE.Color(rgbOf(params.fadeColor, '#808080')));
    const uTint = { value: new THREE.Vector3(tint.r, tint.g, tint.b) };

    // ---- 底和遮罩（舞台坐标） ----
    const irisUniforms = { uScale: { value: cover }, uRadius: { value: 0 }, uBlock: { value: 0 } };
    const sheet = keep(new THREE.PlaneGeometry(stage.width, stage.height));
    const backdrop = new THREE.Mesh(sheet, keep(new THREE.ShaderMaterial({
      uniforms: {
        ...irisUniforms, uSat: sat, uTint, uDark: { value: new THREE.Color('#210D2D') }, uMid: { value: new THREE.Color(hexOf(params.backdrop, '#5C3075')) },
        uGlow: { value: new THREE.Color('#DA8BFF') },
      },
      vertexShader: VERTEX, fragmentShader: BACKDROP, transparent: true, depthWrite: false, depthTest: false,
    })));
    backdrop.position.z = -2000;
    backdrop.renderOrder = -200;
    scene.add(backdrop);
    const opening = { value: 0 };
    const close = ctx.post(CLOSE, { opening, span: { value: new THREE.Vector2(stage.width / cover, stage.height / cover) } });

    // ---- 物品 ----
    const id = str(params.result, 'minecraft:bow').trim();
    const handle = id ? await ctx.resources.item(id, { optional: true }) : null;
    const item = handle ? keep(trackedItem(ctx, handle, { spriteTilt: 0, unit: (ITEM.height * 16) / 15 * fit, thickness: 1, shadow: 0.4, shadowOffset: 0.02, restYaw: id === 'minecraft:bow' ? 30 : 24 })) : null;

    // 借原版弓的颜色区分木弓臂与浅色弓弦。只给本次默认展品的副本染色，随后统一褪色。
    if (item && id === 'minecraft:bow' && handle?.kind === 'item') {
      keep(materialCopies(THREE, scene, m => {
        if (!(m instanceof THREE.MeshBasicMaterial) || !m.map || m.color.r === 0) return;
        const before = m.onBeforeCompile.bind(m);
        const key = m.customProgramCacheKey();
        m.onBeforeCompile = (shader, renderer) => {
          before(shader, renderer);
          shader.fragmentShader = shader.fragmentShader.replace('#include <colorspace_fragment>', `
            vec3 wood = gl_FragColor.rgb;
            float grain = smoothstep(.015,.35,wood.r);
            vec3 amethyst = mix(vec3(.055,.012,.10),vec3(.51,.16,.69),grain);
            vec3 glint = mix(amethyst,vec3(.91,.65,.37),smoothstep(.31,.55,wood.r));
            gl_FragColor.rgb = mix(glint,wood,1.-smoothstep(.008,.045,wood.r-wood.b));
            #include <colorspace_fragment>`);
        };
        m.customProgramCacheKey = () => key + '|amethyst-bow';
      }));
    }

    // ---- 展示框、星条、连线（界面坐标，每帧改） ----
    const lines = gui.quads(12, null, 5);
    const starRoot = new THREE.Group();
    gui.put(starRoot, 0, 0);
    const stars = Array.from({ length: 5 }, (_, i) => {
      const fill = starFill(num(params.stars, 4.5), i);
      const star = keep(gui.quads(STAR_ROWS.length * 2, null, 6));
      STAR_ROWS.forEach((width, row) => {
        const half = width * STARS.pixel / 2;
        const y = (row - STAR_ROWS.length / 2) * STARS.pixel;
        star.rect(2 * row, -half, y, half, STARS.pixel);
        star.rect(2 * row + 1, 0, y, half, STARS.pixel);
        star.color(2 * row, '#FFFFFF', fill > 0 ? 1 : .32);
        star.color(2 * row + 1, '#FFFFFF', fill === 1 ? 1 : .32);
      });
      star.commit();
      star.object.position.set((i - 2) * STARS.pitch, 0, 6);
      starRoot.add(star.object);
      return star.object;
    });

    // ---- 描述框：黑底、白边框，两行字逐字打出，最后一个词换色 ----
    const boxQuads = gui.quads(4 * 6, null, 2);
    const boxes = Array.from({ length: 4 }, (_, b) => {
      const right = b >= 2;
      const text = str(params[`desc${b + 1}`], '').trim();
      const accent = str(params[`desc${b + 1}Accent`], '').trim();
      const color = hexOf(params[`desc${b + 1}Color`], ACCENTS[b]!);
      // 逐字排版：按空格分词，超过框宽就换行，最多两行
      const words = [...text.split(/\s+/).filter(Boolean).map((w) => ({ w, accent: false })), ...accent.split(/\s+/).filter(Boolean).map((w) => ({ w, accent: true }))];
      // 只用来量字宽和建字：对齐方式写在各自的 create 里（打包去掉类型后 'left' as const 会变成 string，过不了 checkJs）
      const style = { size: BOX.size, font: fontOf(params.descFont) };
      const space = ctx.text.create({ text: 'a a', ...style }).width - ctx.text.create({ text: 'aa', ...style }).width;
      const maxWidth = BOX.w - 2 * BOX.pad;
      // 英文短介词留在第一行。先按整词折行，再分别约束行宽，长文本不溢出右框。
      const canJoin = (word: string, w: number) => w <= maxWidth || (word === 'in' && w <= 1.12 * maxWidth);
      const rows: { ch: string; accent: boolean; width: number }[][] = [[]];
      let width = 0;
      const charsOf = (w: string, acc: boolean) => Array.from(w).map((ch) => ({ ch, accent: acc, width: ctx.text.create({ text: ch, ...style }).width }));
      for (const { w, accent: acc } of words) {
        const cs = charsOf(w, acc);
        const ww = cs.reduce((a, c) => a + c.width, 0);
        const row = rows[rows.length - 1]!;
        if (row.length && !canJoin(w, width + space + ww) && rows.length < 2) {
          rows.push([...cs]);
          width = ww;
        } else {
          if (row.length) row.push({ ch: ' ', accent: false, width: space });
          row.push(...cs);
          width += (row.length > cs.length ? space : 0) + ww;
        }
      }
      const glyphs: { object: Object3D; scaleX: number; setOpacity(a: number): void; line: 0 | 1; i: number; n: number }[] = [];
      rows.slice(0, 2).forEach((row, line) => {
        const total = row.reduce((a, c) => a + c.width, 0);
        const scaleX = Math.min(1, maxWidth / Math.max(total, 1));
        let cursor = right ? BOX.w / 2 - BOX.pad - total * scaleX : -BOX.w / 2 + BOX.pad;
        const n = row.length;
        row.forEach((c, i) => {
          if (c.ch !== ' ') {
            const t = ctx.text.create({ text: c.ch, ...style, align: 'center', color: c.accent ? color : '#FFFFFF' });
            glyphs.push({ object: t.object, scaleX, setOpacity: (a) => t.setOpacity(a), line: line as 0 | 1, i, n });
            t.object.userData.x = cursor + c.width * scaleX / 2;
            t.object.userData.y = -BOX.h / 2 + 37 + line * BOX.line;
            gui.put(t.object, 0, 0, 8);
          }
          cursor += c.width * scaleX;
        });
      });
      const cx = right ? BOX.x : -BOX.x;
      const cy = b % 2 ? BOX.bottom : BOX.top;
      return { right, glyphs, cx, cy, present: !!(text || accent) };
    });

    // ---- 标题 ----
    const titleLine = (text: string, font: ParamValue | undefined, size: number, maxWidth: number, top: string, bottom: string, shade: string, drop: number, thicken: number, thickenY: number) => {
      const chars = Array.from(text);
      const glyphs = chars.map((ch) => {
        if (ch === ' ') return null;
        // 参考片标题是粗块字（笔画约占字高四分之一），内嵌字加粗后再向右扩 thicken、向下扩 thickenY 个字体像素（大标题只横向扩，免得 G 的缺口被填死）
        const s = { text: ch, size, font: { ...fontOf(font), bold: true }, shadow: null, thicken, thickenY };
        return { face: keep(clipGlyph(ctx, { ...s, top, bottom })), back: keep(clipGlyph(ctx, { ...s, top: shade, bottom: mixHex(shade, '#000000', 0.3) })) };
      });
      const gap = size * .36;
      const advance = glyphs.map((g) => (g ? g.face.width + gap : 4 * size));
      const total = advance.reduce((a, b) => a + b, 0) - gap;
      const sx = Math.min(1, maxWidth / Math.max(1, total));
      let cursor = -total / 2;
      const out: { face: ClipGlyph; back: ClipGlyph; x: number; i: number; h: number }[] = [];
      glyphs.forEach((g, i) => {
        if (g) {
          out.push({ ...g, x: (cursor + g.face.width / 2) * sx, i, h: g.face.height });
          gui.put(g.back.object, 0, 0, 20);
          gui.put(g.face.object, 0, 0, 21);
        }
        cursor += advance[i]!;
      });
      return { out, sx, drop };
    };
    const pink = hexOf(params.subtitleColor, '#F070F0');
    const tan = hexOf(params.titleColor, '#E9C98A');
    const sub = titleLine(str(params.subtitle, ''), params.subtitleFont, SUBTITLE.size, SUBTITLE.maxWidth, mixHex(pink, '#FFFFFF', 0.3), pink, mixHex(pink, '#200020', 0.6), SUBTITLE.drop, 1, 0);
    const title = titleLine(str(params.title, ''), params.titleFont, TITLE.size, TITLE.maxWidth, mixHex(tan, '#FFFFFF', 0.3), mixHex(tan, '#A07030', 0.25), mixHex(tan, '#2A1800', 0.6), TITLE.drop, 1, 0);

    // ---- 合成台 ----
    const tableRoot = new THREE.Group();
    gui.put(tableRoot, TABLE.x, TABLE.y);
    // 暗底：近黑的底板加一圈细亮边。亮边分四条画，不能整块垫在底板下面——半透明的两层在线性空间叠起来会把底板抬成灰色
    const backing = gui.quads(5, null, -5);
    {
      const W = TABLE.backing, H = TABLE.backing, L = 2.5;
      const x0 = TABLE.x - W, y0 = TABLE.y - H;
      backing.rect(0, x0 + L, y0 + L, 2 * W - 2 * L, 2 * H - 2 * L);
      backing.color(0, '#0A0510', 0.9);
      const edges: [number, number, number, number][] = [[x0, y0, 2 * W, L], [x0, y0 + 2 * H - L, 2 * W, L], [x0, y0 + L, L, 2 * H - 2 * L], [x0 + 2 * W - L, y0 + L, L, 2 * H - 2 * L]];
      edges.forEach(([x, y, w, h], i) => { backing.rect(i + 1, x, y, w, h); backing.color(i + 1, '#E6DCF5', 0.85); });
      backing.commit();
    }
    const tableQuads = gui.quads(6 + 9 * 5, null, 0);
    tableRoot.add(tableQuads.object);
    {
      const { rect, slot } = recipeInk(tableQuads);
      const W = TABLE.w / 2, H = TABLE.h / 2;
      rect(-W + 3, -H + 6, TABLE.w + 6, TABLE.h + 6, '#000000');
      tableQuads.color(0, '#000000', .45);
      rect(-W, -H + 12, TABLE.w, TABLE.h - 24, '#000000');
      rect(-W + 12, -H, TABLE.w - 24, TABLE.h, '#000000');
      rect(-W + 7, -H + 7, TABLE.w - 14, TABLE.h - 14, '#FFFFFF');
      rect(-W + 21, -H + 21, TABLE.w - 28, TABLE.h - 28, '#555555');
      rect(-W + 21, -H + 21, TABLE.w - 42, TABLE.h - 42, '#C6C6C6');
      for (let i = 0; i < 9; i++) {
        const cx = (i % 3 - 1) * TABLE.pitch, cy = TABLE.gridY + (Math.floor(i / 3) - 1) * TABLE.pitch;
        slot(cx, cy, TABLE.pitch, 6.5, '#898989');
      }
      tableQuads.commit();
    }
    const label = str(params.tableLabel, '').trim();
    if (label) {
      const t = ctx.text.create({ text: label, size: TABLE.label, font: fontOf(params.descFont), color: '#404040', align: 'left' });
      t.object.position.set(TABLE.labelX, -TABLE.labelY, 4);
      t.object.scale.setScalar(Math.min(1, 3 * TABLE.pitch / Math.max(1, t.width)));
      tableRoot.add(t.object);
    }
    const slotItems = await Promise.all(Array.from({ length: 9 }, async (_, i) => {
      const sid = str(params[`slot${i + 1}`], '').trim();
      const h = sid ? await ctx.resources.item(sid, { optional: true }) : null;
      if (!h) return null;
      const holder = new THREE.Group();
      const icon = h.single({ view: 'gui', glint: false });
      icon.scale.setScalar(TABLE.item);
      holder.add(icon);
      holder.position.set((i % 3 - 1) * TABLE.pitch, -(TABLE.gridY + (Math.floor(i / 3) - 1) * TABLE.pitch), 10);
      tableRoot.add(holder);
      return holder;
    }));

    const link = gui.quads(1, null, 2);

    // 强度为零时完全沿用原材质。其余情况仅给本次实例的副本追加颜色处理。
    const copies = strength > 0 ? keep(materialCopies(THREE, scene, m => {
      const before = m.onBeforeCompile.bind(m);
      const key = m.customProgramCacheKey();
      m.onBeforeCompile = (...[shader, renderer]: Parameters<Material['onBeforeCompile']>) => {
        before(shader, renderer);
        const marker = '#include <colorspace_fragment>';
        if (!shader.fragmentShader.includes(marker)) return;
        shader.uniforms.uSat = sat;
        shader.uniforms.uTint = uTint;
        shader.fragmentShader = TONE + shader.fragmentShader.replace(marker, `gl_FragColor.rgb = toneAt(gl_FragColor.rgb);
${marker}`);
      };
      m.customProgramCacheKey = () => `${key}|allay-tone`;
    })) : null;
    // 标题字是 clipGlyph 自己的着色器：参考片里标题也一起褪色，这里直接把它的上下两色往灰度插
    const glyphMats: { mat: InstanceType<SetupContext['THREE']['ShaderMaterial']>; top: InstanceType<SetupContext['THREE']['Color']>; bottom: InstanceType<SetupContext['THREE']['Color']> }[] = [];
    for (const l of [sub, title]) for (const { face, back } of l.out) for (const g of [face, back]) {
      g.object.traverse((o: Object3D) => {
        if (!(o instanceof THREE.Mesh) || !(o.material instanceof THREE.ShaderMaterial)) return;
        const top = o.material.uniforms.uTop?.value, bottom = o.material.uniforms.uBottom?.value;
        if (top instanceof THREE.Color && bottom instanceof THREE.Color) glyphMats.push({ mat: o.material, top: top.clone(), bottom: bottom.clone() });
      });
    }
    clock.cue(CUES.open, 'moveSound', 'moveVolume');
    for (const f of CUES.stars) clock.cue(f, 'popSound', 'popVolume');
    boxes.forEach((b, i) => { if (b.present) clock.cue(CUES.boxes[i]!, 'popSound', 'popVolume'); });
    clock.cue(CUES.shift, 'moveSound', 'moveVolume');
    clock.cue(CUES.table, 'sound', 'volume');
    clock.cue(CUES.close, 'moveSound', 'moveVolume');

    const poseLine = (l: typeof sub, f: number, y: number, kind: 'sub' | 'title') => {
      for (const { face, back, x, i, h } of l.out) {
        const k = f < (kind === 'sub' ? 46.5 : 55.5) ? 0 : letterAt(f, i, kind);
        const s = 0.35 + 0.65 * k;
        const yy = y + ((1 - s) * h) / 2 + (1 - k) * 40;
        for (const [g, dy, z] of [[face, 0, 21], [back, l.drop, 20]] as const) {
          g.object.visible = k > 0;
          g.object.scale.set(l.sx * s, s, 1);
          g.object.position.set(x + 6, -(yy + dy * s), z);
          g.setOpacity(Math.min(1, k * 2.5));
        }
      }
    };

    return {
      duration: clock.duration,
      cutTime: null,
      update(t) {
        const { f, frame, visible } = clock.sample(t);
        opening.value = irisAt(f);
        irisUniforms.uRadius.value = f < 440 ? opening.value : 1110;
        irisUniforms.uBlock.value = blockAt(f);
        sat.value = 1 - strength * (1 - saturationAt(f));
        for (const g of glyphMats) {
          const u = g.mat.uniforms as Record<string, { value: InstanceType<SetupContext['THREE']['Color']> }>;
          const top = toned(g.top, tint, sat.value), bottom = toned(g.bottom, tint, sat.value);
          u.uTop!.value.setRGB(top.r, top.g, top.b);
          u.uBottom!.value.setRGB(bottom.r, bottom.g, bottom.b);
        }
        const on = visible && f > 28.5 && f < 466.5;
        backdrop.visible = on;
        close.enabled = on && f >= 440;
        gui.root.visible = on;
        gui.root.scale.setScalar(fit);

        // 展品不在 gui.root 下。两组使用同一偏移，圆窗、背景和遮罩留在舞台中心。
        const phase = t * stage.fps;
        const focus = focusOffset(frame, params.motionBlur === false ? 0 : phase - Math.round(phase));
        gui.root.position.set(focus.x * fit, -focus.y * fit, 0);
        const sx = shiftAt(f);
        item?.update({ x: (ITEM.x + sx + focus.x) * fit, y: -(ITEM.y - bowLift(f) + focus.y) * fit, scale: on ? itemScaleAt(f) : 0, tilt: 0, width: 1 });

        // 展示框、星条
        const fx = FRAME.x + sx, fy = FRAME.y;
        const fr = frameAt(f);
        const W = FRAME.w / 2, H = FRAME.h / 2, lw = FRAME.line, c = FRAME.corner;
        // 顺时针：右边由上往下、下边由右往左、左边由下往上、上边由左往右
        lines.rect(0, fx - W, fy - H - lw / 2, 2 * W * fr.top, lw);
        lines.rect(1, fx + W - lw / 2, fy - H, lw, 2 * H * fr.right);
        lines.rect(2, fx - W - lw / 2, fy + H - 2 * H * fr.left, lw, 2 * H * fr.left);
        lines.rect(3, fx + W - 2 * W * fr.bottom, fy + H - lw / 2, 2 * W * fr.bottom, lw);
        for (let i = 0; i < 4; i++) lines.color(i, '#F2ECFA', .32);
        const pops = [fr.tl, fr.tr, fr.bl, fr.br];
        for (let i = 0; i < 4; i++) {
          const cx = fx + (i % 2 ? W : -W), cy = fy + (i < 2 ? -H : H), s = c * pops[i]!;
          lines.rect(4 + i, cx - s / 2, cy - s / 2, s, s);
          lines.color(4 + i, '#FFFFFF');
        }
        const bar = starBarAt(f);
        const bx = STARS.x + sx, by = STARS.y;
        // 星条只有一圈白边
        lines.rect(8, bx - STARS.w / 2, by - STARS.h / 2, STARS.w * bar, 3);
        lines.rect(9, bx - STARS.w / 2, by + STARS.h / 2 - 3, STARS.w * bar, 3);
        lines.rect(10, bx - STARS.w / 2, by - STARS.h / 2, 3, STARS.h * Math.min(1, bar * 4));
        lines.rect(11, bx + STARS.w / 2 - 3, by - STARS.h / 2, 3, STARS.h * (bar >= 1 ? 1 : 0));
        for (let i = 8; i < 12; i++) lines.color(i, '#F2ECFA', .42);
        lines.commit();
        starRoot.position.set(bx, -by, 0);
        stars.forEach((g, i) => {
          const k = starAt(f, i);
          g.visible = k > 0;
          g.scale.setScalar(k);
        });

        // 描述框
        boxes.forEach((b, i) => {
          const st = boxAt(f, i);
          const x = b.cx + sx, y = b.cy;
          const base = i * 6;
          const w = BOX.w * st.panel;
          const left = b.right ? x + BOX.w / 2 - w : x - BOX.w / 2;
          const a = st.fade * (b.present ? 1 : 0);
          boxQuads.rect(base, left, y - BOX.h / 2, w, BOX.h);
          boxQuads.color(base, '#05020A', 0.86 * a);
          const e = st.border;
          boxQuads.rect(base + 1, x - BOX.w / 2, y - BOX.h / 2, BOX.w * e, 3);
          boxQuads.rect(base + 2, x + BOX.w / 2 - BOX.w * e, y + BOX.h / 2 - 3, BOX.w * e, 3);
          boxQuads.rect(base + 3, x - BOX.w / 2, y - BOX.h / 2, 3, BOX.h * e);
          boxQuads.rect(base + 4, x + BOX.w / 2 - 3, y + BOX.h / 2 - BOX.h * e, 3, BOX.h * e);
          for (let k = 1; k <= 4; k++) boxQuads.color(base + k, '#FFFFFF', 0.9 * a);
          boxQuads.hide(base + 5);
          for (const g of b.glyphs) {
            const k = charAt(st.age, g.line, g.i, g.n) * (st.fade > 0 ? 1 : 0);
            g.object.visible = k > 0 && b.present;
            const growth = .4 + .6 * k;
            g.object.scale.set(g.scaleX * growth, 1.1 * growth, 1);
            g.object.position.set(x + (g.object.userData.x as number), -(y + (g.object.userData.y as number)), 8);
            g.setOpacity(st.fade);
          }
        });
        boxQuads.commit();

        // 合成台
        const tb = tableAt(f);
        tableRoot.visible = tb.scale > 0;
        tableRoot.position.x = tb.x;
        tableRoot.scale.setScalar(tb.scale);
        backing.setOpacity(tb.backing);
        copies?.syncOpacity();
        backing.object.visible = tb.backing > 0;
        slotItems.forEach((holder, i) => {
          if (!holder) return;
          const k = slotPopAt(f, frame, SLOT_START[i]!);
          holder.visible = k > 0;
          holder.scale.setScalar(k);
        });
        const x0 = TABLE.x + TABLE.backing, x1 = fx - W;
        link.rect(0, x0, LINK_Y - 1.5, Math.max(0, x1 - x0) * tb.link, 3);
        link.color(0, '#F2ECFA', .94);
        link.commit();

        poseLine(sub, f, SUBTITLE.y, 'sub');
        poseLine(title, f, TITLE.y, 'title');
      },
      dispose() {
        for (const o of own) o.dispose();
        lines.dispose(); boxQuads.dispose(); backing.dispose(); tableQuads.dispose(); link.dispose();
      },
    };
  },
};
export default template;
