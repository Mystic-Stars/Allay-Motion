// C117 棱角试块 allay.builtin.cornerstone-turn（docs/templates/cornerstone-turn.md）。
// 一只探出头的潜影贝（原版实体模型，默认紫色）从画面下边翻滚着升上来，转到正面停住，停着时左右轻轻转一点，
// 最后往前倒着掉出画面下边。节奏和角度按参考片 124 的帧号逐帧量（见 layout.ts）。
// 只用公开的模板接口：THREE 和所有辅助函数都从 ctx 拿，只从 template-sdk 做类型导入（04-templates.md 4.9）。
import type { SetupContext, TemplateInstance, TemplateModule } from '@allay/template-sdk';
import { num, str } from '../../_lib/src/gui-kit';
import { overlayWindows } from '../../_lib/src/timing';
import { appearAt, BLOCK, poseAt } from './layout';

const DEG = Math.PI / 180;
/** 实体或贴图都没有时退回的方块（方块目录里有） */
const FALLBACK_BLOCK = 'minecraft:amethyst_block';

const template: TemplateModule = {
  async setup(ctx: SetupContext): Promise<TemplateInstance> {
    const { THREE, stage, scene, params } = ctx;
    const win = overlayWindows(stage.fps, num(params.inDuration, 1.208), num(params.hold, 1.433), num(params.outDuration, 1.017));
    const k = (stage.height / 1080) * num(params.scale, 1);
    const peek = Math.min(1, Math.max(0, num(params.peek, 0.4)));

    // group 的原点是盒子中心，一个单位一格
    const group = new THREE.Group();
    group.scale.setScalar(BLOCK * k);
    scene.add(group);
    const shulker = await ctx.resources.entity('minecraft:shulker', { variant: str(params.color, 'default'), optional: true, pose: { controls: { peek } } });
    if (shulker) {
      // 壳升起来的高度（格，同实体模型的 peek：8 × (1 − sin((0.5 + peek)π)) 个贴图像素）：中心放在整只的正中
      const lift = (8 * (1 - Math.sin((0.5 + peek) * Math.PI))) / 16;
      shulker.object.position.y = -(1 + lift) / 2;
      group.add(shulker.object);
    } else {
      group.add((await ctx.resources.block(FALLBACK_BLOCK)).single());
    }

    if (typeof params.sound === 'string') ctx.audio.cue(params.sound, appearAt(win), { gain: num(params.volume, 0.4) });

    return {
      duration: win.duration,
      cutTime: null,
      update(t: number) {
        const s = poseAt(t, win);
        group.visible = s.visible;
        if (!s.visible) return;
        group.position.set(s.x * k, s.y * k, 0);
        group.rotation.set(s.pitch * DEG, s.yaw * DEG, s.roll * DEG, 'ZXY');
      },
      dispose() {
        scene.remove(group);
      },
    };
  },
};

export default template;
