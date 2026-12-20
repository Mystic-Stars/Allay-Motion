import type { TemplateModule } from '@allay/template-sdk';
import { fontOf, num, str } from '../../_lib/src/gui-kit';
import { overlayWindows } from '../../_lib/src/timing';
import { board } from './board';
import { DEF } from './layout';
import { boardAt, captionCount, contentAt } from './motion';

const template: TemplateModule = {
  async setup(ctx) {
    const { stage, THREE, params } = ctx;
    const [enter, hold, exit] = DEF.durations;
    const win = overlayWindows(stage.fps, num(params.inDuration, enter), num(params.hold, hold), num(params.outDuration, exit));
    const own: { dispose(): void }[] = [];
    const view = await board(ctx, own);
    const font = fontOf(params.font);
    const caption = str(params.caption, '').trim();
    const letters = Array.from(new Intl.Segmenter('en', { granularity: 'grapheme' }).segment(caption));
    const size = DEF.caption!.px;
    const measure = (text: string) => ctx.text.create({ text, size, align: 'left', font }).width;
    const width = measure(caption || ' ');
    const factor = Math.min(1, 1150 * view.fit / Math.max(1, width));
    const end = measure('|');
    const glyphs = letters.map(({ segment, index }) => {
      if (!segment.trim()) return null;
      const advance = measure(caption.slice(0, index) + '|') - end;
      const { object } = ctx.text.create({ text: segment, size, align: 'left', color: '#FFFFFF', font });
      object.scale.setScalar(factor);
      object.position.set((advance - width / 2) * factor, 540 - DEF.caption!.cy, 6);
      view.root.add(object);
      return object;
    });
    const items: { i: number; holder: InstanceType<typeof THREE.Group> }[] = [];
    for (const [i, parent] of view.cells.entries()) {
      const id = str(params[`item${i + 1}`], DEF.defaults[i]!).trim();
      if (!id || id === 'none') continue;
      const entity = await ctx.resources.entity(id, { optional: true });
      if (!entity) continue;
      const turn = new THREE.Group();
      turn.rotation.set(DEF.content.pitch * Math.PI / 180, DEF.content.yaw * Math.PI / 180, 0);
      turn.add(entity.object);
      turn.updateMatrixWorld(true);
      const box = new THREE.Box3().setFromObject(turn);
      const size = box.getSize(new THREE.Vector3());
      const center = box.getCenter(new THREE.Vector3());
      const k = 151 / Math.max(size.x, size.y, 1e-6);
      turn.scale.setScalar(k);
      turn.position.set(-center.x * k, -center.y * k, 2 - box.min.z * k);
      const holder = new THREE.Group();
      holder.add(turn);
      parent.add(holder);
      items.push({ i, holder });
    }
    return {
      duration: win.duration, cutTime: null,
      update(t) {
        const p = boardAt(t, win, stage.fps);
        view.draw(p);
        if (!p.visible) return;
        const count = captionCount(p.f, glyphs.length);
        glyphs.forEach((o, i) => { if (o) o.visible = i < count; });
        for (const { i, holder } of items) {
          const size = contentAt(p.f, i);
          holder.visible = size > 0;
          holder.scale.setScalar(Math.max(size, 1e-5));

        }
      },
      dispose() {
        for (const o of own) o.dispose();
        ctx.scene.remove(view.root);
      },
    };
  },
};

export default template;
