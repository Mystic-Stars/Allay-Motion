import type { ItemHandle, ParamValue, SetupContext, TemplateModule } from '@allay/template-sdk';
import { clipGlyph } from '../../_lib/src/clip-glyph';
import { titleGlyph } from './title-glyph';
import { createGui, fontOf, num, str } from '../../_lib/src/gui-kit';
import { recipeClock } from '../../_lib/src/recipe-grid';
import { fanGeometry, roundedRectOutline } from '../../_lib/src/fan-geometry';
import { cardAt, cardBottomBiasAt, cardVisible, CUES, gridLiftAt, gridPose, ingredientScale, nameTrail, PAGE, PAGE2, rarityAt, resultPose, rollAt, SEG, slotCenter, SLOT_SIZE, slotAlphaAt, swapAt, TITLE_Y, titleDropAt, titleLetterAt, titleOpacity, titleXAt } from './layout';

type Group = InstanceType<SetupContext['THREE']['Group']>;
type Object3D = InstanceType<SetupContext['THREE']['Object3D']>;

// 上沿中央先下凹，后半段保持两边的肩部。卡底与内容裁切共用轮廓，y 向下。
const SHAPE = /* glsl */ `
uniform float uW;
uniform float uTop;
uniform float uBottom;
uniform float uR;
uniform float uBite;
uniform float uAA;
varying vec2 vP;
float shape(vec2 p) {
  float cy = (uTop + uBottom) * 0.5;
  float hh = max(0.0, (uBottom - uTop) * 0.5);
  float hw = uW * 0.5;
  float r = min(uR, min(hw, hh));
  if (p.y < cy) r *= 1.0 - 0.72 * smoothstep(-70.0, -20.0, uTop);
  vec2 q = abs(vec2(p.x, p.y - cy)) - vec2(hw, hh) + r;
  float d = length(max(q, 0.0)) + min(max(q.x, q.y), 0.0) - r;
  // 初期下凹部分随深度向两侧扩展。宽度缩小时两肩逐渐向中心靠拢。
  float x = abs(p.x) / max(0.5, hw);
  // 最后几帧肩部也向下收，第 352 帧距中心 70、100、120 px 处分别下降约 16、5、3 px。
  float end = smoothstep(-20.0, 37.0, uTop);
  float falloff = mix(25.5, 21.0, end) * smoothstep(0.09, mix(0.81, 0.83, end), x);
  return max(d, uTop + uBite - falloff - p.y);
}
`;
const VERTEX = /* glsl */ `
varying vec2 vP;
void main() {
  vP = vec2(position.x, -position.y);
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}
`;
const CARD = /* glsl */ `
${SHAPE}
uniform vec3 uColor;
void main() {
  // 第 125、148 帧卡片内棋盘明暗格的红绿通道各差 6，外部差 51。
  float a = 0.878 * clamp(0.5 - shape(vP) / uAA, 0.0, 1.0);
  // 卡片下方一圈淡淡的投影（参考片在棋盘格上看得到）
  float s = 0.16 * (1.0 - smoothstep(-2.0, 6.5, shape(vP - vec2(0.0, 1.4))));
  // 阴影只投到卡片外，避免改变内侧透出的棋盘对比度。
  float A = a + s * smoothstep(-0.5, 1.5, shape(vP));
  if (A < 0.002) discard;
  gl_FragColor = vec4(uColor * a / A, A);
  #include <colorspace_fragment>
}
`;
// 只写深度的遮罩：卡片外面的像素挡住后画的内容（翻页、标题从下沿升上来时被卡片裁掉）
const MASK = /* glsl */ `
${SHAPE}
void main() {
  if (shape(vP) < .1 * uAA) discard;
  gl_FragColor = vec4(0.0);
}
`;
// 黑弧先扫，白弧在同一路径上追赶。参考片按 1280×720 量得一格约 10.67 px，
// 弧线中心比槽中心向右、向下各偏约 2.6 个参考单位。相邻两格在转角连成阶梯。
const ARC = /* glsl */ `
uniform float uLead;
uniform float uHead;
uniform float uTail;
uniform float uDark;
uniform float uWhite;
varying vec2 vP;
void main() {
  vec2 cell = floor((vP - vec2(2.67, 2.5)) / (16.0 / 3.0) + vec2(0.5, 0.0)) + vec2(0.0, 0.5);
  vec2 d = abs(cell);
  // 下半圈在转角多跨一格，上半圈更早向内收。
  float outer = d.y < (cell.y > 0.0 ? 3.0 : 2.0) ? 4.0 : d.y < 4.0 ? 3.0 : 1.0;
  float inner = d.y < 1.0 ? 4.0 : d.y < 2.0 ? 3.0 : d.y < 3.0 ? (cell.y > 0.0 ? 3.0 : 2.0) : 0.0;
  if (d.y > 4.5 || d.x < inner || d.x > outer) discard;
  float a = mod(degrees(atan(cell.y, cell.x)), 360.0);
  if (cell.x == 4.0 && cell.y == -0.5 && uLead < 360.0) a = 0.0;
  if (a < uTail || a > uLead) discard;
  float white = step(a, uHead);
  float alpha = mix(0.87 * uDark, uWhite, white);
  gl_FragColor = vec4(vec3(white), alpha);
  #include <colorspace_fragment>
}
`;

function mixHex(a: string, b: string, k: number) {
  const pa = parseInt(a.slice(1), 16), pb = parseInt(b.slice(1), 16);
  const ch = (s: number) => Math.round(((pa >> s) & 255) * (1 - k) + ((pb >> s) & 255) * k);
  return `#${((ch(16) << 16) | (ch(8) << 8) | ch(0)).toString(16).padStart(6, '0')}`;
}
const hexOf = (v: unknown, d: string) => (typeof v === 'string' && /^#[0-9a-fA-F]{6}$/.test(v) ? v : d);

const template: TemplateModule = {
  async setup(ctx) {
    const { THREE, stage, params } = ctx;
    const clock = recipeClock(ctx, SEG);
    const gui = createGui(ctx, 1);
    const fit = Math.min(num(params.scale, 1) * stage.height / 360, stage.width / 290, stage.height / 290);
    const aa = 1 / (fit * stage.pixelScale);
    const own: { dispose(): void }[] = [];
    const keep = <T extends { dispose(): void }>(x: T) => (own.push(x), x);

    const shapeUniforms = { uW: { value: 222 }, uTop: { value: -108 }, uBottom: { value: 108 }, uR: { value: 22 }, uBite: { value: 0 }, uAA: { value: aa } };
    const card = new THREE.Mesh(keep(new THREE.PlaneGeometry(300, 300)), keep(new THREE.ShaderMaterial({
      uniforms: { ...shapeUniforms, uColor: { value: new THREE.Color(hexOf(params.cardColor, '#1C0A0F')) } },
      vertexShader: VERTEX, fragmentShader: CARD, transparent: true, depthWrite: false, depthTest: false,
    })));
    gui.put(card, 0, 0, -50);
    const mask = new THREE.Mesh(keep(new THREE.PlaneGeometry(4000, 4000)), keep(new THREE.ShaderMaterial({ uniforms: shapeUniforms, vertexShader: VERTEX, fragmentShader: MASK, colorWrite: false, depthWrite: true })));
    mask.renderOrder = -100;
    gui.put(mask, 0, 0, 200);

    const page1 = new THREE.Group();
    const page2 = new THREE.Group();
    gui.put(page1, 0, 0);
    gui.put(page2, 0, 0);
    const at = (g: Group, o: Object3D, x: number, y: number, z: number) => {
      o.position.set(x, -y, z);
      g.add(o);
    };

    // 九格：圆角的半透明浅色方块。混色在线性空间里做：参考片格子 (75,69,69) 叠在卡片 (49,36,39) 上，按合成后的色值校准白色叠层
    const SLOT_OPACITY = 0.042;
    const r = 10, s = SLOT_SIZE / 2;
    const slotGeometry = keep(fanGeometry(THREE, roundedRectOutline(2 * s, 2 * s, r, 4)));
    const slotMaterial = keep(new THREE.MeshBasicMaterial({ color: '#E8CFCF', transparent: true, opacity: SLOT_OPACITY, depthWrite: false }));
    // 九格整组（格子、物品、正中白弧）放进 grid，每帧按 gridLiftAt 上移；标题不在里面
    const grid = new THREE.Group();
    page1.add(grid);
    const slots = Array.from({ length: 9 }, (_, i) => {
      const c = slotCenter(i);
      const slot = new THREE.Mesh(slotGeometry, slotMaterial);
      at(grid, slot, c.x, c.y, -10);
      return slot;
    });

    const handleOf = async (key: string, fallback: string): Promise<ItemHandle | null> => {
      const id = str(params[key], fallback).trim();
      return id ? ctx.resources.item(id, { optional: true }) : null;
    };
    // 参考片的物品比格子略小：末影之眼停稳时外接框约 37、剑约 42 个参考单位
    // 离屏层仅承载真实的物品栏模型。按舞台比例分配分辨率，面板遮罩仍在主场景裁切。
    const icons = keep(ctx.compositions.create({ width: 202 * fit, height: 202 * fit }));
    icons.setEffects({ blur: .94 * fit, glow: .085, glowRadius: 2.6 * fit, shadow: .55, shadowY: -1.3 * fit, shadowRadius: 2.4 * fit });
    const ingredients = new THREE.Group();
    ingredients.scale.setScalar(fit);
    icons.scene.add(ingredients);
    icons.object.scale.setScalar(1 / fit);
    at(grid, icons.object, 0, 0, 10);
    const ITEM = 50, CORE = 50;
    const ring = await handleOf('part', 'minecraft:ender_eye');
    const ringItems = Array.from({ length: 9 }, (_, i) => {
      if (i === 4 || !ring) return null;
      const holder = new THREE.Group();
      const icon = ring.single({ view: 'gui', glint: false });
      icon.scale.setScalar(ITEM);
      // 末影之眼在物品格内偏右下半个纹素；缩放围绕可见图案的中心。
      if (params.part === 'minecraft:ender_eye') icon.position.set(-ITEM / 32, ITEM / 32, 0);
      holder.add(icon);
      const c = slotCenter(i);
      at(ingredients, holder, c.x * .993 - .43, c.y + .26, 0);
      return holder;
    });
    const iconOf = (handle: ItemHandle | null, size: number) => {
      const holder = new THREE.Group();
      if (handle) {
        const icon = handle.single({ view: 'gui', glint: false });
        icon.scale.setScalar(size);
        holder.add(icon);
      }
      return holder;
    };
    const coreHandle = await handleOf('core', 'minecraft:iron_sword');
    const resultHandle = await handleOf('result', 'minecraft:diamond_sword');
    const before = iconOf(coreHandle, CORE);
    at(ingredients, before, 0, -.4, 0);
    const arcUniforms = { uDark: { value: 0 }, uWhite: { value: 0 }, uLead: { value: 0 }, uHead: { value: 0 }, uTail: { value: 0 } };
    const arc = new THREE.Mesh(keep(new THREE.PlaneGeometry(64, 64)), keep(new THREE.ShaderMaterial({ uniforms: arcUniforms, vertexShader: VERTEX, fragmentShader: ARC, transparent: true, depthWrite: false })));
    at(grid, arc, 0, -1.5, 20);

    // 逐字的渐变字：从左到右在两个颜色间过渡，每个字上浅下深，带深色投影
    const word = (text: string, font: ParamValue | undefined, size: number, left: string, right: string, maxWidth: number, role: 'title' | 'name' | 'rarity') => {
      const mirror = role === 'name';
      // 参考片三行字都是粗字：内嵌字加粗，保留字腔，笔画上下沿提亮
      const chars = Array.from(new Intl.Segmenter('en', { granularity: 'grapheme' }).segment(text), (part) => part.segment);
      const n = Math.max(1, chars.filter((c) => c !== ' ').length - 1);
      let k = 0;
      const glyphs = chars.map((ch) => {
        if (ch === ' ') return null;
        const u = k++ / n;
        if (role === 'title') {
          // 以字面暗部定渐变，白色斜面由首页字形单独绘制。
          const progress = u * u * (3 - 2 * u);
          return keep(titleGlyph(ctx, ch, fontOf(font), size, mixHex(left, right, progress), .63 + .56 * u));
        }
        const c = mixHex(left, right, mirror ? 1 - Math.abs(2 * u - 1) : u);
        const top = mixHex(c, '#FFFFFF', mirror ? .16 : 0);
        const bottom = mixHex(c, '#000000', .05);
        return keep(clipGlyph(ctx, { text: ch, size, font: fontOf(font), cells: 2, bevel: true, wideEdge: true, outline: true, thickenY: 1, edgeLight: mirror ? .88 : .65, top, bottom, shadow: { color: mirror ? '#190207' : '#3A2400', offset: 0.68 } }));
      });
      // 粗体自带一格字距。720p 下字面约 35 像素、步距约 41，额外留白会把字面压窄。
      const gap = role === 'title' ? 0 : .48 * size;
      const advance = glyphs.map((g) => (g ? g.width + gap : 4 * size));
      const total = advance.reduce((a, b) => a + b, 0) - gap;
      const sx = Math.min(mirror ? .94 : 1, maxWidth / Math.max(1, total));
      let cursor = -total / 2;
      const placed: { glyph: NonNullable<typeof glyphs[number]>; x: number; i: number; sx: number }[] = [];
      glyphs.forEach((g, i) => {
        if (g) {
          const sy = role === 'rarity' ? .88 : mirror ? 1.05 : .89;
          g.object.scale.set(sx, sy, 1);
          placed.push({ glyph: g, x: (cursor + g.width / 2) * sx, i, sx });
        }
        cursor += advance[i]!;
      });
      return placed;
    };
    const title = word(str(params.title, ''), params.titleFont, 3.05, hexOf(params.titleColor, '#E900F4'), hexOf(params.titleColor2, '#324CF1'), 194.5, 'title');
    for (const { glyph, x } of title) at(page1, glyph.object, x, TITLE_Y, 30);

    // 第二页：名字、红圆盘里的成品、稀有度
    const name = word(str(params.name, ''), params.nameFont, 3, hexOf(params.nameColor, '#E8242A'), hexOf(params.nameColor2, '#FFA22C'), 139, 'name');
    for (const { glyph, x } of name) at(page2, glyph.object, x, PAGE2.name, 30);
    const gold = hexOf(params.rarityColor, '#FFC233');
    const rarity = word(str(params.rarity, ''), params.rarityFont, 1.69, gold, gold, 120, 'rarity');
    for (const { glyph, x } of rarity) at(page2, glyph.object, x, PAGE2.rarity, 30);
    const discColor = hexOf(params.discColor, '#930010');
    // 第 250 帧圆盘左沿外 0–36 px 有一条连续红晕，避免半透明圆叠加后产生同心硬边。
    const disc = new THREE.Mesh(keep(new THREE.PlaneGeometry(128, 128)), keep(new THREE.ShaderMaterial({
      uniforms: { tint: { value: new THREE.Color(discColor) }, radius: { value: PAGE2.discRadius } },
      vertexShader: VERTEX, transparent: true, depthWrite: false,
      fragmentShader: `varying vec2 vP;
        uniform vec3 tint;
        uniform float radius;
        void main() {
          float d = length(vP) - radius;
          float halo = 0.23 * exp(-max(d, 0.0) / 6.4) * (1.0 - smoothstep(16.0, 24.0, d));
          float aa = max(0.01, fwidth(d)) * 0.5;
          gl_FragColor = vec4(tint, mix(1.0, halo, smoothstep(-aa, aa, d)));
          #include <colorspace_fragment>
        }`,
    })));
    at(page2, disc, 0, PAGE2.disc, -6);
    const resultLayer = keep(ctx.compositions.create({ width: 96 * fit, height: 96 * fit }));
    const shown = iconOf(resultHandle, PAGE2.item * fit);
    resultLayer.scene.add(shown);
    // 默认钻石剑在圆盘上受冷色亮光，自选物品保留资源包色相。
    const diamond = params.result === 'minecraft:diamond_sword';
    resultLayer.setEffects({
      blur: .9 * fit, glow: diamond ? .48 : .12, glowRadius: 3.5 * fit,
      brightness: diamond ? .16 : 0, hue: diamond ? 27 : 0, saturation: diamond ? -.21 : 0,
      shadow: .62, shadowY: -1.2 * fit, shadowRadius: 2 * fit,
    });
    at(page2, resultLayer.object, 0, PAGE2.disc, 10);

    for (const f of CUES.pops) clock.cue(f, 'popSound', 'popVolume');
    if (resultHandle) for (const f of CUES.swap) clock.cue(f, 'swapSound', 'swapVolume');
    for (const f of CUES.page) clock.cue(f, 'pageSound', 'pageVolume');
    clock.cue(CUES.close, 'moveSound', 'moveVolume');

    return {
      duration: clock.duration,
      cutTime: null,
      update(t) {
        const { f, frame, visible } = clock.sample(t);
        const c = cardAt(f);
        gui.root.visible = cardVisible(f, frame, visible);
        gui.root.scale.setScalar(fit);
        shapeUniforms.uW.value = c.w;
        shapeUniforms.uTop.value = c.top;
        shapeUniforms.uBottom.value = c.bottom + cardBottomBiasAt(f);
        shapeUniforms.uBite.value = c.bite;
        slotMaterial.opacity = SLOT_OPACITY * slotAlphaAt(f);
        const roll = rollAt(f);
        page1.position.y = -roll;
        const pose = gridPose(f);
        grid.position.y = gridLiftAt(f) - pose.dy;
        grid.scale.setScalar(pose.scale);
        for (const [i, slot] of slots.entries()) {
          slot.scale.set(pose.slotWidth, pose.slotHeight, 1);
          slot.position.y = -slotCenter(i).y * (1 - (1 - pose.slotHeight) * .41);
        }
        page2.position.y = -(roll - PAGE);
        // 第 300–352 帧稀有度行随卡片等比收小，最后只剩两端的字角。
        page2.scale.setScalar(Math.min(1, c.w / 190));
        page2.visible = roll > 0;
        ringItems.forEach((holder, i) => {
          if (!holder) return;
          const k = ingredientScale(f, frame, i);
          holder.visible = k > 0;
          holder.scale.setScalar(k);
        });
        const sw = swapAt(f, frame);
        const k = ingredientScale(f, frame, 4);
        // 白弧扫过以后，首页仍随铁剑下移。成品只在下一张卡的圆盘上显现。
        before.visible = k > 0;
        before.scale.setScalar(k);
        arcUniforms.uDark.value = sw.dark;
        arcUniforms.uLead.value = sw.lead;
        const result = resultPose(f);
        // 先有红盘窄边，再有成品。用帧中心判定首次露出，防止光晕在前一帧漏出。
        disc.visible = frame >= 210 - 1e-6;
        disc.scale.setScalar(result.disc);
        disc.position.y = -(PAGE2.disc + result.dy);
        resultLayer.object.position.y = disc.position.y;
        resultLayer.object.scale.setScalar(result.item / fit);
        resultLayer.object.visible = sw.swapped && frame >= 212 - 1e-6;
        arcUniforms.uWhite.value = sw.white;
        arcUniforms.uHead.value = sw.head;
        arcUniforms.uTail.value = sw.tail;
        arc.visible = sw.lead > sw.tail;
        const drop = titleDropAt(f);
        title.forEach(({ glyph, x }, rank) => {
          const dy = titleLetterAt(f, rank, title.length);
          const baseline = (.93 - glyph.object.scale.y) * 10;
          glyph.setOpacity(titleOpacity(dy));
          glyph.object.position.set(titleXAt(f, x), -(TITLE_Y + baseline + dy + drop), 30);
        });
        name.forEach(({ glyph, x }, rank) => {
          const lag = nameTrail(f, rank, name.length);
          glyph.object.position.set(x * result.disc, -(PAGE2.name + lag), 30);
        });
        rarity.forEach(({ glyph, x, sx }, rank) => {
          const pose = rarityAt(f, rank, rarity.length);
          glyph.setOpacity(pose.opacity);
          glyph.object.scale.set(sx * pose.scale, .945 * pose.scale, 1);
          glyph.object.position.set(x * pose.scale * 1.012, -(PAGE2.rarity + pose.dy - .38), 30);
        });
      },
      dispose() {
        for (const o of own) o.dispose();
      },
    };
  },
};
export default template;
