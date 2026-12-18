import type { SetupContext } from '@allay/template-sdk';
import type { fontOf } from '../../_lib/src/gui-kit';
import type { showcase } from '../../_lib/src/showcase';

// 两行标题的横笔与竖笔宽度不同。每行的 1 表示着墨的格子。
const strokes: Record<string, readonly string[]> = {
  S: ['11111', '11000', '11111', '00011', '11111'],
  E: ['11111', '11000', '11111', '11000', '11111'],
  L: ['11000', '11000', '11000', '11000', '11111'],
  C: ['11111', '11000', '11000', '11000', '11111'],
  T: ['1111111', '0011100', '0011100', '0011100', '0011100'],
  Y: ['1100011', '1110111', '0111110', '0011100', '0011100'],
  O: ['11111', '11011', '11011', '11011', '11111'],
  U: ['11011', '11011', '11011', '11011', '11111'],
  R: ['11111', '11011', '11111', '11011', '11011'],
  I: ['11', '11', '11', '11', '11'],
  M: ['1100011', '1110111', '1111111', '1101011', '1100011'],
  H: ['11011', '11011', '11111', '11011', '11011'],
  G: ['01111', '11000', '11001', '11011', '01111'],
  A: ['11111', '11011', '11011', '11111', '11011'],
};

const FACE = /* glsl */ `
varying vec2 screen;
uniform sampler2D mask;
uniform vec2 size;
uniform bool detail,shadow;
float ink(vec2 p){
  vec2 uv=p/size;
  if(any(lessThan(uv,vec2(0.)))||any(greaterThanEqual(uv,vec2(1.))))return 0.;
  return texture2D(mask,uv).r;
}
void main(){
  vec2 p=screen*(size+vec2(8.,10.))-vec2(4.,5.);
  float face=ink(p);
  float edge=max(1.-ink(p-vec2(0.,1.)),.72*(1.-ink(p-vec2(.95,0.))));
  float extrusion=max(ink(p-vec2(1.,1.5)),ink(p-vec2(1.7,3.)));
  if(face==0.&&(!shadow||extrusion==0.))discard;
  float k=clamp(p.y/size.y,0.,1.);
  vec3 c=detail?mix(vec3(.83,.073,.73),vec3(.57,.018,.54),k)
               :mix(vec3(.95,.64,.009),vec3(.72,.37,.003),k);
  c=mix(c,vec3(1.,.9,.74),edge*(detail?.24:.44));
  if(face==0.)c=detail?vec3(.066,.002,.053):vec3(.051,.024,.002);
  gl_FragColor=vec4(c,face==0.?.83:1.);
  #include <colorspace_fragment>
}`;

export function blockTitle(label: string, detail: boolean, font: ReturnType<typeof fontOf>) {
  return font.family === 'embedded:default' && font.bold && !font.outline && !font.italic
    && !font.underline && !font.strikethrough && label === (detail ? 'THE MIGHTY HAMMER' : 'SELECT YOUR ITEM');
}

export function blockLetter(ctx: SetupContext, s: ReturnType<typeof showcase>, parent: ReturnType<typeof s.group>,
  ch: string, detail: boolean, shadow: boolean) {
  const { THREE } = ctx;
  const rows = strokes[ch]!;
  const texture = s.keep(new THREE.DataTexture(Uint8Array.from([...rows.join('')], v => v === '1' ? 255 : 0),
    rows[0]!.length, rows.length, THREE.RedFormat));
  texture.magFilter = texture.minFilter = THREE.NearestFilter;
  texture.needsUpdate = true;
  const width = detail ? ch === 'I' ? 8 : ch === 'M' ? 22 : ch === 'G' ? 20 : 18.5
    : ch === 'I' ? 8 : ch === 'M' ? 23 : ch === 'Y' || ch === 'O' ? 22 : 19.5;
  const height = detail ? 23 : 25;
  const object = s.plane(parent, width + 8, height + 10, 0, FACE, {
    mask: { value: texture }, size: { value: new THREE.Vector2(width, height) },
    detail: { value: detail }, shadow: { value: shadow },
  });
  return { object, width };
}
