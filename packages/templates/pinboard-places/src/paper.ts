import type { SetupContext } from '@allay/template-sdk';
import { shaderQuad } from '../../_lib/src/shader-kit';
import { str } from '../../_lib/src/gui-kit';
import { island } from '../../_lib/src/island';

// 每个折点表示从该位置开始的缺口深度，四边的折点间距并不相同。
const cuts = [
  [[0,0],[10,5],[56,10],[67,5],[88,0],[104,5],[109,10],[115,0],[171,5],[195,10],[207,5],[227,0],[244,5],[249,10],[255,0],[286,5],[291,0],[312,10],[317,5],[327,0],[364,10],[369,5],[379,0],[441,5],[504,0]],
  [[0,5],[31,10],[46,5],[57,0],[87,5],[98,10],[109,5],[135,10],[146,0],[177,10],[186,5],[197,0],[227,5],[238,10],[249,5],[283,0],[327,5],[333,0],[348,5],[354,0],[379,5],[385,0],[399,5],[406,0],[473,5],[494,0],[511,5]],
  [[0,0],[21,5],[32,0],[57,5],[84,10],[88,5],[126,0],[146,5],[199,0],[213,5],[220,10],[224,5],[230,0],[293,5],[303,0],[324,5],[328,0]],
  [[0,0],[15,6],[21,0],[46,6],[63,0],[104,6],[126,0],[172,6],[182,0],[203,6],[213,0],[265,6],[297,0],[328,10]],
] as const;

export function paperDepth(side: 0 | 1 | 2 | 3, coordinate: number) {
  let depth = 0;
  for (const [x, d] of cuts[side]) {
    if (coordinate < x) break;
    depth = d;
  }
  return depth;
}

const fragment = `
varying vec2 vUv;
uniform vec2 uStage;
uniform float unit, pan;
uniform sampler2D mapImage, profile;
void main() {
  vec2 p = (vUv-.5)*vec2(uStage.x,-uStage.y)/unit-vec2(0.,pan);
  vec2 q = p+vec2(261.,167.);
  vec2 d = min(q,vec2(521.,334.)-q);
  if (min(d.x,d.y)<0.) discard;
  vec2 edge=vec2(texelFetch(profile,ivec2(int(q.y),p.x<0.?2:3),0).r,
                 texelFetch(profile,ivec2(int(q.x),p.y<0.?0:1),0).r)*255.;
  vec2 inset=d-edge;
  if (min(inset.x,inset.y)<0.) discard;
  vec3 paper=vec3(.6584,.5029,.2961);
  if (inset.y<5. || inset.x<(p.x<0.?5.:6.)) paper=vec3(.3095,.2384,.1413);
  else if (inset.x>=14.5 && inset.y>=9.5) {
    vec2 size=max(vec2(textureSize(mapImage,0)),vec2(1.));
    vec2 uv=.5+vec2(p.x,-p.y)/(size*max(522./size.x,335./size.y));
    vec4 tile=texture2D(mapImage,clamp(uv,0.,1.));
    paper=mix(paper,tile.rgb,tile.a);
  }
  gl_FragColor=vec4(paper,1.);
}`;

// 在程序生成的地貌上减弱重复的树冠亮斑，保留海水、屋顶和两圈路灯的色阶。
export function terrainShade(x: number, y: number, r: number, g: number, b: number) {
  const forest = g > r + 6 && g > b + 4 && g < 121;
  const coast = Math.hypot(x - 317, y - 188) > 118;
  if (forest && coast) return [r + 8, g - 1, b + 2];
  if (b > r + 40 && b > g + 28) return [r + 1, g + 1, b];
  if (!coast && r > g && g > b && r < 155) return [r, g + 2, b + 2];
  return [r, g, b];
}

function shadeIsland(image: unknown) {
  if (!image || typeof image !== 'object' || !('data' in image) || !('width' in image) || !('height' in image)) return;
  const { data, width, height } = image;
  if (!(data instanceof Uint8Array) ||
      typeof width !== 'number' || !Number.isSafeInteger(width) || width <= 0 ||
      typeof height !== 'number' || !Number.isSafeInteger(height) || height <= 0 ||
      data.length !== width * height * 4) return;
  for (let i = 0; i < width * height; i++) {
    const k = i * 4;
    const color = terrainShade(i % width + 59, height - 1 - Math.floor(i / width) + 13, data[k]!, data[k + 1]!, data[k + 2]!);
    data[k] = color[0]!;
    data[k + 1] = color[1]!;
    data[k + 2] = color[2]!;
  }
}

export async function pinboardPaper(ctx: SetupContext) {
  const id = str(ctx.params.map, '').trim();
  const image = id ? await ctx.resources.texture(id, { optional: true }) : null;
  const terrain = image ? null : island(ctx);
  if (terrain) {
    shadeIsland(terrain.image);
    terrain.needsUpdate = true;
  }
  const bytes = new Uint8Array(522 * 4);
  for (const side of [0, 1, 2, 3] as const) {
    for (let i = 0; i < 522; i++) bytes[side * 522 + i] = paperDepth(side, i);
  }
  const profile = new ctx.THREE.DataTexture(bytes, 522, 4, ctx.THREE.RedFormat);
  profile.needsUpdate = true;
  const unit = Math.min(ctx.stage.width / 640, ctx.stage.height / 360);
  const pan = { value: 0 };
  const sheet = shaderQuad(ctx, { fragment, renderOrder: -600, uniforms: {
    unit: { value: unit }, pan, profile: { value: profile }, mapImage: { value: image ?? terrain },
  } });
  return {
    mesh: sheet.mesh, pan, unit,
    dispose() { sheet.dispose(); profile.dispose(); terrain?.dispose(); },
  };
}
