import type { TemplateModule, TextBitmap } from '@allay/template-sdk';
import { bool, fontOf, num, str } from '../../_lib/src/gui-kit';
import { refDurations, refFrameAt, timeAtRef } from '../../_lib/src/ref-track';
import { overlayWindows } from '../../_lib/src/timing';
import { detent, SEG, sliderAt, SPARKLES } from './layout';

const vertexShader = `varying vec2 p;
  void main(){p=position.xy;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}`;
const fragmentShader = `
  varying vec2 p;
  uniform sampler2D first, last;
  uniform vec4 firstBox, lastBox;
  uniform vec2 flareOrigin, glintOrigin;
  uniform vec3 gradient, flare, glint;
  uniform float center, direction, numbered;

  // 直角台阶由两个矩形相交处的缺口决定。正值表示在轮廓外。
  float stepped(vec2 at, vec2 halfSize, vec2 notch) {
    vec2 d = abs(at) - halfSize;
    return max(max(d.x, d.y), min(d.x + notch.x, d.y + notch.y));
  }
  float glyph(vec2 q, vec2 size, sampler2D ink) {
    vec2 uv = vec2(0.5 + q.x / size.x, 0.5 - q.y / size.y);
    if (min(uv.x, uv.y) < 0. || max(uv.x, uv.y) >= 1.) return 0.;
    return texture2D(ink, uv).r;
  }
  vec3 lettering(vec3 c, vec4 box, sampler2D ink) {
    vec2 pos = p - box.xy;
    vec2 size = box.zw;
    float shadow = glyph(pos + vec2(3.55, 3.3), size, ink);
    float rim = glyph(pos - vec2(0.8, 0.82), size, ink);
    c = mix(c, vec3(199., 201., 207.), shadow);
    c = mix(c, vec3(247., 248., 249.), rim);
    return mix(c, vec3(38., 39., 42.), glyph(pos, size, ink));
  }
  float arrow(vec2 q) {
    // 八格宽、七格高。轴几乎贴着中线，箭角的三行各宽两格。
    vec2 cell = q / 5.45;
    float y = abs(cell.y);
    float row = floor(y + 0.5);
    float x = cell.x * direction;
    return float(y < 3.5 && (row == 0. ? abs(x) < 4. : abs(x + row - 3.) < 1.));
  }
  float star(vec2 q, vec3 state) {
    float radius = state.x;
    if (radius < 0.01 || state.y <= 0.) return 0.;
    float a = state.z;
    vec2 v = abs(mat2(cos(a), sin(a), -sin(a), cos(a)) * q) / radius;
    float r = max(v.x, v.y);
    float d = min(v.x, v.y);
    float ray = (1. - smoothstep(0., 1., r)) * 0.085 + 0.022;
    float crossLight = (1. - smoothstep(0.12 * ray, 1.65 * ray, d)) * (1. - smoothstep(0.68, 1., r));
    return state.y * min(1., crossLight + 0.72 * exp(-dot(v, v) * 24.));
  }
  vec3 button(vec2 q) {
    float red = clamp(gradient.x + dot(gradient.yz, q * vec2(1., -1.)), 55., 219.);
    vec3 c = vec3(red + 1.5, 251., 39.);
    // 内缘亮暗沿两个轴衰减，角上保留相交的亮斑。
    float left = smoothstep(31., 43., -q.x);
    float top = smoothstep(22., 31., q.y);
    float right = smoothstep(33., 43., q.x);
    float bottom = smoothstep(17., 32., -q.y);
    c += vec3(65., -2., 65.) * max(left, top);
    c -= vec3(40., 15., 16.) * right;
    c -= vec3(0.38 * red, 27., 17.) * bottom;
    vec2 a = q - vec2(0.15, 0.83);
    c *= 1. - 0.17 * arrow(a + vec2(3., 3.));
    return mix(c, vec3(255.), arrow(a));
  }
  void main() {
    vec2 extent = vec2(203.5, 45.5);
    vec2 corner = vec2(5.5, 5.2);
    float face = stepped(p, extent, corner);
    if (face > 0. && stepped(p + vec2(0., 5.3), extent, corner) > 0.) discard;
    vec3 c = vec3(80., 82., 86.);
    if (face <= 0.) {
      vec2 inner = p - vec2(3.3, -2.55);
      float edge = stepped(inner, extent - vec2(3.3, 2.55), corner);
      c = mix(vec3(231., 233., 241.), vec3(252.), smoothstep(-0.65, 0.65, edge));
      vec2 q = p - vec2(center, 0.);
      if (numbered < 0.5) {
        if (q.x * direction < 0.) c = lettering(c, lastBox, last);
        else c = lettering(c, firstBox, first);
      }
      float handle = stepped(q, vec2(42.65, 30.25), vec2(4.9));
      float shadow = stepped(q + vec2(5.45, 0.), vec2(42.65, 30.25), vec2(4.9));
      c = mix(c, vec3(199., 203., 211.), (1. - smoothstep(-0.7, 0.7, shadow)) * 0.98);
      c = mix(c, button(q), 1. - smoothstep(-0.65, 0.65, handle));
      vec2 mirrored = q * vec2(direction, 1.);
      float glimmer = max(star(mirrored - flareOrigin, flare), star(mirrored - glintOrigin, glint));
      c = mix(c, vec3(255.), glimmer);
    }
    vec3 rgb = clamp(c / 255., 0., 1.);
    gl_FragColor = vec4(mix(rgb / 12.92, pow((rgb + 0.055) / 1.055, vec3(2.4)), step(0.04045, rgb)), 1.);
    #include <colorspace_fragment>
  }`;

// 逐列量正文，去掉行框四周的空白。只在游戏粗体的词间收回至多两列空格。
function captionInk({ data, width, height }: TextBitmap, tighten: boolean) {
  const columns: number[] = [];
  let top = height, bottom = -1;
  for (let x = 0; x < width; x++) {
    let empty = true;
    for (let y = 0; y < height; y++) {
      if (!data[y * width + x]) continue;
      empty = false;
      top = Math.min(top, y);
      bottom = Math.max(bottom, y);
    }
    if (empty) continue;
    const gapStart = columns.length ? columns[columns.length - 1]! + 1 : x;
    const skip = tighten ? Math.min(2, Math.max(0, x - gapStart - 10)) : 0;
    for (let col = gapStart + skip; col <= x; col++) columns.push(col);
  }
  // 无墨时也给着色器一格透明纹理，避免 UV 除零。
  const w = Math.max(1, columns.length), h = Math.max(1, bottom - top + 1);
  const pixels = new Uint8Array(w * h);
  for (let y = top; y <= bottom; y++) {
    for (let x = 0; x < w; x++) pixels[(y - top) * w + x] = data[y * width + columns[x]!]! * 255;
  }
  return { w, h, pixels };
}

const template: TemplateModule = {
  async setup(ctx) {
    const { THREE, stage, params } = ctx;
    const d = refDurations(SEG);
    const win = overlayWindows(stage.fps, num(params.inDuration, d.inDuration), num(params.hold, d.hold), num(params.outDuration, d.outDuration));
    const steps = num(params.steps, 5);
    const from = detent(num(params.from, 0), steps), target = detent(num(params.target, 100), steps);
    const numbered = bool(params.readout, false);
    const separate = numbered || Math.abs(target.index - from.index) !== steps - 1;
    const direction = target.x < from.x ? -1 : 1;
    function mask(key: string, fontKey: string, centerX: number, maxWidth: number) {
      const text = str(params[key], '').trim();
      const font = fontOf(params[fontKey]);
      const gamePhrase = font.family === 'minecraft:default' && font.bold !== false && text.includes(' ');
      const bitmap = text && !separate
        ? ctx.text.rasterize({ text, font: { ...font, bold: font.bold ?? true }, size: 4, cells: 2 })
        : { width: 0, height: 0, data: new Uint8Array(0) };
      const { w, h, pixels } = captionInk(bitmap, gamePhrase);
      const ink = new THREE.DataTexture(pixels, w, h, THREE.RedFormat);
      ink.magFilter = ink.minFilter = THREE.NearestFilter;
      ink.needsUpdate = true;
      // 按墨高对齐。默认粗体词组退回系统字后偏窄，允许横向补足至多 40%。
      // 限制小标点的放大倍数，长句和导入字体等比缩放。
      const k = Math.min(27.5 / Math.max(10, h), maxWidth / w);
      const width = Math.min(maxWidth, w * k * (gamePhrase ? 1.4 : 1));
      return { ink, box: new THREE.Vector4(direction * centerX, 1, width, h * k) };
    }
    const first = mask('label', 'font', 47.5, 224);
    const last = mask('result', 'resultFont', -46.1, 233);
    const center = { value: from.x };
    const gradient = { value: new Float32Array(3) };
    const flare = { value: new Float32Array(3) };
    const glint = { value: new Float32Array(3) };
    const geometry = new THREE.PlaneGeometry(407, 102);
    const material = new THREE.ShaderMaterial({ vertexShader, fragmentShader, uniforms: {
      center, gradient, flare, glint,
      flareOrigin: { value: new THREE.Vector2(SPARKLES[0].x, SPARKLES[0].y) },
      glintOrigin: { value: new THREE.Vector2(SPARKLES[1].x, SPARKLES[1].y) },
      numbered: { value: Number(separate) }, direction: { value: direction },
      first: { value: first.ink }, last: { value: last.ink }, firstBox: { value: first.box }, lastBox: { value: last.box },
    } });
    const root = new THREE.Group();
    ctx.scene.add(root);
    root.add(new THREE.Mesh(geometry, material));
    // 中间档的把手会遮住水平文字。数值模式把标签移到轨道上方，刻度以同一个档位函数定位。
    if (separate) {
      const mark = new THREE.PlaneGeometry(3, 10);
      const ink = new THREE.MeshBasicMaterial({ color: 0xffffff });
      for (let i = 0; numbered && i < steps; i++) {
        const tick = new THREE.Mesh(mark, ink);
        tick.position.set(detent(i * 100 / (steps - 1), steps).x, -55, 1);
        root.add(tick);
      }
      const labels = [from, target].map(({ percent }, i) => {
        const key = i ? 'result' : 'label';
        const label = str(params[key], '').trim();
        const text = ctx.text.create({ text: numbered ? `${label} ${percent}%`.trim() : label || ' ', size: 3.8, align: 'center', font: { ...fontOf(params[i ? 'resultFont' : 'font']), shadow: true } });
        text.object.scale.setScalar(Math.min(1, 390 / Math.max(1, text.width)));
        text.object.position.set(0, 74, 1);
        root.add(text.object);
        return text;
      });
      return runtime((f) => {
        labels[0]!.object.visible = f < 71 - 1e-6;
        labels[1]!.object.visible = !labels[0]!.object.visible;
      }, () => { mark.dispose(); ink.dispose(); });
    }
    return runtime();

    function runtime(setLabel?: (f: number) => void, cleanup?: () => void) {
      const fit = Math.min(3 * num(params.scale, 1), stage.width * 0.88 / 407);
      for (const f of [10, 71, 177]) {
        const sound = params[f === 71 ? 'sound' : 'moveSound'];
        if (typeof sound === 'string') ctx.audio.cue(sound, timeAtRef(f, win, SEG), { gain: num(params[f === 71 ? 'volume' : 'moveVolume'], 0.3) });
      }
      return {
        duration: win.duration, cutTime: null,
        update(t: number) {
          const f = refFrameAt(t, win, SEG);
          const pose = sliderAt(f, from.x, target.x);
          center.value = pose.x;
          gradient.value.set([pose.red, pose.gradientX, pose.gradientY]);
          flare.value.set([pose.flare.radius, pose.flare.opacity, pose.flare.angle]);
          glint.value.set([pose.glint.radius, pose.glint.opacity, pose.glint.angle]);
          root.visible = Math.min(t, win.duration - t) * stage.fps > 0.5;
          root.scale.setScalar(fit * pose.scale);
          root.rotation.z = pose.angle;
          root.position.set(pose.shift * fit, pose.lift * fit, 0);
          setLabel?.(refFrameAt(Math.round(t * stage.fps) / stage.fps, win, SEG));
        },
        dispose() { cleanup?.(); geometry.dispose(); material.dispose(); first.ink.dispose(); last.ink.dispose(); },
      };
    }
  },
};
export default template;
