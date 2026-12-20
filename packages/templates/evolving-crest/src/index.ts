// C242 等级徽记。几何、字体和物品共用定位坐标，尺寸按 1080 高的版心换算。
import type { TemplateModule } from '@allay/template-sdk';
import { bool, fontOf, num, str } from '../../_lib/src/gui-kit';
import { refDurations } from '../../_lib/src/ref-track';
import { linearColor, shaderQuad } from '../../_lib/src/shader-kit';
import { overlayWindows } from '../../_lib/src/timing';
import {
  DIGIT_Y, EDGE_WIDTH, ICON_SIZE, ICON_Y, LABEL_PX, LABEL_Y, OUTER_APOTHEM,
  RING_APOTHEM, RING_WIDTH, SEG, digitStretch, poseAt, segmentInk, shardAt,
} from './layout';

const MAX_DIGITS = 8;
const SIZE = 540;

// 六边形等距线同时定义边框、凹槽与辉光。沿六条直边算弧长，进度在各个拐角处连续。
const fragment = /* glsl */ `
varying vec2 vUv;
uniform float fill, opacity;
uniform vec3 ink;

void main() {
  vec2 p = (vUv - .5) * ${SIZE}.;
  vec2 q = abs(p);
  float d = max(q.x, dot(q, vec2(.5, .8660254)));
  float aa = max(.15, .5 * fwidth(d));
  float outer = 1. - smoothstep(${OUTER_APOTHEM} - aa, ${OUTER_APOTHEM} + aa, d);
  if (outer <= 0.) discard;
  float ring = d - ${RING_APOTHEM}.;
  float edge = ${RING_WIDTH / 2};
  float band = 1. - smoothstep(edge - aa, edge + aa, abs(ring));
  float rim = smoothstep(-edge - aa, -edge + aa, ring);
  float border = smoothstep(${OUTER_APOTHEM - EDGE_WIDTH} - aa, ${OUTER_APOTHEM - EDGE_WIDTH} + aa, d);
  float side = clamp(-p.y / 240., 0., 1.);
  vec3 face = vec3(.0044, .0052, .0061);
  vec3 frame = mix(vec3(.044, .047, .051), vec3(.026, .028, .031), border);
  frame += side * smoothstep(15., 23., ring) * .036;
  float quadrant = q.x > 1.7320508 * q.y
    ? 1.5 - .8660254 * p.y / max(.001, d)
    : (p.y >= 0. ? q.x / max(.001, d) : 3. - q.x / max(.001, d));
  float arc = (p.x >= 0. ? quadrant : 6. - quadrant) / 6.;
  float on = fill <= 0. ? 0. : (fill >= 1. ? 1. : 1. - smoothstep(fill - .001, fill + .001, arc));
  float halo = on * exp(-max(0., abs(ring) - edge) / 8.5);
  float alpha = mix(opacity, 1., max(rim, band));
  vec3 color = mix(face, frame, rim);
  color += ink * (.062 * halo);
  color = mix(color, mix(vec3(.121, .127, .133), ink, on), band);
  gl_FragColor = vec4(color, outer * alpha);
  #include <colorspace_fragment>
}`;

/** 确定性的格哈希（不用 Math.random） */
function hash(i: number, salt: number): number {
  let h = Math.imul(i ^ 0x9e3779b9, 0x85ebca6b) ^ Math.imul(salt + 1, 0xc2b2ae35);
  h ^= h >>> 13;
  h = Math.imul(h, 0x27d4eb2f);
  h ^= h >>> 16;
  return (h >>> 0) / 4294967296;
}

interface Cell {
  x: number;
  y: number;
  width: number;
  height: number;
  digit: number;
  h: number;
}

const template: TemplateModule = {
  async setup(ctx) {
    const { THREE, stage, scene, params } = ctx;
    const d = refDurations(SEG);
    const win = overlayWindows(stage.fps, num(params.inDuration, d.inDuration), num(params.hold, d.hold), num(params.outDuration, d.outDuration));
    const k = Math.min(stage.height / 1080, stage.width / 720) * num(params.scale, 1);
    const font = { ...fontOf(params.font), shadow: false };
    const segments = bool(params.segmentDigits, true);
    const root = new THREE.Group();
    scene.add(root);
    const own: { dispose(): void }[] = [];
    const fill = { value: 0 };
    const face = shaderQuad(ctx, {
      fragment, width: SIZE, height: SIZE, renderOrder: -2,
      uniforms: {
        fill, ink: { value: linearColor(ctx, params.ringColor, '#FF58FF') },
        opacity: { value: num(params.fillOpacity, .8) },
      },
    });
    root.add(face.mesh);
    own.push(face);

    const iconId = str(params.icon, 'minecraft:item/experience_bottle');
    const iconTex = iconId.trim() === '' ? null : await ctx.resources.texture(iconId, { optional: true });
    if (iconTex) {
      const geo = new THREE.PlaneGeometry(ICON_SIZE, ICON_SIZE);
      const mat = new THREE.MeshBasicMaterial({ map: iconTex, transparent: true, alphaTest: .1, depthWrite: false });
      own.push(geo, mat);
      const icon = new THREE.Mesh(geo, mat);
      icon.position.set(0, ICON_Y, 1);
      root.add(icon);
    }

    const labelText = str(params.label, 'LEVEL').trim();
    const label = labelText ? ctx.text.create({
      text: labelText, size: LABEL_PX, color: '#FFFFFF', shadow: true, align: 'center', font: fontOf(params.font),
    }) : null;
    if (label) {
      label.object.position.set(0, LABEL_Y, 1);
      label.object.scale.setScalar(Math.min(1, 300 / Math.max(1, label.width)));
      root.add(label.object);
    }

    // 数码管用笔段组合，字体模式先去掉排版尾距和基线留白。长等级统一缩小。
    const cellsOf = (level: number, salt: number): Cell[] => {
      const text = String(Math.max(0, Math.round(level))).slice(0, MAX_DIGITS);
      const glyphs = [...text].map(ch => {
        const width = ch === '1' ? 5 : 7;
        if (segments) return { width, height: 10, ink: (x: number, y: number) => segmentInk(Number(ch), x, y) };
        const b = ctx.text.rasterize({ text: ch, size: 2, cells: 2, align: 'left', font });
        let left = b.width, right = 0, top = b.height, bottom = 0;
        b.data.forEach((value, i) => {
          if (!value) return;
          const x = i % b.width, y = Math.floor(i / b.width);
          left = Math.min(left, x);
          right = Math.max(right, x + 1);
          top = Math.min(top, y);
          bottom = Math.max(bottom, y + 1);
        });
        return {
          width: Math.max(1, right - left), height: Math.max(1, bottom - top),
          ink: (x: number, y: number) => !!b.data[(y + top) * b.width + x + left],
        };
      });
      const cell = 96 / Math.max(...glyphs.map(g => g.height));
      const gap = 10.8;
      const total = glyphs.reduce((sum, g) => sum + g.width * cell + gap, -gap);
      const fit = Math.min(1, 324 / total);
      const out: Cell[] = [];
      let left = -total / 2;
      glyphs.forEach((g, digit) => {
        for (let y = 0; y < g.height; y++) {
          for (let x = 0; x < g.width; x++) {
            if (!g.ink(x, y)) continue;
            const group = digit * 4096 + Math.floor(y / 2) * 64 + Math.floor(x / 2);
            out.push({
              x: (left + (x + .5) * cell) * fit, y: (g.height / 2 - y - .5) * cell * fit,
              width: cell * fit, height: cell * fit, digit, h: hash(group, salt),
            });
          }
        }
        left += g.width * cell + gap;
      });
      return out;
    };
    const oldCells = cellsOf(num(params.fromLevel, 1000), 1);
    const newCells = cellsOf(num(params.toLevel, 2000), 2);
    const geo = new THREE.PlaneGeometry(1, 1);
    const mat = new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, depthWrite: false });
    const digits = new THREE.InstancedMesh(geo, mat, Math.max(1, oldCells.length + newCells.length));
    digits.position.set(0, DIGIT_Y, 2);
    digits.frustumCulled = false;
    digits.renderOrder = 1;
    own.push(geo, mat, digits);
    root.add(digits);
    const matrix = new THREE.Matrix4();

    return {
      duration: win.duration,
      cutTime: null,
      update(t) {
        const p = poseAt(t, win);
        root.visible = p.visible;
        if (!p.visible) return;
        root.scale.setScalar(k * p.scale);
        root.position.set(p.x * k, p.y * k, 0);
        fill.value = p.fill;
        if (label) label.object.visible = p.frame >= 14.5;
        let n = 0;
        for (const c of oldCells) {
          const g = digitStretch(c.digit, p.frame, true);
          if (g <= 0) continue;
          const s = shardAt(c.h, p.frame);
          if (!s.on) continue;
          matrix.makeScale(c.width, c.height * g, 1).setPosition(c.x + s.drift * (2 * c.h - .5), c.y * g - s.drift, 0);
          digits.setMatrixAt(n++, matrix);
        }
        for (const c of newCells) {
          const g = digitStretch(c.digit, p.frame, false);
          if (g <= 0) continue;
          matrix.makeScale(c.width, c.height * g, 1).setPosition(c.x, c.y * g - Math.max(0, 1 - g) * 34, 0);
          digits.setMatrixAt(n++, matrix);
        }
        digits.count = n;
        digits.instanceMatrix.needsUpdate = true;
      },
      dispose() {
        for (const o of own) o.dispose();
        scene.remove(root);
      },
    };
  },
};

export default template;
