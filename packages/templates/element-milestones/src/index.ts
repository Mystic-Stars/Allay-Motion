// C165 元素里程槽 allay.builtin.element-milestones（docs/templates/element-milestones.md）。
// 一块深紫色的任务条从画面上边滑下来：左边挂一面旗帜，右边任务名和说明一个字一个字冒出来，“EXP”进度条慢慢填满，最后滑回去。
// 节奏按参考片 138 的帧号逐帧量（见 layout.ts）。
// 只用公开的模板接口：THREE 和所有辅助函数都从 ctx 拿，只从 template-sdk 做类型导入（04-templates.md 4.9）。
import type { FontStyle, SetupContext, TemplateInstance, TemplateModule } from '@allay/template-sdk';
import { fontOf, linesOf, num, rgbOf, spaceWidth, str } from '../../_lib/src/gui-kit';
import { enchantmentFont } from '../../_lib/src/enchantment-book';
import { refDurations } from '../../_lib/src/ref-track';
import { overlayWindows } from '../../_lib/src/timing';
import {
  BANNER, BAR, EXP_AT, EXP_ICON, EXP_TEXT, glyphPose, ICONS_AT, NAME_TEXT, PANEL, poseAt,
  RUNES, SEG, sx, sy, TASK_ICON, TASK_TEXT,
} from './layout';

// 以底板左上角为原点，在四个角折回细线。色阶按显示空间取值，再回到线性缓冲。
const PANEL_FACE = /* glsl */ `
varying vec2 st;
void main(){
  vec2 p=st*vec2(990.,257.);
  vec2 q=min(p,vec2(990.,257.)-p);
  if(q.x+q.y<10.)discard;
  float edge=min(q.x,q.y);
  vec2 light=(st-vec2(.71,.12))*vec2(2.25,1.04);
  vec3 c=vec3(17.,6.,20.)+vec3(27.,10.,26.)*exp(-dot(light,light));
  if(edge<4.)c=vec3(12.,4.,14.);
  bool lead=min(q.x,q.y)>15.&&min(q.x,q.y)<19.&&max(q.x,q.y)>34.;
  vec2 d=abs(q-vec2(26.));
  float knot=abs(max(d.x,d.y)-10.);
  float stroke=min(max(abs(q.x-52.),abs(q.y-26.)-9.),max(abs(q.y-52.),abs(q.x-26.)-9.));
  bool corner=max(q.x,q.y)<53.;
  if((!corner && abs(edge-17.)<2.) || (corner && (knot<2. || stroke<2. || lead)))
    c=vec3(103.,27.,105.);
  gl_FragColor=vec4(pow((c/255.+.055)/1.055,vec3(2.4)),1.);
  #include <colorspace_fragment>
}`;
const TRACK_COLOR = 0x544c57;
const PREVIEW_COLOR = 0x3d373e;
// 显示空间匀速变色，进度只改变裁切范围。
const SQUARE = `varying vec2 st;
void main(){
  st=vec2(uv.x,1.-uv.y);
  gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);
}`;
const GRADIENT = `varying vec2 st;
uniform float amount;
void main(){
  float t=st.x*amount;
  vec3 c=mix(vec3(46.,211.,0.),vec3(220.,253.,111.),t);
  c-=vec3(9.,0.,7.)*t*(1.-t)*4.;
  gl_FragColor=vec4(pow((c/255.+.055)/1.055,vec3(2.4)),1.);
  #include <colorspace_fragment>
}`;
const DYES: Record<string, number> = {
  white: 0xffffff, orange: 0xf9801d, magenta: 0xc74ebd, light_blue: 0x3ab3da, yellow: 0xfed83d,
  lime: 0x80c71f, pink: 0xf38baa, gray: 0x474f52, light_gray: 0x9d9d97, cyan: 0x169c9c,
  purple: 0x9817c8, blue: 0x3c44aa, brown: 0x835432, green: 0x5e7c16, red: 0xb02e26, black: 0x1d1d21,
};
// 旗布正面占 64 格图集的第 1–20 列、1–40 行。图案与底布共用坐标和下摆。
const CLOTH = /* glsl */ `
varying vec2 st;
uniform sampler2D fabric,pattern;
uniform vec3 dye,thread;
uniform bool hasFabric,hasPattern;
void main(){
  float row=floor(st.y*13.);
  float halfWidth=.5-max(0.,row-9.)/7.;
  if(abs(st.x-.5)>halfWidth)discard;
  vec2 uv=vec2(1.+20.*st.x,63.-40.*st.y)/64.;
  vec3 c=dye;
  if(hasFabric)c*=mix(vec3(1.),texture2D(fabric,uv).rgb,.14);
  if(hasPattern){
    vec4 symbol=texture2D(pattern,uv);
    c=mix(c,thread*mix(vec3(1.),symbol.rgb,.12),symbol.a);
  }
  gl_FragColor=vec4(c,1.);
  #include <colorspace_fragment>
}`;

interface Glyph {
  object: InstanceType<SetupContext['THREE']['Object3D']>;
  /** 空格也占一个节拍。 */
  ordinal: number;
  scale: number;
  baseline: number;
  height: number;
}

const template: TemplateModule = {
  async setup(ctx: SetupContext): Promise<TemplateInstance> {
    const { THREE, stage, scene, params } = ctx;
    const defaults = refDurations(SEG);
    const win = overlayWindows(stage.fps, num(params.inDuration, defaults.inDuration), num(params.hold, defaults.hold), num(params.outDuration, defaults.outDuration));
    const k = Math.min(stage.height / 1080, stage.width / 1030) * num(params.scale, 1);
    const font = fontOf(params.font);

    const root = new THREE.Group();
    scene.add(root);
    const own: { dispose(): void }[] = [];
    const rect = (l: number, t: number, r: number, b: number, color: number, z: number) => {
      const geo = new THREE.PlaneGeometry(r - l, b - t);
      // 不透明的按远到近排序不可靠：写深度，靠 z 分前后
      const m = new THREE.MeshBasicMaterial({ color });
      own.push(geo, m);
      const mesh = new THREE.Mesh(geo, m);
      mesh.position.set(sx((l + r) / 2), sy((t + b) / 2), z);
      root.add(mesh);
      return mesh;
    };

    const panelGeo = new THREE.PlaneGeometry(PANEL.right - PANEL.left, PANEL.bottom - PANEL.top);
    const panelMat = new THREE.ShaderMaterial({ vertexShader: SQUARE, fragmentShader: PANEL_FACE });
    own.push(panelGeo, panelMat);
    const panel = new THREE.Mesh(panelGeo, panelMat);
    panel.position.set(sx((PANEL.left + PANEL.right) / 2), sy((PANEL.top + PANEL.bottom) / 2), 0);
    root.add(panel);

    // 旗帜实体使用独立着色器，不能交给只接受基础材质的 clip。正视投影直接采样本机旗面。
    const pattern = str(params.bannerPattern, 'skull');
    const [fabric, symbol] = await Promise.all([
      ctx.resources.texture('minecraft:entity/banner/base', { optional: true }),
      pattern === 'none' ? null : ctx.resources.texture(`minecraft:entity/banner/${pattern}`, { optional: true }),
    ]);
    const clothGeo = new THREE.PlaneGeometry(BANNER.width, BANNER.height);
    const clothMat = new THREE.ShaderMaterial({ vertexShader: SQUARE, fragmentShader: CLOTH, uniforms: {
      fabric: { value: fabric }, pattern: { value: symbol }, hasFabric: { value: !!fabric }, hasPattern: { value: !!symbol },
      dye: { value: new THREE.Color(DYES[str(params.bannerColor, 'purple')] ?? 0x9817c8) },
      thread: { value: new THREE.Color(DYES[str(params.patternColor, 'white')] ?? 0xffffff) },
    } });
    const cloth = new THREE.Mesh(clothGeo, clothMat);
    own.push(clothGeo, clothMat);
    cloth.position.set(sx(BANNER.cx), sy(BANNER.top + BANNER.height / 2), 1);
    root.add(cloth);

    // 小图标
    const icons: { mesh: InstanceType<typeof THREE.Mesh>; start: number }[] = [];
    // 写成对象数组（不用元组解构）：打包去掉类型后，复制出来的 template.js 在外部编辑器里照样推得出类型
    const iconSpecs = [
      { key: 'taskIcon', fallback: 'minecraft:block/torch', place: TASK_ICON },
      { key: 'expIcon', fallback: 'minecraft:item/emerald', place: EXP_ICON },
    ];
    for (const { key, fallback, place } of iconSpecs) {
      const id = str(params[key], fallback);
      const tex = id.trim() === '' ? null : await ctx.resources.texture(id, { optional: true });
      if (!tex) continue;
      const geo = new THREE.PlaneGeometry(place.size, place.size);
      const m = new THREE.MeshBasicMaterial({ map: tex, transparent: true, alphaTest: 0.1, depthWrite: false });
      own.push(geo, m);
      const mesh = new THREE.Mesh(geo, m);
      mesh.position.set(sx(place.cx), sy(place.cy), 3);
      root.add(mesh);
      icons.push({ mesh, start: key === 'taskIcon' ? ICONS_AT : EXP_AT });
    }

    // 按字素排版，保留空格的延时。短词保持原字号，长文本限定在各自的栏内。
    const glyphs = (text: string, box: typeof NAME_TEXT | typeof TASK_TEXT | typeof EXP_TEXT, color: string, style: FontStyle, normal: string) => {
      const out: Glyph[] = [];
      const space = spaceWidth(ctx, box.px, style);
      let x = 0;
      const parts = new Intl.Segmenter('en', { granularity: 'grapheme' }).segment(text);
      for (const [index, { segment: ch }] of Array.from(parts).entries()) {
        if (!ch.trim()) {
          x += space * .8;
          continue;
        }
        const t = ctx.text.create({ text: ch, size: box.px, color, align: 'center', font: style });
        const advance = t.width;
        const g = { object: t.object, ordinal: index, scale: 1, baseline: sy(box.cy) - t.height / 2, height: t.height };
        t.object.position.set(x + advance / 2, sy(box.cy), 4);
        t.object.visible = false;
        root.add(t.object);
        out.push(g);
        x += advance;
      }
      const scale = Math.min(text === normal ? 1.35 : 1, box.width / Math.max(1, x - box.px));
      for (const glyph of out) {
        glyph.scale = scale;
        glyph.object.position.x = sx(box.left) + glyph.object.position.x * scale;
      }
      return out;
    };
    const name = glyphs(str(params.name, 'TASK NAME'), NAME_TEXT, rgbOf(params.nameColor, '#FA49FF'),
      { ...font, bold: font.bold || font.family === 'embedded:default' }, 'TASK NAME');
    const line = glyphs(str(params.task, 'TASK GOES HERE'), TASK_TEXT, '#FFFFFF', font, 'TASK GOES HERE');
    const exp = glyphs(str(params.barLabel, 'EXP'), EXP_TEXT, rgbOf(params.barColor, '#80E731'), font, 'EXP');

    // 保留可选字体。自动模式只替换默认样式的纯拉丁字母行，缺任一字形则整行回退。
    const runeFont = await enchantmentFont(ctx, fontOf(params.runeFont));
    const auto = params.autoRunes !== false && runeFont.family === 'embedded:default' && !runeFont.bold
      && !runeFont.italic && !runeFont.shadow && !runeFont.strikethrough && !runeFont.underline && !runeFont.outline;
    for (const [i, l] of linesOf(params.runes, 3).entries()) {
      const chars = Array.from(l.toLowerCase());
      const pitch = Math.min(24, 186 / chars.length);
      const top = RUNES.top + i * (RUNES.px * 8 + RUNES.lineGap);
      const tiles = auto && /^[a-z ]+$/i.test(l)
        ? await Promise.all(chars.map(ch => ch === ' ' ? null : ctx.resources.texture(`minecraft:particle/sga_${ch}`, { optional: true }))) : [];
      if (tiles.length && tiles.every((tex, j) => tex || chars[j] === ' ')) {
        for (const [j, tex] of tiles.entries()) {
          if (!tex) continue;
          const geo = new THREE.PlaneGeometry(pitch, 25);
          const m = new THREE.MeshBasicMaterial({ color: 0x7d0187, map: tex, alphaTest: .1, transparent: true, depthWrite: false });
          const rune = new THREE.Mesh(geo, m);
          own.push(geo, m);
          rune.position.set(sx(RUNES.left + (j + .5) * pitch), sy(top + 12.5), 2);
          root.add(rune);
        }
      } else {
        const t = ctx.text.create({ text: l, size: RUNES.px, color: '#7D0187', align: 'left', font: runeFont });
        t.object.position.set(sx(RUNES.left), sy(top + t.height / 2), 2);
        t.object.scale.x = Math.min(1, 186 / Math.max(1, t.width));
        root.add(t.object);
      }
    }

    // 进度条：底色、深色预览、绿色渐变（显示空间插值）
    rect(BAR.left, BAR.top, BAR.right, BAR.bottom, TRACK_COLOR, 2);
    const preview = rect(BAR.left, BAR.top, BAR.right, BAR.bottom, PREVIEW_COLOR, 2.1);
    const fillGeo = new THREE.PlaneGeometry(1, BAR.bottom - BAR.top);
    const amount = { value: 0 };
    const fillMat = new THREE.ShaderMaterial({ vertexShader: SQUARE, fragmentShader: GRADIENT, uniforms: { amount } });
    own.push(fillGeo, fillMat);
    const fill = new THREE.Mesh(fillGeo, fillMat);
    root.add(fill);
    const width = BAR.right - BAR.left;
    const setBar = (mesh: InstanceType<typeof THREE.Mesh>, p: number, z: number) => {
      mesh.visible = p > 0;
      mesh.scale.x = Math.max(1e-4, p * width) / (mesh === fill ? 1 : width);
      mesh.position.set(sx(BAR.left) + (p * width) / 2, sy((BAR.top + BAR.bottom) / 2), z);
    };

    const showGlyphs = (list: Glyph[], f: number) => {
      for (const g of list) {
        const p = glyphPose(f, g.ordinal, list === name, list === exp);
        g.object.visible = p.y > 0 && p.x > 0;
        g.object.scale.set(g.scale * p.x, p.y, 1);
        g.object.position.y = g.baseline + g.height * p.y / 2;
      }
    };

    return {
      duration: win.duration,
      cutTime: null,
      update(t: number) {
        const p = poseAt(t, win);
        root.visible = p.visible;
        if (!p.visible) return;
        root.scale.setScalar(k);
        const y = stage.height / 2 - (540 - p.lift) * k;
        root.position.set(0, y, 0);
        for (const list of [name, line, exp]) showGlyphs(list, p.frame);
        for (const { mesh, start } of icons) {
          mesh.visible = p.frame >= start;
          mesh.scale.setScalar(Math.max(.01, Math.min(1, .5 + (p.frame - start) * .2)));
        }
        setBar(preview, p.preview, 2.1);
        setBar(fill, p.fill, 2.2);
        amount.value = p.fill;
      },
      dispose() {
        for (const o of own) o.dispose();
        scene.remove(root);
      },
    };
  },
};

export default template;
