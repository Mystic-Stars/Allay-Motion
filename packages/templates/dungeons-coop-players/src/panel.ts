import type { Composition, SetupContext } from '@allay/template-sdk';
import { createGui, fontOf, str, type Gui } from '../../_lib/src/gui-kit';
import { shaderQuad } from '../../_lib/src/shader-kit';
import { joinMessage, type Member } from './roster';
import type { healthAt, PartyLayout } from './layout';

// 一个面板只绘制框、血条与反馈。头像用独立合成显示，着色器不接触头像贴图或模型。
const ROW = /* glsl */ `
varying vec2 vUv;
uniform vec2 uSize;
uniform float uFace;
uniform float uRound;
uniform vec3 uColor;
uniform float uHealth;
uniform float uTrail;
uniform float uGray;
uniform float uHit;
uniform float uHeal;
uniform float uJoin;
uniform float uEmpty;

float cover(float d, float aa) {
  return 1.0 - smoothstep(-aa, aa, d);
}
float rounded(vec2 p, float halfSide, float r) {
  vec2 q = abs(p) - (halfSide - r);
  return length(max(q, vec2(0.0))) + min(max(q.x, q.y), 0.0) - r;
}
void main() {
  vec2 p = vec2(vUv.x, 1.0 - vUv.y) * uSize;
  float aa = max(0.47, fwidth(p.x) * 0.55);
  float h = uSize.y;
  vec2 faceP = p - vec2(0.5 * h);
  float border = rounded(faceP, uFace * 0.5, uFace * 0.5 * uRound);
  float y = p.y / h;
  vec3 tint = mix(uColor, vec3(0.255), uGray);
  float stepIn = 7.0 * step(0.81, y);
  float right = uSize.x - stepIn;
  float wall = max(abs(p.y - h * 0.5) - (h * 0.5 - 7.0), max(h * 0.5 - p.x, p.x - right + 2.0));
  float card = cover(wall, aa);
  vec3 c = mix(vec3(0.046, 0.042, 0.053), vec3(0.012, 0.011, 0.016), y);
  c += tint * (0.024 + 0.15 * uJoin) * (1.0 - vUv.x);
  c = mix(c, vec3(0.008), cover(-wall - 2.0, aa));
  c += vec3(0.07) * cover(abs(p.y - 10.0) - 0.7, aa);
  float alpha = card * 0.93;

  // 血槽先画黑色内沿，再叠较晚回落的伤害余量和与头像同色的生命层。
  float left = h + 7.0;
  float barW = uSize.x - left - 23.0;
  vec2 barP = p - vec2(left, h * 0.699);
  float bar = max(abs(barP.y) - 5.0, abs(barP.x - barW * 0.5) - barW * 0.5);
  c = mix(c, vec3(0.002), cover(bar - 2.5, aa));
  vec3 bed = mix(vec3(0.052, 0.047, 0.06), vec3(0.077), uGray);
  float trail = uTrail > 0.0 ? cover(barP.x - uTrail * barW, aa) : 0.0;
  bed = mix(bed, vec3(0.96, 0.65, 0.41), trail);
  float fill = uHealth > 0.0 ? cover(barP.x - uHealth * barW, aa) : 0.0;
  vec3 front = tint * (0.92 - 0.055 * barP.y);
  front = mix(front, vec3(1.0), 0.44 * cover(abs(barP.y + 3.1) - 0.7, aa));
  c = mix(c, mix(bed, front, fill), cover(bar, aa));

  // 方框、圆角框和圆框使用同一有符号距离，空头像只留内凹的槽。
  vec3 bevel = tint * mix(1.15, 0.53, y);
  bevel += vec3(0.24) * cover(abs(border - 4.5) - 0.9, aa) * (1.0 - y);
  vec3 frame = mix(vec3(0.006), bevel, cover(border - 5.8, aa));
  frame = mix(frame, vec3(0.009), cover(border - 1.7, aa));
  float emptyMark = cover(abs(abs(faceP.x) - abs(faceP.y)) - 0.85, aa) * cover(border + 6.0, aa);
  frame += vec3(0.057) * emptyMark * uEmpty;
  float rim = cover(border - 8.0, aa);
  c = mix(c, frame, rim);
  alpha = max(alpha, rim);

  // 空血后右侧亮起灰白救援十字，颜色和形状同时传达变化。
  vec2 mark = abs(p - vec2(uSize.x - 30.0, 0.357 * h));
  float crossD = min(max(mark.x - 2.7, mark.y - 8.5), max(mark.x - 8.5, mark.y - 2.7));
  c = mix(c, vec3(0.8), uGray * cover(crossD, aa));
  c = mix(c, vec3(1.0, 0.04, 0.08), 0.29 * uHit);
  c = mix(c, vec3(0.1, 0.98, 0.38), 0.2 * uHeal);
  gl_FragColor = vec4(c, alpha);
}
`;

function line(ctx: SetupContext, gui: Gui, text: string, key: string, x: number, y: number, width: number, height: number) {
  if (!text) return null;
  const k = gui.unit;
  const label = ctx.text.create({ text, font: fontOf(ctx.params[key]), color: '#fffefa', size: height * k / 8, align: 'left' });
  const fit = Math.min(1, width * k / Math.max(1, label.width), height * k / Math.max(1, label.height));
  label.object.scale.setScalar(fit);
  gui.put(label.object, x, y, 3);
  return label;
}

export function playerRow(ctx: SetupContext, layout: PartyLayout, member: Member, portrait: Composition | null, round: number) {
  const { width, height, face, block } = layout;
  const { THREE } = ctx;
  const gui = createGui(ctx, block.k);
  const u = {
    uSize: { value: new THREE.Vector2(width, height) },
    uFace: { value: face },
    uRound: { value: round },
    uColor: { value: new THREE.Color(member.color) },
    uHealth: { value: 1 },
    uTrail: { value: 1 },
    uGray: { value: 0 },
    uHit: { value: 0 },
    uHeal: { value: 0 },
    uJoin: { value: 0 },
    uEmpty: { value: portrait ? 0 : 1 },
  };
  const row = shaderQuad(ctx, { fragment: ROW, uniforms: u, width: width * block.k, height: height * block.k, renderOrder: -3 });
  gui.put(row.mesh, width / 2, height / 2, 0);
  if (portrait) gui.put(portrait.object, height / 2, height / 2, 1);
  const name = line(ctx, gui, member.name, 'nameFont', height + 7, height * 0.354, width - height - 60, height * 0.282);
  return {
    root: gui.root,
    update(status: ReturnType<typeof healthAt>, shine: number) {
      u.uHealth.value = status.health;
      u.uTrail.value = status.trail;
      u.uGray.value = status.gray;
      u.uHit.value = status.hit;
      u.uHeal.value = status.heal;
      u.uJoin.value = shine;
      name?.setOpacity(1 - status.gray * 0.32);
      portrait?.setEffects({ saturation: -status.gray, brightness: -0.21 * status.gray });
    },
    dispose() {
      ctx.scene.remove(gui.root);
      row.dispose();
    },
  };
}

export function joinBanner(ctx: SetupContext, layout: PartyLayout, member: Member) {
  const message = joinMessage(str(ctx.params.joinText, ''), member.name);
  const gui = createGui(ctx, layout.block.k);
  const width = layout.width;
  const plate = gui.quads(6, null);
  plate.rect(0, 0, 2, width - 6, 50);
  plate.color(0, '#101119', 0.94);
  plate.rect(1, width - 6, 8, 6, 38);
  plate.color(1, '#101119', 0.94);
  plate.rect(2, 0, 2, 47, 50);
  plate.color(2, member.color);
  plate.rect(3, 21, 17, 5, 20);
  plate.rect(4, 13.5, 24.5, 20, 5);
  plate.color(3, '#0c1016');
  plate.color(4, '#0c1016');
  plate.rect(5, 47, 2, width - 53, 2);
  plate.color(5, member.color, 0.82);
  plate.commit();
  line(ctx, gui, message, 'joinFont', 63, 26, width - 84, 22);
  return {
    root: gui.root,
    dispose() {
      ctx.scene.remove(gui.root);
      plate.dispose();
    },
  };
}
