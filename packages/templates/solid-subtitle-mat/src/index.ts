import type { TemplateModule } from '@allay/template-sdk';
import { fontOf, num, rgbOf, str } from '../../_lib/src/gui-kit';
import { refDurations, refFrameAt, timeAtRef } from '../../_lib/src/ref-track';
import { overlayWindows } from '../../_lib/src/timing';
import { matAt, matBox, SEG } from './layout';

const template: TemplateModule = {
  async setup(ctx) {
    const { params, scene, stage, THREE } = ctx;
    const d = refDurations(SEG);
    const win = overlayWindows(stage.fps, num(params.inDuration, d.inDuration), num(params.hold, d.hold), num(params.outDuration, d.outDuration));
    const line = str(params.line, '');
    const font = fontOf(params.font);
    const size = 3.83;
    const text = line.trim() ? ctx.text.create({ text: line, size, font: { ...font, shadow: true }, color: rgbOf(params.ink, '#FF4545'), align: 'center' }) : null;
    const root = new THREE.Group();
    scene.add(root);
    if (text) {
      text.object.position.set(size / 2, -size / 4, 1);
      root.add(text.object);
    }
    const box = matBox(text?.width ?? 0, text?.height ?? 0, num(params.padding, 14), num(params.radius, 0), font.outline ? size : 0);
    const fit = Math.min(3 * num(params.scale, 1), stage.width * 0.82 / box.width, stage.height * 0.8 / box.height);
    const geometry = new THREE.PlaneGeometry(box.width, box.height);
    const opacity = { value: 0 };
    const material = new THREE.ShaderMaterial({ transparent: true, depthWrite: false,
      uniforms: { opacity, paper: { value: new THREE.Color(rgbOf(params.back, '#111111')) }, radius: { value: box.radius }, halfBox: { value: new THREE.Vector2(box.width / 2, box.height / 2) } },
      vertexShader: `varying vec2 point;
        void main(){point=position.xy;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}`,
      fragmentShader: `varying vec2 point;
        uniform vec3 paper;
        uniform vec2 halfBox;
        uniform float radius, opacity;
        void main(){
          if(length(max(abs(point)-halfBox+radius,vec2(0.)))>radius) discard;
          gl_FragColor=vec4(paper,opacity);
          #include <colorspace_fragment>
        }`,
    });
    root.add(new THREE.Mesh(geometry, material));
    if (text && typeof params.sound === 'string') ctx.audio.cue(params.sound, timeAtRef(41, win, SEG), { gain: num(params.volume, 0.3) });
    return {
      duration: win.duration, cutTime: null,
      update(t) {
        const pose = matAt(refFrameAt(t, win, SEG));
        root.visible = !!text && pose.alpha > 0 && Math.min(t, win.duration - t) * stage.fps > 0.5;
        root.scale.setScalar(fit * pose.scale);
        root.position.x = -1.5 * fit;
        opacity.value = 0.855 * pose.alpha;
        text?.setOpacity(pose.alpha);
      },
      dispose() { geometry.dispose(); material.dispose(); },
    };
  },
};
export default template;
