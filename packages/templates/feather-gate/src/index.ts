import type { TemplateModule } from '@allay/template-sdk';
import { num, str } from '../../_lib/src/gui-kit';
import { buildLabel } from './labels';
import { buildTitle } from './letters';
import { buildLight } from './light';
import { choreography, letterPose, ramp, readLayout, titleSlots, wingPose } from './layout';
import { buildWings } from './wings';

const template: TemplateModule = {
  setup(ctx) {
    const { THREE, params, scene } = ctx;
    const { layout, span, feathers } = readLayout(ctx);
    const { windows, frameAt, cueTime } = choreography(ctx);
    const slots = titleSlots(str(params.headline, ''));
    const title = buildTitle(ctx, slots);
    const wings = buildWings(ctx, feathers);
    const chapter = buildLabel(ctx, 'chapter');
    const caption = buildLabel(ctx, 'caption');
    const light = buildLight(ctx, slots.length);

    // 同一层处理焦外、微小高光和羽轴，模糊半径按设计坐标换算，避免在字与侧墙之间露缝。
    const layer = ctx.compositions.create();
    const glow = Math.max(0, Math.min(1.5, num(params.glow, 1)));
    const root = new THREE.Group();
    root.scale.setScalar(layout.unit);
    root.position.set(layout.centerX, layout.centerY, 0);
    root.visible = false;
    root.add(light.mesh, wings.left, wings.right, chapter.mesh, caption.mesh, title.mesh);
    layer.scene.add(root);
    layer.object.visible = false;
    scene.add(layer.object);
    const gain = Math.max(0, Math.min(1, num(params.volume, 0.4)));
    if (typeof params.sound === 'string' && params.sound && gain > 0) {
      ctx.audio.cue(params.sound, cueTime, { gain });
    }

    return {
      duration: windows.duration,
      cutTime: null,
      update(t) {
        const frame = frameAt(t);
        // 覆盖首帧最大快门的半帧区间，第 1 帧中心已有模糊的铜色弧线。
        root.visible = t > windows.in.start / 2 && t < windows.out.end;
        layer.object.visible = root.visible;
        const rush = 1 - ramp(frame, 1, 15);
        const fall = ramp(frame, 265, 275) * (1 - ramp(frame, 275, 279));
        layer.setEffects({
          blur: layout.unit * (.96 + 4.35 * rush * rush + 1.25 * fall),
          glow: .078 * glow,
          glowRadius: 5.8 * layout.unit,
        });
        const poses = slots.map(slot => letterPose(frame, slot, layout));
        const left = wingPose(frame, 'left', span, layout);
        const right = wingPose(frame, 'right', span, layout);
        light.update(frame, poses, left, right);
        wings.update(frame, left, right);
        chapter.update(frame);
        caption.update(frame);
        title.update(frame, poses);
      },
      dispose() {
        layer.scene.remove(root);
        scene.remove(layer.object);
        layer.dispose();
        light.dispose();
        wings.dispose();
        chapter.dispose();
        caption.dispose();
        title.dispose();
      },
    };
  },
};

export default template;
