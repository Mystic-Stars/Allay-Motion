import type { FontStyle, ItemHandle, SetupContext } from '@allay/template-sdk';
import { createItemSlot } from '../../_lib/src/dungeons/item-slot';
import { rarityColors } from '../../_lib/src/dungeons/rarity';
import { createGui, fontOf, str } from '../../_lib/src/gui-kit';
import { GLSL_COMPOSITE, shaderQuad } from '../../_lib/src/shader-kit';
import type { Reward } from './items';
import { BLEED, type Frame } from './layout';

// 一次绘制完成切角底板、窄斜边、投影和战力分栏。只计算面板坐标，图标由物品槽单独绘制。
const PANEL = /* glsl */ `
${GLSL_COMPOSITE}
varying vec2 vUv;
uniform vec2 uSize;
uniform float uBleed;
uniform float uDivider;
uniform vec3 uBack;
uniform vec3 uColor;
uniform vec3 uEdge;
uniform float uFlash;
uniform float uSweep;
uniform float uPulse;

float panelDistance(vec2 p) {
  vec2 q = abs(p - uSize * 0.5) - uSize * 0.5;
  return max(max(q.x, q.y), (q.x + q.y + 8.0) * 0.707107);
}
float coverage(float d, float aa) {
  return 1.0 - smoothstep(-aa, aa, d);
}
void main() {
  vec2 p = (vec2(vUv.x, 1.0 - vUv.y) - 0.5) * (uSize + 2.0 * uBleed) + 0.5 * uSize;
  float aa = max(0.48, fwidth(p.x) * 0.59);
  float d = panelDistance(p);
  float y = p.y / uSize.y;
  float shadow = 0.62 * coverage(panelDistance(p - vec2(0.0, 3.0)), 4.5);
  float bevel = coverage(p.y - 3.0, aa);
  float light = 0.5 + 0.5 * uPulse;
  float edge = coverage(-d - 1.8, aa);
  float panel = coverage(d, aa);

  // 上亮下暗，左侧接图标，右侧数字有一道凹入的分隔线。
  vec3 body = mix(vec3(0.016, 0.015, 0.021), uBack, clamp(y, 0.0, 1.0));
  body += uColor * (0.045 + 0.032 * uFlash) * exp(-p.x / 164.0);
  body *= 1.0 - 0.38 * smoothstep(uDivider - aa, uDivider + aa, p.x);
  float seam = coverage(abs(p.x - uDivider) - 0.8, aa) * coverage(abs(y - 0.5) - 0.33, aa / uSize.y);
  body = mix(body, uEdge, 0.32 * seam);
  vec3 rim = mix(vec3(0.032), uColor * 0.62, 1.0 - y);
  body = mix(body, rim, edge);
  body += vec3(0.027) * bevel;

  // 入场时沿顶边扫一道高光，之后只留侧边和战力菱形的缓慢明暗起伏。
  float across = (p.x + 0.36 * p.y) / uSize.x;
  float band = 1.0 - smoothstep(0.0, 0.11, abs(across - mix(-0.15, 1.3, uSweep)));
  body += uEdge * band * (0.035 + bevel * 0.5);
  float rail = coverage(p.x - 5.0, aa);
  float corner = coverage(uSize.x - p.x + p.y - 24.0, aa);
  body = mix(body, uEdge * (0.84 + 0.16 * light), max(rail, corner));

  vec2 badge = abs(p - vec2((uDivider + uSize.x) * 0.5, uSize.y * 0.32));
  float diamond = badge.x + badge.y;
  float line = coverage(abs(diamond - 11.0) - 1.45, aa);
  float core = coverage(diamond - 5.0, aa);
  body = mix(body, uEdge, line);
  body = mix(body, vec3(1.0), core * (0.8 + 0.2 * light));
  body += uColor * exp(-dot(badge, badge) / 420.0) * (0.045 + 0.12 * uFlash + 0.05 * light);
  gl_FragColor = straight(over(pm(body, panel * 0.97), pm(vec3(0.0), shadow)));
}
`;

export function createCard(ctx: SetupContext, frame: Frame, k: number, row: Reward, item: ItemHandle | null) {
  const { THREE, params } = ctx;
  const { width, height, textX, divider, inset, slot: size } = frame;
  const gui = createGui(ctx, k);
  const colors = rarityColors(row.rarity, row.gilded);
  const uniforms = {
    uSize: { value: new THREE.Vector2(width, height) },
    uBleed: { value: BLEED },
    uDivider: { value: divider },
    uBack: { value: new THREE.Color(colors.back) },
    uColor: { value: new THREE.Color(colors.color) },
    uEdge: { value: new THREE.Color(colors.edge) },
    uFlash: { value: 0 },
    uSweep: { value: 0 },
    uPulse: { value: 0 },
  };
  const panel = shaderQuad(ctx, {
    fragment: PANEL, uniforms, width: (width + 2 * BLEED) * k, height: (height + 2 * BLEED) * k, renderOrder: -2,
  });
  // 物品可能写深度（尤其是方块），透明面板也要参与深度测试，避免晚绘制的板面遮住图标。
  panel.material.depthTest = true;
  gui.put(panel.mesh, width / 2, height / 2, -size * k);
  const powerFont = fontOf(params.powerFont);
  const slot = createItemSlot(ctx, k, {
    size, item, rarity: row.rarity, gilded: row.gilded, font: powerFont, power: null,
  });
  gui.put(slot.root, inset + size / 2, height / 2);

  // 分别约束每行的墨迹框，手动换字体、极长英文和四位战力都不会侵入相邻区域。
  const label = (text: string, font: FontStyle, color: string, pixel: number, y: number, maxH: number, centered = false) => {
    if (!text) return;
    const line = ctx.text.create({ text, font, color, size: pixel * k, align: centered ? 'center' : 'left' });
    const limit = centered ? width - divider - 22 : divider - textX - 16;
    const s = Math.min(1, limit * k / Math.max(1, line.width), maxH * k / Math.max(1, line.height));
    line.object.scale.setScalar(s);
    gui.put(line.object, centered ? (divider + width) / 2 : textX, y * height, 1);
  };
  const heading = str(params.heading, '').replace(/[\r\n]+/g, ' ').trim();
  label(heading, fontOf(params.headingFont), '#e2e0dc', 2.1, 0.215, height * 0.17);
  label(row.name, fontOf(params.nameFont), colors.color, 3.75, heading ? 0.5 : 0.39, height * 0.28);
  label(row.type, fontOf(params.typeFont), '#c2bec4', 2.38, heading ? 0.783 : 0.71, height * 0.19);
  label(String(row.power), powerFont, '#fffffd', 3.95, 0.647, height * 0.3, true);

  return {
    root: gui.root,
    update(pose: { iconScale: number; flash: number; sweep: number; pulse: number }) {
      slot.setIconScale(pose.iconScale);
      slot.setSelected(0.56 * pose.flash);
      uniforms.uFlash.value = pose.flash;
      uniforms.uSweep.value = pose.sweep;
      uniforms.uPulse.value = pose.pulse;
    },
    dispose() {
      ctx.scene.remove(gui.root);
      slot.dispose();
      panel.dispose();
    },
  };
}
