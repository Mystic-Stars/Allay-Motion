import type { TemplateModule } from '@allay/template-sdk';
import { roster } from './roster';
import { bool, num, rgbOf } from '../../_lib/src/gui-kit';
import { CUES, SEG, pose, titleLayout, vacancyLayout } from './layout';
import { faceShadow, sweep, windowPanel } from './panel';

const template: TemplateModule = {
  async setup(ctx) {
    const r = roster(ctx, SEG, CUES);
    const { params, THREE } = ctx;
    const current = num(params.current, 3);
    const { faces, step } = pose(0, current);
    const pitch = { value: step };
    const gleam = { value: 0 };
    const occupied = { value: Math.max(0, current - 1) };
    const panel = r.group(0, 0, 0, r.page);
    r.backdrop('void main(){gl_FragColor=vec4(.04,.002,.007,1.);}');
    const red = { value: new THREE.Color(rgbOf(params.red, '#E80018')) };
    const vacancy = vacancyLayout(step);
    const body = r.plane(panel, 390, 186, 0, windowPanel, {
      red, pitch, symbolCell: { value: new THREE.Vector2(vacancy.dx, vacancy.dy) },
    });
    body.position.set(189, -87, 0);
    body.renderOrder = -5;
    const light = r.plane(panel, 331, 130.7, 95, sweep, { gleam, pitch, occupied });
    light.position.set(184.7, -82.95, 95);
    light.renderOrder = 10;

    // 大小写混排，词间的空档比游戏字体的默认空格窄一个像素格。
    const title = r.group(0, 0, 60, panel);
    let advance = 0;
    for (const word of r.text('team').trim().split(/\s+/u).filter(Boolean)) {
      const shadow = r.label(title, word, 0, 2.5, 2.53, 1000, '#3D0003', 0);
      const part = r.label(title, word, 0, 0, 2.53, 1000, '#FFFFFF', 0);
      const width = part.width;
      part.group.position.x = advance + width / 2;
      shadow.group.position.x = part.group.position.x + 2.55;
      advance += width + 4.85;
    }
    const lettering = titleLayout(advance - 4.85);
    title.position.set(lettering.x, -lettering.y, 60);
    title.scale.set(lettering.scaleX, lettering.scaleY, 1);

    const size = 44 * step / 60.96;
    const heads = await Promise.all(faces.slice(0, current + 1).map(async (x, i) => {
      const key = i === current ? 'skin' : `skin${i + 1}`;
      const head = await r.head(panel, key, x, 104.7, size);
      const shade = r.plane(head, size * 1.24, size * 1.24, -30, faceShadow, {});
      shade.position.set(.6, -1.3, -30);
      shade.renderOrder = -3;
      return head;
    }));
    if (bool(params.showName, false)) {
      const name = r.label(heads[current]!, r.text('name'), 0, 65, 2, 110);
      name.group.position.x = Math.min(0, 340 - faces[current]! - Math.min(110, name.width) / 2);
    }
    const cursor = r.pointer(panel, .7);
    return r.run(f => {
      const state = pose(f, current);
      panel.position.x = state.x;
      gleam.value = state.gleam;
      light.visible = f >= 69 && f < 134;
      occupied.value = state.previous > 0 ? state.count : Math.max(0, current - 1);
      if (current > 0) {
        heads[current - 1]!.visible = state.previous > 0;
        heads[current - 1]!.scale.setScalar(state.previous);
      }
      heads[current]!.visible = state.joining > 0;
      heads[current]!.scale.setScalar(state.joining);
      cursor.visible = bool(params.showPointer, false) && f >= 63 && f < 80;
      cursor.position.set(faces[current]! + 5 + Math.max(0, 75 - f) * 3, -114, 180);
    });
  },
};

export default template;
