import type { SetupContext } from '@allay/template-sdk';
import { letterScale } from './layout';

// 五个方头字的正面和下方挤出层。左右两端向外张开，横笔随面板的上缘略向右上倾斜。
const fragment = `
varying vec2 uvLocal;
uniform float glyph;
uniform vec3 ink;
float rect(vec2 p,vec4 edges){
  vec2 d=min(p-edges.xy,edges.zw-p);
  return min(d.x,d.y);
}
float face(vec2 p){
  // 正面下沿几道三角缺口同时切进挤出层，宽度随深度收窄。
  float notch=abs(p.x+7.1-.35*(p.y-20.));
  if(glyph>1.5&&glyph<3.5)notch=min(notch,abs(p.x-7.6-.21*(p.y-20.)));
  if(glyph>3.5)notch=abs(p.x-2.9-.31*(p.y-20.));
  float box=rect(p,vec4(-13.8,0.,13.8,23.));
  if(glyph>.5)box=min(box,notch-.48*max(0.,p.y-19.4));
  if(glyph<.5){
    float q=min(box,-rect(p,vec4(-3.5,5.6,3.5,17.)));
    if(p.y<3.||p.y>20.)q=min(q,10.-abs(p.x));
    return max(q,rect(p,vec4(2.,16.,16.,26.)));
  }
  if(glyph<1.5)return min(box,-rect(p,vec4(-3.4,-1.,3.4,17.)));
  if(glyph<3.5){
    box=min(box,-rect(p,vec4(-3.,5.8,15.,8.7)));
    return min(box,-rect(p,glyph<2.5?vec4(-3.,14.6,15.,17.2):vec4(-15.,14.6,3.,17.2)));
  }
  return min(box,max(5.8-p.y,5.7-abs(p.x)));
}
void main(){
  vec2 p=uvLocal;
  float front=face(p), side=front;
  for(int i=1;i<=5;i++)side=max(side,face(p-vec2(.14,.91)*float(i)));
  if(side<-.6)discard;
  vec3 c=ink*mix(.085+.12*smoothstep(-.2,2.,side),1.,smoothstep(-.38,.38,front));
  c+=vec3(.026)*exp(-abs(front)*2.);
  gl_FragColor=vec4(c,smoothstep(-.5,.5,side));
  #include <colorspace_fragment>
}`;

export function questHeading(ctx: SetupContext, ink: string) {
  const { THREE } = ctx;
  const geometry = new THREE.PlaneGeometry(40, 34);
  const letters = [362, 395, 425, 456, 487].map((x, glyph) => {
    const material = new THREE.ShaderMaterial({
      vertexShader: `varying vec2 uvLocal;
        uniform float slope;
        void main(){
          uvLocal=vec2(position.x,15.-position.y);
          vec3 p=position;
          p.x-=slope*position.y;
          p.y+=p.x*.018;
          gl_Position=projectionMatrix*modelViewMatrix*vec4(p,1.);
        }`,
      fragmentShader: fragment,
      uniforms: { glyph: { value: glyph }, ink: { value: new THREE.Color(ink) }, slope: { value: (x - 430) * .0039 } },
      transparent: true, depthWrite: false
    });
    const object = new THREE.Mesh(geometry, material);
    object.position.set(x - 320, 180 - 98 + (x - 423) * .018, 131);
    return { object, material, x };
  });
  return {
    letters,
    update(f: number) {
      for (const [j, { object, x }] of letters.entries()) {
        const k = letterScale(f, 2, j, letters.length);
        object.visible = k > 0;
        object.position.x = x - 320 - 3 * (1 - k);
        object.position.y = 82 + (x - 423) * .018 + 6 * (1 - k);
        object.scale.set(k * (j === 4 ? .95 : 1.03), k, 1);
      }
    },
    dispose() {
      geometry.dispose();
      for (const { material } of letters) material.dispose();
    }
  };
}
