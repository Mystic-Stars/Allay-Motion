import type { SetupContext } from '@allay/template-sdk';
import type { showcase } from '../../_lib/src/showcase';
import { slotX } from './layout';

export type Stage = ReturnType<typeof showcase>;
export type Node = InstanceType<SetupContext['THREE']['Object3D']>;

type Box = [x: number, y: number, w: number, h: number, color: string, alpha: number];

// 两块不透明面板在 setup 里由下方的矩形指令生成。亮条和黑边先按覆盖率混合再转线性。
// 这样缩小时不会把相邻两条细边直接在线性光里平均，导致黑边变亮、白边变宽。
function finishPlate(ctx: SetupContext, stage: Stage, parent: Node, order: number, boxes: Box[]) {
  const { THREE } = ctx;
  const left = Math.floor(Math.min(...boxes.map(([x]) => x)));
  const top = Math.floor(Math.min(...boxes.map(([, y]) => y)));
  const width = Math.ceil(Math.max(...boxes.map(([x, , w]) => x + w))) - left;
  const height = Math.ceil(Math.max(...boxes.map(([, y, , h]) => y + h))) - top;
  const pixels = new Uint32Array(width * height);
  for (const [x, y, w, h, color] of boxes) {
    const start = Math.round(x - left);
    const end = Math.round(x + w - left);
    const grey = Number.parseInt(color.slice(1, 3), 16);
    const opaque = 0xff000000 + grey * 0x010101;
    const bottom = Math.round(y + h - top);
    for (let row = Math.round(y - top); row < bottom; row++) {
      pixels.fill(opaque, row * width + start, row * width + end);
    }
  }
  const texture = stage.keep(new THREE.DataTexture(new Uint8Array(pixels.buffer), width, height, THREE.RGBAFormat));
  texture.minFilter = THREE.LinearFilter;
  texture.magFilter = THREE.LinearFilter;
  texture.needsUpdate = true;

  const plate = stage.plane(parent, width, height, order, `
    uniform sampler2D tones;
    uniform vec2 extent;
    varying vec2 screen;
    void main() {
      vec2 dx = dFdx(screen);
      vec2 dy = dFdy(screen);
      vec2 coverage;
      if (abs(dx.x) * extent.x > 0.8) {
        // 2×2 超采样的四个子像素共用同一个输出像素中心，四点在其覆盖域内对称分布。
        vec2 delta = vec2(1.0) - mod(gl_FragCoord.xy, 2.0);
        vec2 center = screen + delta.x * dx + delta.y * dy;
        vec2 u = (dx + dy) * 0.445;
        vec2 v = (dx - dy) * 0.445;
        coverage = 0.25 * (texture2D(tones, center + u).ra + texture2D(tones, center - u).ra
                         + texture2D(tones, center + v).ra + texture2D(tones, center - v).ra);
      } else {
        coverage = texture2D(tones, (floor(screen * extent) + 0.5) / extent).ra;
      }
      float tone = coverage.x / max(coverage.y, 0.00001);
      float value = tone < 0.04045 ? tone / 12.92 : pow((tone + 0.055) / 1.055, 2.4);
      gl_FragColor = vec4(vec3(value), coverage.y);
    }
  `, { tones: { value: texture }, extent: { value: new THREE.Vector2(width, height) } });
  plate.position.set(left + width / 2, -top - height / 2, order);
  plate.renderOrder = order;
}

// 静态色块按层合批。在 1920×1080 上直接指定边界，阶梯斜角和高光共用同一条边。
export function paint(stage: Stage, parent: Node, order: number) {
  const boxes: Box[] = [];
  function rect(left: number, top: number, right: number, bottom: number, color: string, alpha = 1) {
    boxes.push([left, top, right - left, bottom - top, color, alpha]);
  }
  function finish() {
    const layer = stage.keep(stage.quads(boxes.length, null, order));
    layer.object.renderOrder = order;
    parent.add(layer.object);
    boxes.forEach(([x, y, w, h, color, alpha], i) => {
      layer.rect(i, x, y, w, h);
      layer.color(i, color, alpha);
    });
    layer.commit();
    return layer;
  }
  return { rect, finish, plate: (ctx: SetupContext) => finishPlate(ctx, stage, parent, order, boxes) };
}

// 将黑色轮廓分成互不重叠的横带，累加高斯覆盖率。F97 与 F159 的影宽相同，
// 放大只改变头像框的边界。一次合成避免两块阴影在底板接缝处叠黑。
export function panelShadow(stage: Stage, page: Node) {
  const magnification = { value: 1 };
  const mesh = stage.plane(page, 1800, 990, -50, `
    varying vec2 screen;
    uniform float magnification;
    // 七次平滑阶跃近似正态累积分布。半影的标准差约 20 个原尺寸像素。
    float coverage(float d) {
      float t = clamp(d / 60.0, -1.0, 1.0);
      float q = t * t;
      return 0.5 - t * (1.09375 + q * (-1.09375 + q * (0.65625 - 0.15625 * q)));
    }
    float stripe(vec2 p, float l, float r, float t, float b) {
      return coverage(max(l - p.x, p.x - r)) * (coverage(t - p.y) - coverage(b - p.y));
    }
    void main() {
      vec2 p = vec2(60.0, 25.0) + screen * vec2(1800.0, 990.0);
      if (p.x > 290.0 && p.x < 1600.0 && p.y > 110.0 && p.y < 935.0) discard;
      float top = max(330.0, 540.0 - 154.0 * magnification);
      float bottom = 540.0 + 62.0 * magnification;
      float left = min(248.0, 960.0 - 601.0 * magnification);
      float right = max(1665.0, 960.0 + 595.0 * magnification);
      float a = 0.0;
      if (p.y < 410.0) {
        a += stripe(p, 248.0, 476.0, 86.0, 102.0);
        a += stripe(p, 248.0, 1672.0, 102.0, 282.0);
        a += stripe(p, 248.0, 1651.0, 282.0, 305.0);
        a += stripe(p, 248.0, 1625.0, 305.0, 330.0);
        a += stripe(p, 272.0, 1625.0, 330.0, min(top, 354.0));
      }
      a += stripe(p, 248.0, 1665.0, 354.0, max(top, 354.0));
      a += stripe(p, left, right, top, bottom);
      a += stripe(p, 248.0, 1665.0, bottom, 784.0);
      if (p.y > 728.0) {
        a += stripe(p, 264.0, 1649.0, 784.0, 807.0);
        a += stripe(p, 287.0, 1625.0, 807.0, 829.0);
        a += stripe(p, 255.0, 1658.0, 829.0, 927.0);
        a += stripe(p, 273.0, 1640.0, 927.0, 951.0);
      }
      gl_FragColor = vec4(0.0, 0.0, 0.0, 0.70 * clamp(a, 0.0, 1.0));
    }
  `, { magnification });
  mesh.position.set(960, -520, -50);
  mesh.renderOrder = -50;
  return magnification;
}

export function drawPanel(ctx: SetupContext, stage: Stage, page: Node) {
  const { rect, plate } = paint(stage, page, -40);

  // 顶栏和底座之间有两段内缩的连接板，右侧比左侧暗。
  rect(272, 288, 1625, 354, '#000000');
  rect(279, 298, 1616, 354, '#363636');
  rect(279, 298, 304, 354, '#525252');
  rect(304, 298, 1600, 354, '#494949');

  // 标题框。右下角逐级内收，左上角露出白色反光。
  rect(464, 102, 1672, 282, '#000000');
  for (let i = 0; i < 5; i++) {
    rect(1616, 282 + i * 8, 1664 - 8 * i, 290 + i * 8, '#000000');
  }
  rect(472, 110, 1664, 273, '#404040');
  rect(472, 126, 1648, 258, '#2C2C2C');
  rect(472, 192, 1664, 273, '#2C2C2C');
  rect(492, 192, 1648, 258, '#212121');
  rect(472, 273, 1656, 282, '#3E3E3E');
  rect(472, 282, 1648, 289, '#3E3E3E');
  rect(1623, 289, 1640, 298, '#3E3E3E');
  rect(1623, 298, 1632, 305, '#3E3E3E');
  rect(476, 110, 500, 126, '#FAFAFA');
  rect(476, 126, 492, 135, '#FAFAFA');
  rect(507, 142, 1632, 241, '#000000');
  rect(516, 151, 1623, 232, '#4F4F4F');

  // 左侧队号牌压在标题框上。底端和连接板咬合。
  rect(248, 86, 476, 330, '#000000');
  rect(256, 330, 279, 338, '#000000');
  rect(264, 338, 279, 346, '#000000');
  rect(256, 95, 467, 323, '#404040');
  rect(256, 199, 467, 305, '#2C2C2C');
  rect(264, 102, 460, 298, '#2C2C2C');
  rect(264, 192, 460, 298, '#212121');
  rect(256, 95, 272, 102, '#FAFAFA');
  rect(256, 102, 264, 110, '#FAFAFA');
  rect(272, 110, 451, 289, '#000000');
  rect(279, 118, 444, 282, '#4F4F4F');
  rect(264, 323, 279, 330, '#404040');
  rect(272, 330, 279, 338, '#404040');

  // 中板在头像槽下沿换色。两端的阶梯边向下收进底座。
  rect(248, 354, 1665, 752, '#000000');
  rect(255, 361, 1658, 727, '#888888');
  rect(262, 370, 1649, 581, '#646464');
  rect(255, 581, 1658, 727, '#646464');
  rect(262, 581, 1649, 719, '#525252');
  rect(255, 727, 1658, 752, '#363636');
  for (let i = 0; i < 5; i++) {
    const y = 752 + i * 8;
    const inset = Math.max(0, i - 3) * 8;
    rect(248 + inset, y, 1665 - inset, y + 8, '#000000');
    rect(255 + Math.max(0, i - 2) * 8, y, 287, y + 8, '#363636');
    rect(1625, y, 1658 - Math.max(0, i - 2) * 8, y + 8, '#363636');
  }
  rect(264, 792, 287, 800, '#000000');
  rect(272, 800, 287, 809, '#000000');
  rect(279, 809, 287, 816, '#000000');
  rect(1625, 792, 1649, 800, '#000000');
  rect(1625, 800, 1641, 809, '#000000');
  rect(1625, 809, 1633, 816, '#000000');
  rect(287, 752, 1625, 829, '#000000');
  rect(295, 759, 1600, 829, '#494949');
  rect(295, 759, 311, 829, '#525252');
  rect(1600, 759, 1616, 829, '#363636');

  // 内凹的滑轨和分成三阶的底梁。
  rect(601, 615, 1313, 704, '#1D1D1D');
  rect(601, 621, 1308, 704, '#808080');
  rect(607, 621, 1308, 697, '#424242');
  rect(255, 829, 1658, 927, '#000000');
  rect(262, 927, 1649, 934, '#000000');
  rect(271, 934, 1641, 942, '#000000');
  rect(279, 942, 1633, 951, '#000000');
  rect(262, 838, 1649, 918, '#838383');
  rect(279, 852, 1633, 886, '#707070');
  rect(262, 838, 1649, 842, '#8D8D8D');
  rect(279, 852, 1633, 856, '#757575');
  rect(262, 886, 1649, 918, '#707070');
  rect(279, 886, 1633, 911, '#686868');
  rect(271, 918, 1641, 927, '#3E3E3E');
  rect(279, 927, 1633, 934, '#3E3E3E');
  rect(287, 934, 1625, 942, '#3E3E3E');
  plate(ctx);
}

export function drawTray(ctx: SetupContext, stage: Stage, tray: Node, members: number) {
  const { rect, plate } = paint(stage, tray, -10);
  rect(366, 386, 1548, 595, '#000000');
  rect(359, 393, 1555, 588, '#000000');
  rect(373, 595, 1541, 602, '#000000');
  rect(366, 393, 1548, 588, '#555555');
  rect(373, 588, 1541, 595, '#555555');
  rect(373, 393, 1541, 581, '#7C7C7C');
  rect(381, 393, 1533, 400, '#D0D0D0');
  rect(395, 393, 1519, 400, '#FAFAFA');
  rect(395, 400, 1519, 402, '#959595');
  rect(395, 414, 1519, 559, '#000000');
  rect(402, 422, 1511, 551, '#353535');
  rect(402, 559, 1511, 566, '#D1D1D1');
  for (let i = 0; i <= members; i++) {
    const x = slotX(i, members) - 70.2;
    rect(x, 435, x + 7.2, 537, '#5A5A5A');
    rect(x + 7.2, 435, x + 14.4, 537, '#111111');
  }
  plate(ctx);
}

export function drawSlider(stage: Stage, page: Node, cursor: boolean) {
  const slider = stage.group(0, 621, 0, page);
  const { rect, finish } = paint(stage, slider, -30);
  rect(-7, 6, 90, 76, '#000000', .32);
  rect(0, 0, 90, 70, '#A1A1A1');
  rect(0, 6, 84, 70, '#737373');
  for (let i = 0; i < 6; i++) {
    const x = 6 + 12.6 * i;
    rect(x, 12, x + 6.3, 63, '#525252');
  }
  if (cursor) {
    // F159 的箭头尖端位于 (1024,684)，柄从箭头的斜切口向右下延伸。
    // 先铺外轮廓再画白色内芯，保留尖端、尾柄和三角形缺口。
    const unit = 3.4;
    const arrow = (padding: number, color: string) => {
      function segment(x: number, y: number, w: number, h: number) {
        const left = 69 + unit * x;
        const top = 63 + unit * y;
        rect(left - padding, top - padding, left + unit * w + padding, top + unit * h + padding, color);
      }
      for (let i = 0; i < 10; i++) segment(0, i, i + 1, 1);
      for (let i = 0; i < 4; i++) segment(0, 10 + i, 4 - i, 1);
      segment(4, 10, 2, 2);
      segment(5, 12, 2, 2);
      segment(6, 14, 2, 2);
    };
    arrow(3, '#212121');
    arrow(0, '#FFFFFF');
  }
  finish();
  return slider;
}
