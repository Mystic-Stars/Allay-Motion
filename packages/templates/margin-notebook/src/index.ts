import type { TemplateModule } from '@allay/template-sdk';
import { num } from '../../_lib/src/gui-kit';
import { refDurations, refFrameAt, timeAtRef } from '../../_lib/src/ref-track';
import { overlayWindows } from '../../_lib/src/timing';
import { bookAt, driftAt, fan, leafProjection, pageLift, SEG, TURN_SOUNDS } from './layout';
import { paperKit } from './paper';

const template: TemplateModule = {
  async setup(ctx) {
    const { stage, params, THREE, scene } = ctx;
    const d = refDurations(SEG);
    const win = overlayWindows(stage.fps, num(params.inDuration, d.inDuration), num(params.hold, d.hold), num(params.outDuration, d.outDuration));
    const spreads = num(params.spreads, 8);
    const fit = Math.min(num(params.scale, 1) * 3, stage.width * 0.89 / 360, stage.height * 0.86 / 250);
    const root = new THREE.Group();
    scene.add(root);
    const { geometry, page } = await paperKit(ctx, spreads);
    const left = Array.from({ length: spreads }, (_, i) => page(-1, i));
    const right = Array.from({ length: spreads }, (_, i) => page(1, i));
    const front = page(1, -1, 1), back = page(-1, -1, 2);
    const leaves = Array.from({ length: 7 }, () => ({ front: page(1, -1), reverse: page(-1, -1) }));
    const pages = [...left, ...right, front, back, ...leaves.flatMap((leaf) => [leaf.front, leaf.reverse])];
    for (const leaf of pages) root.add(leaf.pivot);
    if (typeof params.sound === 'string') {
      const peaks = [26, 75, ...TURN_SOUNDS.slice(0, spreads - 1), 1135, 1175];
      for (const f of peaks) ctx.audio.cue(params.sound, timeAtRef(f, win, SEG), { gain: num(params.volume, 0.3) });
    }
    // 左页绕书脊向前为正角，右页为负角。只显示朝向镜头的一面，翻过半程换成下一页的正字。
    function show(leaf: ReturnType<typeof page>, angle: number, z: number, lift?: number) {
      leaf.pivot.visible = Math.abs(angle) < Math.PI / 2;
      if (!leaf.pivot.visible) return;
      // 纸面、插图和文字共用同一个投影，翻过中线时换正反面，书脊始终等高。
      const p = leafProjection(angle, lift, leaf.side);
      leaf.pivot.matrixAutoUpdate = false;
      // 按列写（Matrix4.elements 是列主序）；行依次是 [宽, 0, −深, 0]、[0, 1, 0, 0]、[深, 0, cos, z]、[透视, 0, 0, 1]。
      // 场景根节点每帧自动更新，会带着子节点重算世界矩阵，不用另外标记
      leaf.pivot.matrix.elements = [p.width, 0, p.depth, p.perspective, 0, 1, 0, 0, -p.depth, 0, Math.cos(angle), 0, 0, 0, z, 1];
    }
    return {
      duration: win.duration, cutTime: null,
      update(t) {
        const f = refFrameAt(t, win, SEG);
        const pose = bookAt(f, spreads);
        root.visible = f > 6 && f < 1189 && Math.min(t, win.duration - t) * stage.fps > 0.5;
        const drift = driftAt(f);
        root.position.set((pose.hinge * pose.scale + drift.x) * fit, -pose.drop * Math.max(fit, stage.height / 360) - drift.y * fit, 0);
        root.scale.setScalar(fit * pose.scale);
        root.rotation.z = pose.tilt;
        for (const leaf of pages) leaf.pivot.visible = false;
        if (f < 115) {
          show(right[0]!, 0, 0);
          const cover = fan(f, 0);
          if (cover < 0.5) show(front, -Math.PI * cover, 18);
          else show(back, Math.PI * (1 - cover), 0);
          leaves.forEach((leaf, i) => {
            const a = fan(f, i + 1);
            if (a < 0.5) show(leaf.front, -Math.PI * a, 15 - i * 2);
            else {
              const last = i === leaves.length - 1;
              const angle = Math.PI * (1 - a);
              // 最后一页到 f115 时仍微翘，与展开段衔接。
              const lift = last ? Math.max(.072, 1 / (1 - Math.sin(angle) / 6) - 1) : undefined;
              show(last ? left[0]! : leaf.reverse, angle, 2 + i * 2, lift);
            }
          });
        } else if (f >= SEG.outStart) {
          show(left[spreads - 1]!, 0, 0);
          show(right[spreads - 1]!, -Math.PI * pose.closing, 2, pageLift(f - 840));
          show(back, Math.PI * (1 - pose.closing), 4, pageLift(f - 840));
        } else if (pose.turn && pose.phase < 1) {
          show(left[pose.turn - 1]!, 0, 0);
          show(right[pose.turn]!, 0, 0);
          show(right[pose.turn - 1]!, -Math.PI * pose.phase, 3, pageLift(pose.local));
          show(left[pose.turn]!, Math.PI * (1 - pose.phase), 3, pageLift(pose.local));
        } else {
          const lift = pose.turn ? pageLift(pose.local) : Math.max(0, (139 - f) * 0.003);
          show(left[pose.turn]!, 0, 0, lift);
          show(right[pose.turn]!, 0, 0);
        }
      },
      dispose() { geometry.dispose(); for (const leaf of pages) leaf.material.dispose(); },
    };
  },
};
export default template;
