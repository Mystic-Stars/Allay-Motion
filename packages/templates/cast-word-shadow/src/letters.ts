import type { FontStyle, SetupContext } from '@allay/template-sdk';

// 黑边在投影后扩张。黑底在所有侧墙之后，前后两面的轮廓由同一圈侧边连起来。
export function castMaterial(ctx: SetupContext, fit: number) {
  return new ctx.THREE.ShaderMaterial({
    side: ctx.THREE.DoubleSide, uniforms: { rim: { value: 5.9 * fit } },
    vertexShader: `
      attribute vec3 paint;
      attribute vec2 edge;
      uniform float rim;
      varying vec3 tint;
      void main() {
        vec4 p=modelViewMatrix*vec4(position,1.);
        p.xy+=rim*edge;
        if(dot(edge,edge)>0.) p.z-=rim*10.;
        gl_Position=projectionMatrix*p;
        tint=paint;
      }`,
    fragmentShader: 'varying vec3 tint; void main(){gl_FragColor=vec4(tint,1.);}',
  });
}

type Point = readonly [number, number, number];
type Colour = InstanceType<SetupContext['THREE']['Color']>;

// 只使用当前字体的实际墨迹。用连续的色带贯穿笔画，并按向后的距离压暗侧墙。
export function castGlyph(ctx: SetupContext, text: string, font: FontStyle,
  top: Colour, bottom: Colour, side: Colour) {
  const { THREE } = ctx;
  const bmp = ctx.text.rasterize({ text, font: { ...font, shadow: false }, size: 2, cells: 2 });
  const ink = (x: number, y: number) => x >= 0 && y >= 0 && x < bmp.width && y < bmp.height &&
    bmp.data[y * bmp.width + x] === 1;
  let l = bmp.width, r = 0, t = bmp.height, b = 0;
  for (let y = 0; y < bmp.height; y++) for (let x = 0; x < bmp.width; x++) {
    if (!ink(x, y)) continue;
    l = Math.min(l, x); r = Math.max(r, x + 1);
    t = Math.min(t, y); b = Math.max(b, y + 1);
  }
  if (l >= r || t >= b) return null;
  const pos: number[] = [], edges: number[] = [], colours: number[] = [], indices: number[] = [];
  const black = new THREE.Color('#050406');
  const dark = side.clone().multiplyScalar(.42);
  const border = [[-1, 1], [1, 1], [1, -1], [-1, -1]] as const;
  function quad(points: readonly Point[], a: Colour, z: Colour, outline = false) {
    const first = pos.length / 3;
    for (const [i, pt] of points.entries()) {
      const c = outline ? black : i < 2 ? a : z;
      pos.push(...pt); colours.push(c.r, c.g, c.b);
      if (outline) edges.push(...border[i]!);
      else edges.push(0, 0);
    }
    indices.push(first, first + 1, first + 2, first, first + 2, first + 3);
  }
  const capital = /^[A-Z]$/u.test(text) && font.bold &&
    (font.family === 'embedded:default' || font.family === 'minecraft:default');
  // 粗体拉宽两边的竖画，保留中央字孔。宽字和中文不挤压中间的细节。
  const weight = !capital || /[MWI]/u.test(text) ? 1 / 3 : text === 'N' ? .38 : .423;
  function horizontal(x: number) {
    const u = (x - l) / (r - l) - .5;
    const k = Math.abs(u);
    return Math.sign(u) * (k < 1 / 6 ? k * (3 - 6 * weight) : .5 - (.5 - k) * 3 * weight);
  }
  function vertical(y: number) {
    const v = .5 - (y - t) / (b - t);
    return 64 * (capital ? v + .045 * Math.sin(4 * Math.PI * v) : v);
  }
  const tint = (v: number) => top.clone().lerp(bottom, Math.pow(.5 - v / 64, .69));
  for (let y = t; y < b; y++) for (let x = l; x < r; x++) {
    if (!ink(x, y)) continue;
    const x0 = horizontal(x), x1 = horizontal(x + 1), y0 = vertical(y), y1 = vertical(y + 1);
    const front: Point[] = [[x0,y0,0],[x1,y0,0],[x1,y1,0],[x0,y1,0]];
    quad(front, tint(y0), tint(y1));
    const open = [!ink(x,y-1), !ink(x+1,y), !ink(x,y+1), !ink(x-1,y)];
    if (!open.some(Boolean)) continue;
    const rear = front.map(([u,v]): Point => [u,v,-1]);
    quad(front, black, black, true);
    quad(rear, black, black, true);
    for (let j = 0; j < 4; j++) {
      if (!open[j]) continue;
      const next = (j + 1) % 4;
      quad([front[j]!, front[next]!, rear[next]!, rear[j]!], side, dark);
    }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(pos), 3));
  geo.setAttribute('paint', new THREE.BufferAttribute(new Float32Array(colours), 3));
  geo.setAttribute('edge', new THREE.BufferAttribute(new Float32Array(edges), 2));
  geo.setIndex(indices);
  return geo;
}
