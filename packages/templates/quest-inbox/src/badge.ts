import type { SetupContext } from '@allay/template-sdk';
import { VERTEX } from '../../_lib/src/shader-kit';

// 图标格的左、上两面接光，另两面背光。投影中心跟着图标移动。
const fragment = `
varying vec2 vUv;
uniform vec3 face;
uniform vec3 shadow;
void main() {
  vec2 p=(vUv-.5)*vec2(64.,-64.);
  vec2 inset=32.-abs(p);
  if(max(inset.x,inset.y)<3.8)discard;
  float edge=min(inset.x,inset.y);
  float lit=1.-step(0.,p.x+p.y);
  float falloff=1.-smoothstep(-23.,24.,p.y);
  vec3 bright=face*vec3(2.42,1.29,2.)+vec3(.0,.0,.011);
  vec3 deep=face*vec3(.17,.24,.75);
  vec3 rim=mix(deep,bright,lit);
  if(edge<4.2)rim*=.65;
  if(edge<3.55)rim=vec3(0.);
  vec2 d=(p-shadow.xy)/vec2(18.,18.5);
  float shadowAmount=(1.-smoothstep(.66,1.55,length(d)))*shadow.z;
  vec3 color=face*vec3(.65+.14*falloff,1.15,1.3+falloff*1.7);
  color*=1.-.985*shadowAmount;
  if(edge<7.6)color=rim*(1.-.52*shadowAmount);
  gl_FragColor=vec4(color,1.);
  #include <colorspace_fragment>
}`;

export function iconTile({ THREE }: SetupContext, color: string) {
  const shadow = new THREE.Vector3();
  const geometry = new THREE.PlaneGeometry(64, 64);
  const material = new THREE.ShaderMaterial({
    uniforms: { face: { value: new THREE.Color(color) }, shadow: { value: shadow } },
    vertexShader: VERTEX, fragmentShader: fragment, transparent: true, depthWrite: false
  });
  const object = new THREE.Mesh(geometry, material);
  return {
    object, shadow,
    dispose() {
      geometry.dispose();
      material.dispose();
    }
  };
}
