import type { TemplateModule } from '@allay/template-sdk';
import { bool, num, rgbOf } from '../../_lib/src/gui-kit';
import { CUES, FACE, pose, ROW_TOPS, SEG } from './layout';
import { roster } from './roster';

type Roster = ReturnType<typeof roster>;
type Ink = ReturnType<Roster['ink']>;
type Group = ReturnType<Roster['group']>;

const SLOT_LEFT = 197.8;
const SLOT_WIDTH = 252.5;

// 队签、凹槽、空位三层使用不同的明度。以显示色分量混合，再交给 quads 转线性。
function tint(hex: string, gain: number, bias = 0) {
  const components = [1, 3, 5].map(start => {
    const value = Number.parseInt(hex.slice(start, start + 2), 16) * gain + bias;
    return Math.round(Math.max(0, Math.min(255, value))).toString(16).padStart(2, '0');
  });
  return '#' + components.join('');
}

function badge({ rect }: Ink, color: string) {
  rect(84, 0, 115, 36, tint(color, .2));
  rect(82.3, 2, 117, 32, tint(color, .52));
  rect(84.1, 1.9, 114, 29.5, tint(color, 1, 42));
  rect(86, 3.7, 112, 26.8, color);
  rect(86, 30.5, 112, 3.5, tint(color, .56, 9));
}

function vacant(layer: Ink, x: number, width: number, color: string) {
  const u = Math.min(3.35, (width - 6) / 7);
  // 七格禁用符号的四个角各退一个像素。
  const left = x - 3.5 * u;
  const top = 24.4 - 3.5 * u;
  for (const edge of [0, 6]) {
    layer.rect(left + u, top + edge * u, u * 5, u, color);
    layer.rect(left + edge * u, top + u, u, u * 5, color);
  }
  for (let k = 1; k <= 5; k++) layer.rect(left + k * u, top + k * u, u, u, color);
}

function scrollbar(r: Roster) {
  const rail = r.group(0, 0, 1, r.page);
  const groove = r.ink(rail, 5);
  groove.bevel(0, 43.6, 33, 274, 2, '#5F5F5F', '#303030', '#FFFFFF');
  groove.q.commit();
  const thumb = r.group(4.55, 0, 2, rail);
  const handle = r.ink(thumb, 12);
  handle.bevel(0, 0, 23.7, 31.8, 2, '#C3C3C3', '#FFFFFF', '#999999');
  for (let k = 0; k < 5; k++) handle.rect(4, 5.2 + 5.1 * k, 15.7, 2.7, '#838383');
  handle.q.commit();
  r.pointer(thumb);
  return { rail, thumb };
}

function panel(r: Roster, w: number, h: number, opaque: boolean) {
  const top = { value: 360 };
  // 以整个画幅写深度，竖幅时也把滚动至名册上、下沿外的头像裁掉。
  r.plane(r.root, w, h, 500, `varying vec2 screen;
    uniform float top, width, height;
    void main(){
      vec2 p=(screen-.5)*vec2(width,height)+vec2(320.,180.);
      float x=(p.x-318.)/320.;
      float limit=top+(76.5+.119*top)*x*x*(.897+.103*x*x);
      if(p.y>=max(limit,0.) && p.y<360. && p.x>=0. && p.x<640.) discard;
      gl_FragColor=vec4(0.);
    }`, { top, width: { value: w }, height: { value: h } }, true);
  if (opaque) {
    r.plane(r.root, 640, 360, -100, `varying vec2 screen;
      void main(){
        float v=mix(197.,164.,screen.y)/255.;
        gl_FragColor=vec4(vec3(pow((v+.055)/1.055,2.4)),1.);
      }`, {}).renderOrder = -100;
  }
  return top;
}

function drawRow(r: Roster, row: Group, color: string, slots: number, filled: number) {
  const step = SLOT_WIDTH / slots;
  const layer = r.ink(row, 5 + slots * 15);
  const fill = tint(color, .51, 112);
  const bevel = tint(color, .71, 38);
  badge(layer, color);
  for (let j = 0; j < slots; j++) {
    const x = SLOT_LEFT + j * step;
    layer.bevel(x, 0, step, 50.3, 3.3, fill, bevel, '#FEFEFE');
    layer.rect(x, 0, step - 3, 1.95, color);
    if (j >= filled) vacant(layer, x + step / 2 - .6, step, tint(color, .65, 64));
  }
  layer.q.commit();
  return { step, width: Math.min(step * .76, FACE), center: (j: number) => SLOT_LEFT + step * (j + .5) - .6 };
}

const template: TemplateModule = {
  async setup(ctx) {
    const r = roster(ctx, SEG, CUES);
    const top = panel(r, ctx.stage.width / r.fit, ctx.stage.height / r.fit, bool(ctx.params.background, true));
    const left = num(ctx.params.leftSize, 6);
    const right = num(ctx.params.rightSize, 4);
    const list = r.group(0, 0, 0, r.page);
    const accent = rgbOf(ctx.params.accent, '#6420D5');
    // 第七队在原片里始终有五张脸。超过五人时，转出的是候补位。
    const fromBench = left > 5;
    const rows = await Promise.all([
      { index: 2, color: '#DDBD21', filled: 4 },
      { index: 3, color: '#77D51F', filled: 3 },
      { index: 4, color: '#1FD58A', filled: 2 },
      { index: 5, color: '#1F8FD4', filled: 4 },
      { index: 6, color: '#1F28D4', filled: left - 1 },
      { index: 7, color: accent, filled: right },
      { index: 8, color: '#D11FD4', filled: 5 },
      { index: 9, color: '#D51F66', filled: 3 },
    ].map(async ({ index, color, filled }) => {
      const row = r.group(0, ROW_TOPS[index]!, 0, list);
      const slots = Math.max(5, index === 7 ? right + 1 : filled);
      const cell = drawRow(r, row, color, slots, filled);
      const name = index === 6 ? r.text('fromTeam') : index === 7 ? r.text('toTeam') : `${r.text('team')} ${index + 1}`;
      r.label(row, name, 140, 16.1, 2.34, 106, '#FFFFFF', 2.35);
      await Promise.all(Array.from({ length: filled }, (_, j) =>
        r.head(row, `skin${j + 1}`, cell.center(j), 23.9, cell.width)));
      return { row, cell };
    }));
    const old = rows[4]!;
    const target = rows[5]!;
    const source = fromBench ? null : await r.head(old.row, 'skin', old.cell.center(left - 1), 23.9, old.cell.width);
    const newcomer = await r.head(target.row, 'skin', target.cell.center(right), 23.9, target.cell.width);
    if (bool(ctx.params.showName, false)) r.label(newcomer, r.text('member'), 0, 34, 1.75, 90);
    const { rail, thumb } = scrollbar(r);
    return r.run(f => {
      const p = pose(f, left, right);
      top.value = p.top;
      list.position.y = -p.offset;
      rail.position.x = p.railX;
      thumb.position.y = -p.thumb;
      if (source) source.visible = !p.moved;
      newcomer.visible = p.moved;
      newcomer.scale.setScalar(p.pop);
      for (const { row } of rows) {
        const y = p.offset - row.position.y;
        row.visible = y < 360 && y > -60;
      }
    });
  },
};

export default template;
