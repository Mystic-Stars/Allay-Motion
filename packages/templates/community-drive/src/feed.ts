import { str } from '../../_lib/src/gui-kit';
import type { Drawing, Node } from './drawing';
import type { Layout, Rect } from './layout';
import { flight, podiumActor } from './players';
import { sky } from './sky';
import { terrain } from './terrain';

// 飘落的装备来自资源模型。距离越近，投影、下落速度及旋转幅度越大。
export const RAIN = {
  count: 11, extent: 448, yStart: -48, farSize: 5.4, nearSize: 23,
  farSpeed: 1.1, nearSpeed: 4.8, turn: 0.084, sway: 10,
} as const;

export function dropAt(f: number, sourceY: number, depth: number) {
  const speed = RAIN.farSpeed + (RAIN.nearSpeed - RAIN.farSpeed) * depth;
  const t = (sourceY + (f - 235) * speed) / RAIN.extent;
  return RAIN.yStart + (t - Math.floor(t)) * RAIN.extent;
}

async function rainfall(d: Drawing, parent: Node) {
  const { ctx } = d;
  const { params, THREE } = ctx;
  const rain = d.group(parent);
  const motions = await Promise.all(Array.from({ length: 7 }, async (_, slot) => {
    const id = str(params[`drop${slot + 1}`], '');
    const handle = id ? await ctx.resources.item(id, { optional: true }) : null;
    if (!handle) return null;
    const object = handle.single({ view: 'model', glint: false });
    const random = ctx.random(`shower-${slot}`);
    const drops = Array.from({ length: RAIN.count }, (_, i) => {
      const depth = random.next() ** 2;
      const origin = (i + random.next()) * 640 / RAIN.count;
      const x = slot === 0 && i === 1 ? 137 : origin;
      const y = slot === 0 && i === 1 ? 32 : random.range(0, RAIN.extent);
      return { x, y, depth, angle: random.range(-Math.PI, Math.PI),
        size: RAIN.farSize + (RAIN.nearSize - RAIN.farSize) * depth };
    });
    // 一个物品可能有多个子网格，按原局部变换分别做实例，保留材质与侧壁。
    const batches: { mesh: InstanceType<typeof THREE.InstancedMesh>; local: InstanceType<typeof THREE.Matrix4> }[] = [];
    function visit(child: Node, base: InstanceType<typeof THREE.Matrix4>) {
      if (!child.visible) return;
      if (child.matrixAutoUpdate) child.updateMatrix();
      const local = new THREE.Matrix4().copy(base).multiply(child.matrix);
      if (child instanceof THREE.Mesh) {
        const mesh = d.keep(new THREE.InstancedMesh(child.geometry, child.material, drops.length));
        mesh.frustumCulled = false;
        rain.add(mesh);
        batches.push({ mesh, local });
      }
      for (const next of child.children) visit(next, local);
    }
    visit(object, new THREE.Matrix4());
    const temp = new THREE.Object3D();
    const transform = new THREE.Matrix4();
    return (f: number) => {
      drops.forEach((drop, i) => {
        const angle = drop.angle + (f - 235) * RAIN.turn * (drop.depth + .72);
        const x = drop.x + RAIN.sway * Math.sin(angle / 4);
        const y = dropAt(f, drop.y, drop.depth);
        temp.position.set(x, -y, -132 + drop.depth * 148);
        temp.scale.setScalar(drop.size);
        temp.rotation.set(.28 * Math.sin(angle), angle, .46 * Math.cos(angle * .35));
        temp.updateMatrix();
        for (const batch of batches) batch.mesh.setMatrixAt(i, transform.copy(temp.matrix).multiply(batch.local));
      });
      for (const batch of batches) batch.mesh.instanceMatrix.needsUpdate = true;
    };
  }));
  return (f: number) => {
    rain.visible = f >= 235;
    if (rain.visible) for (const update of motions) update?.(f);
  };
}

export async function liveFeed(d: Drawing, root: Node, _layout: Layout) {
  // 合成自身的边缘即直播窗口边界，云、人物和雨幕一起裁切。窄屏保留画面中心的采样密度。
  const density = Math.min(3, d.ctx.stage.width / 360, d.ctx.stage.height / 360);
  const layer = d.ctx.compositions.create({ width: 640 * density, height: 360 * density });
  const screen = d.group(layer.scene, -320 * density, -180 * density);
  screen.scale.setScalar(density);
  const preview = str(d.ctx.params.cover, '');
  const image = preview ? await d.ctx.resources.texture(preview, { optional: true, filter: 'linear' }) : null;
  const update: ((f: number) => void)[] = [];
  if (image) {
    const cover = d.plane(screen, 640, 360, `
      uniform sampler2D cover;
      void main(){
        vec2 ratio = vec2(textureSize(cover,0))/extent;
        vec2 uv = (p/extent-.5)*min(ratio.x,ratio.y)/ratio;
        gl_FragColor=texture2D(cover, vec2(.5+uv.x,.5-uv.y));
      }`, { cover: { value: image } }, -60, 0);
    cover.position.set(320, -180, 0);
  } else {
    update.push(sky(d, screen), ...await Promise.all([
      terrain(d, screen), flight(d, screen), podiumActor(d, screen), rainfall(d, screen),
    ]));
  }
  root.add(layer.object);
  layer.object.renderOrder = 10;
  return (f: number, viewport: Rect) => {
    layer.object.position.set(viewport.x + viewport.width / 2, -viewport.y - viewport.height / 2, 2);
    layer.object.scale.setScalar(viewport.width / layer.width);
    for (const draw of update) draw(f);
  };
}
