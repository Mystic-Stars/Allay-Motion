import { shadowIcon } from '../../_lib/src/shadow-icon';
import type { TemplateModule } from '@allay/template-sdk';
import { fontOf, num, str } from '../../_lib/src/gui-kit';
import { clipGlyph } from '../../_lib/src/clip-glyph';
import { showcase } from '../../_lib/src/showcase';
import { SEG, captionAt, clamp, lamps } from './layout';
import { MASK, ROOM } from './surface';

const template: TemplateModule = {
  async setup(ctx) {
    const { params } = ctx;
    const s = showcase(ctx, SEG);
    const f = { value: 0 };
    const edge = { value: 346 };
    s.backdrop(MASK, { f, edge }, true);
    s.backdrop(ROOM, { f });
    const angle = num(params.angle, 30);
    const icon = s.keep(await shadowIcon(ctx, 'item', '?', 0.045, 0.53));
    s.root.add(icon.root);
    const beams = [0, 1].map(i => {
      const strength = { value: 0 };
      const plane = s.plane(s.root, 400, 256, -270, `varying vec2 screen; uniform float strength,side;
        void main(){float y=screen.y; float halfWidth=.442-.211*y;
          float area=1.-smoothstep(halfWidth-.004,halfWidth,abs(screen.x-.5));
          vec3 col=mix(vec3(.67,.46,.27),vec3(.74,.53,.31),side);
          gl_FragColor=vec4(col,area*y*y*.32*strength);
          #include <colorspace_fragment>
        }`, { strength, side: { value: i } });
      plane.position.set(i ? 2 : -2, -38, -270);
      return strength;
    });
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
        edge.value = pose.top;
        icon.root.position.set(-24, -23 - pose.fall, 0);
        icon.root.scale.setScalar(186);
        icon.root.rotation.z = 0.6 + pose.angle;
        const power = clamp((frame - 18) / 35);
        beams[0]!.value = power * pose.first; beams[1]!.value = power * pose.second;
        names.forEach((draw, i) => draw(frame, pose.index === i));
      },
    };
  },
};
export default template;
