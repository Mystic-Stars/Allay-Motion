import type { SetupContext } from '@allay/template-sdk';
import { createGui, str, type Gui } from '../../_lib/src/gui-kit';
import { shaderQuad } from '../../_lib/src/shader-kit';
import { HEART, heartAt, type RescueFrame, type RescuePlan, type rescueLayout } from './layout';
import { caption } from './stage';

// 原创的切面心形。取两侧对称的半平面交集，在同一轮廓内画暗槽、亮边和有色内芯。
const HEART_FRAGMENT = /* glsl */ `
varying vec2 vUv;
uniform float uFill;
uniform float uFlash;
uniform float uAlpha;
void main() {
  vec2 p = vec2(abs(2.0 * vUv.x - 1.0), 1.0 - 2.0 * vUv.y);
  float lobes = max(-p.y - 0.9, max(-p.x - p.y - 0.56, p.x - p.y - 1.54));
  float d = max(lobes, max(p.x - 0.95, 1.12 * p.x + p.y - 0.93));
  float aa = max(fwidth(d) * 0.56, 0.01);
  float mask = 1.0 - smoothstep(-aa, aa, d);
  float inset = 1.0 - smoothstep(-0.17 - aa, -0.17 + aa, d);
  float highlight = (1.0 - smoothstep(-0.84, -0.5, p.y)) * smoothstep(0.22, 0.46, p.x);
  vec3 edge = mix(vec3(0.22, 0.21, 0.24), vec3(0.038, 0.03, 0.049), vUv.x * 0.3 + (1.0 - vUv.y) * 0.7);
  vec3 red = mix(vec3(0.40, 0.019, 0.056), vec3(0.91, 0.045, 0.079), vUv.y);
  vec3 inside = mix(vec3(0.008, 0.006, 0.011), red + vec3(0.38) * highlight, uFill);
  vec3 face = mix(edge, inside, inset);
  gl_FragColor = vec4(mix(face, vec3(1.0), uFlash * 0.62), mask * uAlpha);
}
`;

export function teamLoss(ctx: SetupContext, gui: Gui, layout: ReturnType<typeof rescueLayout>, plan: RescuePlan) {
  const { tray, slots } = layout;
  const title = caption(ctx, gui, str(ctx.params.failTitle, ''), 'titleFont', '#fff5e9', 0, 710, 86);
  const rules = gui.quads(4, null, 1);
  for (const [i, y] of [-79, 79].entries()) {
    rules.rect(i * 2, -318, y, 636, 2.5);
    rules.rect(i * 2 + 1, -110, y - 1, 220, 4.5);
    rules.color(i * 2, '#b23840', 0.78);
    rules.color(i * 2 + 1, '#ffd4be');
  }
  rules.commit();

  const lives = createGui(ctx, tray.k);
  lives.root.position.set(tray.x(tray.width / 2), tray.y(0), 2);
  const label = caption(ctx, lives, str(ctx.params.livesText, ''), 'livesFont', '#fff6ea', 24, tray.width - 28, 23);
  const strip = lives.quads(3, null, 0);
  strip.rect(0, -tray.width / 2, 0, tray.width, tray.height);
  strip.color(0, '#100d15', 0.84);
  strip.rect(1, -tray.width / 2, 0, tray.width, 3);
  strip.color(1, '#d7595b');
  strip.rect(2, -tray.width / 2 + 14, 43, tray.width - 28, 1);
  strip.color(2, '#89828a', 0.6);
  strip.commit();
  const hearts = Array.from({ length: slots }, (_, i) => {
    const uniforms = { uFill: { value: 0 }, uFlash: { value: 0 }, uAlpha: { value: 0 } };
    const heart = shaderQuad(ctx, {
      fragment: HEART_FRAGMENT, uniforms, width: HEART.width * tray.k, height: HEART.height * tray.k,
    });
    lives.put(heart.mesh, (i - (slots - 1) / 2) * HEART.pitch, 75, 1);
    return { heart, uniforms };
  });
  return {
    update(frame: RescueFrame) {
      const { hud, loss, alpha } = frame;
      title(hud);
      rules.object.scale.x = 0.4 + hud * 0.6;
      rules.setOpacity(hud);
      lives.root.visible = frame.visible;
      strip.setOpacity(alpha);
      label(alpha);
      hearts.forEach(({ heart, uniforms }, i) => {
        const status = heartAt(plan, i, loss);
        heart.mesh.scale.setScalar(status.scale);
        heart.mesh.position.y = -(75 + status.dy) * tray.k;
        uniforms.uFill.value = status.fill;
        uniforms.uFlash.value = status.flash;
        uniforms.uAlpha.value = alpha;
      });
    },
    dispose() {
      ctx.scene.remove(lives.root);
      for (const { heart } of hearts) heart.dispose();
      strip.dispose();
      rules.dispose();
    },
  };
}
