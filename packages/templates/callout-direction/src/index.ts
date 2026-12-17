import type { TemplateModule } from '@allay/template-sdk';
import { fontOf, num, str } from '../../_lib/src/gui-kit';
import { noteHeading } from '../../_lib/src/note-heading';
import { arrowAt, pointOn, route, type Point } from './layout';

const template: TemplateModule = {
  async setup(ctx) {
    const { params, THREE, stage } = ctx;
    const title = str(params.label, '').trim();
    const subtitle = str(params.caption, '').trim();
    const plate = noteHeading(ctx, title, false);
    const small = subtitle ? ctx.text.create({ text: subtitle, size: 2.08, align: 'left', font: { ...fontOf(params.captionFont), shadow: true } }) : null;
    if (small) plate.group.add(small.object);
    const w = Math.max(175, Math.min(400, plate.width + 48), (small?.width ?? 0) + 20);
    const fit = Math.min(3 * num(params.scale, 1), stage.width * 0.72 / w, stage.height * 0.54 / 184);
    const width = stage.width / fit, height = stage.height / fit;
    const path = route(width, height, w, 184, num(params.targetX, 0.056), num(params.targetY, 0.467), num(params.elbow, 24));
    plate.group.scale.setScalar(fit);
    plate.group.position.set((path.x - width / 2) * fit, (height / 2 - path.y) * fit, 0);
    plate.place(w, path.inside ? 184 : 115, 12, 70, 12, 96, w - 12);

    // 按曲线取样画独立的虚线段，阴影与白线共用几何。短箭头按距离等比收小箭镞。
    const quad = new THREE.PlaneGeometry(1, 1);
    const white = new THREE.MeshBasicMaterial({ transparent: true, depthWrite: false });
    const black = new THREE.MeshBasicMaterial({ transparent: true, depthWrite: false, color: 0 });
    const length = Math.hypot(path.end.x - path.start.x, path.end.y - path.start.y);
    const dashes = Math.max(2, Math.ceil(length / 31));
    const lines = Array.from({ length: dashes * 4 + 2 }, () => {
      const line = new THREE.Mesh(quad, white), shade = new THREE.Mesh(quad, black);
      plate.group.add(line, shade);
      return (a: Point, b: Point, show: boolean) => {
        const dx = b.x - a.x, dy = b.y - a.y;
        const size = Math.hypot(dx, dy);
        line.visible = shade.visible = show && size > 0.001;
        line.scale.set(size + 1, 5, 1);
        shade.scale.copy(line.scale);
        line.rotation.z = shade.rotation.z = -Math.atan2(dy, dx);
        line.position.set(a.x + dx / 2 - path.x, path.y - a.y - dy / 2, 3);
        shade.position.set(line.position.x + 1, line.position.y - 2.6, 2);
      };
    });
    return {
      duration: plate.win.duration, cutTime: null,
      update(t) {
        const { f, fade } = plate.update(t);
        const { progress, tip, caption, shift } = arrowAt(f);
        if (small) {
          small.object.position.set(9 + shift, -23, 1);
          small.setOpacity(fade * caption);
        }
        white.opacity = fade;
        black.opacity = fade * 0.46;
        const period = 1 / (dashes - 0.36);
        for (let i = 0; i < dashes * 4; i++) {
          const start = (Math.floor(i / 4) + (i % 4) * 0.16) * period;
          const end = Math.min(progress, start + period * 0.16);
          lines[i]!(pointOn(path, start), pointOn(path, end), start < progress);
        }
        const head = pointOn(path, progress), back = pointOn(path, Math.max(0, progress - 0.07));
        const angle = Math.atan2(back.y - head.y, back.x - head.x);
        const radius = Math.min(26, length * 0.42) * tip;
        for (const side of [-1, 1]) {
          const a = angle + side * 0.73;
          lines[dashes * 4 + Number(side > 0)]!(head, { x: head.x + Math.cos(a) * radius, y: head.y + Math.sin(a) * radius }, tip > 0);
        }
      },
      dispose() { plate.dispose(); quad.dispose(); white.dispose(); black.dispose(); },
    };
  },
};
export default template;
