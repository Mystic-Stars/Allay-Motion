// 扇形、环形进度遮罩（P-D5）和图片的圆形、圆角方形裁剪（P-D10），docs/template-catalog-dungeons.md 第 4 节。
// 都是一个四边形加一个着色器，边缘按屏幕导数抗锯齿；覆盖率的 JS 版（纯函数）和着色器一一对应，测试直接测 JS 版。
// 角度约定：0 在正上方（12 点钟），顺时针为正，单位是圈（0–1）——冷却遮罩“从 12 点顺时针退去”直接写 start = 进度、end = 1。
import type { SetupContext } from '@allay/template-sdk';

type Three = SetupContext['THREE'];
type Mesh = InstanceType<Three['Mesh']>;
type Texture = InstanceType<Three['Texture']>;

/** 点 (x, y)（以中心为原点、+y 向上）的角度：0 在正上方，顺时针增大，范围 [0, 1) 圈 */
export function turnsOf(x: number, y: number): number {
  const a = Math.atan2(x, y) / (2 * Math.PI);
  return a < 0 ? a + 1 : a;
}

export interface SectorShape {
  /** 内外半径，四边形半边长为 1 的单位（0–1） */
  inner: number;
  outer: number;
  /** 角度范围 [start, end]，单位是圈，0 在正上方、顺时针 */
  start: number;
  end: number;
}

/**
 * 不抗锯齿的覆盖：在环内且角度在范围里为 1，否则 0（测试、和着色器对照用；着色器里边缘按一个像素做平滑）
 */
export function sectorCovers(x: number, y: number, s: SectorShape): boolean {
  const r = Math.hypot(x, y);
  if (r < s.inner || r > s.outer) return false;
  const start = Math.max(0, Math.min(1, s.start));
  const end = Math.max(0, Math.min(1, s.end));
  if (end <= start) return false;
  if (end - start >= 1) return true;
  const a = turnsOf(x, y);
  return a >= start && a <= end;
}

export interface SectorHandle {
  mesh: Mesh;
  /** 改范围（update 里按 t 调） */
  set(shape: Partial<SectorShape>): void;
  setColor(hex: string): void;
  setOpacity(a: number): void;
}

/** 扇形 / 环形遮罩：边长 size 的正方形四边形，中心在原点，纯色 */
export function sectorMask(ctx: SetupContext, size: number, color: string, shape: SectorShape): SectorHandle {
  const { THREE } = ctx;
  const uniforms = {
    uColor: { value: new THREE.Color(color) },
    uOpacity: { value: 1 },
    uInner: { value: shape.inner },
    uOuter: { value: shape.outer },
    uStart: { value: shape.start },
    uEnd: { value: shape.end },
  };
  const mat = new THREE.ShaderMaterial({
    uniforms,
    transparent: true,
    depthWrite: false,
    vertexShader: /* glsl */ `
varying vec2 vP;
void main() { vP = uv * 2.0 - 1.0; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
    fragmentShader: /* glsl */ `
uniform vec3 uColor; uniform float uOpacity; uniform float uInner; uniform float uOuter; uniform float uStart; uniform float uEnd;
varying vec2 vP;
const float TAU = 6.283185307179586;
void main() {
  float r = length(vP);
  float px = max(fwidth(r), 1e-5);
  float ring = smoothstep(uInner - px, uInner, r) * (1.0 - smoothstep(uOuter, uOuter + px, r));
  float s = clamp(uStart, 0.0, 1.0);
  float e = clamp(uEnd, 0.0, 1.0);
  float ang = 0.0;
  if (e - s >= 1.0) ang = 1.0;
  else if (e > s) {
    float a = atan(vP.x, vP.y) / TAU;
    if (a < 0.0) a += 1.0;
    // 角度方向上的软边：按到两条边的弧长（换成平面距离）约一个像素
    float da = px / max(r * TAU, 1e-5);
    ang = smoothstep(s - da, s, a) * (1.0 - smoothstep(e, e + da, a));
  }
  gl_FragColor = vec4(uColor, ring * ang * uOpacity);
}`,
  });
  const mesh = new THREE.Mesh(new THREE.PlaneGeometry(size, size), mat);
  return {
    mesh,
    set: (p) => {
      if (p.inner !== undefined) uniforms.uInner.value = p.inner;
      if (p.outer !== undefined) uniforms.uOuter.value = p.outer;
      if (p.start !== undefined) uniforms.uStart.value = p.start;
      if (p.end !== undefined) uniforms.uEnd.value = p.end;
    },
    setColor: (hex) => uniforms.uColor.value.set(hex),
    setOpacity: (a) => {
      uniforms.uOpacity.value = Math.min(1, Math.max(0, Number.isFinite(a) ? a : 0));
    },
  };
}

/** 冷却遮罩的范围：progress 0 时整圈都盖着，1 时退完；从 12 点顺时针退去 */
export function cooldownSector(progress: number): Pick<SectorShape, 'start' | 'end'> {
  const p = Math.max(0, Math.min(1, Number.isFinite(progress) ? progress : 1));
  return { start: p, end: 1 };
}

/**
 * 圆角矩形的有符号距离（中心原点，半宽高 hw、hh，圆角 r）：负的在里面。
 * r = min(hw, hh) 时就是圆（宽高相等）或胶囊
 */
export function roundRectDistance(x: number, y: number, hw: number, hh: number, r: number): number {
  const rr = Math.max(0, Math.min(r, hw, hh));
  const qx = Math.abs(x) - hw + rr;
  const qy = Math.abs(y) - hh + rr;
  return Math.hypot(Math.max(qx, 0), Math.max(qy, 0)) + Math.min(Math.max(qx, qy), 0) - rr;
}

export interface MaskedImageHandle {
  mesh: Mesh;
  /** 宽高，设计单位 */
  setSize(width: number, height: number): void;
  /** 圆角半径占短边一半的比例（0 方角，1 圆或胶囊） */
  setRound(round: number): void;
  setOpacity(a: number): void;
  /** 换图（例如用户换了头像参数）；null 画纯色 */
  setTexture(tex: Texture | null): void;
}

/**
 * 裁成圆形或圆角方形的图片（P-D10：合作头像、小地图）：图片按 cover 铺满框（居中裁切，aspect 是图片宽高比），
 * 框外透明、边缘抗锯齿。没有图时画 fallback 纯色
 */
export function maskedImage(ctx: SetupContext, tex: Texture | null, opts: { width: number; height: number; round: number; aspect?: number; fallback?: string }): MaskedImageHandle {
  const { THREE } = ctx;
  const uniforms = {
    uMap: { value: tex },
    uHas: { value: tex ? 1 : 0 },
    uFallback: { value: new THREE.Color(opts.fallback ?? '#555555') },
    uSize: { value: new THREE.Vector2(opts.width, opts.height) },
    uRound: { value: opts.round },
    uAspect: { value: opts.aspect ?? 1 },
    uOpacity: { value: 1 },
  };
  const mat = new THREE.ShaderMaterial({
    uniforms,
    transparent: true,
    depthWrite: false,
    vertexShader: /* glsl */ `
varying vec2 vUv;
void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
    fragmentShader: /* glsl */ `
uniform sampler2D uMap; uniform float uHas; uniform vec3 uFallback; uniform vec2 uSize; uniform float uRound; uniform float uAspect; uniform float uOpacity;
varying vec2 vUv;
float rr(vec2 p, vec2 h, float r) {
  r = clamp(r, 0.0, min(h.x, h.y));
  vec2 q = abs(p) - h + r;
  return length(max(q, 0.0)) + min(max(q.x, q.y), 0.0) - r;
}
void main() {
  vec2 h = uSize * 0.5;
  vec2 p = (vUv - 0.5) * uSize;
  float d = rr(p, h, clamp(uRound, 0.0, 1.0) * min(h.x, h.y));
  float px = max(fwidth(d), 1e-5);
  float cover = 1.0 - smoothstep(-px, 0.0, d);
  // cover 铺满：框的宽高比和图的不同时，居中裁掉多出来的那一边
  float box = uSize.x / max(uSize.y, 1e-5);
  vec2 uv = vUv - 0.5;
  if (box > uAspect) uv.y *= uAspect / box; else uv.x *= box / uAspect;
  uv += 0.5;
  vec4 c = uHas > 0.5 ? texture2D(uMap, uv) : vec4(uFallback, 1.0);
  gl_FragColor = vec4(c.rgb, c.a * cover * uOpacity);
}`,
  });
  const mesh = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), mat);
  mesh.scale.set(opts.width, opts.height, 1);
  return {
    mesh,
    setSize: (w, h) => {
      uniforms.uSize.value.set(w, h);
      mesh.scale.set(Math.max(1e-3, w), Math.max(1e-3, h), 1);
    },
    setRound: (r) => {
      uniforms.uRound.value = r;
    },
    setOpacity: (a) => {
      uniforms.uOpacity.value = Math.min(1, Math.max(0, Number.isFinite(a) ? a : 0));
    },
    setTexture: (t) => {
      uniforms.uMap.value = t;
      uniforms.uHas.value = t ? 1 : 0;
    },
  };
}
