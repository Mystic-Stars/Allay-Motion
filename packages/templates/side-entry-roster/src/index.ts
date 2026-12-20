import type { TemplateModule } from '@allay/template-sdk';
import { bool, num, rgbOf, str } from '../../_lib/src/gui-kit';
import { pose, teamX, TITLE_CENTER } from './layout';
import { FACE_SIZE, roster } from './roster';

const template: TemplateModule = {
  async setup(ctx) {
    const r = roster(ctx);
    const { params, stage } = ctx;
    const right = params.side === 'right';
    const gap = num(params.gap, 12);
    const { step } = pose(0, right, gap);
    const strip = r.group(0, 180);
    const accent = rgbOf(params.accent, '#FC28E2');
    const colors = ['#FC2726', '#2785FC', '#00F923', accent, '#FC8525'];
    const prefix = str(params.prefix, 'Team').trim();
    const teams = await Promise.all(colors.map(async (color, index) => {
      const team = r.group(teamX(index, right, gap), 0, 0, strip);
      const title = index === 3 ? str(params.team, 'Team Main') : prefix ? `${prefix} ${index + 1}` : '';
      r.frame(team, step, color);
      r.label(team, title, TITLE_CENTER.y, 4, 282, color, TITLE_CENTER.x);
      const faces = await Promise.all(Array.from({ length: 4 }, (_, j) => (
        r.head(team, `skin${j + 1}`, (j - 1.5) * step, 35, index, j)
      )));
      return { team, faces };
    }));
    const target = teams[3]!;
    const newcomer = await r.head(target.team, 'skin', step / 2, 85, 3, 2);
    if (bool(params.showName, false)) {
      r.label(newcomer, str(params.member, ''), 84, 2.25, step - 10, '#444444');
    }
    return {
      duration: r.duration,
      cutTime: null,
      dispose: r.dispose,
      update(t) {
        // 原片只有幕边和竖向退场带快门拖影，横排与头像按输出帧锁定。
        const { f, frame, visible } = r.sample(t);
        const p = pose(f, right, gap, frame);
        r.root.visible = visible && p.top < 360;
        r.top.value = p.top;
        r.curve.value = p.curve;
        r.skew.value = p.skew;
        strip.position.set(p.x, 180 - p.fall * stage.height / (360 * r.fit), 0);
        for (const { team } of teams) {
          team.visible = Math.abs(team.position.x + p.x) < stage.width / (2 * r.fit) + 1.5 * step + 52;
        }
        newcomer.visible = p.diameter > 0;
        newcomer.scale.setScalar(p.diameter / FACE_SIZE);
        target.faces[2]!.visible = !p.joined;
      },
    };
  },
};

export default template;
