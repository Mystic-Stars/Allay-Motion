// 纸边按每格的外沿、亮面起点和内沿分档。四侧缺口分别定位，纸外不绘制投影。
import type { SetupContext } from '@allay/template-sdk';
import { str } from './gui-kit';
import { shaderQuad } from './shader-kit';

const border = [
  '0122223120410000012232202100000310003100000022222100',
  '1223322001322130043200013121400000000000100000011001',
  '001000113111100111110110000001001',
  '010001100011100001001000001111000',
];

function contour(ctx: SetupContext) {
  const pixels = new Uint8Array(52 * 4 * 4);
  border.forEach((row, side) => {
    const horizontal = side < 2;
    const right = side === 3;
    for (let i = 0; i < row.length; i++) {
      const depth = Number(row[i]);
      const start = depth === 0 ? 0 : depth === 3 ? 10 : depth === 4 ? 15 : right ? 6 : 5;
      const rim = horizontal ? depth === 0 ? 9 : depth === 1 ? 10 : depth === 2 ? 14 : 19 : depth === 0 ? 14 : 19;
      const offset = 4 * (side * 52 + i);
      pixels[offset] = start;
      pixels[offset + 1] = start + (right ? 6 : 5);
      pixels[offset + 2] = rim;
      pixels[offset + 3] = 255;
    }
  });
  const texture = new ctx.THREE.DataTexture(pixels, 52, 4, ctx.THREE.RGBAFormat);
  texture.needsUpdate = true;
  return texture;
}

const fragment = /* glsl */ `
varying vec2 vUv;
uniform vec2 uStage, uPan;
uniform float uUnit, uZoom, uNorth;
uniform sampler2D uEdge, uImage;
void main() {
  vec2 p = (vUv - .5) * vec2(uStage.x, -uStage.y) / uUnit - vec2(0., uPan.y);
  vec2 q = p + vec2(261., 167.);
  vec2 size = vec2(521., 334.);
  vec2 d = min(q, size - q);
  if (min(d.x, d.y) < 0.) discard;
  int col = int(clamp(floor(q.x / size.x * 52.), 0., 51.));
  int row = int(clamp(floor(q.y / size.y * 33.), 0., 32.));
  vec3 horizontal = texelFetch(uEdge, ivec2(col, p.y < 0. ? 0 : 1), 0).rgb * 255.;
  vec3 vertical = texelFetch(uEdge, ivec2(row, p.x < 0. ? 2 : 3), 0).rgb * 255.;
  if (d.y < horizontal.r || d.x < vertical.r) discard;
  vec3 paper = vec3(.6584, .5029, .2961);
  if (d.y < horizontal.g || d.x < vertical.g) paper = vec3(.3095, .2384, .1413);
  else if (d.y >= horizontal.b && d.x >= vertical.b) {
    vec2 dims = max(vec2(textureSize(uImage, 0)), vec2(1.));
    vec2 v = p / uZoom + vec2(uPan.x, uNorth);
    vec2 uv = .5 + vec2(v.x, -v.y) / (dims * max(522. / dims.x, 335. / dims.y));
    vec4 color = texture2D(uImage, clamp(uv, 0., 1.));
    paper = mix(paper, color.rgb, color.a);
  }
  gl_FragColor = vec4(paper, 1.);
}`;

export async function flatPaper(ctx: SetupContext, draw: (ctx: SetupContext) => InstanceType<SetupContext['THREE']['DataTexture']>) {
  const id = str(ctx.params.map, '').trim();
  const image = id ? await ctx.resources.texture(id, { optional: true }) : null;
  const terrain = image ? null : draw(ctx);
  const edge = contour(ctx);
  const unit = Math.min(ctx.stage.width / 640, ctx.stage.height / 360);
  const u = {
    uUnit: { value: unit }, uNorth: { value: 0 }, uEdge: { value: edge }, uImage: { value: image ?? terrain },
    uPan: { value: new ctx.THREE.Vector2() }, uZoom: { value: 1 },
  };
  const sheet = shaderQuad(ctx, { fragment, uniforms: u, renderOrder: -600 });
  return {
    mesh: sheet.mesh, u, unit, terrain,
    dispose() {
      sheet.dispose();
      edge.dispose();
      terrain?.dispose();
    },
  };
}
