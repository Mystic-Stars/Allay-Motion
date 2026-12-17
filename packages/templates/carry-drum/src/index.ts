import type { SetupContext, TemplateInstance, TemplateModule } from '@allay/template-sdk';
import { digitSlots, frameTime } from '../../_lib/src/digit-slots';
import { anchorTopLeft, type Anchor } from '../../_lib/src/gui';
import { alphaOf, fontOf, num, rgbOf, str } from '../../_lib/src/gui-kit';
import { refFrameAt, timeAtRef } from '../../_lib/src/ref-track';
import { overlayWindows } from '../../_lib/src/timing';
import { panelLayout, poseAt, readingAt, revealAt, SEG } from './layout';

// 用同一条圆角轮廓算底色、细边和向外衰减的紫色光晕。半透明底下不叠边框。
const PANEL = `
  varying vec2 point;
  uniform vec2 halfSize;
  uniform vec3 fill, border;
  uniform float fade, strength, fillAlpha;
  void main() {
    vec2 q = abs(point) - halfSize + 74.0;
    float d = length(max(q, 0.0)) + min(max(q.x, q.y), 0.0) - 74.0;
    float aa = max(0.5, fwidth(d) * 0.5);
    float outer = smoothstep(-aa, aa, d);
    float edge = smoothstep(-aa, aa, d + 6.0);
    float halo = strength * exp(-pow(max(0.0, d) / 205.0, 2.0));
    vec3 rgb = mix(mix(fill, border, edge), fill, outer);
    float a = mix(mix(fillAlpha, 1.0, edge), halo, outer);
    gl_FragColor = vec4(rgb, fade * a);
    #include <colorspace_fragment>
  }`;

const template: TemplateModule = {
  async setup(ctx: SetupContext): Promise<TemplateInstance> {
    const { THREE, params, scene, stage } = ctx;
    const win = overlayWindows(stage.fps, num(params.inDuration, 0.65), num(params.hold, 1.73333), num(params.outDuration, 0.31667));
    const from = num(params.start, 0);
    const to = num(params.end, 100);
    const ease = ctx.ease.from(params.easing ?? 'linear');
    const color = rgbOf(params.digitColor, '#F947FF');
    const digits = digitSlots(ctx, fontOf(params.digitFont), 25, String(Math.max(from, to)).length, color, rgbOf(params.dropColor, '#8C1B90'), num(params.drop, 0.55));
    const text = str(params.prefix, '');
    const prefix = text ? ctx.text.create({ text, size: 16, font: fontOf(params.prefixFont), color, align: 'left' }) : null;
    const box = panelLayout(digits.width, Math.max(digits.height, prefix?.height ?? 0), prefix?.width ?? 0);
    const fade = { value: 0 };
    const geometry = new THREE.PlaneGeometry(box.width + 960, box.height + 960);
    const material = new THREE.ShaderMaterial({
      uniforms: {
        fade, halfSize: { value: new THREE.Vector2(box.width / 2, box.height / 2) },
        fill: { value: new THREE.Color(rgbOf(params.panelColor, '#300B39')) },
        fillAlpha: { value: alphaOf(params.panelColor ?? '#300B39E0') },
        border: { value: new THREE.Color(rgbOf(params.borderColor, '#E412EC')) },
        strength: { value: num(params.glow, 0.2) },
      },
      vertexShader: `varying vec2 point;
        void main(){ point = position.xy; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
      fragmentShader: PANEL, transparent: true, depthWrite: false,
    });
    const root = new THREE.Group();
    scene.add(root);
    root.add(new THREE.Mesh(geometry, material));
    digits.group.position.set(box.digitsX + 3.75, 1.5, 1);
    root.add(digits.group);
    if (prefix) {
      prefix.object.position.set(box.prefixX, 0, 1);
      root.add(prefix.object);
    }
    const margin = num(params.margin, 48);
    const k = Math.min(num(params.scale, 1), (stage.width - 2 * margin) / box.width, (stage.height - 2 * margin) / box.height);
    root.scale.setScalar(k);
    const tl = anchorTopLeft(stage, str(params.anchor, 'center') as Anchor, box.width * k, box.height * k, margin);
    const x = tl.x + (box.width * k - stage.width) / 2;
    const y = (stage.height - box.height * k) / 2 - tl.y;
    // 原片的短促节拍约每 3.5 帧一次。小跨度不重复敲同一个数。
    if (typeof params.sound === 'string' && from !== to) {
      const gain = num(params.volume, 0.22);
      let previous = from;
      for (let f = 6; f < 85; f += 3.475) {
        const value = readingAt(Math.round(f), from, to, ease);
        if (value !== previous && value !== to) ctx.audio.cue(params.sound, timeAtRef(f, win, SEG), { gain: gain * 0.45 });
        previous = value;
      }
      ctx.audio.cue(params.sound, timeAtRef(86, win, SEG), { gain });
    }
    return {
      duration: win.duration,
      cutTime: null,
      update(t: number) {
        const f = refFrameAt(t, win, SEG);
        const pose = poseAt(f);
        root.visible = pose.alpha > 0;
        if (!root.visible) return;
        root.position.set(x, y + pose.y * k, 0);
        fade.value = pose.alpha;
        prefix?.setOpacity(pose.alpha);
        const readFrame = refFrameAt(frameTime(t, stage.fps), win, SEG);
        digits.show(String(readingAt(readFrame, from, to, ease)), pose.alpha, (i) => revealAt(f, i));
      },
      dispose() {
        digits.dispose();
        geometry.dispose();
        material.dispose();
      },
    };
  },
};
export default template;
