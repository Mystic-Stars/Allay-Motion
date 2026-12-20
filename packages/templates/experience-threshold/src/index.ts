import type { SetupContext, TemplateModule } from '@allay/template-sdk';
import { countLabel } from '../../_lib/src/count-label';
import { frameTime } from '../../_lib/src/digit-slots';
import { fontOf, num, rgbOf, str, textAtScale } from '../../_lib/src/gui-kit';
import { refDurations, refFrameAt, timeAtRef } from '../../_lib/src/ref-track';
import { overlayWindows } from '../../_lib/src/timing';
import { barAt, crossings, FILL_START, FILL_WIDTH, LETTER_PEAK, letterAt, SEG, xpAt } from './layout';

// 坐标原点在徽章中心，y 向下。描边、厚边和投影各有独立的覆盖范围。
const stripShader = `varying vec2 p;
uniform float edge, radius, tip, rise, badgeAngle, labelWidth, labelY, labelAlpha;
uniform vec3 ink;

float stripDistance(vec2 v) {
  float side = max(-v.x - 5. * rise, v.x - max(2. * (1. - rise), edge - 2.));
  float top = abs(v.y) - 7.3 * rise;
  return max(top, side + 3. * step(4.2 * rise, abs(v.y)));
}
void main() {
  vec3 pink = pow(ink, vec3(1. / 2.2));
  vec2 q = p + vec2(0., 0.25);
  float bar = stripDistance(q);
  float badge = radius > 0. ? length(q) - radius : 1000.;
  float outer = min(bar, badge);
  float drop = stripDistance(q - vec2(2.2, 3.8));
  if (radius > 0.) drop = min(drop, length(q - vec2(1.8, 3.4)) - radius);
  float soft = exp(-pow(max(0., outer) / 7.1, 2.)) * 0.41;
  float depth = 1. - smoothstep(-0.45, 0.55, drop);
  float shadow = max(soft, depth * 0.76) * smoothstep(0., 12., edge);
  float gap = abs(mod(q.x - 10.55, 29.35) - 14.675);
  float seam = 1. - smoothstep(1., 2.1, gap);
  float level = 1. - smoothstep(-0.7, 0.7, q.x - tip);
  float lit = step(0.1, tip) * level;
  float halo = length(vec2(max(0., q.x - tip), max(0., abs(q.y) - 3.)));
  float reach = exp(-pow(halo / 11., 2.)) * step(0.1, tip) * step(0., q.x);
  float rim = exp(-pow(abs(badge) / 7.6, 2.)) * smoothstep(0., 8., radius);
  vec2 titleGap = max(abs(q - vec2(35. + labelWidth * 0.5, labelY)) - vec2(labelWidth * 0.5, 5.), 0.);
  float title = exp(-dot(titleGap, titleGap) / 91.) * labelAlpha;
  float haze = max(max(rim * 0.28, reach * 0.22), title * 0.23);
  float alpha = shadow + (1. - shadow) * haze;
  vec3 rgb = pink * haze / max(0.001, alpha);
  if (bar <= 0.) {
    float band = smoothstep(1.2, 3.1, abs(q.y));
    float value = (32. + 23. * band) * (1. - 0.46 * seam);
    vec3 empty = vec3(value / 255.);
    vec3 light = pink * (1. - 0.32 * seam);
    light.r *= 1. - 0.14 * smoothstep(1., 4.2, q.y);
    light.b += 0.1 * seam;
    vec3 border = vec3(0.047) + reach * (pink * 0.335 + vec3(0.01, 0.073, 0.05));
    float inside = max(abs(q.y) - rise * 4.4, q.x - edge + 5.);
    rgb = mix(border, mix(empty, light, lit), 1. - smoothstep(-0.45, 0.45, inside));
    alpha = 1.;
  }
  if (radius > 0.) {
    float a = badgeAngle;
    vec2 local = mat2(cos(a), sin(a), -sin(a), cos(a)) * q;
    vec2 cell = (floor(local * 10. / radius) + 0.5) * 0.1;
    float r = length(cell);
    if (r < 0.996) {
      float inner = length(local) / radius;
      float ring = smoothstep(0.79, 0.85, r);
      vec3 center = vec3(0.075, 0.035, 0.12) + pink * (0.095 + 0.29 * pow(inner, 3.));
      center += vec3(0., 0.025, 0.045) * clamp(0.5 - q.y / radius, 0., 1.);
      rgb = mix(center, pink * (0.87 + 0.11 * smoothstep(0.81, 1., r)), ring);
      alpha = 1.;
    }
  }
  vec3 srgb = clamp(rgb, 0., 1.);
  gl_FragColor = vec4(mix(srgb / 12.92, pow((srgb + 0.055) / 1.055, vec3(2.4)), step(0.04045, srgb)), alpha * rise);
  #include <colorspace_fragment>
}`;

const template: TemplateModule = {
  async setup(ctx) {
    const { THREE, params, stage, scene } = ctx;
    const d = refDurations(SEG);
    const win = overlayWindows(stage.fps, num(params.inDuration, d.inDuration), num(params.hold, d.hold), num(params.outDuration, d.outDuration));
    const xp = { level: num(params.level, 4), carry: num(params.carry, 80), gain: num(params.gain, 50), unit: num(params.unit, 100) };
    const levels = params.levels === true;
    const fit = Math.min(num(params.scale, 1) * 3, stage.width / 420, stage.height / 130);
    const root = new THREE.Group();
    scene.add(root);
    const color = rgbOf(params.fill, '#FD00FD');
    // 暗投影有独立的偏移量和透明度。紫色侧边是字面厚度，两层都不再叠加原生阴影。
    const { shadow = true, ...font } = fontOf(params.font);
    const text = str(params.label, '');
    const letters = Array.from(text, (letter) => {
      const group = new THREE.Group();
      const layer = (ink: string) => textAtScale(ctx, { text: letter, size: 2.32, align: 'center', color: ink, font }, fit * LETTER_PEAK);
      const face = layer(color);
      const side = layer('#750878');
      if (shadow) {
        const shade = layer('#240F25');
        shade.object.position.set(3.8, -4.1, 0);
        shade.setOpacity(0.78);
        group.add(shade.object);
      }
      side.object.position.set(1.9, -2.1, 1);
      face.object.position.z = 2;
      group.add(side.object, face.object);
      root.add(group);
      return { group, width: face.width };
    });
    const width = letters.reduce((total, glyph) => total + glyph.width, 0);
    const labelScale = Math.min(1, (levels ? 143 : 277) / Math.max(1, width));
    const uniforms = {
      edge: { value: 0 }, radius: { value: 0 }, tip: { value: 0 }, rise: { value: 0 },
      badgeAngle: { value: 0 }, ink: { value: new THREE.Color(color) },
      labelWidth: { value: width * labelScale }, labelY: { value: 0 }, labelAlpha: { value: 0 },
    };
    const geometry = new THREE.PlaneGeometry(440, 134);
    const material = new THREE.ShaderMaterial({
      transparent: true, depthWrite: false, uniforms,
      vertexShader: `varying vec2 p;
        void main() {
          p = vec2(position.x + 160., -position.y);
          gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.);
        }`,
      fragmentShader: stripShader,
    });
    const strip = new THREE.Mesh(geometry, material);
    strip.position.x = 160;
    root.add(strip);
    const id = str(params.item, 'minecraft:diamond');
    const item = (await ctx.resources.item(id)).single({ view: 'model' });
    // 徽章内的晶体先绕自身短轴露出侧面，再连同徽章转到屏幕的斜上方。
    const gem = new THREE.Group();
    gem.position.set(0, 0.8, 34);
    gem.add(item);
    root.add(gem);
    if (id === 'minecraft:diamond') {
      // 真实物品在长轴法线上的标准差只有 4.05，参考晶体为 5.16。
      // 在物品自身坐标里加宽，旋转时亮面和实体侧壁仍同步运动。
      item.scale.set(1.005, 1.855, 1.42);
      item.position.set(.036, .012, 0);
      item.rotation.y = 0.42;
    } else {
      item.scale.setScalar(1.44);
    }
    // 读数只跟随条身缩放。让计数器按局部尺寸计算字距、右对齐和整行限宽。
    const levelFont = fontOf(params.levelFont);
    const infoCtx: SetupContext = { ...ctx, text: { ...ctx.text, create: opts => textAtScale(ctx, opts, fit) } };
    const rank = levels ? countLabel(infoCtx, 3, levelFont, 2.2, '#FFE761') : null;
    const rest = levels ? countLabel(infoCtx, 2, levelFont, 2, '#FFFFFF') : null;
    const unit = levels ? infoCtx.text.create({ text: `/${xp.unit}`, size: 2, align: 'left', color: '#FFFFFF', font: levelFont }) : null;
    const info = new THREE.Group();
    if (rank && rest && unit) {
      rank.group.position.x = rank.width / 2;
      rest.group.position.x = rank.width + 8 + rest.width / 2;
      unit.object.position.x = rank.width + 8 + rest.width;
      info.add(rank.group, rest.group, unit.object);
      info.position.set(187, 24, 2);
      info.scale.setScalar(Math.min(1, 126 / (unit.object.position.x + unit.width)));
      root.add(info);
    }
    if (typeof params.sound === 'string') {
      const events = levels ? crossings(xp) : [];
      const times = new Set(events.map((f) => Math.ceil(timeAtRef(f, win, SEG) * stage.fps - 1e-7) / stage.fps));
      if (!times.size) times.add(timeAtRef(14, win, SEG));
      for (const time of times) ctx.audio.cue(params.sound, time, { gain: num(params.volume, 0.3) });
    }
    return {
      duration: win.duration, cutTime: null,
      update(t) {
        const f = refFrameAt(t, win, SEG);
        const pose = barAt(f);
        root.visible = f > 1.5 && pose.scale > 0 && Math.min(t, win.duration - t) * stage.fps > 0.5;
        if (!root.visible) return;
        root.scale.setScalar(fit * pose.scale);
        root.position.x = (pose.centerX - 320) * fit;
        uniforms.radius.value = pose.radius;
        uniforms.edge.value = pose.edge;
        uniforms.rise.value = Math.min(1, (f - 1.5) / 3.5);
        uniforms.badgeAngle.value = pose.tilt - Math.PI / 4;
        const value = xpAt(refFrameAt(frameTime(t, stage.fps), win, SEG), xp);
        const fraction = levels ? value.remainder / xp.unit : pose.progress;
        uniforms.tip.value = fraction > 0 ? FILL_START - 159 + FILL_WIDTH * fraction : 0;
        gem.visible = pose.radius > 0;
        gem.scale.setScalar(pose.radius);
        gem.rotation.z = pose.tilt - Math.PI / 2;
        let x = 35;
        let shown = 0;
        let illuminated = 0;
        for (const [i, letter] of letters.entries()) {
          const bounce = letterAt(f, i, letters.length);
          const size = labelScale * bounce.scale;
          const advance = letter.width * labelScale;
          letter.group.visible = size > 0;
          letter.group.scale.setScalar(size);
          letter.group.position.set(x + advance / 2 - Math.min(i, 3) * .46 * labelScale, (180 - bounce.y - 1.16) * labelScale + 12 * (1 - labelScale), 2);
          x += advance;
          shown += bounce.scale;
          if (size > 0) illuminated = x - 35 - advance * .5 * (1 - Math.min(1, bounce.scale));
        }
        uniforms.labelWidth.value = illuminated;
        uniforms.labelAlpha.value = Math.min(1, shown / Math.max(1, letters.length));
        uniforms.labelY.value = (letterAt(f, 0, letters.length).y - 180) * labelScale - 12 * (1 - labelScale);
        info.visible = pose.edge > 250;
        rank?.show(value.level, 1, 'right');
        rest?.show(value.remainder, 1, 'right');
      },
      dispose() { geometry.dispose(); material.dispose(); },
    };
  },
};
export default template;
