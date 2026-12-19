// D019。单行居中布局。投影向两侧渐隐，分隔菱形只有在两段文字同时存在时才出现。
import type { SetupContext, TextObject } from '@allay/template-sdk';
import { fontOf, rgbOf } from '../../_lib/src/gui-kit';
import { shaderQuad } from '../../_lib/src/shader-kit';
import { rowLayout, runeContent, type RuneFrame } from './layout';

const BAND = /* glsl */ `
varying vec2 vUv;
uniform vec3 uAccent;
uniform vec2 uExtent;
uniform float uOpacity, uDivider, uGap;
void main() {
  vec2 p = (vUv - 0.5) * uExtent;
  float edge = uExtent.x * 0.5 - abs(p.x);
  float feather = smoothstep(0.0, 88.0, edge);
  float shade = (1.0 - smoothstep(16.0, 65.0, abs(p.y))) * feather;
  float line = (1.0 - smoothstep(0.55, 1.9, abs(abs(p.y) - 38.0))) * feather;
  float d = abs(p.x - uDivider) + abs(p.y);
  float diamond = (1.0 - smoothstep(5.4, 7.4, d)) * uGap;
  float shine = line * 0.37 + diamond;
  vec3 ink = mix(vec3(0.002, 0.007, 0.017), uAccent, min(1.0, shine));
  gl_FragColor = vec4(ink, min(1.0, shade * 0.82 + shine) * uOpacity);
}
`;

export function runeCaption(ctx: SetupContext, accent: string, y: number) {
  const { THREE, params } = ctx;
  const { label, current, previous } = runeContent(params);
  if (!label && !current) return null;
  const title = label ? ctx.text.create({
    text: label, size: 6.25, align: 'center', font: fontOf(params.labelFont), color: rgbOf(params.labelColor, '#FFFDF2'),
  }) : null;
  const makeCount = (text: string) => text ? ctx.text.create({
    text, size: 5.75, align: 'center', font: fontOf(params.progressFont), color: rgbOf(params.progressColor, '#94F8FF'),
  }) : null;
  const before = makeCount(previous);
  const after = makeCount(current);
  const row = rowLayout(title, before, after);
  const root = new THREE.Object3D();
  const width = row.width + 176;
  const opacity = { value: 0 };
  const band = shaderQuad(ctx, {
    fragment: BAND, width, height: 130, renderOrder: 4,
    uniforms: {
      uExtent: { value: new THREE.Vector2(width, 130) },
      uAccent: { value: new THREE.Color(accent) },
      uOpacity: opacity, uDivider: { value: row.divider }, uGap: { value: row.gap ? 1 : 0 },
    },
  });
  root.add(band.mesh);
  function place(text: TextObject | null, x: number, scale: number) {
    if (!text) return;
    text.object.scale.setScalar(scale);
    text.object.position.set(x, 0, 1);
    text.object.traverse(node => { node.renderOrder = 5; });
    root.add(text.object);
  }
  place(title, row.titleX, row.titleScale);
  place(before, row.countX, row.countScale);
  place(after, row.countX, row.countScale);
  return {
    root,
    update(frame: RuneFrame) {
      const { title: alpha, old, current: value } = frame;
      root.visible = alpha > 0;
      root.position.set(0, y - 14 * (1 - alpha), 175);
      opacity.value = alpha;
      title?.setOpacity(alpha);
      if (before) {
        before.object.visible = old > 0;
        before.object.position.y = 16 * (1 - old);
        before.setOpacity(alpha * old);
      }
      if (after) {
        after.object.visible = value > 0;
        after.object.position.y = -16 * (1 - value);
        after.setOpacity(alpha * value);
      }
    },
    dispose: band.dispose,
  };
}
