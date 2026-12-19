// D002 关卡加载 allay.builtin.dungeons-mission-loading（docs/templates/dungeons-mission-loading.md）。转场：
// 全屏的插画渐显并慢慢推近，下方一条由透明到近黑的渐变带，左下是任务名、地区和轮换的提示，右下角的加载图标在转；
// 剪辑点时插画铺满（不透明），退出时先压黑、再连黑一起淡到透明。
// 默认插画在 setup 里按调色板画（layout.ts 的 paintLandscape），用户可以换成自己的图片。只用公开的模板接口。
import type { SetupContext, TemplateInstance, TemplateModule, TextObject } from '@allay/template-sdk';
import { transitionWindows } from '../../_lib/src/timing';
import { coverUv, imageAspect } from '../../_lib/src/channel-image';
import { createGui, fontOf, linesOf, num, rgbOf, str } from '../../_lib/src/gui-kit';
import { refBlock } from '../../_lib/src/dungeons/layout';
import {
  BAND,
  BAND_ALPHA,
  kenBurns,
  layerAlpha,
  MISSION_SIZE,
  MISSION_Y,
  paintLandscape,
  type Palette,
  PALETTES,
  REGION_SIZE,
  REGION_Y,
  SPIN_DOT,
  SPIN_DOTS,
  SPIN_MARGIN,
  SPIN_R,
  spinnerAlpha,
  textBlock,
  TIP_SIZE,
  TIP_Y,
  tipAlphas,
} from './layout';

type Texture = InstanceType<SetupContext['THREE']['Texture']>;

const GOLD = '#F3CD4E';
const ART_W = 640;
const ART_H = 360;

/** 只读引擎的 RGBA8 贴图。全不透明的图沿用单层淡入，读不到像素时保守地垫底。 */
function needsBacking(texture: Texture): boolean {
  const pixels = (texture.image as { data?: unknown } | null)?.data;
  if (!(pixels instanceof Uint8Array)) return true;
  for (let i = 3; i < pixels.length; i += 4) {
    if (pixels[i] !== 255) return true;
  }
  return false;
}

const template: TemplateModule = {
  async setup(ctx: SetupContext): Promise<TemplateInstance> {
    const { stage, params, THREE } = ctx;
    const win = transitionWindows(stage.fps, num(params.inDuration, 0.8), num(params.hold, 3.2), num(params.outDuration, 0.8));
    const phases = { inStart: win.in.start, inEnd: win.in.end, outStart: win.out.start, outEnd: win.out.end, duration: win.duration };

    // ---- 插画：用户的图，或者按调色板画的默认图
    let artTex: Texture | null = null;
    let made: Texture | null = null;
    if (typeof params.art === 'string' && params.art.trim() !== '') artTex = await ctx.resources.texture(params.art, { optional: true, filter: 'linear' });
    if (!artTex) {
      const rng = ctx.random('art');
      const palette = (str(params.palette, 'forest') in PALETTES ? str(params.palette, 'forest') : 'forest') as Palette;
      const data = paintLandscape(ART_W, ART_H, palette, () => rng.range(0, 1));
      // DataTexture 的第一行在下面：把画好的图上下翻过来再交给它
      const flipped = new Uint8Array(data.length);
      for (let y = 0; y < ART_H; y++) flipped.set(data.subarray(y * ART_W * 4, (y + 1) * ART_W * 4), (ART_H - 1 - y) * ART_W * 4);
      made = new THREE.DataTexture(flipped, ART_W, ART_H, THREE.RGBAFormat, THREE.UnsignedByteType);
      made.colorSpace = THREE.SRGBColorSpace;
      made.magFilter = THREE.LinearFilter;
      made.minFilter = THREE.LinearFilter;
      made.generateMipmaps = false;
      made.needsUpdate = true;
      artTex = made;
    }
    const amount = Math.max(0, num(params.push, 0.08));
    const drift = 0.03;
    // 横向挪动也不露边：平面比舞台多出两边的挪动量
    const cover = 1 + 2 * drift;
    const artGeo = new THREE.PlaneGeometry(stage.width * cover, stage.height * cover);
    const [u0, v0, u1, v1] = coverUv(imageAspect(artTex), stage.width / stage.height);
    // PlaneGeometry 的 uv 顺序：左上、右上、左下、右下（v = 1 在上）。整个换掉 uv 属性：
    // 模板的类型面里几何体只有 getAttribute/setAttribute，取出来的属性没有 setXY
    artGeo.setAttribute('uv', new THREE.BufferAttribute(new Float32Array([u0, 1 - v0, u1, 1 - v0, u0, 1 - v1, u1, 1 - v1]), 2));
    const artMat = new THREE.MeshBasicMaterial({ map: artTex, transparent: true, depthWrite: false });
    const art = new THREE.Mesh(artGeo, artMat);
    art.position.z = 0;
    ctx.scene.add(art);

    // ---- 下方的渐变带（一列竖的 alpha 渐变）和退出时的黑幕
    const bandN = 64;
    const bandData = new Uint8Array(bandN * 4);
    for (let i = 0; i < bandN; i++) {
      // i = 0 是贴图最下面一行
      const f = 1 - i / (bandN - 1);
      bandData.set([8, 8, 12, Math.round(255 * BAND_ALPHA * Math.pow(f, 1.6))], i * 4);
    }
    const bandTex = new THREE.DataTexture(bandData, 1, bandN, THREE.RGBAFormat, THREE.UnsignedByteType);
    bandTex.magFilter = THREE.LinearFilter;
    bandTex.minFilter = THREE.LinearFilter;
    bandTex.generateMipmaps = false;
    bandTex.needsUpdate = true;
    const bandH = stage.height * BAND;
    const bandGeo = new THREE.PlaneGeometry(stage.width, bandH);
    const bandMat = new THREE.MeshBasicMaterial({ map: bandTex, transparent: true, depthWrite: false });
    const band = new THREE.Mesh(bandGeo, bandMat);
    band.position.set(0, -stage.height / 2 + bandH / 2, 0.1);
    ctx.scene.add(band);
    const blackGeo = new THREE.PlaneGeometry(stage.width, stage.height);
    const blackMat = new THREE.MeshBasicMaterial({ color: 0x000000, transparent: true, depthWrite: false });
    const black = new THREE.Mesh(blackGeo, blackMat);
    black.position.z = 3;
    ctx.scene.add(black);

    // 插画材质的不透明度还会乘贴图的 alpha。透明图在后面垫黑底，与退出黑幕共用全屏几何体。
    const backingMat = !made && needsBacking(artTex) ? blackMat.clone() : null;
    if (backingMat) {
      const backing = new THREE.Mesh(blackGeo, backingMat);
      backing.position.z = -1;
      ctx.scene.add(backing);
    }

    // ---- 文字
    const scale = num(params.scale, 1);
    const tb = textBlock(stage, scale);
    const k = tb.k;
    const gui = createGui(ctx, k);
    gui.root.position.set(tb.x(0), tb.y(0), 1);
    const texts: TextObject[] = [];
    const add = (text: string, size: number, color: string, font: ReturnType<typeof fontOf>, y: number) => {
      if (!text.trim()) return null;
      const o = ctx.text.create({ text, size: size * k, color, align: 'left', font, maxWidth: 1100 * k });
      gui.putText(o, 0, y, 0.2);
      texts.push(o);
      return o;
    };
    add(str(params.mission, ''), MISSION_SIZE, rgbOf(params.missionColor, '#FFFFFF'), fontOf(params.missionFont), MISSION_Y);
    add(str(params.region, ''), REGION_SIZE, rgbOf(params.regionColor, GOLD), fontOf(params.regionFont), REGION_Y);
    const tipFont = fontOf(params.tipFont);
    const tipColor = rgbOf(params.tipColor, '#E6E6E6');
    const tips = linesOf(params.tips, 8)
      .map((s) => add(s, TIP_SIZE, tipColor, tipFont, TIP_Y))
      .filter((o): o is TextObject => o !== null);
    const tipInterval = num(params.tipInterval, 2.4);

    // ---- 加载图标：一圈方块，右下角
    const spinOn = str(params.spinner, 'dots') !== 'none';
    const sb = refBlock(stage, SPIN_MARGIN * 2, SPIN_MARGIN * 2, { anchor: 'bottomRight', scale: k });
    const sgui = createGui(ctx, sb.k);
    sgui.root.position.set(sb.x(0), sb.y(0), 1.5);
    const dots = sgui.quads(SPIN_DOTS, null, 0);
    const spinColor = rgbOf(params.spinnerColor, '#FFFFFF');

    return {
      duration: win.duration,
      cutTime: win.cutTime,
      update(t: number) {
        const la = layerAlpha(t, phases);
        const kb = kenBurns(t, win.duration, amount, drift);
        art.scale.setScalar(kb.scale);
        art.position.x = kb.dx * stage.width;
        artMat.opacity = la.art;
        if (backingMat) backingMat.opacity = la.art;
        bandMat.opacity = la.art;
        blackMat.opacity = la.black;
        // 文字和图标跟着插画进来；压黑时被黑幕盖住
        const ta = la.art;
        const tipA = tipAlphas(t, tips.length, win.in.start, tipInterval);
        for (const o of texts) o.setOpacity(ta);
        tips.forEach((o, i) => o.setOpacity(ta * (tipA[i] ?? 0)));
        if (spinOn) {
          for (let i = 0; i < SPIN_DOTS; i++) {
            const ang = (i / SPIN_DOTS) * Math.PI * 2;
            const cx = SPIN_MARGIN + Math.sin(ang) * SPIN_R;
            const cy = SPIN_MARGIN - Math.cos(ang) * SPIN_R;
            dots.rect(i, cx - SPIN_DOT / 2, cy - SPIN_DOT / 2, SPIN_DOT, SPIN_DOT);
            dots.color(i, spinColor, spinnerAlpha(i, t));
          }
        } else for (let i = 0; i < SPIN_DOTS; i++) dots.hide(i);
        dots.commit();
        dots.setOpacity(ta);
      },
      dispose() {
        artGeo.dispose();
        artMat.dispose();
        made?.dispose();
        bandGeo.dispose();
        bandMat.dispose();
        bandTex.dispose();
        blackGeo.dispose();
        blackMat.dispose();
        backingMat?.dispose();
        dots.dispose();
      },
    };
  },
};

export default template;
