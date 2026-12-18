// 023 展开地图 allay.builtin.map-unfold（docs/templates/map-unfold.md）。
// 进入：一张地图从画面下方举起来，从平拿着的角度立起、凑到镜头前，纸面铺满画面；纸上可以写一行标题、画一个玩家标记。
// 剪辑点：纸面（不透明的底 + map_background）盖满画面。退出：地图缩回手里、往下放出画面。
// 只用公开的模板接口：THREE 和所有辅助函数都从 ctx 拿，只从 template-sdk 做类型导入（04-templates.md 4.9）。
import type { SetupContext, TemplateInstance, TemplateModule } from '@allay/template-sdk';
import { bool, fontOf, num, rgbOf, str } from '../../_lib/src/gui-kit';
import { DECORATION_SIZE, decorationMesh, INK_PLAIN, loadDecoration, mapPaper, mapParts } from '../../_lib/src/item-map';
import { eased, transitionWindows } from '../../_lib/src/timing';
import { coverSize, lowerPose, raisePose, type Pose } from './layout';

const template: TemplateModule = {
  async setup(ctx: SetupContext): Promise<TemplateInstance> {
    const { stage, scene, params } = ctx;
    const W = stage.width;
    const H = stage.height;
    const win = transitionWindows(stage.fps, num(params.inDuration, 0.8), num(params.hold, 0.3), num(params.outDuration, 0.6));
    const ease = ctx.ease.from(params.easing ?? 'cubicOut');
    const easeOut = ctx.ease.from('quadIn');
    ctx.setCamera(ctx.createStageCamera({ fov: 40 }));

    const size = coverSize(W, H);
    const parts = mapParts();
    const paper = await mapPaper(ctx, parts, size, rgbOf(params.paperTint, '#FFFFFF'), true);
    const holder = new ctx.THREE.Object3D();
    holder.add(paper.object);
    scene.add(holder);

    // 标题：纸面上、画面中线偏上（铺满时纸的局部坐标就是舞台坐标），墨色、不带阴影；太长时换行
    const title = str(params.title, '').trim();
    if (title !== '') {
      const text = ctx.text.create({
        text: title,
        size: Math.max(0.1, num(params.titleScale, 1.3)) * paper.unit,
        color: rgbOf(params.titleColor, '#3F2F1E'),
        align: 'center',
        maxWidth: 0.85 * W,
        font: fontOf(params.titleFont),
      });
      text.object.position.set(0, 0.17 * H, 0.03 * size);
      paper.object.add(text.object);
    }

    // 玩家标记：画面中心偏下，朝上
    if (bool(params.marker, true)) {
      const deco = await loadDecoration(ctx, 'player');
      const mesh = decorationMesh(ctx, parts, deco, DECORATION_SIZE * paper.unit * 1.25, INK_PLAIN);
      mesh.position.set(0, title !== '' ? -0.1 * H : 0, 0.03 * size);
      paper.object.add(mesh);
    }

    // 音效：开始举起时（制图台取出成品的“唰”一声）
    ctx.audio.cue(typeof params.sound === 'string' ? params.sound : null, win.in.start, { gain: num(params.volume, 0.8) });

    const apply = (p: Pose) => {
      holder.position.set(0, p.y, 0);
      holder.rotation.set(p.pitch, 0, p.roll);
      holder.scale.setScalar(p.scale);
    };

    return {
      duration: win.duration,
      cutTime: win.cutTime,
      update(t: number) {
        if (t <= win.cutTime) apply(raisePose(eased(t, win.in, ease), H, size));
        else apply(lowerPose(eased(t, win.out, easeOut), H, size));
      },
      dispose() {
        parts.dispose();
      },
    };
  },
};

export default template;
