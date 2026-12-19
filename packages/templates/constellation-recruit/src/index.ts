import type { TemplateModule } from '@allay/template-sdk';
import { bool, num } from '../../_lib/src/gui-kit';
import { showcase } from '../../_lib/src/showcase';
import { CUES, placement, pose, SEG } from './layout';
import { labels } from './lettering';
import { drawPanel, drawSlider, drawTray, panelShadow } from './panel';
import { portraits } from './portraits';

const template: TemplateModule = {
  async setup(ctx) {
    const stage = showcase(ctx, SEG, 1920, 1080);
    const { params } = ctx;
    const members = Math.max(2, Math.min(7, Math.round(num(params.members, 5))));
    const ease = ctx.ease.from(params.easing);
    const layout = placement(ctx);
    stage.root.scale.setScalar(layout.scale);
    stage.root.visible = false;

    const page = stage.group(-960, -540);
    const shadowZoom = panelShadow(stage, page);
    drawPanel(ctx, stage, page);
    const slider = drawSlider(stage, page, bool(params.cursor, true));
    const updateLabels = labels(ctx, stage, page);
    // 只放大头像窗。滑轨、队号、底梁和指针都随整板移动。
    const zoom = stage.group(0, 0);
    const tray = stage.group(-960, -540, 0, zoom);
    drawTray(ctx, stage, tray, members);
    const updatePortraits = await portraits(ctx, stage, tray, members, layout.scale);
    for (const event of CUES) {
      if (num(params[event.volume], 1) > 0) stage.cue(event.frame, event.sound, event.volume);
    }

    return {
      duration: stage.duration,
      cutTime: null,
      dispose: stage.dispose,
      update(t) {
        const { f, frame } = stage.sample(t);
        // 用实际子帧守住首尾余量，非整帧时长的退场终点可能被取整到上一帧。
        // 再按输出帧中心切换显隐，保留原片 F2–217 的曝光范围。
        stage.root.visible = f > SEG.inStart && f < SEG.outEnd
          && frame > SEG.inStart + 1e-7 && frame < 218 - 1e-7;
        const state = pose(f, ease, frame);
        stage.root.position.set(layout.x, layout.y - state.offset * layout.travel, 0);
        slider.position.x = state.slider;
        zoom.scale.setScalar(state.zoom);
        shadowZoom.value = state.zoom;
        updateLabels(state.countFrame, state.joined);
        updatePortraits(f, state.selectedY, state.recruit, state.joined);
      },
    };
  },
};

export default template;
