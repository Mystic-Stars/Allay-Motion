// D023 关卡地图。雾场和标记共享路线、坐标系与相机，拖动播放头时不保留历史足迹。
import type { SetupContext, TemplateInstance, TemplateModule } from '@allay/template-sdk';
import { fadeInOut } from '../../_lib/src/fade';
import { bool, num, str } from '../../_lib/src/gui-kit';
import { overlayWindows } from '../../_lib/src/timing';
import { createMarkers } from './markers';
import { DEFAULT_ROUTE, mapLayout, mapView, parseMarkers, parseRoute, toMap, trace, walkAt, walker } from './route';
import { createMap, imageAspect } from './surface';

const template: TemplateModule = {
  async setup(ctx: SetupContext): Promise<TemplateInstance> {
    const { stage, params } = ctx;
    const win = overlayWindows(stage.fps, num(params.inDuration, 0.3), num(params.hold, 5.4), num(params.outDuration, 0.4));
    const id = str(params.mapImage, '');
    const image = id ? await ctx.resources.texture(id, { optional: true, filter: 'linear' }) : null;
    const layout = mapLayout(stage, params, imageAspect(image));
    const route = trace(parseRoute(str(params.reveal, DEFAULT_ROUTE)), layout.world);
    const markers = parseMarkers(str(params.markers, ''));
    const playerIndex = markers.findIndex((m) => m.kind === 'player');
    const leader = bool(params.follow, true) && route.nodes.length ? playerIndex : -1;
    const middle = { x: layout.world.width / 2, y: layout.world.height / 2 };
    const start = playerIndex >= 0 ? toMap(markers[playerIndex]!, layout.world) : middle;
    // 跟随模式下玩家坐标由路线提供，不再为原始玩家坐标生成一间多余的房间。
    const surface = createMap(ctx, layout, route, markers.filter((_, i) => i !== leader), image);
    const symbols = await createMarkers(ctx, layout, route, markers, leader);
    if (typeof params.sound === 'string') ctx.audio.cue(params.sound, win.in.start, { gain: num(params.volume, 0.6) });
    return {
      duration: win.duration,
      cutTime: null,
      update(t) {
        const alpha = fadeInOut(t, win);
        const u = walkAt(t, win);
        const walk = walker(route, u, start);
        const focus = leader >= 0 || playerIndex < 0 ? walk : start;
        const view = mapView(layout, focus);
        surface.update(view, u, alpha);
        symbols.update(t, view, walk, u, alpha);
      },
      dispose() {
        symbols.dispose();
        surface.dispose();
      },
    };
  },
};
export default template;
