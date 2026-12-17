import type { SetupContext } from '@allay/template-sdk';
import { fontOf } from '../../_lib/src/gui-kit';
import type { showcase } from '../../_lib/src/showcase';

// 位图的每格占两个设计单位。只向右扩一格，避免封住小写字母的内孔。
export function captionInk(bmp: { width: number; height: number; data: Uint8Array }) {
  const width = Math.max(1, bmp.width + 1);
  const height = Math.max(1, bmp.height);
  const data = new Uint8Array(width * height);
  for (let y = 0; y < bmp.height; y++) {
    for (let x = 0; x < bmp.width; x++) {
      if (bmp.data[y * bmp.width + x]) {
        const k = y * width + x;
        data[k] = data[k + 1] = 255;
      }
    }
  }
  return { width, height, data };
}

// f78、195 的标题为七行方笔，横笔一格，竖笔两格。窄字和词间距单独量取。
const strokes: Record<string, readonly string[]> = {
  C: ['011110','110011','110000','110000','110000','110011','011110'],
  a: ['000000','000000','011110','000011','011111','110011','011111'],
  r: ['000000','000000','111110','111011','110011','110000','110000'],
  d: ['000011','000011','011111','110111','110011','110011','011111'],
  '4': ['000111','001111','011011','110011','111111','000011','000011'],
  I: ['1111','0110','0110','0110','0110','0110','1111'],
  t: ['0110','0110','1111','0110','0110','0110','0011'],
  e: ['000000','000000','011110','110011','111111','110000','011111'],
  m: ['000000','000000','111110','111111','111111','110011','110011'],
  M: ['110011','111111','111111','110111','110011','110011','110011'],
  i: ['11','00','11','11','11','11','11'],
  n: ['000000','000000','111110','110011','110011','110011','110011'],
  N: ['110011','111011','111011','111111','110111','110011','110011'],
};

export function captionLayout(text: string, font: ReturnType<typeof fontOf>) {
  if (font.family !== 'embedded:default' || !font.bold || font.outline || font.italic || font.underline || font.strikethrough) return null;
  // 每个区间左闭右开，空格占一个下标，让逐字延时与换字路径一致。
  if (text === 'Main Item Name') return [[152,177],[181,205],[210,218],[222,246],null,[267,284],[287,303],[307,330],[334,358],null,[378,403],[408,431],[435,460],[465,488]] as const;
  if (text === 'Card 4 Item') return [[187,212],[216,240],[244,268],[272,296],null,[316,340],null,[361,377],[381,397],[401,425],[429,453]] as const;
  return null;
}

const FACE = /* glsl */ `
varying vec2 uvFace;
varying float worldY;
uniform vec2 span;
uniform sampler2D ink;
uniform float opacity,clipY;
uniform bool purple,shadow;
float stamp(vec2 p){
  vec2 uv=p/span+.5;
  if(any(lessThan(uv,vec2(0.)))||any(greaterThanEqual(uv,vec2(1.))))return 0.;
  return texture2D(ink,uv).r;
}
void main(){
  if(worldY<clipY||opacity<=0.)discard;
  vec2 p=(uvFace-.5)*(span+vec2(4.,16.));
  float face=stamp(p);
  float edge=max(max(stamp(p+vec2(.88,0.)),stamp(p-vec2(.88,0.))),
                 max(stamp(p+vec2(0.,.88)),stamp(p-vec2(0.,.88))));
  float depth=0.;
  if(shadow)for(int i=1;i<=7;i++){
    if(depth==0.&&stamp(p-vec2(0.,float(i)))>.5)depth=float(i);
  }
  if(face+edge+depth<.5)discard;
  float t=clamp(p.y/span.y+.5,0.,1.);
  vec3 top=purple?vec3(.52,.003,1.):vec3(.98,.006,.008);
  vec3 bottom=purple?vec3(.095,.001,.31):vec3(.57,.001,.002);
  vec3 c=mix(top,bottom,smoothstep(.25,.93,t));
  if(face<.5){
    if(edge>.5)c=mix(top,vec3(1.),.48);
    else c=(purple?vec3(.074,.003,.071):vec3(.11,.003,.001))*(1.-.8*depth/7.);
  }
  gl_FragColor=vec4(c,opacity);
  #include <colorspace_fragment>
}`;

export function captionGlyph(ctx: SetupContext, s: ReturnType<typeof showcase>, text: string, purple: boolean, span?: number) {
  const { THREE } = ctx;
  const font = fontOf(ctx.params.font);
  const rows = span ? strokes[text] : undefined;
  const bmp = rows ? { width: rows[0]!.length, height: rows.length, data: Uint8Array.from([...rows.join('')], v => v === '1' ? 255 : 0) }
    : captionInk(ctx.text.rasterize({ cells: 2, text, size: 4, font }));
  const tex = s.keep(new THREE.DataTexture(bmp.data, bmp.width, bmp.height, THREE.RedFormat));
  tex.magFilter = tex.minFilter = THREE.NearestFilter;
  tex.needsUpdate = true;
  const width = span ?? bmp.width * 2, height = rows ? 26.2 : bmp.height * 2;
  const opacity = { value: 0 }, clipY = { value: 0 };
  const material = s.keep(new THREE.ShaderMaterial({
    uniforms: { opacity, clipY, shadow: { value: !!font.shadow }, ink: { value: tex }, purple: { value: purple }, span: { value: new THREE.Vector2(width, height) } },
    transparent: true, depthWrite: false,
    vertexShader: `varying vec2 uvFace;
      varying float worldY;
      void main(){
        uvFace=vec2(uv.x,1.-uv.y);
        vec4 w=modelMatrix*vec4(position,1.);
        worldY=w.y;
        gl_Position=projectionMatrix*viewMatrix*w;
      }`,
    fragmentShader: FACE,
  }));
  const object = new THREE.Mesh(s.keep(new THREE.PlaneGeometry(width + 4, height + 16)), material);
  return { object, width, opacity, clipY };
}
