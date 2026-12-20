import type { TemplateModule } from '@allay/template-sdk';
import { fontOf, num, rgbOf, str } from '../../_lib/src/gui-kit';
import { refDurations, refFrameAt, timeAtRef } from '../../_lib/src/ref-track';
import { overlayWindows } from '../../_lib/src/timing';
import { letterInk } from './ink';
import { gleamAt, letterAt, SEG, splitLine } from './layout';

// 字面在各字的局部坐标里取样，亮带用同一个舞台坐标，摆动时也能横跨相邻字。
const vertexShader = /* glsl */ `
  varying vec2 p;
  varying float column;
  uniform float tilt, toRef;
  void main() {
    p = position.xy;
    vec4 point = vec4(position.x + tilt * position.y, position.yz, 1.);
    vec2 world = (modelMatrix * point).xy;
    column = 320. + (world.x + .55 * world.y) * toRef;
    gl_Position = projectionMatrix * modelViewMatrix * point;
  }`;

// 字面、深红外沿和下方挤出分别取距离。紧贴底边的灰影随字缩放，字体附加阴影可单独开关。
const fragmentShader = /* glsl */ `
  varying vec2 p;
  varying float column;
  uniform vec2 size;
  uniform sampler2D glyph;
  uniform float shine;
  uniform vec3 ink, rim;
  uniform bool dropShadow;
  float inkDistance(vec2 q) {
    return (texture2D(glyph, q / size + .5).r * 255. - 128.) / 10.;
  }
  float coverage(float d, float edge, float aa) {
    return 1. - smoothstep(edge - aa, edge + aa, d);
  }
  void main() {
    float d = inkDistance(p);
    float aa = clamp(.5 * fwidth(d), .08, 1.);
    float face = coverage(d, .06, aa);
    float border = coverage(d, 4., aa);
    float alpha = max(border, coverage(inkDistance(p + vec2(0., 7.25)), 4., aa));
    float shade = .54 * coverage(inkDistance(p + vec2(0., 10.9)), 4., aa);
    if (dropShadow) shade = max(shade, .45 * coverage(inkDistance(p + vec2(-3., 14.)), 4., aa));
    vec3 color = mix(mix(ink * .028, rim, border), ink, face);
    if (shine >= 0.) {
      float delta = (shine - column) / 16.;
      vec3 specular = mix(vec3(.13, .034, .044), vec3(.032, .020, .044), face);
      color += specular * exp(-delta * delta);
    }
    float opacity = alpha + shade * (1. - alpha);
    if (opacity <= 0.) discard;
    gl_FragColor = vec4(color * (alpha / opacity), opacity);
    #include <colorspace_fragment>
  }`;

const template: TemplateModule = {
  async setup(ctx) {
    const { THREE, scene, stage, params } = ctx;
    const d = refDurations(SEG);
    const win = overlayWindows(stage.fps, num(params.inDuration, d.inDuration), num(params.hold, d.hold), num(params.outDuration, d.outDuration));
    const chars = splitLine(str(params.line, ''));
    const font = fontOf(params.font);
    const root = new THREE.Group();
    const amplitude = num(params.amplitude, 7), wavelength = num(params.wavelength, 5);
    const ink = { value: new THREE.Color(rgbOf(params.color, '#ED0000')) };
    const rim = { value: font.outline ? new THREE.Color(font.outline) : ink.value.clone().multiplyScalar(.115) };
    const shine = { value: -1 }, toRef = { value: 1 };
    const glyphs = new Map<string, ReturnType<typeof letterInk>>();
    scene.add(root);
    let width = 0, wordKern = 0;
    const letters = chars.map((text, index) => {
      if (!glyphs.has(text)) glyphs.set(text, letterInk(ctx, text));
      const glyph = glyphs.get(text);
      // 字距只加在两个字素之间，空格保留宽度和节拍。
      if (index > 0) width += 7.2;
      const advance = glyph?.width ?? 14.4;
      const center = width - wordKern + advance / 2;
      width += advance;
      // 空格两边已计入一般字距，词间再收 7.5 像素，仍保留原来的字序与节拍。
      if (!text.trim() && index > 0 && index < chars.length - 1) wordKern += 7.5;
      if (!glyph) return null;
      const geometry = new THREE.PlaneGeometry(glyph.size.x, glyph.size.y + (font.shadow ? 14 : 8));
      const material = new THREE.ShaderMaterial({
        transparent: true, depthWrite: false,
        uniforms: {
          glyph: { value: glyph.field }, size: { value: glyph.size }, shine, toRef, ink, rim,
          tilt: { value: font.italic ? .25 : 0 }, dropShadow: { value: font.shadow === true },
        },
        vertexShader, fragmentShader,
      });
      const mesh = new THREE.Mesh(geometry, material);
      root.add(mesh);
      return { index, center, mesh, dispose() { geometry.dispose(); material.dispose(); } };
    }).filter(letter => letter !== null);
    const inkWidth = width - wordKern;
    const fit = Math.min(3 * num(params.scale, 1), stage.width * 0.82 / (inkWidth + 24), stage.height / 125);
    root.scale.setScalar(fit);
    // 以字面而非含投影的外框定基线，收紧后的字行仍光学居中。
    root.position.set((wordKern / 2 - 0.27) * fit, -0.76 * fit, 0);
    toRef.value = 424 / (fit * Math.max(inkWidth, 50));
    if (letters.length && typeof params.sound === 'string') {
      ctx.audio.cue(params.sound, timeAtRef(10, win, SEG), { gain: num(params.volume, 0.3) });
    }
    return {
      duration: win.duration, cutTime: null,
      update(t) {
        const f = refFrameAt(t, win, SEG);
        shine.value = params.gleam === false ? -1 : gleamAt(f) ?? -1;
        root.visible = letters.length > 0 && Math.min(t, win.duration - t) * stage.fps > 0.5;
        for (const { index, center, mesh } of letters) {
          const pose = letterAt(f, index, chars.length, amplitude, wavelength);
          mesh.visible = pose.scale > 0;
          mesh.position.set(center - width / 2 + pose.x, 4 + pose.y, index * 0.01);
          mesh.rotation.z = pose.angle;
          mesh.scale.setScalar(pose.scale);
        }
      },
      dispose() {
        for (const letter of letters) letter.dispose();
        for (const glyph of glyphs.values()) glyph?.field.dispose();
        scene.remove(root);
      },
    };
  },
};
export default template;
