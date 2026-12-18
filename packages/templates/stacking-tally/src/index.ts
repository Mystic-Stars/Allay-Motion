import type { SetupContext, TemplateInstance, TemplateModule } from '@allay/template-sdk';
import { countLabel } from '../../_lib/src/count-label';
import { frameTime } from '../../_lib/src/digit-slots';
import { fontOf, num, str } from '../../_lib/src/gui-kit';
import { refFrameAt, timeAtRef } from '../../_lib/src/ref-track';
import { softSilhouette } from '../../_lib/src/soft-silhouette';
import { itemMap } from '../../_lib/src/split-item';
import { overlayWindows } from '../../_lib/src/timing';
import { pickupFrames, poseAt, SEG, tallyAt } from './layout';

const template: TemplateModule = {
  async setup(ctx: SetupContext): Promise<TemplateInstance> {
    const { THREE, scene, stage, params } = ctx;
    const win = overlayWindows(stage.fps, num(params.inDuration, 0.18333), num(params.hold, 1.51667), num(params.outDuration, 0.25));
    const start = num(params.start, 0);
    const pieces = num(params.pieces, 64);
    const root = new THREE.Group();
    scene.add(root);
    const handle = await ctx.resources.item(str(params.item, 'minecraft:emerald'));
    const item = handle.single({ view: 'gui' });
    item.scale.setScalar(460);
    root.add(item);
    const map = handle.kind === 'item' ? itemMap(ctx, handle) : null;
    const silhouette = map ? softSilhouette(ctx, map, 3, 1.4) : null;
    const geometry = new THREE.PlaneGeometry(460, 460);
    const shadow = new THREE.MeshBasicMaterial({ map: silhouette?.texture ?? null, transparent: true, depthWrite: false, color: 0x000000, opacity: 0.51 });
    const flash = new THREE.MeshBasicMaterial({ map, color: new THREE.Color(1.3, 1.9, 0.23), transparent: true, depthWrite: false, blending: THREE.AdditiveBlending });
    if (silhouette) {
      const shade = new THREE.Mesh(geometry, shadow);
      shade.position.set(5, -8, -240);
      shade.scale.setScalar(silhouette.scale);
      root.add(shade);
    }
    if (map) {
      const light = new THREE.Mesh(geometry, flash);
      light.position.z = 20;
      root.add(light);
    }
    const label = countLabel(ctx, String(start + pieces).length, { ...fontOf(params.font), shadow: true }, 10.5, '#FFFFFF', 'x');
    label.group.position.set(24 + 1.5 * label.advance, -135, 300);
    root.add(label.group);
    const fit = Math.min(num(params.scale, 1), (stage.width - 60) / (Math.max(260, 24 + 1.5 * label.advance + label.width / 2) * 2), (stage.height - 60) / 480);
    if (typeof params.sound === 'string') {
      const gain = num(params.volume, 0.25);
      for (const f of pickupFrames(pieces)) {
        const accent = f === 9 || f === 75 || f === 106;
        ctx.audio.cue(params.sound, timeAtRef(f, win, SEG), { gain: gain * (accent ? 1 : 0.16) });
      }
    }
    return {
      duration: win.duration,
      cutTime: null,
      update(t: number) {
        const pose = poseAt(refFrameAt(t, win, SEG));
        root.visible = pose.scale > 0;
        if (!root.visible) return;
        root.position.set(pose.x * fit, pose.y * fit, 0);
        root.rotation.z = pose.angle;
        root.scale.setScalar(pose.scale * fit);
        flash.opacity = 0.21 + pose.light * 1.8;
        label.show(tallyAt(refFrameAt(frameTime(t, stage.fps), win, SEG), start, pieces), 1, 'center');
      },
      dispose() {
        silhouette?.texture.dispose();
        geometry.dispose();
        shadow.dispose();
        flash.dispose();
      },
    };
  },
};
export default template;
