// C296 灰白烟环。资源栈提供序列，缺帧时在同一粒子位置按格绘制月牙。
import type { TemplateModule } from '@allay/template-sdk';
import { bool, num, str } from '../../_lib/src/gui-kit';
import { numberedIds, spriteFrames, spriteParticles } from '../../_lib/src/particle-sprites';
import { GLSL_COMMON, linearColor, shaderQuad } from '../../_lib/src/shader-kit';
import { transitionClock } from '../../_lib/src/transition-clock';
import { blockPose, chipScale, CUT, RELEASE, SEG, SMOKE, singleAt, smoke, speckStart } from './layout';
import { flakes } from './flakes';

import { cloud } from './cloud';
import { layers } from './puffs';
import { chips, chipCount } from './chips';

const motion = /* glsl */ `
attribute vec4 aRay;
attribute vec3 aInk;
uniform float uSize,uSpread,uK,uRadius;
uniform vec2 uDrift;
bool particle(inout Particle p){
  float age=(uTime-aRay.z)/aRay.w;
  if(age<0. || age>=1.)return false;
  p.alpha=smoothstep(1.5,3.5,uTime)*(1.-smoothstep(.72,1.,age));
  p.tint=vec3(aInk.x);
  p.rot=aInk.y*smoothstep(3.,12.,uTime);
  p.frame=floor(16.*age);
  p.size=uK*uSize*aInk.z;
  float travel=mix(.34,1.,smoothstep(1.,7.,uTime));
  p.pos=uK*uRadius*(aRay.xy*travel*uSpread+uDrift);
  return true;
}`;
// 第 55 帧前由两个中心决定轨迹，之后按各自尾速飘散。单颗余粒按原速缩小。
const crumbs = /* glsl */ `
attribute vec4 aTrack,aChip;
attribute vec2 aVelocity;
uniform float uK,uRadius,uChipScale;
uniform vec4 uSingles[${SMOKE.singles.length}];
bool particle(inout Particle p){
  if(uTime<aChip.x || uTime>=aChip.y)return false;
  if(aChip.z<0.){
    vec4 speck=uSingles[int(-aChip.z)-1];
    p.pos=uK*uRadius*speck.xy;
    p.size=uK*speck.z*smoothstep(aChip.x,aChip.x+aChip.w,uTime);
    p.tint=vec3(speck.w);
    return true;
  }
  vec2 pos=mix(aTrack.xy,aTrack.zw,(min(uTime,55.)-${SMOKE.chipFrame}.)/12.);
  pos+=aVelocity*max(0.,uTime-55.);
  p.pos=uK*uRadius*pos;
  p.size=uK*uChipScale*aChip.z*smoothstep(aChip.x,aChip.x+4.,uTime);
  p.rot=-.0005*pos.x;
  p.tint=vec3(aChip.w);
  return true;
}`;
const fallback = /* glsl */ `
float fallbackShape(vec2 uv,float frame){
  vec2 q=(floor(uv*32.)+.5)/32.-.5;
  return step(length(q),.47)*(1.-step(length(q-vec2(-.05,.12)),max(0.,frame-5.)*.054));
}`;
// 烟心只在起爆十帧内出现。粗格定轮廓，小格形成烟心暗孔里的零散亮点。
const smokeCore = /* glsl */ `
${GLSL_COMMON}
varying vec2 vPos;
uniform vec3 uBack;
uniform float uAlpha,uCore,uCoreY,uHole,uWeight,uK,uRadius;
uniform vec2 uDrift;
void main(){
  gl_FragColor=vec4(uBack,uAlpha);
  if(uWeight<=0.)return;
  vec2 p=vPos/(uK*uRadius)-vec2(uDrift.x*.24,uCoreY);
  float cell=${SMOKE.step}.;
  ivec2 tile=ivec2(floor(p/cell));
  float d=length(snapTo(p,cell)*vec2(.90,1.));
  if(d>uCore+(rand2(tile,21u)-.5)*${SMOKE.roughness}.)return;
  vec2 coarse=snapTo(p+vec2(10.,4.),cell*.5);
  vec2 c=snapTo(p,4.);
  float ragged=rand2(ivec2(c),93u);
  float diagonal=mod(c.x+c.y,12.);
  bool hollow=length(coarse)<uHole*(.96+.38*rand2(tile,75u)) && (ragged>.21 || diagonal<4.);
  // 两侧的斜缝随爆心加宽，中间留出亮脊。
  float streak=min(abs(c.x+62.-c.y*.19),abs(c.x-31.+c.y*.47)+abs(c.y-11.)*.15);
  if(streak<ragged*22.+6. && d>22. && uHole<25. && diagonal<8.) hollow=true;
  float tone=hollow?.022:mix(${SMOKE.light[0]},${SMOKE.light[1]},rand2(tile,27u));
  gl_FragColor=straight(over(pm(vec3(tone),uWeight),pm(uBack,uAlpha)));
}`;
const template: TemplateModule = {
  async setup(ctx) {
    const {stage,params}=ctx;
    const clock=transitionClock(ctx,SEG,CUT);
    const rng=ctx.random('smoke');
    const n=num(params.particles,16);
    const count=n-layers(n).length;
    const ray=new Float32Array(4*count), ink=new Float32Array(3*count);
    for(let i=0;i<count;i++) {
      // 余下的烟团用资源栈序列形成外沿的方格烟屑，位置随种子固定。
      const a=2*Math.PI*i/count+rng.range(-.25,.25);
      const d=rng.range(1.55,2.15);
      const start=rng.range(0,SMOKE.delay);
      // 先取第 7 帧外侧六簇相对烟心的位移。更多粒子按种子散开。
      const offset = [[-213,-20],[-158,142],[-172,70],[-145,-128],[-26,129],[115,-57]][i];
      const dx = offset ? offset[0]! / 90 : Math.cos(a)*d;
      const dy = offset ? offset[1]! / 90 : Math.sin(a)*d;
      ray.set([dx,dy,start,rng.range(12,17)-start],i*4);
      ink.set([rng.range(SMOKE.shade[0],SMOKE.shade[1]),rng.range(SMOKE.rotation[0],SMOKE.rotation[1]),rng.range(.23,.41)],i*3);
    }
    const k=Math.min(stage.height,stage.width)/360;
    const u={uSize:{value:0},uSpread:{value:0},uK:{value:k},uRadius:{value:num(params.radius,94)/94},uDrift:{value:new ctx.THREE.Vector2()}};
    const frames=await spriteFrames(ctx,numberedIds('explosion_',SMOKE.stages));
    const particles=spriteParticles(ctx,{count,attributes:{aRay:{data:ray,size:4},aInk:{data:ink,size:3}},motion,frames,fallback,uniforms:u,renderOrder:-601});
    const rings=cloud(ctx,n,k*u.uRadius.value);
    const flakesLayer=flakes(ctx,k*u.uRadius.value);
    const pieces=chipCount(n), total=pieces+SMOKE.singles.length;
    const track=new Float32Array(total*4),chip=new Float32Array(total*4);
    const velocity=new Float32Array(total*2);
    for(let i=0;i<pieces;i++){
      const [x,y,x55,y55,vx,vy,last,size,tint]=chips[i]!;
      track.set([x-320,180-y,x55-320,180-y55],i*4);
      velocity.set([vx,-vy],2*i);
      chip.set([rng.range(SMOKE.tailStart,24),last+.5,size,tint],i*4);
    }
    const singles = SMOKE.singles.map((path, i) => {
      const start = speckStart(i);
      chip.set([start, path[path.length - 1]![0], -i - 1, Math.min(4, path[0]![0] - start)], 4 * (pieces + i));
      return new ctx.THREE.Vector4();
    });
    const uChipScale = { value: 1 };
    const bits=spriteParticles(ctx,{count:total,frames:[],motion:crumbs,uniforms:{...u,uChipScale,uSingles:{value:singles}},
      attributes:{aTrack:{data:track,size:4},aChip:{data:chip,size:4},aVelocity:{data:velocity,size:2}},renderOrder:1});
    const alpha={value:0};
    const core={uCore:{value:0},uCoreY:{value:0},uHole:{value:0},uWeight:{value:0}};
    const curtain=shaderQuad(ctx,{fragment:smokeCore,renderOrder:-600,uniforms:{...core,
      uK:u.uK,uRadius:u.uRadius,uDrift:u.uDrift,uBack:{value:linearColor(ctx,params.back,'#0B0B0B')},uAlpha:alpha}});
    // 单实例可独立调透明度，并与烟团在同一透明队列里按绘制顺序叠放。
    const mark = bool(params.showBlock, false)
      ? (await ctx.resources.block(str(params.block, 'minecraft:stone'), { optional: true }))?.instanced(1)
      : null;
    if (mark) {
      mark.object.renderOrder = 2;
      mark.object.rotation.set(.35, -.55, 0);
      ctx.scene.add(mark.object);
    }
    clock.cue(mark ? RELEASE : 27);
    clock.cue(47, 'tailSound', 'tailVolume');
    return {
      duration:clock.duration,cutTime:clock.cutTime,
      update(t){
        const { f: frame, full: held } = clock.sample(t);
        // 第一帧已经起爆。半帧保护端点，整帧取样消除浮点尾差造成的寿命错帧。
        const visible = Math.min(t, clock.duration - t) * stage.fps > .5;
        const f = Math.abs(frame - Math.round(frame)) < 1e-7 ? Math.round(frame) : frame;
        // 低帧率下剪辑帧需取整，两侧各一帧还要留出半帧曝光时间。
        const full = held || Math.abs(t * stage.fps - Math.round(clock.cutTime * stage.fps)) <= 1.5;
        const p=smoke(f);
        particles.setVisible(visible); particles.setTime(f);
        bits.setVisible(visible); bits.setTime(f);
        uChipScale.value = chipScale(f);
        singles.forEach((v, i) => {
          const speck = singleAt(i, f);
          v.set(speck.x - 320, 180 - speck.y, speck.size, speck.tint);
        });
        u.uDrift.value.set(p.x,p.y);
        rings.update(f,visible);
        flakesLayer.update(f,visible);
        core.uCore.value=p.core;core.uCoreY.value=p.coreY;core.uHole.value=p.hole;core.uWeight.value=p.weight;
        u.uSize.value=p.size; u.uSpread.value=p.spread;
        curtain.mesh.visible=visible; alpha.value=full ? 1 : p.alpha;
        if (mark) {
          const pose = blockPose(f);
          mark.object.visible = visible && pose.opacity > 0;
          mark.object.scale.setScalar(k * 76 * pose.scale);
          mark.setOpacity(0, pose.opacity);
          mark.commit();
        }
      },
      dispose(){flakesLayer.dispose();rings.dispose();particles.dispose();bits.dispose();curtain.dispose();},
    };
  },
};
export default template;
