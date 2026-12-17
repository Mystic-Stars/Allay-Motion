// 首页标题用左上方入射的高光。先按宿主字面量到左沿、上沿的距离，再在采样格内连续渐变。
import type { FontStyle, SetupContext } from '@allay/template-sdk';

const vertex = /* glsl */ `
varying vec2 vUv;
void main() {
  vUv = uv;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.);
}`;

const fragment = /* glsl */ `
uniform sampler2D ink, bevelLight;
uniform vec3 uInk;
uniform float uStrength;
uniform float uOpacity;
varying vec2 vUv;
void main() {
  vec2 size = vec2(textureSize(ink, 0));
  vec2 p = vUv * size;
  vec4 t = texture2D(ink, vUv);
  if (t.a > .9) {
    // 贴图自下而上。两个通道分别存放这一格以前连续有墨的列数和行数。
    vec2 d = t.rg * 255. + vec2(fract(p.x), 1. - fract(p.y));
    vec2 bevel = max(vec2(0.), 1. - d / vec2(1.85, 2.55));
    // 近边保留锐利的亮线，内侧按相邻笔画的遮挡和转角柔化。
    vec2 light = mix(bevel * bevel, texture2D(bevelLight, vUv).rg, .73);
    light = clamp(light * vec2(.62, 1.) * uStrength, 0., 1.);
    float gloss = 1. - (1. - light.x) * (1. - light.y);
    gl_FragColor = vec4(mix(uInk, vec3(1.), gloss), 1.);
  } else {
    // 描边收在半个采样格内，黑影向下偏一格半，避免在相邻字的字腔里露出紫色重影。
    vec2 f = fract(p);
    vec2 dist = min(vec2(f.x, 1. - f.y) + t.rg * 255., vec2(1. - f.x, f.y) + t.ba * 255.);
    float outline = 1. - smoothstep(.27, .67, min(dist.x, dist.y));
    float shadow = texture2D(ink, (p + vec2(0., 1.5)) / size).a;
    float a = max(outline, .94 * step(.9, shadow));
    if (a < .001) discard;
    gl_FragColor = vec4(vec3(0.), a);
  }
  gl_FragColor.a *= uOpacity;
  #include <colorspace_fragment>
}`;

// 将朝左、朝上的边分别扩散到周围。每格取四个位置，避免斜着排列的台阶只亮一条直带。
function edgeLight(THREE: SetupContext['THREE'], pixels: Uint8Array, w: number, h: number) {
  const width = w * 2, height = h * 2;
  const map = new Uint8Array(width * height * 4);
  const ink = (x: number, y: number) => x >= 0 && x < w && y >= 0 && y < h && pixels[4 * (y * w + x) + 3] === 255;
  const ramp = (sigma: number) => Array.from({ length: 13 }, (_, i) => Math.exp(-.5 * ((i - 6) / (2 * sigma)) ** 2));
  const across = ramp(.9), down = ramp(1.15);
  const vertical = down.reduce((s, v) => s + v, 0), horizontal = across.reduce((s, v) => s + v, 0);
  // 字腔两边的贡献相消。先沿法线扩散每段边，再沿切线平滑，保留正负方向到最后一步。
  const dx = new Float32Array(width * h), dy = new Float32Array(w * height);
  const weights = (sigma: number) => Array.from({ length: 12 }, (_, i) => Math.exp(-.5 * ((i - 5.5) / (2 * sigma)) ** 2));
  const leftEdge = weights(.9), topEdge = weights(1.15);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const a = Number(ink(x, y));
    const vx = a - Number(ink(x - 1, y)), vy = Number(ink(x, y - 1)) - a;
    if (!vx && !vy) continue;
    for (let j = 0; j < leftEdge.length; j++) {
      const u = x * 2 + j - 6, v = y * 2 + j - 6;
      if (u >= 0 && u < width) dx[y * width + u]! += vx * leftEdge[j]!;
      if (v >= 0 && v < height) dy[v * w + x]! += vy * topEdge[j]!;
    }
  }
  for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) {
    let left = 0, top = 0;
    for (let k = 0; k < across.length; k++) {
      const col = (x + k - 6) >> 1, row = (y + k - 6) >> 1;
      if (row >= 0 && row < h) left += down[k]! * dx[row * width + x]!;
      if (col >= 0 && col < w) top += across[k]! * dy[y * w + col]!;
    }
    const i = 4 * (y * width + x);
    map[i] = Math.round(255 * Math.min(1, Math.max(0, left / vertical)));
    map[i + 1] = Math.round(255 * Math.min(1, Math.max(0, top / horizontal)));
    map[i + 3] = 255;
  }
  const texture = new THREE.DataTexture(map, width, height, THREE.RGBAFormat);
  texture.minFilter = texture.magFilter = THREE.LinearFilter;
  texture.needsUpdate = true;
  return texture;
}

export function titleGlyph(ctx: SetupContext, text: string, font: FontStyle, size: number, color: string, strength = 1) {
  const { THREE } = ctx;
  const bmp = ctx.text.rasterize({ text, font: { ...font, shadow: false }, size, align: 'left', cells: 2 });
  const w = Math.max(1, bmp.width), h = Math.max(1, bmp.height + 1);
  const pad = 3, tw = w + 2 * pad, th = h + 2 * pad;
  const data = new Uint8Array(tw * th * 4);
  const ink = (x: number, y: number) => x >= 0 && x < bmp.width && y >= 0 && y < bmp.height && bmp.data[y * bmp.width + x];
  const at = (x: number, y: number) => ink(x, y) || ink(x, y - 1);
  for (let y = -pad; y < h + pad; y++) {
    for (let x = -pad; x < w + pad; x++) {
      const i = ((h - 1 - y + pad) * tw + x + pad) * 4;
      if (at(x, y)) {
        let left = 0, top = 0;
        while (left < 3 && at(x - left - 1, y)) left++;
        while (top < 3 && at(x, y - top - 1)) top++;
        data[i] = left;
        data[i + 1] = top;
        data[i + 3] = 255;
      } else {
        data[i] = at(x - 1, y) ? 0 : 1;
        data[i + 1] = at(x, y - 1) ? 0 : 1;
        data[i + 2] = at(x + 1, y) ? 0 : 1;
        data[i + 3] = at(x, y + 1) ? 0 : 1;
      }
    }
  }
  const texture = new THREE.DataTexture(data, tw, th, THREE.RGBAFormat);
  texture.needsUpdate = true;
  const geometry = new THREE.PlaneGeometry(tw * size / 2, th * size / 2);
  const opacity = { value: 1 };
  const bevelLight = edgeLight(THREE, data, tw, th);
  const material = new THREE.ShaderMaterial({
    uniforms: {
      ink: { value: texture }, bevelLight: { value: bevelLight },
      uInk: { value: new THREE.Color(color) }, uStrength: { value: strength }, uOpacity: opacity,
    },
    vertexShader: vertex, fragmentShader: fragment, transparent: true, depthWrite: false,
  });
  const object = new THREE.Mesh(geometry, material);
  return {
    object, width: w * size / 2,
    setOpacity(a: number) { opacity.value = a; },
    dispose() { texture.dispose(); bevelLight.dispose(); geometry.dispose(); material.dispose(); },
  };
}
