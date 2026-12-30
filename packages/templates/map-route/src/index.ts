// 057 地图路线 allay.builtin.map-route（docs/templates/map-route.md）。
// 进入：一张地图从停靠的那一边滑进角落，带一点回弹和摆正。停留：玩家标记沿路线匀速走，身后一划一划画出虚线，走到红叉处红叉跳一下。
// 退出：地图滑回画外。纸面、标记用 _lib/src/item-map.ts（和 023 map-unfold 共用）。
// 只用公开的模板接口：THREE 和所有辅助函数都从 ctx 拿，只从 template-sdk 做类型导入（04-templates.md 4.9）。
import type { SetupContext, TemplateInstance, TemplateModule } from '@allay/template-sdk';
import { anchorTopLeft, fitScale, guiLayout, type Anchor } from '../../_lib/src/gui';
import { bool, num, rgbOf, str } from '../../_lib/src/gui-kit';
import { videoPlane } from '../../_lib/src/channel-image';
import { DECORATION_SIZE, decorationMesh, INK_PLAIN, loadDecoration, MAP_FULL, MAP_INNER, mapPaper, mapParts } from '../../_lib/src/item-map';
import { eased, overlayWindows } from '../../_lib/src/timing';
import { along, arrivePulse, cumulative, dashes, dashesShown, markerHeading, parseRoute, walked, WALK } from './layout';

const DEG = Math.PI / 180;
const ANCHORS: readonly Anchor[] = ['topLeft', 'top', 'topRight', 'left', 'center', 'right', 'bottomLeft', 'bottom', 'bottomRight'];
/** 虚线的粗细（地图像素） */
const DASH_WIDTH = 1.6;

const template: TemplateModule = {
  async setup(ctx: SetupContext): Promise<TemplateInstance> {
    const { THREE, stage, scene, params } = ctx;
    const W = stage.width;
    const H = stage.height;
    const win = overlayWindows(stage.fps, num(params.inDuration, 0.5), num(params.hold, 3), num(params.outDuration, 0.4));
    const ease = ctx.ease.from(params.easing ?? 'backOut');
    const anchor = (ANCHORS as readonly string[]).includes(str(params.anchor, '')) ? (str(params.anchor, 'topRight') as Anchor) : 'topRight';
    const margin = num(params.margin, 40);
    // 一个地图像素多少设计单位；放不下时整体缩小
    const u = fitScale(stage, num(params.scale, 3.2), MAP_FULL, MAP_FULL, margin);
    const layout = guiLayout(stage, u);
    const tl = anchorTopLeft(layout, anchor, MAP_FULL, MAP_FULL, margin / u);
    const restX = -W / 2 + (tl.x + MAP_FULL / 2) * u;
    const restY = H / 2 - (tl.y + MAP_FULL / 2) * u;
    // 从停靠的那一边滑进来：左右停靠的横着进，其余竖着进（中间的从上面落下）
    const horizontal = anchor === 'topLeft' || anchor === 'left' || anchor === 'bottomLeft' || anchor === 'topRight' || anchor === 'right' || anchor === 'bottomRight';
    const fromSign = anchor.toLowerCase().includes('left') || (!horizontal && !anchor.startsWith('bottom')) ? -1 : 1;
    const reach = 0.75 * MAP_FULL * u;
    const offX = horizontal ? (fromSign < 0 ? -W / 2 - reach : W / 2 + reach) : restX;
    const offY = horizontal ? restY : anchor.startsWith('bottom') ? -H / 2 - reach : H / 2 + reach;
    const tilt = horizontal ? fromSign * 14 : 10;

    const parts = mapParts();
    const holder = new THREE.Object3D();
    scene.add(holder);
    const paper = await mapPaper(ctx, parts, MAP_FULL * u, rgbOf(params.mapTint, '#FFFFFF'), true);
    holder.add(paper.object);
    const at = paper.at;

    // 视频和静图都在路线下面。视频裁成正方形，静图保留旧工程铺满内容区的方式。
    const video = params.video ? await ctx.resources.video(params.video) : null;
    const movingMap = video && videoPlane(ctx, video, MAP_INNER * u, MAP_INNER * u);
    if (movingMap) {
      movingMap.object.position.z = 0.5;
      movingMap.object.renderOrder = 1;
      holder.add(movingMap.object);
    }
    const imageId = str(params.image, '').trim();
    const image = !movingMap && imageId !== '' ? await ctx.resources.texture(imageId, { optional: true }) : null;
    if (image) {
      const geometry = new THREE.PlaneGeometry(MAP_INNER * u, MAP_INNER * u);
      const material = new THREE.MeshBasicMaterial({ map: image, transparent: true, depthWrite: false });
      parts.geometries.push(geometry);
      parts.materials.push(material);
      const mesh = new THREE.Mesh(geometry, material);
      mesh.position.set(0, 0, 0.5);
      mesh.renderOrder = 1;
      holder.add(mesh);
    }

    // 路线和虚线：每一划一个转好方向的矩形，整条一个网格；走到哪画到哪（setDrawRange）
    const route = parseRoute(str(params.points, ''));
    const cum = cumulative(route);
    const total = cum[cum.length - 1]!;
    const list = dashes(route);
    const pos = new Float32Array(list.length * 12);
    const index: number[] = [];
    list.forEach((d, i) => {
      const c = at(d.x, d.y);
      // heading 从正上方顺时针：方向向量 (sin, cos)（舞台 y 向上）
      const ax = Math.sin(d.heading * DEG);
      const ay = Math.cos(d.heading * DEG);
      const hx = (ax * d.length * u) / 2;
      const hy = (ay * d.length * u) / 2;
      const wx = (-ay * DASH_WIDTH * u) / 2;
      const wy = (ax * DASH_WIDTH * u) / 2;
      pos.set([c.x - hx - wx, c.y - hy - wy, 0, c.x + hx - wx, c.y + hy - wy, 0, c.x + hx + wx, c.y + hy + wy, 0, c.x - hx + wx, c.y - hy + wy, 0], i * 12);
      index.push(i * 4, i * 4 + 1, i * 4 + 2, i * 4, i * 4 + 2, i * 4 + 3);
    });
    const dashGeometry = new THREE.BufferGeometry();
    dashGeometry.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    dashGeometry.setIndex(index);
    const dashMaterial = new THREE.MeshBasicMaterial({ color: new THREE.Color(rgbOf(params.routeColor, '#6B2B14')), transparent: true, depthWrite: false });
    parts.geometries.push(dashGeometry);
    parts.materials.push(dashMaterial);
    const dashMesh = new THREE.Mesh(dashGeometry, dashMaterial);
    dashMesh.position.z = 1;
    dashMesh.renderOrder = 2;
    dashMesh.frustumCulled = false;
    holder.add(dashMesh);

    // 标记：起点的目标点、终点的红叉、走路的玩家
    const markSize = DECORATION_SIZE * u;
    const start = decorationMesh(ctx, parts, await loadDecoration(ctx, 'target_point'), markSize, INK_PLAIN);
    const s0 = at(route[0]!.x, route[0]!.y);
    start.position.set(s0.x, s0.y, 2);
    start.renderOrder = 3;
    holder.add(start);
    const showTarget = bool(params.showTarget, true);
    const last = route[route.length - 1]!;
    const target = showTarget ? decorationMesh(ctx, parts, await loadDecoration(ctx, 'red_x'), markSize, '#AA0000') : null;
    if (target) {
      const e = at(last.x, last.y);
      target.position.set(e.x, e.y, 2);
      target.renderOrder = 3;
      holder.add(target);
    }
    const player = decorationMesh(ctx, parts, await loadDecoration(ctx, 'player'), markSize, '#FFFFFF');
    player.position.z = 3;
    player.renderOrder = 4;
    holder.add(player);

    // 音效：地图滑进来时、走到红叉时
    const holdLen = win.out.start - win.in.end;
    const arriveAt = win.in.end + WALK.end * holdLen;
    const volume = num(params.volume, 0.8);
    ctx.audio.cue(typeof params.sound === 'string' ? params.sound : null, win.in.start, { gain: volume });
    if (showTarget) ctx.audio.cue(typeof params.arriveSound === 'string' ? params.arriveSound : null, arriveAt, { gain: volume });

    const easeOut = ctx.ease.from('quadIn');
    return {
      duration: win.duration,
      cutTime: null,
      update(t: number) {
        // 滑进、滑出
        const a = eased(t, win.in, ease);
        const b = eased(t, win.out, easeOut);
        const k = a * (1 - b);
        holder.position.set(offX + (restX - offX) * k, offY + (restY - offY) * k, 0);
        holder.rotation.z = (t <= win.out.start ? tilt * (1 - a) : -tilt * b) * DEG;
        movingMap?.update(t, t > win.in.start && t < win.out.end ? 1 : 0);

        // 走路
        const h = holdLen > 0 ? Math.min(1, Math.max(0, (t - win.in.end) / holdLen)) : t >= win.in.end ? 1 : 0;
        const s = walked(h, total);
        const p = along(route, cum, s);
        const c = at(p.x, p.y);
        player.position.x = c.x;
        player.position.y = c.y;
        player.rotation.z = -markerHeading(p.heading) * DEG;
        dashGeometry.setDrawRange(0, 6 * dashesShown(list, s));
        if (target) target.scale.setScalar(arrivePulse(t - arriveAt));
      },
      dispose() {
        movingMap?.dispose();
        parts.dispose();
      },
    };
  },
};

export default template;
