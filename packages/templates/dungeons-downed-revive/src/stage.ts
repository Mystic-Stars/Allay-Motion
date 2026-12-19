import type { SetupContext } from '@allay/template-sdk';
import { fontOf, num, str, type Gui } from '../../_lib/src/gui-kit';
import { GLSL_COMPOSITE, shaderQuad } from '../../_lib/src/shader-kit';
import type { RescueFrame } from './layout';

// 底层压暗、边缘染红、救起时褪色分开求值，避免恢复时留下一整屏红色。
const SHADE = /* glsl */ `
${GLSL_COMPOSITE}
varying vec2 vUv;
uniform sampler2D uImage;
uniform float uLoaded;
uniform float uDim;
uniform float uRed;
void main() {
  vec2 inset = min(vUv, 1.0 - vUv);
  float corner = 1.0 - smoothstep(0.03, 0.62, length(inset));
  float edge = 0.34 * (1.0 - smoothstep(0.0, 0.26, min(inset.x, inset.y)));
  float weight = max(corner, edge);
  vec4 rim = uLoaded > 0.5 ? texture2D(uImage, vUv) : vec4(0.5972, 0.0185, 0.0409, weight);
  gl_FragColor = straight(over(pm(rim.rgb, rim.a * uRed), pm(vec3(0.006, 0.007, 0.014), uDim)));
}
`;

export async function shade(ctx: SetupContext) {
  const id = str(ctx.params.vignette, '');
  const image = id ? await ctx.resources.texture(id, { optional: true, filter: 'linear' }) : null;
  const dim = num(ctx.params.dim, 0.46);
  const strength = num(ctx.params.redStrength, 0.95);
  const uniforms = {
    uImage: { value: image },
    uLoaded: { value: image ? 1 : 0 },
    uRed: { value: 0 },
    uDim: { value: 0 },
  };
  const screen = shaderQuad(ctx, { fragment: SHADE, uniforms, renderOrder: -30 });
  screen.mesh.position.z = -12;
  return {
    update(frame: RescueFrame) {
      screen.mesh.visible = frame.visible;
      uniforms.uRed.value = frame.red * strength;
      uniforms.uDim.value = frame.dim * dim;
    },
    dispose() {
      ctx.scene.remove(screen.mesh);
      screen.dispose();
    },
  };
}

export function caption(ctx: SetupContext, gui: Gui, text: string, fontKey: string, color: string, y: number, width: number, height: number) {
  const k = gui.unit;
  const line = ctx.text.create({
    text: text.replace(/[\r\n]+/g, ' ').trim(),
    font: fontOf(ctx.params[fontKey]),
    color, size: height * k / 8, align: 'center',
  });
  const fit = Math.min(1, width * k / Math.max(1, line.width), height * k / Math.max(1, line.height));
  gui.put(line.object, 0, y, 5);
  return (opacity: number, scale = 1) => {
    line.object.visible = opacity > 0;
    line.object.scale.setScalar(fit * scale);
    line.setOpacity(opacity);
  };
}

export function disposeMesh(mesh: InstanceType<SetupContext['THREE']['Mesh']>) {
  mesh.geometry.dispose();
  const material = mesh.material;
  if (Array.isArray(material)) material.forEach(part => part.dispose());
  else material.dispose();
}
