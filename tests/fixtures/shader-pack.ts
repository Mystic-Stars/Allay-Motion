// 原创光影夹具。不同通道各负责一个分量，最后故意写满 alpha，测试由几何决定覆盖率。
import type { LoadRequest } from '../../packages/template-sdk/src';
const world = `#version 120
void main(){ gl_Position = vec4(gl_Vertex.xy / 360.0,0.,1.); }`;
const post = `#version 120
varying vec2 coord;
void main(){ coord = gl_MultiTexCoord0.xy; gl_Position = ftransform(); }`;
export const shaderTemplate = `export default { setup(ctx) {
  const T=ctx.THREE;
  const plane = new T.Mesh(new T.PlaneGeometry(720,720), new T.MeshBasicMaterial({color:0xffffff, transparent:true, opacity:.5}));
  ctx.setShaderLayer(plane,'terrain','minecraft:example');
  const label = new T.Mesh(new T.PlaneGeometry(100,100), new T.MeshBasicMaterial({color:0x00ff00}));
  label.position.set(240,0,1);
  ctx.scene.add(plane,label);
  ctx.setShaderScene(t=>({light:{position:[0,0,-4320],level:Math.floor(t*15)}}));
  return {duration:1,update(t){plane.position.y=t*800-400;}};
}}`;
type FixtureShader = NonNullable<LoadRequest['shader']>;
export function shaderFixture(): FixtureShader & { data: NonNullable<FixtureShader['data']> } {
  return {
    settings: { enabled: true, packId: 'a'.repeat(64), name: 'Prism', options: {}, interval: { from: 0.25, to: 0.75 }, worldTime: { start: 6000, speed: 12000 } },
    data: {
      mcVersion: 12001, textures: {}, files: {
        'block.properties': 'block.7=example',
        'shaders.properties': 'uniform.float.clock = worldTime / 24000.0',
        'shadow.vsh': world,
        'shadow.fsh': `#version 120
const int shadowMapResolution = 32;
void main(){gl_FragData[0]=vec4(1.);}`,
        'shadowcomp.vsh': post,
        'shadowcomp.fsh': `#version 120
/* DRAWBUFFERS:0 */
uniform sampler2D shadowcolor0;
varying vec2 coord;
void main(){gl_FragData[0]=vec4(1.-texture2D(shadowcolor0,coord).rgb,1.);}`,
        'gbuffers_basic.vsh': `#version 120
attribute vec4 mc_Entity;
varying float id;
void main(){id=mc_Entity.x;gl_Position=ftransform();}`,
        'gbuffers_basic.fsh': `#version 120
/* RENDERTARGETS: 0,10 */
const int colortex10Format = RGBA16F;
varying float id;
void main(){gl_FragData[0]=vec4(0.0);gl_FragData[1]=vec4(id/7.,0.,0.,1.);}`,
        'deferred.vsh': post,
        'deferred.fsh': `#version 120
/* DRAWBUFFERS:0 */
uniform sampler2D colortex10,depthtex1,shadowcolor0;
varying vec2 coord;
void main(){gl_FragData[0]=vec4(texture2D(colortex10,coord).r*(1.-texture2D(shadowcolor0,vec2(.5)).r),1.-step(1.,texture2D(depthtex1,coord).r),0.,1.);}`,
        'composite.vsh': post,
        'composite.fsh': `#version 120
/* DRAWBUFFERS:0 */
uniform sampler2D colortex0;
uniform float clock;
varying vec2 coord;
void main(){gl_FragData[0]=vec4(texture2D(colortex0,coord).rg*.5,clock,1.);}`,
        'final.vsh': post,
        'final.fsh': `#version 120
uniform sampler2D colortex0;
varying vec2 coord;
void main(){gl_FragColor=vec4(texture2D(colortex0,coord).rgb*vec3(1.,.5,1.),1.);}`,
      }
    },
  };
}

/** 居中的不透明方块，占画面中间三分之一 */
export const glowTemplate = `export default { setup(ctx) {
  const T=ctx.THREE;
  const plane = new T.Mesh(new T.PlaneGeometry(360,360), new T.MeshBasicMaterial({color:0xffffff}));
  ctx.setShaderLayer(plane,'terrain','minecraft:example');
  ctx.scene.add(plane);
  return {duration:1,update(){}};
}}`;
/** 泛光越出方块、方块上有随帧变化的噪点、还读上一帧：导出要留下光、不带出包的天空，高质量时噪点要变小 */
export function glowFixture(): FixtureShader & { data: NonNullable<FixtureShader['data']> } {
  return {
    settings: { enabled: true, packId: '7'.repeat(64), name: 'Halo', options: {}, worldTime: { start: 6000, speed: 0 } },
    data: {
      mcVersion: 12001, textures: {}, files: {
        'block.properties': 'block.7=example',
        'gbuffers_terrain.vsh': `#version 120
void main(){gl_Position=ftransform();}`,
        'gbuffers_terrain.fsh': `#version 120
/* DRAWBUFFERS:02 */
void main(){gl_FragData[0]=vec4(.5,.5,.5,1.);gl_FragData[1]=vec4(1.);}`,
        'composite.vsh': post,
        'composite.fsh': `#version 120
/* DRAWBUFFERS:04 */
const bool colortex4Clear = false;
const int colortex4Format = RGBA16F;
uniform sampler2D colortex0,colortex2,colortex4;
uniform int frameCounter;
varying vec2 coord;
float hash(vec3 p){return fract(sin(dot(p,vec3(12.9898,78.233,37.719)))*43758.5453);}
void main(){
  float solid=texture2D(colortex2,coord).r;
  float random=hash(vec3(floor(gl_FragCoord.xy),mod(float(frameCounter),97.)))-.5, noise=random*.6*solid;
  // 远处是包自己的天空，也有颗粒
  float sky=step(.45,distance(coord,vec2(.5)))*(.4+random*.6)*(1.-solid);
  float glow=.3*texture2D(colortex2,vec2(.5)).r*step(distance(coord,vec2(.5)),.45)*(1.-solid);
  vec3 color=texture2D(colortex0,coord).rgb+noise+sky+vec3(glow,glow*.5,0.);
  vec4 past=texture2D(colortex4,coord);
  color=mix(color,past.rgb,past.a*.5*solid);
  gl_FragData[0]=vec4(color,1.);gl_FragData[1]=vec4(color,1.);
}`,
      },
    },
  };
}
