import type { ParamValues } from '@allay/template-sdk';
import { num, str } from '../../_lib/src/gui-kit';
import { clamp, mix } from './motion';

export interface Point { x: number; y: number }
export interface Rect extends Point { width: number; height: number }


export function layout(width: number, height: number, params: Readonly<ParamValues>) {
  const wide = width / height >= 1.48;
  const unit = wide ? Math.min(width / 640, height / 360) : width / 360;
  const w = width / unit;
  const h = height / unit;
  const left = (w - 640) / 2;
  const top = (h - 360) / 2;
  const header = { x: wide ? left : 0, y: wide ? top : 0, scale: wide ? 1 : w / 640 };
  const feedWidth = wide ? 377.6 : Math.min(w - 24, h * 0.8);
  const feed = { x: wide ? left + 13.9 : (w - feedWidth) / 2, y: wide ? top + 52.45 : 29,
    width: feedWidth, height: feedWidth * 9 / 16 };
  const infoScale = feedWidth / 377.6;
  const info = { x: feed.x - 13.9 * infoScale, y: feed.y + feed.height, scale: infoScale };
  const chatTop = wide ? top + 78 : info.y + 69 * infoScale + 26;
  const chatBottom = wide ? top + 282 : h - 39;
  const chatScale = wide ? 1 : Math.min(1.42, (w - 32) / 224, Math.max(0.62, (chatBottom - chatTop) / 80));
  const chat = { x: wide ? left + 407.5 : 16, top: chatTop, bottom: chatBottom,
    width: wide ? 224 : w - 32, scale: chatScale };
  const footer = { x: chat.x, y: wide ? top + 315.6 : h - 20, scale: wide ? 1 : (w - 32) / 224 };
  const modalWidth = wide ? 409.4 : 225.4;
  const modalHeight = wide ? 217.3 : 373.3;
  const gap = Math.max(4, Math.min(32, num(params.margin, 48) / unit));
  const modalScale = Math.min((w - gap * 2) / modalWidth, (h - gap * 2) / (modalHeight + 20),
    (wide ? 1 : Math.min(1.32, h / 415)) * Math.max(0.5, Math.min(1.5, num(params.scale, 1))));
  const anchor = str(params.anchor, 'center');
  function anchored(extent: number, length: number, min: string, max: string) {
    if (anchor.includes(min)) return gap + length / 2;
    if (anchor.includes(max)) return extent - gap - length / 2;
    return extent / 2;
  }
  const modal = {
    width: modalWidth, height: modalHeight, scale: modalScale,
    x: anchored(w, modalWidth * modalScale, 'left', 'right') + (anchor === 'center' ? 0.6 : 0),
    // 面板上下各有约 10 个设计像素的缓动余量，贴边时也要算进安全区。
    y: anchored(h, (modalHeight + 20) * modalScale, 'top', 'bottom'),
  };
  return { w, h, unit, wide, header, feed, info, chat, footer, modal };
}

export type Layout = ReturnType<typeof layout>;

export function cardCenter(wide: boolean, index: number) {
  return { x: ((index % (wide ? 4 : 2)) - (wide ? 1.5 : 0.5)) * 92,
    y: !wide && index >= 2 ? 156 : 0 };
}

// 直播窗口使用等比覆盖，方、竖屏推近时追随人物，不拉宽玩家。
export function viewport(l: Layout, full: number, exiting: boolean) {
  const { feed, w, h } = l;
  const width = mix(feed.width, Math.max(w, h * 16 / 9), full);
  const scale = width / feed.width;
  const focus = exiting ? 0.59 : 0.61;
  const x = mix(feed.x, (w - Math.max(w, h * 16 / 9)) * focus, full);
  const y = mix(feed.y, (h - Math.max(h, w * 9 / 16)) / 2, full);
  const page = exiting ? { x: x - scale * feed.x, y: y - scale * feed.y, scale } : { x: 0, y: 0, scale: 1 };
  return { x, y, width, height: width * 9 / 16, page };
}

export function cursorPoint(l: Layout, p: Point, index: number, panelY: number, panelTop: number, arc: (t: number) => number) {
  const { footer, modal } = l;
  const buttonX = footer.x + (573 - 407.5) * footer.scale;
  const slot = cardCenter(l.wide, index);
  const x = modal.x + (slot.x + 27.4) * modal.scale;
  const y = panelY + (slot.y + 145.5 - modal.height / 2) * modal.scale;
  const t = clamp((573 - p.x) / 363);
  const travel = clamp(arc(t));
  const targetY = panelTop + 145.5;
  // 先把量出的曲线分为弦和偏离弦的分量，换布局时保留指针上拱的幅度。
  const bend = p.y - mix(315, targetY, t);
  return {
    x: mix(buttonX, x, travel) + (p.x - mix(573, 210, t)) * footer.scale,
    y: mix(footer.y - 0.6 * footer.scale, y, travel) + bend * mix(footer.scale, modal.scale, t),
    scale: mix(footer.scale, modal.scale, t),
  };
}
