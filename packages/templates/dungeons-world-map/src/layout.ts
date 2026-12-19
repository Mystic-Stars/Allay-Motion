// D025。展开、移动、到站、传送共用一个时钟。图面、轨道和站点分别用同一投影作反算和正算。
import type { ParamValues } from '@allay/template-sdk';
import { refBlock } from '../../_lib/src/dungeons/layout';
import type { Anchor } from '../../_lib/src/gui';
import { num } from '../../_lib/src/gui-kit';
import { progress, transitionWindows } from '../../_lib/src/timing';
import { locationAt, type Journey, type Point, type Size } from './route';

const ANCHORS: readonly Anchor[] = ['topLeft', 'top', 'topRight', 'left', 'center', 'right', 'bottomLeft', 'bottom', 'bottomRight'];
const clamp = (n: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, n));
const smooth = (u: number) => u * u * (3 - 2 * u);

export function travelTiming(fps: number, params: Readonly<ParamValues>) {
  const win = transitionWindows(fps, num(params.inDuration, 0.8), num(params.hold, 4.2), num(params.outDuration, 0.76), 0.84);
  const stay = win.out.start - win.in.end;
  return {
    ...win,
    roll: { start: win.in.start, end: win.in.start + 0.76 * (win.in.end - win.in.start) },
    travel: { start: win.in.end + stay * 0.04, end: win.in.end + stay * 0.71 },
  };
}
export type TravelTiming = ReturnType<typeof travelTiming>;

export function travelAt(plan: TravelTiming, t: number) {
  const intro = progress(t, plan.in);
  const exit = progress(t, plan.out);
  const departure = progress(t, plan.travel);
  const arrival = Math.min(0.34, (plan.cutTime - plan.travel.end) * 0.85);
  const land = progress(t, { start: plan.travel.end, end: plan.travel.end + arrival });
  const close = smooth(clamp((exit - 0.31) / 0.69, 0, 1));
  const show = smooth(clamp((intro - 0.76) / 0.24, 0, 1)) * (1 - smooth(clamp(exit / 0.3, 0, 1)));
  return {
    visible: t > plan.in.start && t < plan.out.end,
    open: smooth(progress(t, plan.roll)) * (1 - close),
    show, land, exit,
    distance: smooth(departure),
    time: Math.max(0, t - plan.in.start),
  };
}
export type TravelFrame = ReturnType<typeof travelAt>;

export function mapLayout(stage: Size, params: Readonly<ParamValues>, trip: Journey, custom: boolean) {
  // 给终点的地标、名称和光晕留位。画面位置控制镜头的跟随点，地图本身始终铺满。
  const block = refBlock(stage, 392, 410, {
    anchor: ANCHORS.find(anchor => anchor === params.anchor) ?? 'center',
    scale: num(params.scale, 1.12), margin: num(params.margin, 36),
  });
  const focus = block.point(block.width / 2, block.height / 2);
  // 超长图按长边限幅，短边空白由纸背承接，避免镜头跨过几万倍的短边。
  const base = Math.min(2, Math.max(stage.width / trip.size.width, stage.height / trip.size.height));
  return { stage, trip, custom, focus, scale: block.k, base, zoom: num(params.zoom, 1.56) };
}
export type MapLayout = ReturnType<typeof mapLayout>;

export function viewAt(layout: MapLayout, frame: TravelFrame) {
  const { stage, trip, base, focus } = layout;
  const point = locationAt(trip, frame.distance);
  const zoom = base * (1 + (layout.zoom - 1) * (0.46 + 0.54 * frame.distance)) * (1 + 0.28 * smooth(frame.exit));
  const aim = (at: number, anchor: number, extent: number, screen: number, inset: number) => {
    const wanted = at - anchor / zoom;
    if (!layout.custom) return wanted;
    // 只允许图边外露出一小圈纸背。角点站也必须有足够空间容纳标题和地标。
    const guard = Math.min(screen / 2, inset * layout.scale);
    const pad = Math.min(extent / 2, (screen / 2 - guard) / zoom);
    return clamp(wanted, pad, extent - pad);
  };
  return {
    zoom, point,
    x: aim(point.x, focus.x, trip.size.width, stage.width, 184),
    y: aim(point.y, -focus.y, trip.size.height, stage.height, 205),
  };
}
export type MapView = ReturnType<typeof viewAt>;

export function project(view: MapView, p: Point): Point {
  return { x: (p.x - view.x) * view.zoom, y: (view.y - p.y) * view.zoom };
}

/** 每站有一段短暂的放大和回弹，站点之间的距离按实际线路长度归一化。 */
export function stationAt(distance: number, trip: Journey, frame: TravelFrame, destination: boolean) {
  const fraction = trip.length > 0 ? distance / trip.length : 0;
  const visited = Number.isFinite(distance) && frame.distance + 1e-8 >= fraction;
  // 贴近终点的末班站也要完成点亮，抵达后借用剩余的到站时间。
  const reveal = destination ? frame.land : clamp((frame.distance - fraction) / 0.065 + frame.land, 0, 1);
  const light = visited ? 0.25 + 0.75 * smooth(reveal) : 0;
  const bounce = visited ? Math.sin(Math.PI * reveal) : 0;
  return { light, scale: frame.show * (1 + 0.22 * bounce), visited };
}
