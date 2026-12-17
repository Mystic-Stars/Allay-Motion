import type { TemplateModule } from '@allay/template-sdk';
import { fontOf, num, str } from '../../_lib/src/gui-kit';
import { refDurations, refFrameAt, timeAtRef } from '../../_lib/src/ref-track';
import { overlayWindows } from '../../_lib/src/timing';
import { bottomAt, captionBox, SEG } from './layout';

const template: TemplateModule = {
  async setup(ctx) {
    const { params, stage, scene, THREE } = ctx;
    const d = refDurations(SEG);
    const win = overlayWindows(stage.fps, num(params.inDuration, d.inDuration), num(params.hold, d.hold), num(params.outDuration, d.outDuration));
    const root = new THREE.Group();
    scene.add(root);
    const handle = await ctx.resources.item(str(params.icon, 'minecraft:diamond'));
    const icon = handle.single({ view: 'gui' });
    const line = str(params.line, '').trim();
    const text = line ? ctx.text.create({ text: line, size: 3.43, font: { ...fontOf(params.font), shadow: true }, align: 'left' }) : null;
    const box = captionBox(text?.width ?? 0, num(params.gap, 10));
    const fit = Math.min(3 * num(params.scale, 1), stage.width * 0.82 / box.width);
    const geometry = new THREE.PlaneGeometry(box.width, 47);
    const material = new THREE.MeshBasicMaterial({ color: 0x080808, transparent: true, opacity: 0.83, depthWrite: false });
    const mat = new THREE.Mesh(geometry, material);
    mat.position.set(box.width / 2, 23.5, -36);
    icon.position.set(box.iconX, 23.5, 0);
    icon.scale.setScalar(box.size * 0.96);
    root.add(mat, icon);
    if (text) {
      text.object.position.set(box.x - 4, 23.5, 1);
      root.add(text.object);
    }
    root.scale.setScalar(fit);
    if (typeof params.sound === 'string') for (const f of [15, 381]) ctx.audio.cue(params.sound, timeAtRef(f, win, SEG), { gain: num(params.volume, 0.3) });
    return {
      duration: win.duration, cutTime: null,
      update(t) {
        const bottom = bottomAt(refFrameAt(t, win, SEG));
        root.visible = bottom > 0 && Math.min(t, win.duration - t) * stage.fps > 0.5;
        root.position.set(-stage.width / 2 + 4 * fit, stage.height / 2 - bottom * fit, 0);
      },
      dispose() { geometry.dispose(); material.dispose(); },
    };
  },
};
export default template;
