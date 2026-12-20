import type { SetupContext, TemplateInstance, TemplateModule } from '@allay/template-sdk';
import { frameTime } from '../../_lib/src/digit-slots';
import { anchorTopLeft, type Anchor } from '../../_lib/src/gui';
import { alphaOf, fontOf, num, rgbOf, str } from '../../_lib/src/gui-kit';
import { refFrameAt, timeAtRef } from '../../_lib/src/ref-track';
import { overlayWindows } from '../../_lib/src/timing';
import { digitPoseAt, haloAt, panelLayout, poseAt, readingAt, SEG } from './layout';
import { digitAtlas, PANEL } from './panel';

const template: TemplateModule = {
  async setup(ctx: SetupContext): Promise<TemplateInstance> {
    const { THREE, params, scene, stage } = ctx;
    const win = overlayWindows(stage.fps, num(params.inDuration, 0.65), num(params.hold, 1.73333), num(params.outDuration, 0.31667));
    const from = num(params.start, 0);
    const to = num(params.end, 100);
    const ease = ctx.ease.from(params.easing ?? 'linear');
    const color = rgbOf(params.digitColor, '#F542FD');
    const atlas = digitAtlas(ctx, fontOf(params.digitFont));
    const count = String(Math.max(from, to)).length;
    const width = ((atlas.width + 1) * count - 1) * 25;
    const digits = new Float32Array(4);
    const sizes = new Float32Array(4);
    const offsets = new Float32Array(8);
    const haloFade = { value: 0 };
    const places = { value: 0 };
    const text = str(params.prefix, '');
    const prefix = text ? ctx.text.create({ text, size: 16, font: fontOf(params.prefixFont), color, align: 'left' }) : null;
    const box = panelLayout(width, Math.max(atlas.height * 25, prefix?.height ?? 0), prefix?.width ?? 0);
    const fade = { value: 0 };
    const geometry = new THREE.PlaneGeometry(box.width + 1400, box.height + 1370);
    const material = new THREE.ShaderMaterial({
      uniforms: {
        atlas: { value: atlas.texture },
        cells: { value: new THREE.Vector2(atlas.width, atlas.height) },
        digits: { value: digits }, sizes: { value: sizes }, offsets: { value: offsets }, haloFade, places,
        digitsX: { value: box.digitsX + 1.4 },
        face: { value: new THREE.Color(color) },
        shade: { value: new THREE.Color(rgbOf(params.dropColor, '#8C1B90')) },
        drop: { value: num(params.drop, 0.55) },
        fade, halfSize: { value: new THREE.Vector2(box.width / 2, box.height / 2) },
        fill: { value: new THREE.Color(rgbOf(params.panelColor, '#2C0C35')) },
        fillAlpha: { value: alphaOf(params.panelColor ?? '#2C0C35E1') },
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
        root.visible = pose.alpha > 0 && t * stage.fps > 0.5;
        if (!root.visible) return;
        root.position.set(x + 2.7 * k, y + pose.y * k, 0);
        fade.value = pose.alpha;
        haloFade.value = haloAt(f);
        prefix?.setOpacity(pose.alpha);
        const readFrame = refFrameAt(frameTime(t, stage.fps), win, SEG);
        const reading = String(readingAt(readFrame, from, to, ease));
        places.value = reading.length;
        for (let i = 0; i < reading.length; i++) {
          digits[i] = Number(reading[i]);
          const digit = digitPoseAt(f, i);
          sizes[i] = digit.size;
          offsets[2 * i] = digit.x;
          offsets[2 * i + 1] = digit.y;
        }
      },
      dispose() {
        atlas.texture.dispose();
        geometry.dispose();
        material.dispose();
      },
    };
  },
};
export default template;
