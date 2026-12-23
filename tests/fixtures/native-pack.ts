// 原创光影夹具，用到只有独立 OpenGL 进程才有的功能。每个结果只在功能真的生效时才是满值：
// 红 = 计算着色器从可读写缓冲里数出的方块像素数正确；绿 = 三维查找表贴图取到指定的一格；蓝 = 计算着色器写进可读写图像的值读得回来。
// 没有几何着色器时方块是黑的，计数因此为零。
import type { LoadRequest } from '../../packages/template-sdk/src';

type FixtureShader = NonNullable<LoadRequest['shader']>;
const post = `#version 330 compatibility
out vec2 coord;
void main(){ coord = gl_MultiTexCoord0.xy; gl_Position = ftransform(); }`;

export function nativeFixture(): FixtureShader & { data: NonNullable<FixtureShader['data']> } {
  const lut = new Uint8Array(2 * 2 * 2 * 4);
  lut.set([0, 255, 0, 255], (1 + 0 * 2 + 1 * 4) * 4);
  return {
    settings: { enabled: true, packId: 'b'.repeat(64), name: 'Counter', options: {}, worldTime: { start: 6000, speed: 0 } },
    data: {
      mcVersion: 12001, textures: { 'lut.dat': lut }, files: {
        'shaders.properties': `image.cells = cellSampler RED_INTEGER R32UI UNSIGNED_INT true false 4 4 4
bufferObject.0 = 16
texture.composite.colortex5 = lut.dat TEXTURE_3D RGBA8 2 2 2 RGBA UNSIGNED_BYTE`,
        'begin.csh': `#version 460 compatibility
layout(local_size_x = 1) in;
const ivec3 workGroups = ivec3(1, 1, 1);
layout(std430, binding = 0) buffer Counter { uint total; };
void main(){ total = 0u; }`,
        // colortex0 每帧清成雾的颜色，所以方块画进清成黑色的 colortex2
        'gbuffers_terrain.vsh': `#version 330 compatibility
void main(){ gl_Position = ftransform(); }`,
        'gbuffers_terrain.gsh': `#version 330 compatibility
layout(triangles) in;
layout(triangle_strip, max_vertices = 3) out;
out float lit;
void main(){ for (int i = 0; i < 3; i++) { gl_Position = gl_in[i].gl_Position; lit = 1.0; EmitVertex(); } EndPrimitive(); }`,
        // max(整数, 小数) 在桌面 GLSL 里合法，有的驱动却报重载不明确
        'gbuffers_terrain.fsh': `#version 330 compatibility
in float lit;
/* RENDERTARGETS: 2 */
layout(location = 0) out vec4 color;
void main(){ color = vec4(lit * max(1, 0.5), 0.0, 0.0, 1.0); }`,
        'composite.csh': `#version 460 compatibility
layout(local_size_x = 8, local_size_y = 8) in;
const vec2 workGroupsRender = vec2(1.0, 1.0);
layout(std430, binding = 0) buffer Counter { uint total; };
layout(r32ui) uniform uimage3D cells;
uniform sampler2D colortex2;
uniform float viewWidth, viewHeight;
void main(){
  ivec2 p = ivec2(gl_GlobalInvocationID.xy);
  if (p.x < int(viewWidth) && p.y < int(viewHeight) && texelFetch(colortex2, p, 0).r > 0.5) atomicAdd(total, 1u);
  if (p == ivec2(0)) imageStore(cells, ivec3(1, 2, 3), uvec4(7u));
}`,
        'composite.vsh': post,
        'composite.fsh': `#version 460 compatibility
in vec2 coord;
layout(std430, binding = 0) buffer Counter { uint total; };
uniform usampler3D cellSampler;
uniform sampler3D colortex5;
uniform float viewWidth, viewHeight;
/* RENDERTARGETS: 0 */
layout(location = 0) out vec4 color;
void main(){
  float share = float(total) / (viewWidth * viewHeight);
  color = vec4(abs(share - 0.5) < 0.02 ? 1.0 : 0.0, texelFetch(colortex5, ivec3(1, 0, 1), 0).g, texelFetch(cellSampler, ivec3(1, 2, 3), 0).r == 7u ? 1.0 : 0.0, 1.0);
}`,
      },
    },
  };
}
/**
 * 加载器的约定，一格一项。方块左半边在 x < 0，占画面左半；每个结果写进 colortex 的一个通道，最后拼成一个颜色。
 * 红：gl_Vertex 是以镜头为原点的世界坐标，gl_ModelViewMatrix 就是镜头的 gbufferModelView；绿：flip.deferred_pre 让 deferred 之后的读取落到另一份空白缓冲；
 * 蓝：同一组里写过 colortex5 以后读到的是缓冲，不再是 texture.composite.colortex5 指定的贴图，且全屏程序的 tex 是 colortex0。
 */
export function conventionsFixture(): NonNullable<FixtureShader['data']> {
  return {
    mcVersion: 12001, textures: { 'zero.dat': new Uint8Array(4) }, files: {
      'shaders.properties': `flip.deferred_pre.colortex2 = true
texture.composite.colortex5 = zero.dat TEXTURE_2D RGBA8 1 1 RGBA UNSIGNED_BYTE`,
      'gbuffers_terrain.vsh': `#version 120
uniform mat4 gbufferModelView;
varying float ok;
void main(){ ok = gl_Vertex.z < -1.0 && distance(gl_ModelViewMatrix * gl_Vertex, gbufferModelView * gl_Vertex) < 0.001 ? 1.0 : 0.0; gl_Position = gl_ProjectionMatrix * gl_ModelViewMatrix * gl_Vertex; }`,
      'gbuffers_terrain.fsh': `#version 120
varying float ok;
/* DRAWBUFFERS:23 */
void main(){ gl_FragData[0] = vec4(1.0); gl_FragData[1] = vec4(ok, 0.0, 0.0, 1.0); }`,
      'deferred.vsh': post,
      'deferred.fsh': `#version 120
uniform sampler2D colortex2;
/* DRAWBUFFERS:4 */
void main(){ gl_FragData[0] = vec4(1.0 - texture2D(colortex2, vec2(0.5)).r); }`,
      'composite.vsh': post,
      'composite.fsh': `#version 120
/* DRAWBUFFERS:05 */
void main(){ gl_FragData[0] = vec4(1.0); gl_FragData[1] = vec4(1.0); }`,
      // 照四角改位置：全屏一遍画的必须是矩形
      'composite1.vsh': `#version 120
void main(){ gl_Position = vec4(step(0.5, gl_MultiTexCoord0.xy) * 2.0 - 1.0, 0.0, 1.0); }`,
      'composite1.fsh': `#version 120
uniform sampler2D tex, colortex3, colortex4, colortex5;
/* DRAWBUFFERS:0 */
void main(){ vec2 p = vec2(0.5); gl_FragColor = vec4(texture2D(colortex3, p).r, texture2D(colortex4, p).r, texture2D(tex, p).r * texture2D(colortex5, p).r, 1.0); }`,
    },
  };
}
/** 阴影颜色缓冲照包声明的颜色清除：shadowcolor0 清成绿色；shadowcolor1 声明不清除，每画一遍加 0.25，预热两遍以后是 0.75 */
export function shadowClearFixture(): NonNullable<FixtureShader['data']> {
  return {
    mcVersion: 12001, textures: {}, files: {
      'gbuffers_terrain.vsh': `#version 120
void main(){ gl_Position = ftransform(); }`,
      'gbuffers_terrain.fsh': `#version 120
void main(){ gl_FragColor = vec4(1.0); }`,
      'shadow.vsh': `#version 120
void main(){ gl_Position = vec4(2.0, 2.0, 2.0, 1.0); }`,
      'shadow.fsh': `#version 120
const int shadowMapResolution = 16;
void main(){ gl_FragData[0] = vec4(1.0); }`,
      'shadowcomp.vsh': post,
      'shadowcomp.fsh': `#version 120
const vec4 shadowcolor0ClearColor = vec4(0.0, 1.0, 0.0, 1.0);
const vec4 shadowcolor1ClearColor = vec4(0.0, 0.0, 0.0, 0.0);
const bool shadowcolor1Clear = false;
uniform sampler2D shadowcolor1;
/* DRAWBUFFERS:1 */
void main(){ gl_FragData[0] = texture2D(shadowcolor1, vec2(0.5)) + vec4(0.25); }`,
      'composite.vsh': post,
      'composite.fsh': `#version 120
uniform sampler2D shadowcolor0, shadowcolor1;
void main(){ gl_FragColor = vec4(texture2D(shadowcolor0, vec2(0.5)).rg, texture2D(shadowcolor1, vec2(0.5)).r, 1.0); }`,
    },
  };
}
/** 玩家在 entity.properties 里是 1 号：entityId 读到 1，方块编号 mc_Entity 仍是 0；手持物品的编号走 currentRenderedItemId */
export function entityFixture(): NonNullable<FixtureShader['data']> {
  const vertex = `#version 120
attribute vec4 mc_Entity;
varying float block;
void main(){ block = mc_Entity.x; gl_Position = ftransform(); }`;
  const fragment = `#version 120
uniform int entityId, currentRenderedItemId;
varying float block;
void main(){ gl_FragColor = vec4(block == 0.0 ? 1.0 : 0.0, entityId == 1 ? 1.0 : 0.0, currentRenderedItemId == 5 ? 1.0 : 0.0, 1.0); }`;
  return {
    mcVersion: 12001, textures: {}, files: {
      'entity.properties': 'entity.1 = minecraft:player', 'item.properties': 'item.5 = minecraft:torch',
      'gbuffers_entities.vsh': vertex, 'gbuffers_entities.fsh': fragment, 'gbuffers_hand.vsh': vertex, 'gbuffers_hand.fsh': fragment,
    },
  };
}
/**
 * 红：阴影遍写进 shadowcolor0 的值和这一遍的一致，绿：colortex6 数出画了三遍。
 * counted：阴影遍读帧号，每一遍都要重画；否则输入不变，后面的遍沿用第一遍的，内容不能丢。
 */
export function shadowReuseFixture(counted: boolean): NonNullable<FixtureShader['data']> {
  const value = counted ? 'mod(float(frameCounter), 8.0) / 8.0' : '0.5';
  return {
    mcVersion: 12001, textures: {}, files: {
      'gbuffers_terrain.vsh': `#version 120
void main(){ gl_Position = ftransform(); }`,
      'gbuffers_terrain.fsh': `#version 120
/* DRAWBUFFERS:0 */
void main(){ gl_FragData[0] = vec4(1.0); }`,
      'shadow.vsh': `#version 120
void main(){ gl_Position = vec4(gl_MultiTexCoord0.xy * 2.0 - 1.0, 0.0, 1.0); }`,
      'shadow.fsh': `#version 120
const int shadowMapResolution = 16;
uniform int frameCounter;
void main(){ gl_FragData[0] = vec4(${value}); }`,
      'composite.vsh': post,
      'composite.fsh': `#version 120
const bool colortex6Clear = false;
uniform int frameCounter;
uniform sampler2D shadowcolor0, colortex6;
/* DRAWBUFFERS:06 */
void main(){
  float n = texture2D(colortex6, vec2(0.5)).r + 0.25;
  gl_FragData[0] = vec4(abs(texture2D(shadowcolor0, vec2(0.5)).r - ${value}) < 0.02 ? 1.0 : 0.0, abs(n - 0.75) < 0.02 ? 1.0 : 0.0, 0.0, 1.0);
  gl_FragData[1] = vec4(n); }`,
    },
  };
}
