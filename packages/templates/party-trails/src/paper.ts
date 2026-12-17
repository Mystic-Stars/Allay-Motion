import type { SetupContext } from '@allay/template-sdk';
import { str } from '../../_lib/src/gui-kit';
import { shaderQuad } from '../../_lib/src/shader-kit';
import { valley } from './valley';

// 第 60–220 帧沿四边量外缘。纸边有半格的缺口，内侧地形窗的缺口更靠近中心。
type Cuts = readonly (readonly [number, number, number])[];
const outside: readonly Cuts[] = [
  [[70,116,4],[116,127,10],[127,148,4],[164,169,4],[169,175,10],[206,211,4],
    [231,256,4],[256,267,10],[267,288,4],[304,309,4],[309,315,10],[346,351,4],
    [372,377,10],[377,387,4],[418,424,4],[424,429,10],[429,439,4],[502,564,4]],
  [[59,64,10],[64,91,6],[91,106,10],[106,117,6],[148,158,6],[158,169,10],[169,196,6],
    [196,206,10],[232,246,10],[246,256,6],[288,298,6],[298,309,10],[309,336,6],[336,346,10],
    [387,394,6],[408,414,6],[439,445,6],[460,467,6],[533,554,6],[571,581,6]],
  [[34,44,5],[69,96,5],[96,101,11],[101,138,5],[159,212,5],[226,232,5],[232,237,11],
    [237,243,5],[305,316,5],[337,347,5]],
  [[28,34,6],[59,76,6],[117,138,6],[184,195,6],[215,226,6],[278,309,6],[341,347,10]],
];
const inside: readonly Cuts[] = [
  [[85,117,14],[117,128,19],[128,156,14],[171,182,19],[207,216,14],[237,261,14],
    [261,272,19],[272,289,14],[308,315,19],[345,353,14],[370,384,14],[412,419,14],
    [419,423,19],[423,437,14],[492,552,14]],
  [[75,105,15],[105,117,20],[117,128,15],[153,169,15],[169,182,20],[182,211,15],
    [237,251,20],[251,258,15],[289,298,15],[298,310,20],[310,329,15],[329,341,20],
    [383,391,15],[405,411,15],[435,441,15],[452,461,15],[524,550,15],[557,570,15]],
  [[39,48,19],[79,102,19],[102,106,25],[106,135,19],[167,211,19],[222,229,19],
    [229,234,25],[234,240,19],[299,308,19],[326,333,19]],
  [[65,80,20],[125,141,20],[187,199,20],[213,224,20],[273,303,20]],
];

export function rimPixels() {
  const pixels = new Uint8Array(522 * 4 * 4);
  for (let side = 0; side < 4; side++) {
    const horizontal = side < 2;
    for (let i = 0; i < (horizontal ? 522 : 334); i++) {
      const pos = i + (horizontal ? 59 : 13);
      const depth = (steps: Cuts) => steps.find(([a, b]) => pos >= a && pos < b)?.[2];
      const edge = depth(outside[side]!) ?? (side === 2 ? 1 : 0);
      const light = edge + (side === 1 || side === 3 ? (edge === 6 ? 4 : 6) : edge === 4 ? 6 : 5);
      const inner = depth(inside[side]!) ?? (horizontal ? 10 : 15);
      pixels.set([edge, light, Math.max(light, inner), 255], 4 * (side * 522 + i));
    }
  }
  return pixels;
}

const fragment = /* glsl */ `
varying vec2 vUv;
uniform vec2 uStage, uPan;
uniform float uUnit, uZoom, uNorth;
uniform sampler2D uEdge, uImage;
void main(){
  vec2 p = (vUv-.5)*vec2(uStage.x,-uStage.y)/uUnit-vec2(0.,uPan.y);
  vec2 d = vec2(261.,167.)-abs(p);
  if(min(d.x,d.y)<0.)discard;
  ivec2 at = ivec2(clamp(floor(p+vec2(261.,167.)),vec2(0.),vec2(521.,333.)));
  vec3 h = texelFetch(uEdge,ivec2(at.x,p.y<0.?0:1),0).rgb*255.;
  vec3 v = texelFetch(uEdge,ivec2(at.y,p.x<0.?2:3),0).rgb*255.;
  if(d.x<v.x || d.y<h.x)discard;
  vec3 paper = d.x<v.y || d.y<h.y ? vec3(.319,.242,.168) : vec3(.638,.497,.333);
  if(d.x>=v.z && d.y>=h.z){
    vec2 size = max(vec2(textureSize(uImage,0)),vec2(1.));
    vec2 point = p/uZoom+vec2(uPan.x,uNorth);
    vec2 uv = .5+vec2(point.x,-point.y)/(size*max(522./size.x,335./size.y));
    vec4 image = texture2D(uImage,clamp(uv,0.,1.));
    paper = mix(paper,image.rgb,image.a);
  }
  gl_FragColor = vec4(paper,1.);
}`;

export async function paper(ctx: SetupContext) {
  const id = str(ctx.params.map, '').trim();
  const user = id ? await ctx.resources.texture(id, { optional: true }) : null;
  const terrain = user ? null : valley(ctx);
  const edge = new ctx.THREE.DataTexture(rimPixels(), 522, 4, ctx.THREE.RGBAFormat);
  edge.needsUpdate = true;
  const unit = Math.min(ctx.stage.width / 640, ctx.stage.height / 360);
  const u = {
    uUnit: { value: unit }, uNorth: { value: 0 }, uEdge: { value: edge }, uImage: { value: user ?? terrain },
    uPan: { value: new ctx.THREE.Vector2() }, uZoom: { value: 1 },
  };
  const sheet = shaderQuad(ctx, { fragment, uniforms: u, renderOrder: -600 });
  return {
    mesh: sheet.mesh, u, unit, terrain,
    dispose() { sheet.dispose(); edge.dispose(); terrain?.dispose(); },
  };
}
