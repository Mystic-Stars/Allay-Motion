import type { SetupContext, TemplateModule } from '@allay/template-sdk';
import { num, str } from '../../_lib/src/gui-kit';
import { refFrameAt, timeAtRef } from '../../_lib/src/ref-track';
import { FRAME_ID, makePortal } from './portal';
import { SEG, SWAP, frameWindows, swapState, unitSize } from './layout';

async function subject(ctx: SetupContext, id: string, active: boolean) {
  const pivot = new ctx.THREE.Group();
  if (id === FRAME_ID) {
    const portal = await makePortal(ctx, active);
    pivot.add(portal.root);
    return { pivot, dispose: portal.dispose };
  }

  // 用户换成单件时仍在同一枢轴上弹出，保留方块的三面和物品的像素厚度。
  const item = await ctx.resources.item(id);
  const model = item.single();
  const mount = new ctx.THREE.Group();
  if (item.kind === 'block') mount.rotation.set(Math.PI / 6, -Math.PI / 4, 0);
  mount.scale.setScalar(item.kind === 'block' ? 2.2 : 3.5);
  mount.add(model);
  pivot.add(mount);
  return { pivot, dispose() {} };
}

const template: TemplateModule = {
  async setup(ctx) {
    const { stage, params, scene } = ctx;
    const win = frameWindows(stage.fps, num(params.inDuration, 77 / 60), num(params.hold, 0.25), num(params.outDuration, 0.35));
    const unit = unitSize(stage.width, stage.height) * num(params.scale, 1);
    const before = await subject(ctx, str(params.before, FRAME_ID), false);
    const after = await subject(ctx, str(params.after, FRAME_ID), true);
    scene.add(before.pivot, after.pivot);

    const gain = num(params.volume, 0.4);
    if (typeof params.sound === 'string') ctx.audio.cue(params.sound, timeAtRef(1, win, SEG), { gain });
    if (typeof params.swapSound === 'string') ctx.audio.cue(params.swapSound, timeAtRef(SWAP, win, SEG), { gain });

    return {
      duration: win.duration,
      cutTime: null,
      update(t) {
        const state = swapState(refFrameAt(t, win, SEG));
        before.pivot.visible = state.scale > 0 && state.which === 'before';
        after.pivot.visible = state.scale > 0 && state.which === 'after';
        const pivot = state.which === 'before' ? before.pivot : after.pivot;
        pivot.scale.setScalar(unit * state.scale);
        pivot.rotation.z = -state.roll * Math.PI / 180;
      },
      dispose() {
        before.dispose();
        after.dispose();
      },
    };
  },
};

export default template;
