import type { SetupContext } from '@allay/template-sdk';
import { rgbOf } from '../../_lib/src/gui-kit';
import { GLSL_COMPOSITE, shaderQuad } from '../../_lib/src/shader-kit';
import { controlPlacement, type buttonPose } from './layout';
import { controlMask, HAND, HAND_UNIT, KEY, KEY_UNIT, SHADOW_STEPS, shadowAtlas } from './shapes';

// 每个控件先和自己的投影合成，整只手再一起淡出。按键与手形交叠处的颜色按原片
// 的显示灰阶插值，最后只转一次线性直通 RGBA，交给引擎处理曝光和透明底。
const fragment = /* glsl */ `
${GLSL_COMPOSITE}
varying vec2 vPos;
uniform sampler2D uKeyMask, uHandMask, uKeyBlur, uHandBlur;
uniform vec2 uTip;
uniform vec3 uFace, uPointer;
uniform float uKey, uHand, uAlpha, uAngle, uPad, uEdge, uSide, uCenter;
const float steps = ${SHADOW_STEPS}.;
const float keyUnit = ${KEY_UNIT};
const float handUnit = ${HAND_UNIT};

float maskAt(sampler2D atlas, vec2 anchor, vec2 p, float layer) {
  vec2 extent = vec2(textureSize(atlas, 0)) / vec2(1., steps + 1.);
  vec2 texel = p + uPad + anchor * (layer / steps);
  if (any(lessThan(texel, vec2(.5))) || any(greaterThan(texel, extent - .5))) return 0.;
  vec2 uv = texel / extent;
  return texture2D(atlas, vec2(uv.x, (layer + 1. - uv.y) / (steps + 1.))).a;
}

vec4 castShadow(sampler2D atlas, vec2 anchor, vec2 p, float scale) {
  float layer = clamp(scale, 0., 1.) * steps;
  float a = mix(maskAt(atlas, anchor, p, floor(layer)), maskAt(atlas, anchor, p, ceil(layer)), fract(layer));
  return vec4(0., 0., 0., .535 * a);
}

// 每格内部保持纯色，只在跨格的采样足迹内插值。通道权重之和就是覆盖率。
vec4 weights(sampler2D grid, vec2 p) {
  vec2 edge = floor(p + .5);
  vec2 span = max(fwidth(p), vec2(.0001));
  vec2 sampleAt = edge + clamp((p - edge) / span, -.5, .5);
  return texture2D(grid, (sampleAt + 1.) / vec2(textureSize(grid, 0)));
}

void main() {
  vec2 screen = vec2(vPos.x, uCenter - vPos.y);
  vec2 offset = vec2(1.05, 1.35);
  vec4 key = vec4(0.);
  if (uKey > 0.) {
    vec2 anchor = vec2(5.5, 8.5);
    vec2 axis = vec2(-uSide, 1.);
    vec4 w = weights(uKeyMask, screen * axis / (uKey * keyUnit) + anchor);
    vec3 rgb = vec3(uEdge * w.r + (208. * w.g + 64. * w.b) / 255.) + w.a * uFace;
    key = over(vec4(rgb, dot(w, vec4(1.))), castShadow(uKeyBlur, anchor * keyUnit, (screen - offset) * axis, uKey));
  }
  if (uHand > 0. && uAlpha > 0.) {
    float c = cos(uAngle), s = sin(uAngle);
    mat2 undo = mat2(c, -s, s, c);
    vec2 p = screen - uTip;
    vec2 anchor = vec2(6., 0.);
    vec4 w = weights(uHandMask, undo * p / (uHand * handUnit) + anchor);
    vec4 hand = over(vec4(w.g * uPointer, w.r + w.g), castShadow(uHandBlur, anchor * handUnit, undo * (p - offset), uHand));
    key = over(hand * uAlpha, key);
  }
  gl_FragColor = sRGBTransferEOTF(straight(key));
}`;

export function controls(ctx: SetupContext, root: InstanceType<SetupContext['THREE']['Object3D']>, inset: number) {
  const { THREE, params } = ctx;
  const texture = (pixels: Uint8Array, width: number, height: number) => {
    const tex = new THREE.DataTexture(pixels, width, height);
    tex.magFilter = tex.minFilter = THREE.LinearFilter;
    tex.needsUpdate = true;
    return tex;
  };
  const masks = (hand: boolean) => {
    const grid = controlMask(hand);
    const atlas = shadowAtlas(hand ? HAND : KEY, hand ? HAND_UNIT : KEY_UNIT);
    return {
      mask: texture(grid.pixels, grid.width, grid.height),
      blur: texture(atlas.pixels, atlas.width, atlas.height * (SHADOW_STEPS + 1)),
      pad: atlas.pad,
    };
  };
  const key = masks(false), hand = masks(true);
  // 沿用 Three.js 的 sRGB 分段曲线和指数，保留插值前的浮点精度。
  const toSrgb = (v: number) => v < 0.0031308 ? v * 12.92 : 1.055 * v ** 0.41666 - 0.055;
  const displayColor = (hex: string) => {
    const c = new THREE.Color(hex);
    return c.setRGB(toSrgb(c.r), toSrgb(c.g), toSrgb(c.b));
  };
  const layer = (side: number) => {
    const center = side > 0 ? 75 : 0;
    const u = {
      uKeyMask: { value: key.mask }, uKeyBlur: { value: key.blur }, uPad: { value: key.pad },
      uHandMask: { value: hand.mask }, uHandBlur: { value: hand.blur }, uCenter: { value: center },
      uFace: { value: displayColor(rgbOf(params.face, '#909090')) },
      uPointer: { value: displayColor(rgbOf(params.pointer, '#FDFDFD')) },
      uKey: { value: 0 }, uHand: { value: 0 }, uAlpha: { value: 0 }, uAngle: { value: 0 },
      uTip: { value: new THREE.Vector2() }, uSide: { value: side }, uEdge: { value: 0 },
    };
    const quad = shaderQuad(ctx, { fragment, uniforms: u, width: side > 0 ? 160 : 110, height: side > 0 ? 300 : 150 });
    root.add(quad.mesh);
    quad.mesh.position.y = -center;
    return { quad, u };
  };
  const left = layer(-1), right = layer(1);
  return {
    update(p: ReturnType<typeof buttonPose>) {
      const pos = controlPlacement(inset, p);
      left.quad.mesh.position.x = pos.left;
      right.quad.mesh.position.x = pos.right;
      left.quad.mesh.visible = p.scale > 0;
      right.quad.mesh.visible = p.scale > 0 || p.alpha > 0;
      left.u.uKey.value = right.u.uKey.value = p.scale;
      right.u.uHand.value = pos.handScale;
      right.u.uTip.value.set(pos.tipX, pos.tipY);
      right.u.uAlpha.value = p.alpha;
      right.u.uAngle.value = p.angle;
      right.u.uEdge.value = p.pressed ? 253 / 255 : 0;
    },
    dispose() {
      left.quad.dispose();
      right.quad.dispose();
      for (const pair of [key, hand]) { pair.mask.dispose(); pair.blur.dispose(); }
    },
  };
}
