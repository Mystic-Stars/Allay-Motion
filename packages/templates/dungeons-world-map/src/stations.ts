// D025。车站和队友是地图图例，矿车图标走公开物品接口。可选的到站地标来自 S3 结构接口。
import type { ItemHandle, SetupContext, StructureHandle } from '@allay/template-sdk';
import { DUNGEONS_VIEW, projectTopDown } from '../../_lib/src/dungeons/camera';
import { createGui, fontOf, rgbOf } from '../../_lib/src/gui-kit';
import { shaderQuad } from '../../_lib/src/shader-kit';
import { project, stationAt, type MapLayout, type MapView, type TravelFrame } from './layout';
import type { Stop } from './route';

const BADGE = /* glsl */ `
varying vec2 vUv;
uniform vec3 uColor;
uniform float uLight, uPulse;
uniform bool uFriend, uMissing, uTarget;
float band(float x, float w) { return 1.0 - smoothstep(w, w + 1.0, abs(x)); }
void main() {
  vec2 p = (vUv - 0.5) * 172.0;
  float r = length(p);
  float d = uFriend ? abs(p.x) + abs(p.y) : r;
  float size = uFriend ? 44.0 : 36.0;
  float core = 1.0 - smoothstep(size, size + 1.1, d);
  float closeRing = band(d - size + 5.0, 1.7);
  float rim = band(d - size + 1.3, 0.85);
  float echo = band(d - size - 7.0 - 6.0 * uPulse, 1.05) * uLight * (1.0 - 0.66 * uPulse);
  float arms = max(abs(p.x), abs(p.y));
  float bracket = band(arms - 43.0, 4.0) * band(min(abs(p.x), abs(p.y)), 2.3);
  if (!uTarget) bracket = 0.0;
  vec3 brass = mix(vec3(0.46, 0.37, 0.23), uColor, uLight);
  vec3 base = mix(vec3(0.020,0.016,0.019), vec3(0.069,0.048,0.027), smoothstep(-35.0, 35.0, p.y));
  vec3 color = mix(base, brass, max(closeRing, 0.51 * rim));
  if (uFriend) {
    // 无角色素材的队友标识，菱形中以圆头和肩线标记。
    float head = 1.0 - smoothstep(7.8, 8.7, length(p - vec2(0.0, 7.6)));
    float shoulder = band(length(p - vec2(0.0, -19.0)) - 13.2, 3.2) * smoothstep(-18.0, -16.5, p.y);
    color = mix(color, uColor, max(head, shoulder));
  } else if (uMissing) {
    // 资源缺失时显示铁路线地图符号。
    float ties = band(mod(p.y + 4.5, 9.0) - 4.5, 1.7) * step(abs(p.x), 14.0) * step(abs(p.y), 14.0);
    float rails = band(abs(p.x) - 7.0, 1.5) * step(abs(p.y), 17.0);
    color = mix(color, brass, max(0.69 * ties, rails));
  }
  float glow = exp(-0.0015 * pow(max(0.0, r - 29.0), 2.0)) * (0.46 + 0.19 * uPulse) * uLight;
  color = mix(uColor, color, core);
  gl_FragColor = vec4(color, max(core, max(bracket, max(glow, echo))));
}
`;

const clamp = (x: number) => Math.max(0, Math.min(1, x));

/** 按八角点的投影限制宽高。绕 Y 再绕 X，与 P-D8 的正交相机等价。 */
export function outpostScale(size: readonly [number, number, number]) {
  const view = DUNGEONS_VIEW[2];
  const [w, h, d] = size;
  let radius = 0;
  let halfHeight = 0;
  for (const x of [-w / 2, w / 2]) {
    for (const y of [-h / 2, h / 2]) {
      for (const z of [-d / 2, d / 2]) {
        const p = projectTopDown({ height: view.viewHeight }, view, x, y, z);
        radius = Math.max(radius, Math.abs(p.x));
        halfHeight = Math.max(halfHeight, Math.abs(p.y));
      }
    }
  }
  return Math.min(73 / Math.max(0.001, radius), 56 / Math.max(0.001, halfHeight));
}

function outpost(ctx: SetupContext, structure: StructureHandle) {
  const { THREE } = ctx;
  const model = structure.mesh();
  const [w, h, d] = structure.size;
  const view = DUNGEONS_VIEW[2];
  const pivot = new THREE.Object3D();
  pivot.rotation.set(view.pitch * Math.PI / 180, -view.yaw * Math.PI / 180, 0, 'XYZ');
  model.object.position.set(-w / 2, -h / 2, -d / 2);
  pivot.add(model.object);
  const scale = outpostScale(structure.size);
  return {
    pivot,
    update(alpha: number) {
      pivot.visible = alpha > 0;
      pivot.position.set(0, 115 + 10 * alpha, -65);
      pivot.scale.setScalar(scale * (0.7 + 0.3 * alpha));
      model.setOpacity(alpha);
      model.commit();
    },
    dispose() { model.dispose(); },
  };
}

/** 终点永远优先。密集区域按整块图标、名牌和地标的范围渐隐相邻站，避免标签互相遮盖。 */
export function placeStops(layout: MapLayout, view: MapView, widths: readonly number[], landmark: boolean) {
  const { stage, trip, scale } = layout;
  const boxes = trip.stops.map((stop, i) => {
    const p = project(view, stop);
    // 预留点亮时 22% 回弹和名牌两侧暗边。排版用固定上界，避免相邻站在回弹过程中闪烁。
    const half = Math.max(74, ((widths[i] ?? 0) / 2 + 2) * 1.22) * scale;
    const above = (stop.destination && landmark ? 188 : 74) * scale;
    const below = ((widths[i] ?? 0) > 0 ? 140 : 74) * scale;
    const clearance = Math.min(stage.width / 2 - Math.abs(p.x) - half,
      stage.height / 2 - p.y - above, stage.height / 2 + p.y - below);
    // 到站前也要从画外收起整块标记，不能让目的地的半个名字挂在屏幕边缘。
    const fade = stop.destination ? 2 * scale : 42;
    return { ...p, half, above, below, amount: clamp(clearance / fade) };
  });
  for (let i = boxes.length - 1; i >= 0; i--) {
    const a = boxes[i]!;
    for (let j = i + 1; j < boxes.length; j++) {
      const b = boxes[j]!;
      if (b.amount === 0) continue;
      const gap = Math.max(Math.abs(a.x - b.x) - a.half - b.half, a.y - a.below - b.y - b.above, b.y - b.below - a.y - a.above);
      a.amount = Math.min(a.amount, clamp(gap / 20));
    }
  }
  return boxes;
}

function marker(ctx: SetupContext, stop: Stop, handle: ItemHandle | null) {
  const { params, THREE } = ctx;
  const gui = createGui(ctx, 1);
  const color = stop.friend ? rgbOf(params.friendColor, '#6FF2DA') : rgbOf(params.routeColor, '#FFCA52');
  const light = { value: 0 };
  const pulse = { value: 0 };
  const badge = shaderQuad(ctx, {
    width: 172, height: 172, renderOrder: 2, fragment: BADGE,
    uniforms: {
      uColor: { value: new THREE.Color(color) }, uLight: light, uPulse: pulse,
      uMissing: { value: !handle }, uTarget: { value: stop.destination }, uFriend: { value: stop.friend },
    },
  });
  badge.material.depthTest = true;
  gui.root.add(badge.mesh);
  if (!stop.friend && handle) {
    const item = handle.single({ view: 'gui' });
    item.scale.setScalar(44);
    item.position.z = 40;
    item.traverse(node => { node.renderOrder = 4; });
    gui.root.add(item);
  }
  const text = stop.name ? ctx.text.create({
    text: stop.name, align: 'center', size: stop.destination ? 3.9 : 3.25,
    font: fontOf(stop.friend ? params.friendFont : params.stationFont), color: rgbOf(params.textColor, '#FFF6DC'),
  }) : null;
  const fit = text ? Math.min(1, 254 / Math.max(text.width, 1), 38 / Math.max(text.height, 1)) : 0;
  const width = text ? Math.ceil(text.width * fit) + 38 : 0;
  const label = text ? gui.quads(4, null, 1) : null;
  if (text && label) {
    label.rect(0, -width / 2 - 2, 56, width + 4, 57);
    label.color(0, '#120E12', 0.77);
    label.rect(1, -width / 2, 57, width, 51);
    label.color(1, '#241B1A', 0.94);
    label.rect(2, -width / 2, 57, width, 2);
    label.rect(3, -width / 2, 106, width, 2);
    label.object.renderOrder = 5;
    text.object.scale.setScalar(fit);
    text.object.traverse(node => { node.renderOrder = 6; });
    gui.put(text.object, 0, 82, 3);
  }
  return {
    root: gui.root, width,
    update(frame: TravelFrame, intensity: number) {
      light.value = intensity;
      pulse.value = 0.5 + 0.5 * Math.sin(frame.time * 5.2);
      if (label) {
        label.color(2, color, 0.34 + 0.66 * intensity);
        label.color(3, color, 0.18 + 0.42 * intensity);
        label.commit();
      }
    },
    dispose() {
      label?.dispose();
      badge.dispose();
    },
  };
}

export function stationLayer(ctx: SetupContext, layout: MapLayout, item: ItemHandle | null, structure: StructureHandle | null) {
  const { trip } = layout;
  const root = new ctx.THREE.Object3D();
  const marks = trip.stops.map(stop => marker(ctx, stop, item));
  const widths = marks.map(mark => mark.width);
  for (const mark of marks) root.add(mark.root);
  const landmark = structure ? outpost(ctx, structure) : null;
  if (landmark) root.add(landmark.pivot);
  return {
    root,
    update(view: MapView, frame: TravelFrame) {
      const boxes = placeStops(layout, view, widths, !!landmark);
      marks.forEach((mark, i) => {
        const box = boxes[i]!;
        const stop = trip.stops[i]!;
        const state = stationAt(stop.distance, trip, frame, stop.destination);
        const scale = layout.scale * box.amount * state.scale;
        mark.root.visible = scale > 0.001;
        mark.root.position.set(box.x, box.y, 0);
        mark.root.scale.setScalar(Math.max(0.0001, scale));
        mark.update(frame, state.light);
      });
      if (landmark) {
        const last = boxes[boxes.length - 1]!;
        landmark.update(frame.land * frame.show);
        landmark.pivot.position.x = last.x;
        landmark.pivot.position.y = last.y + landmark.pivot.position.y * layout.scale;
        landmark.pivot.scale.multiplyScalar(layout.scale);
      }
    },
    dispose() {
      for (const mark of marks) mark.dispose();
      landmark?.dispose();
    },
  };
}
