// 主菜单的全景图（第 2 批加入）：六张面贴图 gui/title/background/panorama_0–5（前、右、后、左、上、下）拼成的立方体，
// 透视 85°、先俯 10°、再绕竖直轴转 yaw（和 loading-screen 的全景背景同一种投影）。主菜单、片尾滚动用。
// 一个铺满舞台的四边形加着色器，一次绘制。
import type { SetupContext } from '@allay/template-sdk';

type Texture = InstanceType<SetupContext['THREE']['Texture']>;
type Object3D = InstanceType<SetupContext['THREE']['Object3D']>;

export const PANORAMA_FACES = [0, 1, 2, 3, 4, 5].map((i) => `minecraft:gui/title/background/panorama_${i}`);
/** 垂直视角和俯角（度） */
export const PANORAMA_FOV = 85;
export const PANORAMA_PITCH = 10;

/** 六张都在才返回（缺一张就当没有全景图）；可选贴图，缺的不记警告 */
export async function loadPanoramaFaces(ctx: SetupContext): Promise<Texture[] | null> {
  const faces: Texture[] = [];
  for (const id of PANORAMA_FACES) {
    const tex = await ctx.resources.texture(id, { optional: true });
    if (!tex) return null;
    faces.push(tex);
  }
  return faces;
}

const VERT = 'varying vec2 vUv; void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }';

const FRAG = /* glsl */ `
uniform sampler2D f0; uniform sampler2D f1; uniform sampler2D f2; uniform sampler2D f3; uniform sampler2D f4; uniform sampler2D f5;
uniform float aspect;
uniform float yaw;
uniform float fov;
uniform float pitch;
uniform float opacity;
varying vec2 vUv;
vec3 face(vec3 d) {
  vec3 a = abs(d);
  vec2 uv; int k;
  if (a.z >= a.x && a.z >= a.y) { if (d.z < 0.0) { k = 0; uv = vec2(d.x, -d.y) / a.z; } else { k = 2; uv = vec2(-d.x, -d.y) / a.z; } }
  else if (a.x >= a.y) { if (d.x > 0.0) { k = 1; uv = vec2(d.z, -d.y) / a.x; } else { k = 3; uv = vec2(-d.z, -d.y) / a.x; } }
  else { if (d.y > 0.0) { k = 4; uv = vec2(d.x, d.z) / a.y; } else { k = 5; uv = vec2(d.x, -d.z) / a.y; } }
  // 上面算出的 v 向下增大（图像坐标），贴图的第一行在 v = 1，所以翻一下
  uv = clamp(uv * 0.5 + 0.5, 0.0, 1.0);
  uv.y = 1.0 - uv.y;
  if (k == 0) return texture2D(f0, uv).rgb;
  if (k == 1) return texture2D(f1, uv).rgb;
  if (k == 2) return texture2D(f2, uv).rgb;
  if (k == 3) return texture2D(f3, uv).rgb;
  if (k == 4) return texture2D(f4, uv).rgb;
  return texture2D(f5, uv).rgb;
}
void main() {
  float t = tan(radians(fov) * 0.5);
  vec3 d = normalize(vec3((vUv.x * 2.0 - 1.0) * t * aspect, (vUv.y * 2.0 - 1.0) * t, -1.0));
  float p = radians(pitch);
  d = vec3(d.x, d.y * cos(p) - d.z * sin(p), d.y * sin(p) + d.z * cos(p));
  float s = radians(yaw);
  d = vec3(d.x * cos(s) - d.z * sin(s), d.y, d.x * sin(s) + d.z * cos(s));
  gl_FragColor = vec4(face(d), opacity);
  #include <colorspace_fragment>
}`;

export interface Panorama {
  object: Object3D;
  /** 绕竖直轴转的角度（度） */
  setYaw(deg: number): void;
  setOpacity(a: number): void;
  dispose(): void;
}

/** 铺满 width × height（设计单位）的全景图，中心在原点；faces 是 loadPanoramaFaces 的结果 */
export function panorama(ctx: SetupContext, faces: readonly Texture[], width: number, height: number, z = 0): Panorama {
  const { THREE } = ctx;
  const uniforms = {
    f0: { value: faces[0] },
    f1: { value: faces[1] },
    f2: { value: faces[2] },
    f3: { value: faces[3] },
    f4: { value: faces[4] },
    f5: { value: faces[5] },
    aspect: { value: width / height },
    yaw: { value: 0 },
    fov: { value: PANORAMA_FOV },
    pitch: { value: PANORAMA_PITCH },
    opacity: { value: 1 },
  };
  const geometry = new THREE.PlaneGeometry(width, height);
  const material = new THREE.ShaderMaterial({ uniforms, vertexShader: VERT, fragmentShader: FRAG, transparent: true, depthWrite: false });
  const mesh = new THREE.Mesh(geometry, material);
  mesh.frustumCulled = false;
  mesh.position.z = z;
  return {
    object: mesh,
    setYaw(deg) {
      uniforms.yaw.value = Number.isFinite(deg) ? deg : 0;
    },
    setOpacity(a) {
      uniforms.opacity.value = Math.min(1, Math.max(0, Number.isFinite(a) ? a : 0));
    },
    dispose() {
      geometry.dispose();
      material.dispose();
    },
  };
}
