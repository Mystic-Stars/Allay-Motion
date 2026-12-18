// 展板的几何大写字，坐标按 10 单位字高。斜角 A、折线 W 和开口 P 分别排版。
import type { SetupContext } from '@allay/template-sdk';

const paths: Record<string, [number, string]> = {
  A: [9, '0,10 7.4,0 7.4,10 3.6,5.2'],
  B: [7, '1,10 1,0 7,0 4,4.8 7,10 1,10'],
  D: [8, '1,0 1,10 4,10 6.6,8.6 7.5,6.4 7.5,3.6 6.6,1.4 4,0 1,0'],
  E: [6, '6,0 1,0 1,10 6.6,10/1,5 5.4,5'],
  G: [9, '8,1.5 6.5,.3 4.5,0 2,1 1,2.5 .6,5 1,7.5 2,9 4.5,10 6.5,9.6 8.4,8.5 8.4,5.5 5,5.5'],
  H: [8, '.8,0 .8,10/.8,5 7.2,5/7.2,0 7.2,10'],
  I: [2, '1,0 1,10'], L: [6, '1,0 1,10 6,10'],
  M: [13, '0,10 6,0 6,8 12,0 12,10'], N: [9, '1,10 1,0 8,10 8,0'],
  O: [10, '5,0 3,.4 1.5,1.5 .5,3 .2,5 .5,7 1.5,8.5 3,9.6 5,10 7,9.6 8.5,8.5 9.5,7 9.8,5 9.5,3 8.5,1.5 7,.4 5,0'],
  P: [8, '1,10 1,0 8,0 4,5.5'], R: [8, '1,10 1,0 8,0 4,5.5 8,10'],
  S: [7, '6.2,1.4 5,.4 3.4,0 1.9,.3 .8,1.4 .7,2.6 1.3,3.6 5.9,6.2 6.5,7.4 6,9 4.5,10 2,9.8 .4,8.2'],
  U: [9, '1,0 1,7 1.5,8.5 3,9.7 4.5,10 6,9.7 7.5,8.5 8,7 8,0'],
  V: [10, '0,0 5,10 10,0'], W: [15, '0,0 7.1,10 7.1,0 14.2,10 14.2,0'],
  Y: [9, '0,0 4.5,5.5 9,0/4.5,5.5 4.5,10'], "'": [2, '1,0 1,2.8'], ' ': [3, '']
};

export function displayLine(ctx: SetupContext, text: string, height: number, width: number, color: string) {
  const { THREE } = ctx;
  const letters = Array.from(text);
  if (!letters.length || letters.some(c => !paths[c])) return null;
  const object = new THREE.Group();
  let cursor = 0;
  const glyphs = letters.map(c => {
    const [advance, strokes] = paths[c]!;
    const vertices: number[] = [];
    const add = (x: number, y: number) => vertices.push(x - advance / 2, 5 - y, 0);
    for (const path of strokes.split('/')) {
      if (!path) continue;
      const points = path.split(' ').map(p => p.split(',').map(Number));
      for (let i = 1; i < points.length; i++) {
        const [x = 0, y = 0] = points[i - 1]!;
        const [u = 0, v = 0] = points[i]!;
        const dx = u - x, dy = v - y;
        const r = .89 / Math.hypot(dx, dy);
        const a = dy * r, b = -dx * r;
        // 相邻段少量交叠，斜笔末端用水平切口。
        const end = (px: number, py: number, sign: number, side: number) => {
          const cut = (py === 0 || py === 10) && Math.abs(dy) > 4;
          if (cut) add(px + side * .89 / (dy * r) * .89, py === 0 ? -.7 : 10.7);
          else add(px + side * a - sign * b * .46, py + side * b + sign * a * .46);
        };
        end(x, y, -1, 1); end(x, y, -1, -1); end(u, v, 1, 1);
        end(u, v, 1, 1); end(u, v, 1, -1); end(x, y, -1, -1);
      }
    }
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.BufferAttribute(new Float32Array(vertices), 3));
    const material = new THREE.MeshBasicMaterial({ color, side: THREE.DoubleSide, transparent: true, depthWrite: false });
    const mesh = new THREE.Mesh(geometry, material);
    const origin = cursor + advance / 2;
    cursor += advance + .92;
    object.add(mesh);
    return { mesh, material, geometry, origin, advance };
  });
  const length = cursor - .92;
  object.scale.set(Math.min(width / length, height * .105), height / 11.6, 1);
  return {
    object,
    setOpacity(amount: number, progress: number, center = false, fixed = false) {
      const count = progress * glyphs.length;
      let shown = 0;
      for (let i = 0; i < glyphs.length; i++) {
        const { mesh, material, advance } = glyphs[i]!;
        const k = Math.min(1, Math.max(0, count - i));
        mesh.visible = k > 0;
        material.opacity = amount * k;
        mesh.scale.setScalar(center || fixed ? 1 : k);
        shown += k * (advance + .92);
      }
      for (const { mesh, origin } of glyphs) mesh.position.x = origin - (center ? Math.max(0, shown - .92) : length) / 2;
    },
    dispose() {
      for (const { geometry, material } of glyphs) { geometry.dispose(); material.dispose(); }
    }
  };
}
