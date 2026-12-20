// D019 秘密符文。浮现、转正、数字翻动和提示音共享同一组时间窗。
import type { SetupContext, TemplateInstance, TemplateModule } from '@allay/template-sdk';
import { num, rgbOf, str } from '../../_lib/src/gui-kit';
import { runeCaption } from './caption';
import { runeEffects } from './effects';
import { runeAt, runeLayout, runeTiming } from './layout';
import { runeIcon } from './rune';

const template: TemplateModule = {
  async setup(ctx: SetupContext): Promise<TemplateInstance> {
    const { params, stage, THREE } = ctx;
    const plan = runeTiming(stage.fps, params);
    const layout = runeLayout(stage, params);
    const accent = rgbOf(params.glowColor, '#24D8FB');
    const ref = str(params.rune, '');
    const texture = ref ? await ctx.resources.texture(ref, { optional: true, filter: 'linear' }) : null;
    const icon = runeIcon(ctx, texture, accent);
    const effects = runeEffects(ctx, accent, layout.second);
    const caption = runeCaption(ctx, accent, layout.rowY);
    const root = new THREE.Object3D();
    root.position.set(layout.center.x, layout.center.y, 0);
    root.scale.setScalar(layout.block.k);
    const pivot = new THREE.Object3D();
    pivot.add(icon.object);
    root.add(effects.root, pivot);
    if (caption) root.add(caption.root);
    ctx.scene.add(root);

    const gain = num(params.volume, 0.72);
    if (typeof params.sound === 'string' && gain > 0) {
      ctx.audio.cue(params.sound, plan.rise.end, { gain });
    }

    return {
      duration: plan.duration,
      cutTime: null,
      update(t: number) {
        const frame = runeAt(plan, t);
        root.visible = frame.visible;
        pivot.position.y = frame.y;
        pivot.scale.setScalar(Math.max(0.0001, frame.scale * layout.iconScale));
        pivot.rotation.set(0, frame.yaw, frame.roll, 'ZXY');
        icon.update(frame);
        effects.update(frame);
        caption?.update(frame);
      },
      dispose() {
        ctx.scene.remove(root);
        icon.dispose();
        effects.dispose();
        caption?.dispose();
      },
    };
  },
};

export default template;
