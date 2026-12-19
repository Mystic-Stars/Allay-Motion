import type { TemplateModule } from '@allay/template-sdk';
import { bool, fontOf, num, rgbOf } from '../../_lib/src/gui-kit';
import { clipGlyph } from '../../_lib/src/clip-glyph';
import { roster } from './roster';
import { CUES, SEG, pose, seatLayout } from './layout';
import { plate, portraitShadow, seat, shine } from './panel';

const template: TemplateModule = {
  async setup(ctx) {
    const r = roster(ctx, SEG, CUES);
    const { params, THREE } = ctx;
    const count = num(params.count, 5);
    const hue = rgbOf(params.arcHue, '#21FFCA');
    const tint = { value: new THREE.Color(hue) };
    const edge = { value: 0 };
    const gleam = { value: 0 };
    const panel = r.group(0, 0, 0, r.page);
    r.backdrop('void main(){gl_FragColor=vec4(.004,.018,.013,1.);}');
    const backing = r.plane(panel, 440, 168, 0, plate, { tint, edge });
    backing.position.set(210, -72, 0);
    backing.renderOrder = -5;
    const light = r.plane(panel, 384, 119, 92, shine, { tint, gleam });
    light.position.set(210, -72.9, 92);
    light.renderOrder = 10;

    // 队名按词排，保留 9 像素空隙。游戏字体七行字面压到实拍的 15 像素。
    const words = r.text('team').trim().split(/\s+/u).filter(Boolean);
    const heading = r.group(24.2, 30.5, 58, panel);
    let advance = 0;
    for (const word of words) {
      const glyph = r.keep(clipGlyph(ctx, {
        text: word, font: fontOf(params.font), size: 3.04, cells: 2,
        top: hue, bottom: hue, edgeLight: .024,
        shadow: { color: '#08251D', offset: .96 },
      }));
      heading.add(glyph.object);
      glyph.object.position.x = advance + glyph.width / 2;
      advance += glyph.width + 6.1;
    }
    const fit = Math.min(1, 137 / Math.max(1, advance - 6.1));
    heading.scale.set(fit, fit * .708, 1);

    const heads = await Promise.all(Array.from({ length: count }, async (_, i) => {
      const { centre, face, width, size, pitch } = seatLayout(count, i);
      const cell = r.plane(panel, width, 72.3, 2, seat, { tint });
      cell.position.set(centre, -91.25, 2);
      cell.renderOrder = -4;
      const head = await r.head(panel, `skin${i + 1}`, face, 89.4, size);
      const shadow = r.plane(head, size * 1.23, size * 1.23, -28, portraitShadow, {});
      shadow.position.set(.8, -1.4, -28);
      shadow.renderOrder = -3;
      if (bool(params.showNames, false)) r.label(head, r.text(`name${i + 1}`), 0, 55, 12, pitch - 6);
      return head;
    }));
    return r.run(f => {
      const state = pose(f, count);
      panel.position.x = state.x;
      edge.value = state.edge;
      gleam.value = state.gleam;
      light.visible = f >= 74 && f < 130;
      heads.forEach((head, i) => {
        const scale = state.seats[i]!;
        head.visible = scale > 0;
        head.scale.setScalar(scale);
      });
    });
  },
};

export default template;
