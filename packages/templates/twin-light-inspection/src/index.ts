import { shadowIcon } from '../../_lib/src/shadow-icon';
import type { TemplateModule } from '@allay/template-sdk';
import { fontOf, num, str } from '../../_lib/src/gui-kit';
import { clipGlyph } from '../../_lib/src/clip-glyph';
import { showcase } from '../../_lib/src/showcase';
import { SEG, captionAt, lamps } from './layout';
import { MASK, ROOM } from './surface';

const template: TemplateModule = {
  async setup(ctx) {
    const { params } = ctx;
    const s = showcase(ctx, SEG);
    const f = { value: 0 }, edge = { value: 350 }, centerY = { value: 640 };
    const first = { value: 0 }, second = { value: 0 };
    s.backdrop(MASK, { edge, centerY }, true);
    s.backdrop(ROOM, { f, first, second });
    const angle = num(params.angle, 30);
    const bow = params.item === 'minecraft:bow';
    const icon = s.keep(await shadowIcon(ctx, 'item', '?', 0, .69));
    const mount = s.group(0, 0);
    mount.add(icon.root);
    const [shadow, face] = icon.root.children;
    if (bow) {
      face?.traverse(node => {
        if (!(node instanceof ctx.THREE.Mesh)) return;
        for (const material of Array.isArray(node.material) ? node.material : [node.material]) {
          if (material instanceof ctx.THREE.MeshBasicMaterial) material.color.multiplyScalar(1.65);
        }
      });
    }
    const font = fontOf(params.titleFont);
    const names = ['first', 'second'].map(key => {
      const name = str(params[key], '').trim();
      const chars = Array.from(new Intl.Segmenter('en', { granularity: 'grapheme' }).segment(name), v => v.segment);
      const holder = s.group(0, 0, 4);
      let width = 0;
      const letters = chars.map((text, index) => {
        if (!text.trim()) { width += 13; return null; }
        const face = s.keep(clipGlyph(ctx, { text, font, size: 3.1, cells: 2, top: '#FFF98D', bottom: '#F8D93B',
          bevel: true, edgeLight: .42, shadow: font.shadow ? { color: '#190D08', offset: 1 } : null }));
        holder.add(face.object);
        const x = width + face.width / 2;
        width += face.width + 1.6;
        return (frame: number) => {
          const p = captionAt(frame, index, chars.length);
          face.object.position.set((x - (width - 1.6) / 2) * p.spread, 180 - p.y, 0);
          face.object.scale.setScalar(p.scale);
          face.object.visible = p.scale > 0;
        };
      });
      holder.position.y = -1.5;
      holder.scale.x = Math.min(1.13, (name === 'Item Name' ? 155 : 271) / Math.max(1, width - 1.6));
      return (frame: number, active: boolean) => {
        holder.visible = active;
        // 倒拖越过切换点时，两组字形都要恢复到这一时刻。
        for (const draw of letters) draw?.(frame);
      };
    });
    s.cue(12, 'moveSound', 'moveVolume'); s.cue(29); s.cue(271, 'moveSound', 'moveVolume');
    return {
      duration: s.duration, cutTime: null, dispose: s.dispose,
      update(t) {
        const { f: frame, frame: center, visible } = s.sample(t);
        f.value = frame;
        s.root.visible = visible;
        const pose = lamps(frame, angle, params.secondLamp !== false, center);
        edge.value = pose.edge;
        centerY.value = pose.centerY;
        const roll = (bow ? .66 : .6) + pose.angle;
        mount.position.set(bow && face ? -16 : -24, -23 - pose.fall, 0);
        mount.scale.x = bow && face ? 1.18 : 1;
        icon.root.rotation.z = roll;
        // 展品与影子共用外层水平缩放，投影偏移沿画面竖直向下。
        icon.root.scale.setScalar(pose.size);
        if (shadow && face) {
          shadow.position.set(-.058 * Math.sin(roll), -.058 * Math.cos(roll), -.1);
        }
        first.value = pose.power * pose.first;
        second.value = pose.power * pose.second;
        names.forEach((draw, i) => draw(frame, pose.index === i));
      },
    };
  },
};
export default template;
