import type { ParamValues, SetupContext } from '@allay/template-sdk';
import { anchorTopLeft, type Anchor } from '../../_lib/src/gui';
import { bool, fontOf, num, str, type Quads } from '../../_lib/src/gui-kit';
import type { showcase } from '../../_lib/src/showcase';
import type { Pose } from './motion';
import { button, gameCaption, hangingFrame, rosterFrame, slider } from './surface';

type Stage = ReturnType<typeof showcase>;
type Node = InstanceType<SetupContext['THREE']['Object3D']>;
type Rect = [x: number, y: number, width: number, height: number, color: string, opacity?: number];

// 所有装饰矩形按绘制次序合批。阴影和倒角在同一层，头像交给单独的局部合成。
export function ink(s: Stage, parent: Node, rects: Rect[], order: number, z = 0): Quads {
  const layer = s.keep(s.quads(rects.length, null, z));
  rects.forEach(([x, y, w, h, color, alpha], i) => {
    layer.rect(i, x, y, w, h);
    layer.color(i, color, alpha);
  });
  layer.object.renderOrder = order;
  parent.add(layer.object);
  layer.commit();
  return layer;
}

export function layout(width: number, height: number, fit: number, params: Readonly<ParamValues>) {
  const anchor = str(params.anchor, 'center') as Anchor;
  const margin = num(params.margin, 48) / fit;
  const inset = anchor === 'center' ? Math.max(0, margin - 48 / fit) : margin;
  // 方、竖幅拉开上下层距，保持五格的宽高比；以最宽的放大帧约束安全宽度。
  const extra = Math.max(0, Math.min(180, (height - 360) * .32));
  const scale = Math.min(num(params.scale, 1), (width - 2 * inset) / 562, (height - 2 * inset) / (360 + 2 * extra));
  const bounds = anchorTopLeft({ width, height }, anchor, 562 * scale, (360 + 2 * extra) * scale, inset);
  const x = bounds.x + 281 * scale;
  const y = bounds.y + (180 + extra) * scale;
  const topSpace = bounds.y / scale;
  return { x, y, scale, extra, topSpace };
}

export type Placement = ReturnType<typeof layout>;

export function curtain(ctx: SetupContext, s: Stage, place: Placement) {
  const top = { value: 360 };
  const radius = { value: 600 };
  const horizon = { value: .46 };
  const uniforms = {
    horizon,
    upper: { value: new ctx.THREE.Color(str(ctx.params.upperColor, '#C4C4C4')) },
    lower: { value: new ctx.THREE.Color(str(ctx.params.lowerColor, '#A9A9A9')) },
  };
  // 在整张预乘画面上做弧形揭幕，前后图层共享同一条带半透明边缘的轮廓。
  // 快速右移时只在相邻快门样本的间隙内沿运动方向滤波，减少细竖线的多重虚影。
  const center = { value: 307 };
  const blur = { value: 0 };
  const shutter = bool(ctx.params.motionBlur, true);
  const finish = ctx.post(`
    uniform float top, center, radius, blur;
    vec4 post(vec2 uv) {
      vec4 c = texture(sceneColor, uv);
      if (blur > 0.) {
        for (int i = 1; i <= 3; i++) {
          vec2 offset = vec2(float(i) * blur / (7. * 640.), 0.);
          c += texture(sceneColor, uv + offset);
          if (uv.x >= offset.x) c += texture(sceneColor, uv - offset);
        }
        return c / 7.;
      }
      float dx = uv.x * 640. - center;
      float boundary = top + radius - sqrt(max(0., radius * radius - dx * dx));
      float d = (1. - uv.y) * 360. - boundary;
      return c * smoothstep(-1.2, 1.2, d);
    }`, { top, center, radius, blur });
  const backdrop = s.backdrop(`
    varying vec2 screen;
    uniform vec3 upper, lower;
    uniform float horizon;
    void main() {
      gl_FragColor = vec4(mix(upper, lower, step(horizon, screen.y)), 1.);
    }`, uniforms);
  backdrop.renderOrder = -100;
  return (p: Pose) => {
    top.value = p.arcTop;
    radius.value = p.radius;
    center.value = p.arcX;
    blur.value = shutter && p.shift > 0 && p.smear > .15 ? p.smear : 0;
    finish.enabled = p.visible && (p.arcTop > -60 || blur.value > 0);
    horizon.value = (place.y - 15.65 * place.scale * p.zoom) * s.fit / ctx.stage.height;
  };
}

export function panel(ctx: SetupContext, s: Stage, parent: Node) {
  const pivot = s.group(320, 180, 0, parent);
  const page = s.group(-320, -180, 0, pivot);
  const field = rosterFrame(ctx, s, page);
  function update(p: Pose) {
    pivot.scale.setScalar(p.panelScale);
    field.set(p.field);
  }
  return { page, update };
}

// 矢量箭头的尖端恰好落在滑块右侧的凹槽，描边按到七条线段的距离计算。
const ARROW = `
  varying vec2 screen;
  void main() {
    vec2 v[7];
    v[0] = vec2(0., 0.);    v[1] = vec2(13., 13.5);
    v[2] = vec2(7.7, 13.5); v[3] = vec2(10.9, 19.2);
    v[4] = vec2(8., 20.8);  v[5] = vec2(4.9, 14.8);
    v[6] = vec2(0., 18.3);
    vec2 p = screen * vec2(18., 25.) - vec2(2.);
    float edge = 100.;
    bool inside = false;
    for (int i = 0; i < 7; i++) {
      vec2 a = v[i], b = v[(i+1)%7], ab = b-a;
      edge = min(edge, length(p - a - ab * clamp(dot(p-a, ab)/dot(ab, ab), 0., 1.)));
      if ((a.y > p.y) != (b.y > p.y) && p.x < a.x + (p.y-a.y)*ab.x/ab.y) inside = !inside;
    }
    if (!inside && edge > .55) discard;
    gl_FragColor = vec4(vec3(inside && edge > .9 ? 1. : .035), 1.);
  }`;

export function controls(ctx: SetupContext, s: Stage, parent: Node, place: Placement) {
  const zoom = s.group(320, 180, 0, parent);
  const page = s.group(-320, -180, 0, zoom);
  const { extra } = place;
  const marks: Rect[] = [];
  for (const left of [true, false]) {
    for (const up of [true, false]) {
      const x = left ? 62 : 577;
      const y = up ? 72 - extra * .33 : 284 + extra * .58;
      marks.push([x, y + (up ? 0 : -15.5), 2.3, 17.8, '#3E3E3E'],
        [x + (left ? 0 : -16.2), y, 18.5, 2.3, '#3E3E3E']);
    }
  }
  const railShift = extra * .58;
  const rail = s.group(0, railShift, 0, page);
  ink(s, page, marks, 1);
  button(s, page, extra);
  const knob = slider(s, rail);
  const arrow = s.group(0, 0, 12, parent);
  const shape = s.plane(arrow, 18, 25, 0, ARROW, {});
  shape.position.set(7, -10.5, 0);
  shape.renderOrder = 8;
  arrow.visible = bool(ctx.params.showPointer, true);
  const exit = str(ctx.params.exitText, 'EXIT');
  const compact = exit === 'EXIT' ? gameCaption(ctx, s, page, exit, fontOf(ctx.params.exitTextFont)) : null;
  if (compact) {
    // 点阵紧排的基线按原片 EXIT 相对按钮的位置确定。
    compact.position.set(318.47, -332.46 - extra, 2);
  } else if (exit) {
    const label = caption(ctx, 'exitText', exit, 'center', 1.51, 103, 14, '#FFFFFF');
    label.position.set(319.1, -333.22 - extra, 2);
    page.add(label);
  }
  return (p: Pose) => {
    zoom.scale.setScalar(p.zoom);
    knob.position.x = 320 + (p.grip - 320) / p.zoom + 13;
    const approach = Math.max(0, Math.min(1, (p.pointerY - 258) / 82));
    const pointerY = p.pointerY + (railShift + (extra - railShift) * approach) * p.zoom;
    arrow.position.set(p.pointerX, -pointerY - .48, 12);
    arrow.scale.setScalar(p.zoom);
    arrow.rotation.z = .2 * approach;
  };
}

// 保留用户输入的空格，按字形实际宽高等比缩放。排在边框之上、鼠标之下。
function caption(
  ctx: SetupContext, key: string, text: string, align: 'left' | 'center',
  size: number, width: number, height: number, color: string,
) {
  const line = ctx.text.create({ text, size, color, align, font: fontOf(ctx.params[`${key}Font`]) });
  line.object.scale.setScalar(Math.min(1, width / Math.max(1, line.width), height / Math.max(1, line.height)));
  line.object.traverse(node => {
    if (node instanceof ctx.THREE.Mesh) node.renderOrder = 6;
  });
  return line.object;
}

export function placard(ctx: SetupContext, s: Stage, parent: Node, place: Placement, selected: number) {
  const { params } = ctx;
  const plate = s.group(0, 0, 0, parent);
  const links: Rect[] = [];
  // 链孔在 f215 的 y=1–4、8–13、18–21，短链节和长链节交替出现。
  const chainLength = Math.ceil((place.topSpace + 33) / 20);
  for (const x of [27.6, 159.2]) {
    links.push([x - 3.9, -20 * chainLength, 7.8, 20 * chainLength + 12.3, '#272C3F']);
    for (let i = 0; i <= chainLength; i++) {
      const y = 12.3 - 20 * i;
      links.push(
        [x - 3.9, y - 19.9, 1.25, 19.9, '#414B64'],
        [x - 1.6, y - 13.9, 3.2, 6.25, '#B4BAC5'],
        [x - 1.5, y - 4.35, 3, 4.35, '#AFB7C5'],
        [x - 1.5, y - 20, 3, 2.86, '#AFB7C5'],
        [x - 2.1, y - 17.15, 4.2, 1.55, '#47516E'],
        [x - 2.1, y - 7.65, 4.2, 1.55, '#47516E'],
      );
    }
  }
  ink(s, plate, links, 1);
  hangingFrame(s, plate);
  const tag = s.group(55.15, 11.9, 0, plate);
  tag.rotation.z = -.0034;
  const heading = str(params.team, 'Teams');
  const titles = new Map<string, Node>();
  const names: (Node | null)[] = [];
  // 数字用小合成统一着色，保留资源栈的字形和独立阴影。切换数字只切可见性。
  const unit = s.fit * place.scale;
  const digits = s.keep(ctx.compositions.create({ width: 42 * unit, height: 38 * unit }));
  digits.object.position.set(28.04, -29.55, 4);
  digits.object.scale.setScalar(1 / unit);
  digits.object.renderOrder = 5;
  plate.add(digits.object);
  const numbers: Node[] = [];
  const font = fontOf(params.counterFont);
  const castShadow = font.shadow && !font.outline;
  for (let team = 1; team <= selected; team++) {
    const key = `name${team}`;
    const custom = str(params[key], '');
    const title = custom || heading;
    const id = custom ? key : 'team';
    if (title && !titles.has(id)) {
      const label = title === 'Teams' ? gameCaption(ctx, s, tag, title, fontOf(params[`${id}Font`])) : null;
      if (label) {
        label.position.set(46.28, -18.64, 2);
        titles.set(id, label);
      } else {
        const line = caption(ctx, id, title, 'left', 2.545, 109, 23, '#525252');
        line.position.set(7.93, -19.06, 2);
        tag.add(line);
        titles.set(id, line);
      }
    }
    names.push(titles.get(id) ?? null);
    const number = ctx.text.create({
      text: String(team), font: { ...font, shadow: false }, size: 2.59 * unit, align: 'center', color: '#FFFFFF',
    });
    number.object.scale.setScalar(Math.min(1, 34 * unit / Math.max(number.width, 1)));
    digits.scene.add(number.object);
    numbers.push(number.object);
  }
  return (p: Pose) => {
    // 停靠或缩小时，入场起点也必须贴着画布顶边。
    const travel = Math.max(0, Math.min(1, (5 - p.signY) / 66));
    plate.position.set(p.signX, place.extra - p.signY + travel * place.topSpace, 0);
    plate.scale.set(p.signScaleX, p.zoom, 1);
    const current = p.counter - 1;
    numbers.forEach((node, i) => { node.visible = i === current; });
    for (const title of titles.values()) title.visible = title === names[current];
    // 实片投影短于一个字体像素。独立投影可避免白字变青时把底下的阴影也染青。
    digits.setEffects({
      tint: 1, tintColor: p.digitColor, shadow: castShadow ? .93 : 0,
      shadowX: 1.1 * unit, shadowY: -1.55 * unit, shadowRadius: 0, shadowColor: 0x363636,
    });
  };
}
