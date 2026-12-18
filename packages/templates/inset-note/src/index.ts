import type { TemplateModule } from '@allay/template-sdk';
import { fontOf, num, str } from '../../_lib/src/gui-kit';
import { noteHeading } from '../../_lib/src/note-heading';
import { detailAt, noteBox } from './layout';

const template: TemplateModule = {
  async setup(ctx) {
    const { params, stage } = ctx;
    const title = str(params.title, '').trim();
    const detail = str(params.detail, '').trim();
    const inset = num(params.inset, 14);
    const plate = noteHeading(ctx, title, true);
    const rows = (detail ? detail.split(/\r?\n/u) : []).map((text) => {
      const label = text.trim() ? ctx.text.create({ text, align: 'left', size: 1.48, maxWidth: 460,
        font: { ...fontOf(params.detailFont), shadow: true } }) : null;
      if (label) plate.group.add(label.object);
      return { label, width: label?.width ?? 0, height: label?.height ?? 0 };
    });
    const box = noteBox(plate.width, rows, inset);
    const fit = Math.min(3 * num(params.scale, 1), stage.width * 0.82 / box.width, stage.height * 0.9 / box.height);
    plate.group.scale.setScalar(fit);
    plate.group.position.set(-stage.width * 0.4785, stage.height * 0.4705, 0);
    if (title || detail) plate.place(box.width, box.height, inset + 6, box.baseline, inset - 6, inset + 54, box.width - 2 * inset - 2);
    return {
      duration: plate.win.duration, cutTime: null,
      update(t) {
        const { f, fade } = plate.update(t);
        if (!title && !detail) plate.group.visible = false;
        rows.forEach(({ label }, i) => {
          if (!label) return;
          const pose = detailAt(f, i, rows.length);
          label.object.position.set(inset + 1 + pose.x, -box.centers[i]! - 6, 1);
          label.setOpacity(fade * pose.alpha);
        });
      },
      dispose: plate.dispose,
    };
  },
};
export default template;
