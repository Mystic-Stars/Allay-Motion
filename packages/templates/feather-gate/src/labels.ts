import type { SetupContext } from '@allay/template-sdk';
import { bool, fontOf, rgbOf, str } from '../../_lib/src/gui-kit';
import { lerpKeys, type Keys } from '../../_lib/src/ref-track';
import { ramp, splitText } from './layout';
import { plainFont } from './letters';

// 幕次和题注都在主标题背后。位置取各自完整文字的中心，入场时从左到右逐字显现。
const chapterY: Keys = [
  [49, 53], [55, 63], [60, 70], [65, 76], [70, 81], [80, 89.5], [90, 96],
  [100, 100.5], [110, 103], [120, 104.5], [140, 105.5], [170, 105.5], [190, 107.5],
  [200, 108], [210, 110], [220, 114.5], [225, 118.5], [230, 123.5], [235, 131.5],
  [240, 141.5], [244, 152], [248, 165], [252, 184], [255, 201],
];
const chapterX: Keys = [[49, 436], [70, 435], [90, 434], [115, 435], [140, 438], [180, 441.5], [202, 444], [236, 442], [255, 442]];
const captionY: Keys = [
  [62, 196], [70, 207], [80, 218], [90, 225], [100, 232], [110, 235], [120, 236],
  [140, 234], [160, 232.5], [180, 230.5], [200, 229], [210, 231], [220, 237], [225, 242],
  [230, 249.5], [235, 259.5], [240, 273], [244, 286.5], [248, 303], [252, 324], [255, 344],
];
const captionX: Keys = [[62, 216], [80, 213], [104, 212], [140, 213], [200, 214], [230, 213], [245, 211], [255, 207]];
const tilt: Keys = [[50, 0], [90, .015], [113, .028], [140, .008], [175, -.005], [202, -.033], [235, -.012], [253, -.018]];

export function labelPose(frame: number, chapter: boolean) {
  return {
    x: lerpKeys(chapter ? chapterX : captionX, frame) + (chapter ? .7 : .4),
    y: lerpKeys(chapter ? chapterY : captionY, frame),
    angle: lerpKeys(tilt, frame),
    reveal: chapter ? ramp(frame, 49, 67) : ramp(frame, 62, 82),
    opacity: (chapter ? 0.57 : 0.73) * (1 - ramp(frame, 244, chapter ? 253 : 252)),
  };
}

// 罗马体小字的笔画，单位为字高的十分之一。曲笔由相邻短线衔接，竖笔稍重。
const oval = [5, 0, 7.6, .6, 9.2, 2.5, 9.7, 5, 9.2, 7.5, 7.6, 9.4, 5, 10, 2.4, 9.4, .8, 7.5, .3, 5, .8, 2.5, 2.4, .6, 5, 0];
const crescent = [9, 2, 7.6, .6, 5, 0, 2.4, .6, 1, 2.5, .5, 5, 1, 7.5, 2.5, 9.4, 5, 10, 7.6, 9.4, 9, 8];
const strokes: Record<string, number[][]> = {
  A: [[0, 10, 4.6, 0, 9.1, 10], [2, 6.4, 7.2, 6.4], [0, 10, 2.4, 10], [7, 10, 10, 10]],
  B: [[1, 0, 1, 10], [0, 0, 5, 0, 7.3, .7, 8, 2.3, 7.3, 4, 5, 4.8, 1, 4.8],
    [5, 4.8, 8, 5.6, 8.7, 7.5, 7.7, 9.2, 5, 10, 0, 10]],
  C: [crescent, [9, .2, 9, 3]],
  G: [crescent, [9, 8, 9, 5.8], [6, 5.8, 10, 5.8]],
  H: [[1, 0, 1, 10], [9, 0, 9, 10], [1, 4.7, 9, 4.7]],
  I: [[2, 0, 2, 10], [0, 0, 4, 0], [0, 10, 4, 10]],
  K: [[1, 0, 1, 10], [9, 0, 1, 6], [4, 4, 9, 10]],
  N: [[1, 10, 1, 0, 9, 10, 9, 0]],
  O: [oval],
  R: [[1, 0, 1, 10], [0, 0, 5, 0, 7, .6, 8, 2.6, 7, 4.6, 5, 5.5, 1, 5.5], [4, 5.5, 9, 10]],
  S: [[8, 2, 6, .4, 3, 0, .8, 1, .4, 2.8, 1.6, 4.1, 6.7, 5.9, 8, 7.4, 7.4, 9, 5, 10, 2, 9.7, 0, 8]],
  T: [[0, 1.7, .2, 0, 9.2, 0, 9.5, 1.7], [4.7, 0, 4.7, 10], [3, 10, 6.5, 10]],
  X: [[.2, 0, 9.5, 10], [9, 0, .6, 10], [0, 0, 2.8, 0], [7, 10, 10, 10],
    [7.7, 0, 10, 0], [0, 10, 2.1, 10]],
  Y: [[0, 0, 4.7, 5.7, 9.2, 0], [4.7, 5.7, 4.7, 10]],
  '.': [[.6, 9, .6, 10]],
  ' ': [],
};

function lettering(ctx: SetupContext, key: 'chapter' | 'caption') {
  const caption = key === 'caption';
  const font = fontOf(ctx.params[key + 'Font']);
  const letters = splitText(str(ctx.params[key], ''), caption ? 80 : 24);
  const vertices: number[] = [];
  const indices: number[] = [];
  let width = 0;
  let height = 10;
  function strip(x: number, y: number, endX: number, endY: number, offsetX: number, offsetY: number) {
    const start = vertices.length / 3;
    vertices.push(x - offsetX, y - offsetY, 0, x + offsetX, y + offsetY, 0,
      endX + offsetX, endY + offsetY, 0, endX - offsetX, endY - offsetY, 0);
    indices.push(start, start + 1, start + 2, start, start + 2, start + 3);
  }
  if (bool(ctx.params.engraved, true) && plainFont(font, caption)
    && letters.every(letter => Object.hasOwn(strokes, letter))) {
    const slant = caption ? .24 : 0;
    for (const letter of letters) {
      for (const stroke of strokes[letter]!) {
        for (let i = 2; i < stroke.length; i += 2) {
          const y = stroke[i - 1]!, endY = stroke[i + 1]!;
          const x = width + stroke[i - 2]! + (5 - y) * slant;
          const endX = width + stroke[i]! + (5 - endY) * slant;
          const dx = endX - x, dy = endY - y;
          const thickness = Math.abs(dy) > Math.abs(dx) ? .73 : .43;
          const factor = thickness / Math.max(.01, Math.hypot(dx, dy));
          strip(x, y, endX, endY, -dy * factor, dx * factor);
        }
      }
      width += letter === ' ' ? 5 : letter === '.' ? 3.6 : letter === 'I' ? 5 : 11;
    }
  } else if (letters.length) {
    const bitmap = ctx.text.rasterize({ text: letters.join(''), font, size: 2, cells: 2 });
    width = bitmap.width;
    height = Math.max(1, bitmap.height);
    for (let y = 0; y < height; y++) {
      let start = -1;
      for (let x = 0; x <= width; x++) {
        const ink = x < width && bitmap.data[y * width + x] === 1;
        if (ink && start < 0) start = x;
        if (!ink && start >= 0) {
          strip(start, y + .5, x, y + .5, 0, .5);
          start = -1;
        }
      }
    }
  }
  for (let i = 0; i < vertices.length; i += 3) {
    vertices[i] = vertices[i]! / Math.max(1, width) - .5;
    vertices[i + 1] = .5 - vertices[i + 1]! / height;
  }
  const geometry = new ctx.THREE.BufferGeometry();
  geometry.setAttribute('position', new ctx.THREE.BufferAttribute(new Float32Array(vertices), 3));
  geometry.setIndex(indices);
  const lineHeight = caption ? 5.1 : 7.7;
  const lineWidth = Math.min(caption ? 111 : 41.5, width / height * lineHeight);
  return { geometry, lineWidth, lineHeight };
}

export function buildLabel(ctx: SetupContext, key: 'chapter' | 'caption') {
  const { THREE, params } = ctx;
  const { geometry, lineWidth, lineHeight } = lettering(ctx, key);
  const alpha = { value: 0 };
  const reveal = { value: 0 };
  const material = new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, side: THREE.DoubleSide,
    uniforms: {
      alpha, reveal, ink: { value: new THREE.Color(rgbOf(params.labelColor, '#D7CED1')) },
    },
    vertexShader: `
      varying float along;
      void main() {
        along = position.x + .5;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.);
      }`,
    fragmentShader: `
      uniform float alpha, reveal;
      uniform vec3 ink;
      varying float along;
      void main() {
        float opacity = alpha * smoothstep(-.08, .04, reveal * 1.14 - along - .08);
        gl_FragColor = vec4(ink,opacity);
      }`,
  });
  const mesh = new THREE.Mesh(geometry, material);
  mesh.renderOrder = 20;
  mesh.scale.set(lineWidth, lineHeight, 1);
  return {
    mesh,
    update(frame: number) {
      const p = labelPose(frame, key === 'chapter');
      mesh.visible = lineWidth > 0 && p.reveal > 0 && p.opacity > 0;
      mesh.position.set(p.x - 320, 180 - p.y, 0);
      mesh.rotation.z = p.angle;
      alpha.value = p.opacity;
      reveal.value = p.reveal;
    },
    dispose() {
      geometry.dispose();
      material.dispose();
    },
  };
}
