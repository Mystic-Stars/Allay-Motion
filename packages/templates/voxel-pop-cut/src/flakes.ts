import type { SetupContext } from '@allay/template-sdk';
import { spriteParticles } from '../../_lib/src/particle-sprites';
import { crest } from './layout';

// 右上向外伸出的两排白格，左下被烟团托起的深灰碎格。坐标以格宽为单位。
const white = [
  [0,0],[1,0],[2,-1],[3,-1],[4,-1],[4,-2],[5,-2],[6,-2],
  [0,3],[1,2],[1,3],[2,1],[2,2],[2,3],[3,1],[3,2],[4,1],[4,2],[5,0],
];
const gray = [
  [0,-2],[-1,-1],[1,-1],[-2,0],[-1,0],[0,0],[1,0],[2,0],
  [-1,1],[0,1],[1,1],[-2,2],[0,2],
];

const motion = /* glsl */ `
attribute vec3 aCell;
uniform vec3 uTip;
uniform float uScale;
bool particle(inout Particle p){
  vec2 pos;
  float cell;
  if(aCell.z>0.){
    if(uTime<.5 || uTime>=21. || (aCell.x==0. && (uTime>=15.5 || (aCell.y>0. && uTime>=5.5))))return false;
    cell=uTip.z;
    float angle=.009*uTime;
    vec2 offset=vec2(-aCell.x,aCell.y)*cell;
    pos=uTip.xy-vec2(.5*cell,0.)+mat2(cos(angle),-sin(angle),sin(angle),cos(angle))*offset;
    p.rot=angle;
    p.tint=vec3(.73);
  }else{
    if(uTime<5. || uTime>=38.)return false;
    cell=min(23.,10.+.43*uTime);
    vec2 center=vec2(324.-8.73*uTime,181.+7.44*uTime-.083*uTime*uTime);
    pos=center+cell*vec2(aCell.x+aCell.y*.09,aCell.y-aCell.x*.09);
    p.rot=.09;
    p.tint=vec3(.428);
    if(uTime>23. && aCell.y<0.)return false;
  }
  p.size=cell*uScale;
  p.pos=(pos-vec2(320.,180.))*vec2(1.,-1.)*uScale;
  return true;
}`;

export function flakes(ctx: SetupContext, scale: number) {
  const cells = [...white, ...gray];
  const data = new Float32Array(3 * cells.length);
  cells.forEach(([x,y], i) => data.set([x!,y!,i < white.length ? 1 : 0], i*3));
  const tip = new ctx.THREE.Vector3();
  const batch = spriteParticles(ctx, {
    count: cells.length, frames: [], motion, renderOrder: 0,
    attributes: { aCell: { data, size: 3 } },
    uniforms: { uTip: { value: tip }, uScale: { value: scale } },
  });
  return {
    update(f: number, visible: boolean) {
      const { right, y, step } = crest(f);
      tip.set(right, y, step);
      batch.setTime(f);
      batch.setVisible(visible && f < 38);
    },
    dispose: batch.dispose,
  };
}
