import type { FontStyle, SetupContext } from '@allay/template-sdk';
import { fontOf, num, rgbOf, str } from '../../_lib/src/gui-kit';
import { compactHeading } from './heading';
import type { Node, Stage } from './panel';

// 数字更换与色相扫描有各自的采样点。F61、F74 起各有一次持续三帧的读数。
const changes = [53, 55, 57, 59, 61, 64, 66, 68, 70, 72, 74, 77, 79];
const colors = [
  '#FDFDFD', '#EFEFF0', '#E9E0EC', '#E9C9DA', '#EEA7BB', '#F5A490', '#FAD168',
  '#FEB267', '#FD926B', '#FE6D62', '#FD657A', '#FD6198', '#FD5EB9', '#FE5DDA',
  '#FD59F3', '#DB5BFB', '#B75AFC', '#9058FD', '#7359FF', '#5965FD', '#5788FE',
  '#53A9FE', '#52CDFD', '#50F2FB', '#50F6DB', '#50FABB', '#4FFC94', '#4DFE74',
];

export function counter(frame: number, target: number, finalColor: string) {
  const step = changes.filter(start => frame >= start).length;
  const value = 1 + Math.round((target - 1) * step / changes.length);
  const color = frame >= 79 ? finalColor : colors[Math.max(0, frame - 51)]!;
  return { text: String(value), color };
}

// 只用公开的墨迹测量定位，实际文字仍由字体对象渲染，保留导入字体的样式。
function lettering(ctx: SetupContext, text: string, font: FontStyle, height: number, maxWidth: number, fixedWidth?: number) {
  const options = { text, font, size: 6, align: 'left' as const };
  const ink = ctx.text.rasterize({ ...options, cells: 2 });
  let left = ink.width;
  let right = 0;
  let top = ink.height;
  let bottom = 0;
  for (let i = 0; i < ink.data.length; i++) {
    if (!ink.data[i]) continue;
    const x = i % ink.width;
    const y = Math.floor(i / ink.width);
    left = Math.min(left, x);
    right = Math.max(right, x + 1);
    top = Math.min(top, y);
    bottom = Math.max(bottom, y + 1);
  }
  if (right <= left || bottom <= top) return null;
  const naturalWidth = height * (right - left) / (bottom - top);
  const width = Math.min(maxWidth, fixedWidth ?? naturalWidth);
  const fittedHeight = fixedWidth ? height : height * width / naturalWidth;
  const unitX = width / (right - left);
  const unitY = fittedHeight / (bottom - top);
  return (parent: Node, color: string, x: number, y: number, z: number, centered = false) => {
    const line = ctx.text.create({ ...options, color });
    const offset = (ink.height - top - bottom) * unitY / 2;
    line.object.scale.set(unitX * ink.width / Math.max(1, line.width), unitY * ink.height / Math.max(1, line.height), 1);
    line.object.position.set(x - left * unitX - (centered ? width / 2 : 0), -y - offset, z);
    parent.add(line.object);
  };
}

export function labels(ctx: SetupContext, stage: Stage, page: Node) {
  const { params } = ctx;
  const title = str(params.team, 'TEAMS');
  const color = rgbOf(params.titleColor, '#FDFDFD');
  const member = str(params.member, '');
  const name = stage.group(0, 0, 0, page);
  const titleFont = fontOf(params.teamFont);
  if (title.trim() && !compactHeading(ctx, stage, page, title, titleFont, color)) {
    const titleLine = lettering(ctx, title, titleFont, 44, 1065, title === 'TEAMS' ? 239 : undefined);
    titleLine?.(page, color, 529, 192, 2);
  }
  if (member.trim()) {
    const nameLine = lettering(ctx, member, fontOf(params.memberFont), 39, 1290);
    nameLine?.(name, color, 956, 878, 2, true);
  }
  const target = num(params.teamNumber, 14);
  const finalColor = rgbOf(params.starColor, '#4CFD4C');
  const font = fontOf(params.numberFont);
  const digits = new Map<string, ReturnType<typeof lettering>>();
  const shadows = new Map<string, Node>();
  const counts = Array.from({ length: 29 }, (_, i) => {
    const value = counter(51 + i, target, finalColor);
    const text = value.text;
    const face = stage.group(0, 0, 0, page);
    if (!digits.has(text)) {
      digits.set(text, lettering(ctx, text, font, 67, 125, text.length === 1 ? 58 : 125));
      const shadow = stage.group(0, 0, 0, page);
      if (!font.shadow && !font.outline) digits.get(text)?.(shadow, '#212121', 366.5, 199.5, 2, true);
      shadows.set(text, shadow);
    }
    digits.get(text)?.(face, value.color, 363.5, 196.5, 3, true);
    return { face, text };
  });
  return (frame: number, joined: boolean) => {
    name.visible = joined;
    const current = counts[frame - 51]!;
    counts.forEach(entry => { entry.face.visible = entry === current; });
    shadows.forEach((shadow, text) => { shadow.visible = text === current.text; });
  };
}
