import type { SetupContext } from '@allay/template-sdk';
import { particleBatch } from '../../_lib/src/shader-particles';
import { GLSL_NOISE } from '../../_lib/src/shader-kit';
import { layers, puffAt, puffStyle } from './puffs';

// 每层仅覆盖外圆附近的一个方片。先在局部格心判定内外圆，再沿边缘打散小格。
const vertex = /* glsl */ `
attribute vec2 aCorner;
attribute float aIndex;
uniform vec4 uOuter[10],uInner[10];
uniform float uScale;
varying vec2 vPoint;
varying vec4 vCircle,vHole;
void main(){
  int id=int(aIndex);
  vec4 outerRing=uOuter[id];
  vec4 innerRing=uInner[id];
  // 局部坐标和参考片一样向下为正，投影时再翻回，保持四边形的正面朝向相机。
  vPoint=aCorner*vec2(1.,-1.)*(2.*outerRing.z+4.*outerRing.w);
  vCircle=vec4(outerRing.zw,innerRing.w,aIndex);
  vHole=vec4(innerRing.xyz,outerRing.x*.00055);
  vec2 center=outerRing.xy-vec2(320.,180.);
  vec2 pos=(center+vPoint)*vec2(1.,-1.)*uScale;
  gl_Position=projectionMatrix*modelViewMatrix*vec4(pos,0.,1.);
}`;
const fragment = /* glsl */ `
${GLSL_NOISE}
uniform float uTime,uSeed;
varying vec2 vPoint;
varying vec4 vCircle,vHole;
void main(){
  if(vCircle.x<=0.)discard;
  float angle=(vHole.w-.176)*smoothstep(3.,18.,uTime);
  float c=cos(angle),s=sin(angle);
  mat2 rot=mat2(c,s,-s,c);
  vec2 p=rot*vPoint;
  vec2 tile=floor(p/vCircle.y+.5);
  vec2 q=tile*vCircle.y;
  float outerGap=vCircle.x-length(q);
  float innerGap=vHole.z>0. ? length(q-rot*vHole.xy)-vHole.z : 1000.;
  float gap=min(outerGap,innerGap)/vCircle.y;
  float breakup=1.-smoothstep(5.,16.,uTime);
  uint seed=uint(uSeed)+uint(vCircle.w+.5)*127u;
  float noise=rand2(ivec2(tile),seed);
  if(gap<(noise-.5)*(.18+1.12*breakup))discard;
  // 第 14 帧以后大团内部为平色，碎格只留在边缘。
  vec2 fine=floor(p/(vCircle.y*.5));
  float grain=rand2(ivec2(fine),seed+31u);
  if(gap<.68 && grain<.12*breakup)discard;
  float shade=vCircle.z;
  if(noise<.18*breakup && mod(fine.x+fine.y,2.)<1.)shade*=.78;
  gl_FragColor=vec4(vec3(shade),smoothstep(3.,5.5,uTime));
}`;

export function cloud(ctx: SetupContext, n: number, scale: number) {
  const chosen = layers(n);
  const outer = new Float32Array(40), inner = new Float32Array(40);
  const time = { value: 0 };
  const batch = particleBatch(ctx, {
    count: chosen.length, vertex, fragment, renderOrder: -2,
    attributes: { aIndex: { data: Float32Array.from(chosen.keys()), size: 1 } },
    uniforms: {
      uTime: time, uOuter: { value: outer }, uInner: { value: inner },
      uScale: { value: scale }, uSeed: { value: ctx.random('rim').range(0, 65535) },
    },
  });
  return {
    update(f: number, visible: boolean) {
      time.value = f;
      batch.mesh.visible = visible && f > 3 && f < 44;
      if (!batch.mesh.visible) return;
      chosen.forEach((puff, i) => {
        const last = puff.path[puff.path.length - 1]![0];
        const active = f >= puff.path[0]![0] && f < last;
        const p = puffAt(puff, f);
        const { cell, shade } = puffStyle(puff, f);
        outer.set([p.x, p.y, active ? p.r : 0, cell], 4 * i);
        inner.set([p.cx - p.x, p.cy - p.y, p.hole, shade], 4 * i);
      });
    },
    dispose: batch.dispose,
  };
}
