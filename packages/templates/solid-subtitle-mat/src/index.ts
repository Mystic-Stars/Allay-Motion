import type { TemplateModule } from '@allay/template-sdk';
import { fontOf, num, rgbOf, str } from '../../_lib/src/gui-kit';
import { refDurations, refFrameAt, timeAtRef } from '../../_lib/src/ref-track';
import { overlayWindows } from '../../_lib/src/timing';
import { matLayers, matBox, SEG, wordLayout } from './layout';

const template: TemplateModule = {
  async setup(ctx) {
    const { params, scene, stage, THREE } = ctx;
    const d = refDurations(SEG);
    const win = overlayWindows(stage.fps, num(params.inDuration, d.inDuration), num(params.hold, d.hold), num(params.outDuration, d.outDuration));
    const line = str(params.line, '');
    const font = fontOf(params.font);
    const size = 3.835;
    const spaced = (font.family === 'embedded:default' || font.family === 'minecraft:default') &&
      !font.underline && !font.strikethrough && /^[!-~]+(?: [!-~]+)+$/.test(line);
    const words = line.trim() ? (spaced ? line.split(' ') : [line]) : [];
    const labels = words.map(text => ctx.text.create({
      text, size, font: { ...font, shadow: true }, color: rgbOf(params.ink, '#FF3538'), align: 'center',
    }));
    const row = wordLayout(labels.map(label => label.width), size);
    const textHeight = Math.max(0, ...labels.map(label => label.height));
    const box = matBox(row.width, textHeight, num(params.padding, 14), num(params.radius, 0), font.outline ? size : 0);
    const height = box.height - 2.6;
    const fit = Math.min(stage.height / 360 * num(params.scale, 1), stage.width * 0.82 / box.width, stage.height * 0.8 / height);
    const layer = ctx.compositions.create({ width: (box.width + 18) * fit, height: (height + 18) * fit });
    scene.add(layer.object);
    const root = new THREE.Group();
    layer.scene.add(root);
    const ink = new THREE.Group();
    root.add(ink);
    labels.forEach((label, i) => {
      label.object.position.set(row.centers[i]! + size / 2, size / 6, 1);
      ink.add(label.object);
    });
    const geometry = new THREE.PlaneGeometry(box.width, height);
    const opacity = { value: 0 };
    const material = new THREE.ShaderMaterial({ transparent: true, depthWrite: false,
      uniforms: { opacity, paper: { value: new THREE.Color(rgbOf(params.back, '#000000')) }, radius: { value: Math.min(box.radius, height / 2) }, halfBox: { value: new THREE.Vector2(box.width / 2, height / 2) } },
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
    if (labels.length && typeof params.sound === 'string') ctx.audio.cue(params.sound, timeAtRef(41, win, SEG), { gain: num(params.volume, 0.3) });
    return {
      duration: win.duration, cutTime: null,
      update(t) {
        const pose = matLayers(refFrameAt(t, win, SEG));
        layer.object.visible = labels.length > 0 && pose.opacity > 0 && Math.min(t, win.duration - t) * stage.fps > 0.5;
        root.scale.setScalar(fit * pose.scale);
        root.position.x = -1.5 * fit;
        opacity.value = pose.paper;
        ink.visible = pose.ink;
        layer.setOpacity(pose.opacity);
      },
      dispose() { layer.dispose(); },
    };
  },
};
export default template;
