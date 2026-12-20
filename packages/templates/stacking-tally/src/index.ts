import type { SetupContext, TemplateInstance, TemplateModule } from '@allay/template-sdk';
import { countLabel } from '../../_lib/src/count-label';
import { frameTime } from '../../_lib/src/digit-slots';
import { fontOf, num, str } from '../../_lib/src/gui-kit';
import { refFrameAt, timeAtRef } from '../../_lib/src/ref-track';
import { overlayWindows } from '../../_lib/src/timing';
import { pickupFrames, poseAt, SEG, tallyAt, tallyVisible } from './layout';

const template: TemplateModule = {
  async setup(ctx: SetupContext): Promise<TemplateInstance> {
    const { THREE, scene, stage, params } = ctx;
    const win = overlayWindows(stage.fps, num(params.inDuration, 11 / 60), num(params.hold, 91 / 60), num(params.outDuration, 0.25));
    const start = num(params.start, 0);
    const pieces = num(params.pieces, 64);
    const id = str(params.item, 'minecraft:emerald');
    const handle = await ctx.resources.item(id);
    const item = handle.single({ view: 'gui' });
    item.scale.setScalar(460);

    // 只改变这一实例的材质颜色。始终从初色求值，避免子帧之间累乘。
    const layers: { material: InstanceType<typeof THREE.MeshBasicMaterial>; base: InstanceType<typeof THREE.Color> }[] = [];
    item.traverse((node) => {
      if (!(node instanceof THREE.Mesh)) return;
      const materials = Array.isArray(node.material) ? node.material : [node.material];
      for (const material of materials) {
        if (material instanceof THREE.MeshBasicMaterial) layers.push({ material, base: material.color.clone() });
      }
    });
    const label = countLabel(ctx, String(start + pieces).length, fontOf(params.font), 10.5, '#FFFFFF', 'x');
    const labelX = 27 + 1.5 * label.advance;
    label.group.position.set(labelX, -130, 300);
    const halfWidth = Math.max(260, labelX + label.width / 2);
    const fit = Math.min(num(params.scale, 1), (stage.width - 80) / (2 * halfWidth), (stage.height - 80) / 480);

    // 物品与数量共投一个软影。字面不参与宝石的亮度脉冲。
    const layer = ctx.compositions.create({ width: Math.ceil(2 * halfWidth + 176), height: 636 });
    layer.scene.add(item, label.group);
    layer.setEffects({ blur: 1.65, shadow: 0.55, shadowRadius: 47, saturation: id === 'minecraft:emerald' ? -0.057 : 0 });
    scene.add(layer.object);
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
        const root = layer.object;
        const readFrame = refFrameAt(frameTime(t, stage.fps), win, SEG);
        root.visible = tallyVisible(readFrame) && pose.scale > 0;
        if (!root.visible) return;
        root.position.set(pose.x * fit, pose.y * fit, 0);
        root.rotation.z = pose.angle;
        root.scale.setScalar(pose.scale * fit);
        if (id === 'minecraft:emerald') item.scale.setScalar(pose.gemSize);
        for (const { material, base } of layers) {
          if (id === 'minecraft:emerald') {
            material.color.setRGB(base.r * pose.redGain, base.g * pose.greenGain, base.b * pose.blueGain);
          } else {
            material.color.copy(base).multiplyScalar(1 + pose.light * 1.35);
          }
        }
        label.show(tallyAt(readFrame, start, pieces), 1, 'center');
      },
      dispose() {
        layer.dispose();
      },
    };
  },
};
export default template;
