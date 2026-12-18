import type { TemplateModule } from '@allay/template-sdk';
import { shadowIcon } from '../../_lib/src/shadow-icon';
import { clipGlyph } from '../../_lib/src/clip-glyph';
import { fontOf, num, str } from '../../_lib/src/gui-kit';
import { showcase } from '../../_lib/src/showcase';
import { SEG, clamp, poolAt, titleAt } from './layout';
import { MASK, ROOM } from './surface';

const template: TemplateModule = {
  async setup(ctx) {
    const { params } = ctx;
    const s = showcase(ctx, SEG);
    const edge = { value: 360 }, power = { value: 0 };
    const pool = num(params.pool, 72);
    const isolated = params.isolated === true;
    s.backdrop(MASK, { edge }, true);
    if (!isolated) s.backdrop(ROOM, { power, pool: { value: pool } });
    const item = s.keep(await shadowIcon(ctx, 'item', '?', .055, .48));
    s.root.add(item.root);
    const patch = s.plane(s.root, 2, 48, -168, `varying vec2 screen;
      uniform float strength;
      void main(){vec2 p=2.*screen-1.; float a=max(0.,1.-dot(p,p));
        gl_FragColor=vec4(.19,.57,.98,strength*a*a);
        #include <colorspace_fragment>
      }`, { strength: { value: isolated ? .33 : .05 } });
    const font = fontOf(params.titleFont);
    const name = str(params.name, '').trim();
    const chars = Array.from(new Intl.Segmenter('en', { granularity: 'grapheme' }).segment(name), part => part.segment);
    const line = s.group(0, 0, 4);
    let width = 0;
    const letters = chars.map((text, index) => {
      if (!text.trim()) { width += 16; return null; }
      const glyph = s.keep(clipGlyph(ctx, { text, font, cells: 2, size: 3.8, top: '#B2F5FF', bottom: '#69C4F3',
        edgeLight: .62, bevel: true, wideEdge: true, shadow: font.shadow ? { color: '#09101B', offset: 1.1 } : null }));
      line.add(glyph.object);
      const x = width + glyph.width / 2;
      width += glyph.width + 2;
      return (frame: number) => {
        const p = titleAt(frame, index, chars.length);
        glyph.object.visible = p.alpha > 0;
        glyph.object.position.set((x - (width - 2) / 2) * p.spread, 180 - p.y, 0);
        glyph.object.scale.setScalar(p.scale);
        glyph.setOpacity(p.alpha);
      };
    });
    line.scale.x = Math.min(name === 'Item Name' && font.family === 'embedded:default' ? 1.25 : 1, 194 / Math.max(1, width - 2));
    s.cue(12); s.cue(209, 'moveSound', 'moveVolume');
    return {
      duration: s.duration, cutTime: null, dispose: s.dispose,
      update(t) {
        const { f: frame, visible } = s.sample(t);
        s.root.visible = visible;
        const p = poolAt(frame, pool);
        edge.value = p.top;
        item.root.position.set(0, 180 - p.y, p.itemZ);
        item.root.rotation.z = p.angle;
        item.root.scale.setScalar(p.size);
        item.root.visible = frame >= 6.5;
        patch.position.set(0, 180 - p.floor, p.poolZ);
        patch.scale.x = p.width;
        power.value = p.power;
        patch.scale.y = clamp((frame - 26) / 10);
        patch.visible = frame > 26;
        for (const draw of letters) draw?.(frame);
      },
    };
  },
};
export default template;
