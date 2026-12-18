// 100 旗帜 allay.builtin.banner-unfurl（docs/templates/banner-unfurl.md）。叠加层：横杆从中间往两头伸出来，
// 旗面从顶边往下垂开、落到底轻轻一弹，然后像游戏里那样绕顶边慢慢摆（再加一点布面的起伏）；下面一行字。退出时旗面卷回横杆。
// 旗面的底色和最多 4 层图案、一张自己的图在一个着色器里合成（一次绘制），垂开和摆动都在顶点着色器里按 t 的闭式算。
import type { SetupContext, TemplateInstance, TemplateModule } from '@allay/template-sdk';
import { overlayWindows, progress } from '../../_lib/src/timing';
import { firstTexture, fontOf, num, rgbOf, str } from '../../_lib/src/gui-kit';
import { GLSL_COMPOSITE } from '../../_lib/src/shader-kit';
import { cuePosition } from '../../_lib/src/particle-sprites';
import { containSize, loadImage } from '../../_lib/src/channel-image';
import {
  BANNER_BASE_IDS, BAR_H, BAR_PLAIN, BAR_REGION, bannerLayout, bannerState, CLOTH_ID, CLOTH_START, FACE_REGION, FLAG_H, FLAG_W, gameSwing,
  patternId, regionUv, toPattern, toPosition,
} from './layout';

const VERTEX = /* glsl */ `
uniform float uCloth;
uniform float uTime;
uniform float uWave;
uniform float uSwing;
uniform float uW;
uniform float uH;
varying vec2 vUv;
varying float vShade;
void main() {
  // d：离顶边的比例（0 顶边，1 下沿）。还没垂到的部分收在垂到的那条边上（面积为 0，看不见）
  float d = clamp(-position.y / uH, 0.0, 1.0);
  float dd = min(d, uCloth);
  float ph = 6.2831853 * uTime / 2.5 - d * 2.6;
  // 落到底那一下的过冲：整块稍微拉长一点
  vec3 p = vec3(position.x, -dd * uH * max(1.0, uCloth), 0.0);
  // 布面的起伏：越往下越大
  p.x += uWave * uW * 0.025 * dd * sin(ph);
  p.z += uWave * uH * 0.04 * dd * cos(ph);
  // 绕顶边（x 轴）转一个小角度
  float c = cos(uSwing), s = sin(uSwing);
  p = vec3(p.x, p.y * c - p.z * s, p.y * s + p.z * c);
  float shade = 1.0 - uWave * 0.12 * dd * sin(ph + 0.8);
  // 还在往下垂时，垂到的那条边附近暗一点，像卷着的布
  float band = uCloth < 1.0 ? smoothstep(uCloth - 2.5 / 40.0, uCloth, d) : 0.0;
  vShade = clamp(shade * (1.0 - 0.35 * band), 0.0, 1.2);
  vUv = uv;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(p, 1.0);
}
`;

const FRAGMENT = /* glsl */ `
${GLSL_COMPOSITE}
uniform sampler2D uBase;
uniform float uHasBase;
uniform vec3 uBaseColor;
uniform sampler2D uPat0;
uniform sampler2D uPat1;
uniform sampler2D uPat2;
uniform sampler2D uPat3;
uniform vec4 uPatOn;
uniform vec3 uPatColor0;
uniform vec3 uPatColor1;
uniform vec3 uPatColor2;
uniform vec3 uPatColor3;
uniform sampler2D uImg;
uniform float uHasImg;
uniform vec4 uImgRect;
uniform vec4 uFace;
uniform float uOpacity;
varying vec2 vUv;
varying float vShade;
vec4 layer(sampler2D tex, vec2 uv, vec3 color) {
  vec4 s = texture(tex, uv);
  return pm(s.rgb * color, s.a);
}
void main() {
  // 旗面在贴图里的位置（贴图的 v = 1 是顶部）
  vec2 f = vec2(mix(uFace.x, uFace.z, vUv.x), mix(uFace.y, uFace.w, 1.0 - vUv.y));
  vec2 tuv = vec2(f.x, 1.0 - f.y);
  vec4 c = uHasBase > 0.5 ? layer(uBase, tuv, uBaseColor) : pm(uBaseColor, 1.0);
  if (uPatOn.x > 0.5) c = over(layer(uPat0, tuv, uPatColor0), c);
  if (uPatOn.y > 0.5) c = over(layer(uPat1, tuv, uPatColor1), c);
  if (uPatOn.z > 0.5) c = over(layer(uPat2, tuv, uPatColor2), c);
  if (uPatOn.w > 0.5) c = over(layer(uPat3, tuv, uPatColor3), c);
  if (uHasImg > 0.5) {
    vec2 q = (vUv - uImgRect.xy) / (uImgRect.zw - uImgRect.xy);
    if (q.x >= 0.0 && q.x <= 1.0 && q.y >= 0.0 && q.y <= 1.0) { vec4 s = texture(uImg, q); c = over(pm(s.rgb, s.a), c); }
  }
  vec4 o = straight(c);
  gl_FragColor = vec4(o.rgb * vShade, o.a * uOpacity);
}
`;

const template: TemplateModule = {
  async setup(ctx: SetupContext): Promise<TemplateInstance> {
    const { THREE, stage, params } = ctx;
    const win = overlayWindows(stage.fps, num(params.inDuration, 1.2), num(params.hold, 3.5), num(params.outDuration, 0.8));
    const textValue = str(params.text, '').replace(/\n/g, ' ');
    const hasText = textValue.trim() !== '';
    const L = bannerLayout(stage.width, stage.height, num(params.size, 0.6), toPosition(params.position), hasText);
    const W = FLAG_W * L.px;
    const H = FLAG_H * L.px;
    const wave = Math.max(0, num(params.wave, 1));

    // 透视相机：旗面绕顶边摆的时候下沿离近离远，看得出来
    ctx.setCamera(ctx.createStageCamera({ fov: 30 }));
    const root = new THREE.Group();
    root.position.set(L.cx, L.top, 0);
    ctx.scene.add(root);

    // 贴图：底色、图案（灰度 + alpha 的遮罩，按各自颜色染色）、杆和横杆
    const cloth = await ctx.resources.texture(CLOTH_ID, { optional: true });
    const patterns: { texture: InstanceType<typeof THREE.Texture> | null; color: InstanceType<typeof THREE.Color> }[] = [];
    for (let i = 1; i <= 4; i++) {
      const name = toPattern(params[`pattern${i}`]);
      const texture = name ? await ctx.resources.texture(patternId(name), { optional: true }) : null;
      patterns.push({ texture, color: new THREE.Color(rgbOf(params[`pattern${i}Color`], '#F9FFFE')) });
    }
    const image = await loadImage(ctx, params.image);
    // 自己的图：整张放进旗面，四周空 2 个旗帜像素，偏上放（旗面下半截摆得多）
    let imgRect = new THREE.Vector4(0, 0, 0, 0);
    if (image) {
      const fit = containSize(image.aspect, FLAG_W - 4, FLAG_H * 0.6);
      const u0 = 0.5 - fit.width / FLAG_W / 2;
      const vTop = 1 - 3 / FLAG_H;
      imgRect = new THREE.Vector4(u0, vTop - fit.height / FLAG_H, 1 - u0, vTop);
    }

    const on = (i: number) => (patterns[i]?.texture ? 1 : 0);
    const [fu0, fv0, fu1, fv1] = regionUv(FACE_REGION);
    const uniforms = {
      uCloth: { value: 0 },
      uTime: { value: 0 },
      uWave: { value: wave },
      uSwing: { value: 0 },
      uW: { value: W },
      uH: { value: H },
      uBase: { value: cloth },
      uHasBase: { value: cloth ? 1 : 0 },
      uBaseColor: { value: new THREE.Color(rgbOf(params.baseColor, '#3C44AA')) },
      uPat0: { value: patterns[0]!.texture },
      uPat1: { value: patterns[1]!.texture },
      uPat2: { value: patterns[2]!.texture },
      uPat3: { value: patterns[3]!.texture },
      uPatOn: { value: new THREE.Vector4(on(0), on(1), on(2), on(3)) },
      uPatColor0: { value: patterns[0]!.color },
      uPatColor1: { value: patterns[1]!.color },
      uPatColor2: { value: patterns[2]!.color },
      uPatColor3: { value: patterns[3]!.color },
      uImg: { value: image ? image.texture : null },
      uHasImg: { value: image ? 1 : 0 },
      uImgRect: { value: imgRect },
      uFace: { value: new THREE.Vector4(fu0, fv0, fu1, fv1) },
      uOpacity: { value: 1 },
    };
    const flagGeometry = new THREE.PlaneGeometry(W, H, 1, FLAG_H).translate(0, -H / 2, 0);
    const flagMaterial = new THREE.ShaderMaterial({ uniforms, vertexShader: VERTEX, fragmentShader: FRAGMENT, transparent: true, depthWrite: false, side: THREE.DoubleSide });
    const flag = new THREE.Mesh(flagGeometry, flagMaterial);
    flag.frustumCulled = false;
    root.add(flag);

    // 横杆：banner_base 里横杆的正面；没有贴图时画木头色
    const barTex = (await firstTexture(ctx, BANNER_BASE_IDS))?.texture ?? null;
    const barGeometry = new THREE.BufferGeometry();
    {
      const bw = W / 2;
      const bh = BAR_H * L.px;
      // 左下、右下、右上、左上
      barGeometry.setAttribute('position', new THREE.BufferAttribute(new Float32Array([-bw, 0, 0.5, bw, 0, 0.5, bw, bh, 0.5, -bw, bh, 0.5]), 3));
      const [u0, v0, u1, v1] = regionUv(BAR_REGION);
      barGeometry.setAttribute('uv', new THREE.BufferAttribute(new Float32Array([u0, 1 - v1, u1, 1 - v1, u1, 1 - v0, u0, 1 - v0]), 2));
      barGeometry.setIndex([0, 1, 2, 0, 2, 3]);
    }
    const barMaterial = new THREE.MeshBasicMaterial(barTex ? { map: barTex, transparent: true, alphaTest: 0.5 } : { color: BAR_PLAIN });
    const bar = new THREE.Mesh(barGeometry, barMaterial);
    bar.frustumCulled = false;
    root.add(bar);

    // 文字：一行，比画面宽时整体缩小
    const text = hasText
      ? ctx.text.create({ text: textValue, size: L.textSize, color: rgbOf(params.textColor, '#FFFFFF'), align: 'center', font: { ...fontOf(params.textFont) } })
      : null;
    const textK = text ? Math.min(1, (stage.width * 0.9) / Math.max(1, text.width)) : 1;
    if (text) {
      text.object.scale.setScalar(textK);
      ctx.scene.add(text.object);
    }

    const inSpan = win.in.end - win.in.start;
    if (typeof params.sound === 'string') {
      ctx.audio.cue(params.sound, win.in.start + CLOTH_START * inSpan, { gain: num(params.volume, 0.7), position: cuePosition(stage, L.cx, L.top - H / 2) });
    }

    return {
      duration: win.duration,
      cutTime: null,
      update(t: number) {
        const s = bannerState(progress(t, win.in), progress(t, win.out));
        bar.visible = s.bar > 0;
        bar.scale.set(Math.max(1e-4, s.bar), 1, 1);
        flag.visible = s.cloth > 0 && s.bar > 0;
        uniforms.uCloth.value = Math.min(1.04, Math.max(0, s.cloth));
        uniforms.uTime.value = t;
        uniforms.uSwing.value = gameSwing(t) * wave;
        if (text) {
          text.object.visible = s.text > 0;
          text.object.position.set(L.cx, L.textY + s.textRise * L.px, 1);
          text.setOpacity(s.text);
        }
      },
      dispose() {
        flagGeometry.dispose();
        flagMaterial.dispose();
        barGeometry.dispose();
        barMaterial.dispose();
      },
    };
  },
};

export default template;
