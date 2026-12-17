import type { SetupContext } from '@allay/template-sdk';
import { fontOf, num, str, type Gui, type Quads } from './gui-kit';
import { refDurations, refFrameAt, timeAtRef, type RefSegments } from './ref-track';
import { overlayWindows } from './timing';

export function recipeClock(ctx: SetupContext, seg: RefSegments) {
  const { stage, params } = ctx;
  const d = refDurations(seg);
  const win = overlayWindows(stage.fps, num(params.inDuration, d.inDuration), num(params.hold, d.hold), num(params.outDuration, d.outDuration));
  return {
    duration: win.duration,
    sample(t: number) {
      return {
        f: refFrameAt(t, win, seg),
        frame: refFrameAt(Math.round(t * stage.fps) / stage.fps, win, seg),
        visible: Math.min(t, win.duration - t) * stage.fps > 0.5,
      };
    },
    cue(f: number, key = 'sound', volume = 'volume') {
      const id = params[key];
      if (typeof id === 'string') ctx.audio.cue(id, timeAtRef(f, win, seg), { gain: num(params[volume], 0.3) });
    },
  };
}

// 凹槽的左上边暗、右下边亮，两个交角留出底色。
export function recipeInk(layer: Quads) {
  let count = 0;
  function rect(x: number, y: number, w: number, h: number, color: string) {
    layer.rect(count, x, y, w, h);
    layer.color(count++, color);
  }
  function slot(x: number, y: number, size: number, edge: number, fill: string) {
    const l = x - size / 2;
    const t = y - size / 2;
    rect(l, t, size, size, fill);
    rect(l, t, size - edge, edge, '#414141');
    rect(l, t, edge, size - edge, '#414141');
    rect(l + edge, t + size - edge, size - edge, edge, '#FFFFFF');
    rect(l + size - edge, t + edge, edge, size - edge, '#FFFFFF');
  }
  function arrow(x: number, y: number, unit: number, vertical: boolean, color: string) {
    const bar = (u: number, v: number, w: number, h: number) => {
      if (vertical) rect(x + v * unit, y + u * unit, h * unit, w * unit, color);
      else rect(x + u * unit, y + v * unit, w * unit, h * unit, color);
    };
    bar(-15, -2, 19, 4);
    for (let j = 0; j < 10; j++) bar(4 + j, j - 10, 1, 20 - 2 * j);
  }
  return { rect, slot, arrow };
}

/** 格内默认用物品栏视角，悬浮展示可选立体模型。数量角标的缩放独立于模型。 */
export async function recipePiece(
  ctx: SetupContext, gui: Gui, key: string, x: number, y: number, size: number,
  count = 0, digitSize = size, view: 'gui' | 'model' = 'gui',
) {
  const { params, THREE } = ctx;
  const id = str(params[key], '').trim();
  const handle = id ? await ctx.resources.item(id, { optional: true }) : null;
  const holder = new THREE.Group();
  gui.put(holder, x, y, 4);
  if (handle) {
    const icon = handle.single({ view: view === 'model' ? 'model' : 'gui', glint: false });
    icon.scale.setScalar(size);
    holder.add(icon);
  } else if (id) {
    const index = Number(key.slice(-1));
    const symbol = index >= 1 && index <= 9 ? String.fromCharCode(64 + index) : key === 'before' ? '?' : '*';
    const fallback = ctx.text.create({ text: symbol, font: fontOf(params.font), size: size / 12, color: key === 'result' ? '#75EFBA' : '#E3DB9D', align: 'center', shadow: true });
    holder.add(fallback.object);
  }
  const digit = count && id ? ctx.text.create({ text: String(count), font: fontOf(params.font), size: digitSize * 0.042, align: 'right', color: '#FFFFFF', shadow: true }) : null;
  if (digit) gui.put(digit.object, x, y, 65);
  return {
    holder,
    present: !!id,
    pose(scale: number, numberScale = scale, anchor = scale) {
      holder.visible = scale > 0;
      holder.scale.setScalar(scale);
      if (digit) {
        digit.object.visible = numberScale > 0;
        digit.object.position.set(x + digitSize * 0.49 * anchor, -y - digitSize * (0.49 * anchor - 0.17 * numberScale), 65);
        digit.object.scale.setScalar(numberScale);
      }
    },
  };
}
