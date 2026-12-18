import type { SetupContext } from '@allay/template-sdk';
import { shaderQuad } from '../../_lib/src/shader-kit';
import { HAND, HAND_UNIT, KEY, KEY_UNIT, SHADOW_STEPS, shadowAtlas } from './shapes';

const fragment = /* glsl */ `
varying vec2 vUv;
uniform sampler2D uMasks;
uniform vec2 uAnchor, uExtent, uKey;
uniform float uPad, uScale, uAlpha, uAngle, uKeyUnit;
const float steps = ${SHADOW_STEPS}.;
float maskAt(vec2 p, float layer) {
  vec2 texel = p + uPad + uAnchor * (layer / steps);
  if (any(lessThan(texel, vec2(.5))) || any(greaterThan(texel, uExtent - .5))) return 0.;
  vec2 uv = texel / uExtent;
  return texture2D(uMasks, vec2(uv.x, (layer + 1. - uv.y) / (steps + 1.))).a;
}
void main() {
  vec2 screen = (vUv - .5) * uExtent * vec2(1., -1.) + (.5 * uExtent - uPad - uAnchor) * uScale;
  float c = cos(uAngle), s = sin(uAngle);
  vec2 p = mat2(c, -s, s, c) * screen;
  float layer = uScale * steps;
  float a = .535 * mix(maskAt(p, floor(layer)), maskAt(p, ceil(layer)), fract(layer));
  // 在不透明键面上，手影会在线性空间混色。换算到与透明处合成后相同的灰度衰减。
  if (uKeyUnit > 0.) {
    vec2 key = floor(vec2(-1., 1.) * (screen + uKey) / uKeyUnit + vec2(5.5, 8.5));
    if (key.x >= abs(8. - key.y) && key.x < 11. && key.y >= 0. && key.y < 17.) {
      a = 1. - pow(1. - a, 2.2);
    }
  }
  gl_FragColor = vec4(0., 0., 0., a * uAlpha);
}`;

export function shadows(ctx: SetupContext, root: InstanceType<SetupContext['THREE']['Object3D']>) {
  const { THREE } = ctx;
  const atlas = (rows: readonly string[], unit: number) => {
    const { pixels, width, height, pad } = shadowAtlas(rows, unit);
    const texture = new THREE.DataTexture(pixels, width, height * (SHADOW_STEPS + 1));
    texture.magFilter = texture.minFilter = THREE.LinearFilter;
    texture.needsUpdate = true;
    return { texture, width, height, pad };
  };
  const keys = atlas(KEY, KEY_UNIT), pointer = atlas(HAND, HAND_UNIT);
  const layer = (map: typeof keys, x: number, y: number, mirror = false) => {
    const { width, height, pad, texture } = map;
    const u = {
      uMasks: { value: texture }, uExtent: { value: new THREE.Vector2(width, height) },
      uAnchor: { value: new THREE.Vector2(x, y) }, uPad: { value: pad },
      uKey: { value: new THREE.Vector2() }, uKeyUnit: { value: 0 },
      uScale: { value: 1 }, uAlpha: { value: 1 }, uAngle: { value: 0 },
    };
    const quad = shaderQuad(ctx, { fragment, uniforms: u, width, height });
    root.add(quad.mesh);
    quad.mesh.position.z = map === keys ? -1 : .5;
    const sign = mirror ? -1 : 1;
    quad.mesh.scale.x = sign;
    return {
      update(cx: number, cy: number, scale: number, angle = 0, alpha = 1, keyX = 0, keyUnit = 0) {
        const dx = cx + 1.05, dy = cy + 1.35;
        quad.mesh.visible = scale > 0 && alpha > 0;
        quad.mesh.position.x = dx + sign * (.5 * width - pad - x) * scale;
        quad.mesh.position.y = -dy - (.5 * height - pad - y) * scale;
        u.uKey.value.set(dx - keyX, dy);
        u.uKeyUnit.value = keyUnit;
        u.uScale.value = scale;
        u.uAngle.value = angle;
        u.uAlpha.value = alpha;
      },
      dispose: quad.dispose,
    };
  };
  const left = layer(keys, 5.5 * KEY_UNIT, 8.5 * KEY_UNIT);
  const right = layer(keys, 5.5 * KEY_UNIT, 8.5 * KEY_UNIT, true);
  const hand = layer(pointer, 6 * HAND_UNIT, 0);
  return {
    left, right, hand,
    dispose() {
      left.dispose();
      right.dispose();
      hand.dispose();
      keys.texture.dispose();
      pointer.texture.dispose();
    },
  };
}
