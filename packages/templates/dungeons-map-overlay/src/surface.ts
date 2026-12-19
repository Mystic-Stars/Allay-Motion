// 地图、战争迷雾和小地图圆角共用一次采样坐标变换。自建贴图只保存格子拓扑和路程。
import type { SetupContext } from '@allay/template-sdk';
import { bool, num, rgbOf } from '../../_lib/src/gui-kit';
import { dungeonBasis, dungeonTiles, SIDE } from './dungeon';
import { fogPixels } from './fog';
import type { MapLayout, Marker, Route } from './route';

type Texture = InstanceType<SetupContext['THREE']['Texture']>;

export function imageAspect(texture: Texture | null) {
  const image = texture?.image as { width?: number; height?: number } | undefined;
  const w = image?.width;
  const h = image?.height;
  return w && h && w > 0 && h > 0 ? w / h : undefined;
}

const VERTEX = /* glsl */ `
varying vec2 mapUV;
void main() {
  mapUV = vec2(uv.x, 1.0 - uv.y);
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}`;

const FRAGMENT = /* glsl */ `
varying vec2 mapUV;
uniform sampler2D source;
uniform sampler2D field;
uniform vec4 view;
uniform vec2 extent;
uniform vec2 panel;
uniform vec2 basis;
uniform float atlasSize;
uniform float roundness;
uniform float generated;
uniform float mini;
uniform float phase;
uniform float opacity;
uniform float pathVisible;
uniform vec3 wall;
uniform vec3 floorTint;
uniform vec3 fog;
uniform vec3 trail;
uniform vec3 trim;

float boxDistance(vec2 p, vec2 halfSize, float radius) {
  vec2 delta = abs(p) - halfSize + radius;
  return length(max(delta, 0.0)) + min(max(delta.x, delta.y), 0.0) - radius;
}

vec2 cellCoord(vec2 p) {
  vec2 a = (p - 0.5 * extent) / basis;
  return vec2(a.y + a.x, a.y - a.x) * 0.5 + atlasSize * 0.5;
}
vec4 tile(vec2 p) {
  vec2 idx = (floor(cellCoord(p)) + 0.5) / atlasSize;
  return texture2D(source, idx);
}
float bitAt(float mask, float bit) {
  return mod(floor(mask / bit), 2.0);
}

vec4 masonry(vec2 p) {
  vec2 at = cellCoord(p);
  vec2 f = fract(at);
  vec2 aa = max(fwidth(at), vec2(0.0001));
  vec4 cell = tile(p);
  float kind = floor(255.0 * cell.r + 0.5);
  float sides = floor(255.0 * cell.g + 0.5);
  float depth = basis.y * 0.48;
  vec4 above = tile(p - vec2(0.0, depth));
  if (kind < 0.5) {
    // 露出朝下的切面，地图的其他位置保留视频原有的透明空间。
    float lip = step(0.001, above.r);
    return vec4(floorTint * 0.37, lip * 0.86);
  }
  vec4 edges = vec4(bitAt(sides, 1.0), bitAt(sides, 2.0), bitAt(sides, 4.0), bitAt(sides, 8.0));
  vec4 distanceToWall = vec4(f.x, 1.0 - f.x, f.y, 1.0 - f.y) + (1.0 - edges) * 2.0;
  float d = min(min(distanceToWall.x, distanceToWall.y), min(distanceToWall.z, distanceToWall.w));
  float px = max(aa.x, aa.y);
  float rim = 1.0 - smoothstep(0.095, 0.095 + px, d);
  float inner = 1.0 - smoothstep(0.19, 0.19 + px, d);
  float seam = min(min(f.x, 1.0 - f.x), min(f.y, 1.0 - f.y));
  float joint = 1.0 - smoothstep(0.0, 0.016 + px, seam);
  vec3 c = floorTint * (0.85 + cell.b * 0.27 - 0.19 * joint);
  if (kind < 1.5) c *= 0.84;
  if (kind > 2.5 && kind < 3.5) {
    // 连续台阶上的横梁。
    float steps = smoothstep(0.2, 0.2 + px, fract(f.x * 3.0));
    c *= 0.61 + 0.53 * steps;
  }
  if (kind > 3.5) {
    float bevel = max(abs(f.x - 0.5), abs(f.y - 0.5));
    float raised = 1.0 - smoothstep(0.31, 0.31 + px, bevel);
    vec3 stone = kind > 4.5 ? mix(fog, wall, 0.13) : mix(c, wall, 0.28);
    c = mix(c, stone, raised);
    c += wall * 0.34 * (1.0 - smoothstep(0.0, px + 0.03, abs(bevel - 0.37)));
  }
  float weave = sin(p.x * 0.59 + cell.a * 17.0) * cos(p.y * 0.87);
  c *= 1.0 + 0.03 * weave;
  c = mix(c, fog, inner * 0.52);
  c = mix(c, wall, rim);
  return vec4(c, 0.86 + 0.14 * rim);
}

void main() {
  vec2 local = (mapUV - 0.5) * panel;
  vec2 p = view.xy + mapUV * view.zw;
  vec2 uv = p / extent;
  float inside = step(0.0, min(uv.x, uv.y)) * step(max(uv.x, uv.y), 1.0);
  float d = boxDistance(local, panel * 0.5, roundness);
  float px = max(fwidth(d), 0.001);
  float mask = 1.0 - smoothstep(-px, 0.0, d);
  vec4 base;
  if (generated > 0.5) base = masonry(p);
  else base = texture2D(source, vec2(uv.x, 1.0 - uv.y));
  vec4 cover = texture2D(field, uv);
  float explored = cover.g * smoothstep(cover.r - 0.058, cover.r, phase);
  vec3 lit = mix(fog + base.rgb * 0.065, base.rgb, explored);
  float alpha = inside * base.a * (0.44 + 0.56 * explored);
  float drawn = 1.0 - smoothstep(phase, phase + 0.004, cover.a);
  float dash = smoothstep(0.18, 0.37, fract(cover.a * 46.0));
  float line = pathVisible * cover.b * drawn * (0.52 + 0.48 * dash) * inside;
  lit = mix(lit, trail, line);
  alpha = max(alpha, line);
  if (mini > 0.5) {
    // 独立的小地图底衬、内侧暗缝和细金边，同人物标记一起跟踪移动。
    lit = mix(fog * 0.68, lit, alpha);
    alpha = 0.91;
    float border = 1.0 - smoothstep(-6.0, -6.0 + px, d);
    float ridge = 1.0 - smoothstep(0.7, 0.7 + px, abs(d + 3.4));
    lit = mix(fog * 0.27, lit, border);
    lit = mix(lit, trim, ridge);
    alpha += 0.09 * ridge;
  }
  gl_FragColor = vec4(lit, opacity * mask * alpha);
}`;

export function createMap(ctx: SetupContext, layout: MapLayout, route: Route, markers: Marker[], image: Texture | null) {
  const { THREE, params } = ctx;
  const { world, block } = layout;
  const { dx, dy } = dungeonBasis(world);
  const data = fogPixels(route, world, layout.radius);
  const field = new THREE.DataTexture(data.pixels, data.width, data.height, THREE.RGBAFormat, THREE.UnsignedByteType);
  field.magFilter = field.minFilter = THREE.LinearFilter;
  field.needsUpdate = true;
  const source = image ?? new THREE.DataTexture(dungeonTiles(world, route, markers, num(params.seed, 37)), SIDE, SIDE, THREE.RGBAFormat, THREE.UnsignedByteType);
  if (!image) source.needsUpdate = true;
  const uniforms = {
    source: { value: source }, field: { value: field },
    view: { value: new THREE.Vector4() }, phase: { value: 0 }, opacity: { value: 0 },
    extent: { value: new THREE.Vector2(world.width, world.height) },
    panel: { value: new THREE.Vector2(block.width, block.height) },
    basis: { value: new THREE.Vector2(dx, dy) }, atlasSize: { value: SIDE },
    roundness: { value: layout.corner }, generated: { value: image ? 0 : 1 },
    mini: { value: layout.mini ? 1 : 0 }, pathVisible: { value: bool(params.trail, true) ? 1 : 0 },
    wall: { value: new THREE.Color(rgbOf(params.wallColor, '#ebe5d8')) },
    floorTint: { value: new THREE.Color(rgbOf(params.floorColor, '#847d76')) },
    fog: { value: new THREE.Color(rgbOf(params.fogColor, '#191523')) },
    trail: { value: new THREE.Color(rgbOf(params.trailColor, '#ffdf92')) },
    trim: { value: new THREE.Color(rgbOf(params.trimColor, '#cdab6c')) },
  };
  const geometry = new THREE.PlaneGeometry(block.width * block.k, block.height * block.k);
  const material = new THREE.ShaderMaterial({ transparent: true, depthWrite: false, vertexShader: VERTEX, fragmentShader: FRAGMENT, uniforms });
  const mesh = new THREE.Mesh(geometry, material);
  mesh.position.set(block.x(block.width / 2), block.y(block.height / 2), 0);
  ctx.scene.add(mesh);
  return {
    update(view: { x: number; y: number; w: number; h: number }, phase: number, alpha: number) {
      mesh.visible = alpha > 0;
      uniforms.view.value.set(view.x, view.y, view.w, view.h);
      uniforms.phase.value = phase;
      uniforms.opacity.value = alpha * num(params.opacity, 0.84);
    },
    dispose() {
      geometry.dispose();
      material.dispose();
      field.dispose();
      if (!image) source.dispose();
    },
  };
}
