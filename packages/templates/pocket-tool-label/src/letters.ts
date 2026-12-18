import type { SetupContext } from '@allay/template-sdk';
import { VERTEX } from '../../_lib/src/shader-kit';

// 五段方体字，单元宽约 2.8、高约 5.6。独立画出外沿、字面和向右下的深色投影。
const rows: Record<string, [number, number[]]> = {
  I: [3, [7, 7, 7, 7, 7]], T: [7, [127, 28, 28, 28, 28]],
  E: [7, [127, 112, 126, 112, 127]], M: [10, [903, 975, 1023, 951, 903]],
  N: [8, [231, 247, 255, 239, 231]], A: [7, [127, 119, 127, 119, 119]],
  ' ': [1, [0, 0, 0, 0, 0]]
};

const fragment = `
varying vec2 vUv;
uniform sampler2D mask;
uniform vec3 ink;
uniform float width,progress;
float amount(vec2 p){
  vec2 uv=p/vec2(width,28.);
  if(min(uv.x,uv.y)<0. || max(uv.x,uv.y)>=1.)return 0.;
  return texture2D(mask,uv).r;
}
void main(){
  vec2 p=vec2(vUv.x,1.-vUv.y)*vec2(width+18.,46.)-9.;
  vec3 c=vec3(.024,.001,.037);
  float alpha=1.;
  if(amount(p)>.5){
    float innerX=min(amount(p+vec2(.94,0.)),amount(p-vec2(.94,0.)));
    float innerY=min(amount(p+vec2(0.,1.15)),amount(p-vec2(0.,1.15)));
    float bevel=max(1.-innerX,1.-innerY);
    float shoulder=1.-min(amount(p+vec2(0.,1.82)),amount(p-vec2(0.,1.82)));
    // 左起亮粉逐渐转紫，最末一字的横笔比竖笔略暗。
    float weight=1.-smoothstep(.015,.77,progress);
    float dim=smoothstep(.78,1.,progress);
    c=mix(ink,vec3(1.),.119*weight);
    c*=mix(vec3(1.),vec3(.85,.61,.84),dim);
    c*=1.-.099*dim*(1.-smoothstep(0.,7.,p.y));
    float rim=(.28*bevel+.091*shoulder)*(1.-.62*progress);
    c=mix(c,vec3(1.),rim);
  }else if(amount(p-vec2(6.))<.5){
    float glow=0.;
    for(int j=-2;j<=2;j++)for(int i=-2;i<=2;i++){
      vec2 v=vec2(float(i),float(j));
      glow+=amount(p+v*3.)*exp(-dot(v,v)*.33);
    }
    if(glow==0.)discard;
    c=ink;
    alpha=.009*glow;
  }
  gl_FragColor=vec4(c,alpha);
  #include <colorspace_fragment>
}`;

export function blockLetter(ctx: SetupContext, char: string, color: string, progress: number) {
  const glyph = rows[char];
  if (!glyph) return null;
  const { THREE } = ctx;
  const [columns, bits] = glyph;
  const pixels = new Uint8Array(columns * 5);
  for (const [j, row] of bits.entries()) {
    for (let i = 0; i < columns; i++) pixels[j * columns + i] = (row >> (columns - i - 1)) & 1 ? 255 : 0;
  }
  const mask = new THREE.DataTexture(pixels, columns, 5, THREE.RedFormat);
  mask.needsUpdate = true;
  const width = columns * 2.8;
  const material = new THREE.ShaderMaterial({
    vertexShader: VERTEX, fragmentShader: fragment,
    uniforms: { width: { value: width }, progress: { value: progress }, mask: { value: mask }, ink: { value: new THREE.Color(color) } },
    transparent: true, depthWrite: false
  });
  const geometry = new THREE.PlaneGeometry(width + 18, 46);
  const mesh = new THREE.Mesh(geometry, material);
  const object = new THREE.Group();
  object.add(mesh);
  return { object, width, dispose() { mask.dispose(); material.dispose(); geometry.dispose(); } };
}
