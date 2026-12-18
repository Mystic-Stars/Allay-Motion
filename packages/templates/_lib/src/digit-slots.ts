// 整数读数只在输出帧上换字。位置、缩放和透明度仍可用连续的子帧时刻。
import type { FontStyle, SetupContext } from '@allay/template-sdk';

export const frameTime = (t: number, fps: number): number => Math.round(t * fps) / fps;

export function countAt(progress: number, from: number, to: number, ease: (p: number) => number): number {
  if (progress <= 0 || from === to) return from;
  if (progress >= 1) return to;
  return from + Math.sign(to - from) * Math.round(Math.abs(to - from) * Math.max(0, Math.min(1, ease(progress))));
}

/** 每个槽位一块平面，共用十个数字的墨迹图集。格心对齐，字距不随字形宽度变。 */
export function digitSlots(ctx: SetupContext, font: FontStyle, size: number, count: number, color: string, shade: string, drop: number) {
  const { THREE } = ctx;
  const digits = Array.from('0123456789', (text) => ctx.text.rasterize({ text, size, font, align: 'left' }));
  // 内容框含末尾字距和基线下的留白。以十个数字共同的墨迹外框为准，只补一次字距。
  let left = Infinity;
  let top = Infinity;
  let right = -1;
  let bottom = -1;
  for (const d of digits) {
    d.data.forEach((ink, i) => {
      if (!ink) return;
      const x = i % d.width;
      const y = Math.floor(i / d.width);
      left = Math.min(left, x);
      top = Math.min(top, y);
      right = Math.max(right, x);
      bottom = Math.max(bottom, y);
    });
  }
  const w = Math.max(1, right - left + 1);
  const h = Math.max(1, bottom - top + 1);
  const data = new Uint8Array(w * h * 10 * 4);
  digits.forEach((d, i) => {
    for (let y = 0; y < d.height; y++) {
      for (let x = 0; x < d.width; x++) {
        const col = i * w + x - left;
        const row = bottom - y;
        if (d.data[y * d.width + x]) data[(row * w * 10 + col) * 4] = 255;
      }
    }
  });
  const map = new THREE.DataTexture(data, w * 10, h, THREE.RGBAFormat);
  map.minFilter = map.magFilter = THREE.NearestFilter;
  map.needsUpdate = true;
  const geometry = new THREE.PlaneGeometry(w * size, (h + drop) * size);
  const group = new THREE.Group();
  const slots = Array.from({ length: count }, () => {
    const digit = { value: 0 };
    const opacity = { value: 0 };
    const material = new THREE.ShaderMaterial({
      uniforms: {
        digit, opacity, atlas: { value: map }, cells: { value: new THREE.Vector2(w, h) },
        drop: { value: drop }, face: { value: new THREE.Color(color) }, shade: { value: new THREE.Color(shade) },
      },
      transparent: true,
      depthWrite: false,
      vertexShader: `varying vec2 vUv;
        void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
      fragmentShader: `varying vec2 vUv;
        uniform sampler2D atlas;
        uniform float digit, opacity, drop;
        uniform vec2 cells;
        uniform vec3 face, shade;
        float ink(vec2 p) {
          vec2 q = p / cells;
          if (min(q.x, q.y) < 0.0 || max(q.x, q.y) >= 1.0) return 0.0;
          return texture2D(atlas, vec2((digit + q.x) * 0.1, q.y)).r;
        }
        void main() {
          vec2 p = vUv * (cells + vec2(0.0, drop)) - vec2(0.0, drop);
          vec3 rgb = shade;
          if (ink(p) > 0.5) {
            // 只有笔画朝上和朝右的边缘受光，连笔处不画分隔线。
            vec2 bevel = smoothstep(vec2(0.45), vec2(1.0), fract(p));
            float light = max(bevel.x * (1.0 - ink(p + vec2(1,0))), bevel.y * (1.0 - ink(p + vec2(0,1))));
            rgb = mix(face, vec3(1.0), 0.82 * light);
          } else if (ink(p + vec2(0,drop)) < 0.5) discard;
          gl_FragColor = vec4(rgb, opacity);
          #include <colorspace_fragment>
        }`,
    });
    const mesh = new THREE.Mesh(geometry, material);
    group.add(mesh);
    return { mesh, digit, opacity, material };
  });
  const advance = (w + 1) * size;
  return {
    group, advance, height: h * size,
    width: count * advance - size,
    show(text: string, alpha: number, reveal: (index: number) => number) {
      slots.forEach(({ mesh, digit, opacity }, i) => {
        const k = i < text.length ? reveal(i) : 0;
        mesh.visible = k > 0;
        if (!mesh.visible) return;
        digit.value = Number(text[i]);
        opacity.value = alpha;
        mesh.position.set((i - (text.length - 1) / 2) * advance, -drop * size * k / 2, 0);
        mesh.scale.setScalar(k);
      });
    },
    dispose() {
      for (const slot of slots) slot.material.dispose();
      geometry.dispose();
      map.dispose();
    },
  };
}
