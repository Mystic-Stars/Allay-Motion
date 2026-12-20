import type { SetupContext, TemplateModule } from '@allay/template-sdk';
import { bool, createGui, fontOf, num, rgbOf, str, textAtScale } from '../../_lib/src/gui-kit';
import { refDurations, refFrameAt, timeAtRef } from '../../_lib/src/ref-track';
import { shaderQuad } from '../../_lib/src/shader-kit';
import { overlayWindows } from '../../_lib/src/timing';
import { createButton, loadButtonSkin } from '../../_lib/src/ui-button';
import { confirmAt, confirmCaption, SEG, SOUNDS, stateAt } from './layout';

// 高斯核对矩形的积分。半宽 45、半高 9.64，扩散半径随按钮同步缩放。
const shadowFragment = /* glsl */ `
varying vec2 vPos;
void main() {
  vec2 d = (abs(vPos) - vec2(45., 135. / 14.)) / 3.62;
  vec2 coverage = 1. / (1. + exp((1.5976 + .07056 * d * d) * d));
  gl_FragColor = vec4(0., 0., 0., .505 * coverage.x * coverage.y);
}`;

// 手柄和箭头共用一条轮廓，内沿单独收边，尾端也保持白芯。
function pointer(ctx: SetupContext) {
  const { THREE } = ctx;
  const root = new THREE.Group();
  const layer = (points: number[], color: number, z: number) => {
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.BufferAttribute(new Float32Array(points), 3));
    geometry.setIndex([0, 1, 2, 0, 2, 5, 0, 5, 6, 2, 3, 4, 2, 4, 5]);
    const material = new THREE.MeshBasicMaterial({ color, transparent: true, depthWrite: false });
    const mesh = new THREE.Mesh(geometry, material);
    mesh.position.z = z;
    root.add(mesh);
    return () => { geometry.dispose(); material.dispose(); };
  };
  const rim = layer([0,0,0, 0,-36,0, 8.3,-28.3,0, 13.3,-39,0, 20.6,-35.7,0, 15.6,-25.2,0, 26,-25.2,0], 0x080808, 0);
  const fill = layer([2,-4.9,0, 2,-31.4,0, 9,-25,0, 14.3,-36.3,0, 17.9,-34.7,0, 12.5,-23.2,0, 21,-23.2,0], 0xffffff, .1);
  return { root, dispose() { rim(); fill(); } };
}

const template: TemplateModule = {
  async setup(ctx) {
    const { THREE, params, stage } = ctx;
    const defaults = refDurations(SEG);
    const win = overlayWindows(stage.fps, num(params.inDuration, defaults.inDuration),
      num(params.hold, defaults.hold), num(params.outDuration, defaults.outDuration));
    const root = new THREE.Group();
    const fit = Math.min(num(params.scale, 1) * 3, stage.width * .88 / 340);
    root.scale.setScalar(fit);
    ctx.scene.add(root);
    const face = new THREE.Group();
    root.add(face);
    const gui = createGui(ctx, 1);
    face.add(gui.root);
    const button = createButton(ctx, gui, await loadButtonSkin(ctx), {
      x: -45, y: -10, w: 90, label: '', font: fontOf(params.font),
    });
    const shadow = shaderQuad(ctx, { width: 118, height: 48, fragment: shadowFragment });
    shadow.mesh.position.z = -1;
    face.add(shadow.mesh);

    function caption(index: number) {
      const group = new THREE.Group();
      face.add(group);
      const option = `option${index}`;
      const text = (key: string, fontKey: string, color: string) => {
        const value = str(params[key], '').trim();
        return value ? textAtScale(ctx, { text: value, size: 1, font: fontOf(params[fontKey]),
          align: 'left', color }, fit * 340 / 90) : null;
      };
      const prefix = text('label', 'font', '#FFFFFF');
      const value = text(option, option + 'Font', rgbOf(params[option + 'Color'], '#FFFFFF'));
      const layout = confirmCaption(prefix?.width ?? 0, value?.width ?? 0,
        Math.max(prefix?.height ?? 0, value?.height ?? 0));
      if (prefix) { prefix.object.position.x = layout.left; group.add(prefix.object); }
      if (value) { value.object.position.x = layout.option; group.add(value.object); }
      group.position.set(-.12, .52, 1);
      group.scale.setScalar(layout.scale);
      return group;
    }
    const before = caption(num(params.fromIndex, 1));
    const after = caption(num(params.toIndex, 3));
    const mouse = bool(params.showCursor, true) ? pointer(ctx) : null;
    if (mouse) root.add(mouse.root);
    for (const [i, frame] of SOUNDS.entries()) {
      const sound = params[i === 1 ? 'sound' : 'moveSound'];
      if (typeof sound === 'string') ctx.audio.cue(sound, timeAtRef(frame, win, SEG),
        { gain: num(params[i === 1 ? 'volume' : 'moveVolume'], .3) });
    }
    return {
      duration: win.duration, cutTime: null,
      update(t) {
        const f = refFrameAt(t, win, SEG);
        const center = refFrameAt(Math.round(t * stage.fps) / stage.fps, win, SEG);
        const p = confirmAt(f, stateAt(center).changed, Math.round(center));
        root.visible = Math.min(t, win.duration - t) * stage.fps > .5;
        face.visible = p.width > 0;
        face.position.set(p.x, -p.y, 0);
        face.rotation.z = p.angle;
        face.scale.setScalar(p.width / 90);
        gui.root.scale.y = p.width > 0 ? (p.height / 20) / (p.width / 90) : 1;
        before.visible = !p.changed;
        after.visible = p.changed;
        if (mouse) {
          const { x, y, scale, alpha } = p.pointer;
          mouse.root.visible = alpha > 0;
          mouse.root.position.set(x - 320 + .65 * scale, 180 - y + 2.2 * scale, 6);
          mouse.root.rotation.z = p.angle;
          mouse.root.scale.setScalar(scale);
        }
      },
      dispose() { button.dispose(); shadow.dispose(); mouse?.dispose(); },
    };
  },
};
export default template;
