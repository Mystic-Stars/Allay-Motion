// 动画原始合成通道。使用这一时刻已经摆好的镜头、物体、粒子和贴图，不读取或估算成片的颜色。
import type { RenderPassRequest } from '@allay/template-sdk';
import { Mesh, NormalBlending, type Camera, type Material, type Object3D, type Scene, type WebGLRenderer } from 'three';
import { litKindOf, type LightRig } from './lighting';
import { drawsLines } from './look-lines';

interface View { scene: Scene; camera: Camera }

/** 每层可能有多组实例或碎块。读取建场时的占位容器，即使这一帧还没有装入模型，也知道请求是否合法。 */
export function passObjects(scene: Scene, pass: RenderPassRequest) {
  const geometry = new Set<Object3D>();
  const selected = new Set<Object3D>();
  const requested = new Set('layers' in pass ? pass.layers : []);
  const found = new Set<string>();
  for (const root of scene.children) {
    const fx: unknown = root.userData.allayPassFx;
    const layer: unknown = root.userData.allayPassLayer;
    if (typeof layer === 'string' && fx === undefined) geometry.add(root);
    const id = pass.kind === 'fx' ? fx : fx === undefined ? layer : null;
    if (typeof id === 'string' && requested.has(id)) {
      found.add(id);
      selected.add(root);
    }
  }
  if (found.size !== requested.size || (pass.kind !== 'fx' && !geometry.size)) throw new Error('render pass: no matching layers in this scene');
  return { geometry, selected };
}

/** 临时隐去其他图层，不改文档和动画状态。渲染失败时也恢复，后续取样不能继承这一遍的选择。 */
function isolate(scene: Scene, keep: Set<Object3D>, draw: () => void): void {
  const hidden = scene.children.filter((o) => o.visible && !keep.has(o));
  const background = scene.background;
  try {
    scene.background = null;
    for (const o of hidden) o.visible = false;
    draw();
  } finally {
    for (const o of hidden) o.visible = true;
    scene.background = background;
  }
}

/** 镂空仍由原材质裁剪，半透明外壳与线稿一样按最前表面取深度。光晕、附魔等叠加材质没有独立表面。 */
function surfaces(roots: Set<Object3D>, draw: () => void): void {
  const disabled = new Set<Material>();
  const changed = new Set<Material>();
  try {
    for (const root of roots) root.traverseVisible((o) => {
      if (!(o instanceof Mesh)) return;
      const list = (Array.isArray(o.material) ? o.material : [o.material]) as Material[];
      // 一个方块的六个面和侧面叠层可能共用网格，只停用不参与的材质组。
      for (const m of list) {
        if (!m.visible) continue;
        if (litKindOf(m)?.kind !== 'surface' || !drawsLines(m)) {
          disabled.add(m);
          m.visible = false;
        } else if (!m.depthWrite) {
          changed.add(m);
          m.depthWrite = true;
        }
      }
    });
    draw();
  } finally {
    for (const m of changed) m.depthWrite = false;
    for (const m of disabled) m.visible = true;
  }
}

/** 三维场景。遮罩和特效先让全部几何写深度，再清掉颜色，只画所选图层。 */
export function drawScenePass(renderer: WebGLRenderer, view: View, rig: LightRig, pass: RenderPassRequest, objects: ReturnType<typeof passObjects>): void {
  const { geometry, selected } = objects;
  const { scene, camera } = view;
  const draw = () => renderer.render(scene, camera);
  if (pass.kind === 'depth') rig.setRenderPass('depth', pass.near, pass.far);
  else rig.setRenderPass(pass.kind === 'normal' ? 'normal' : 'mask');
  surfaces(geometry, () => {
    isolate(scene, geometry, draw);
    if (pass.kind === 'mask' || pass.kind === 'fx') {
      renderer.clear(true, false, false);
      isolate(scene, selected, draw);
    }
  });
}

/** 平面特效可以位于根场景或任意离屏合成。保留该合成实际使用的镜头。 */
export function drawFlatEffect(renderer: WebGLRenderer, views: View[], pass: Extract<RenderPassRequest, { kind: 'fx' }>): void {
  const matches = views.filter(({ scene }) => scene.userData.allayPassScene === undefined && scene.children.some((o) => o.userData.allayPassFx === pass.layers[0]));
  if (matches.length !== 1) throw new Error('render pass: no unique flat effect');
  const { scene, camera } = matches[0]!;
  const { selected } = passObjects(scene, pass);
  const blends = new Map<Material, Material['blending']>();
  try {
    // 正片叠底需要下层画面。独立输出给出特效原色，合回去时再选正片叠底。
    for (const root of selected) root.traverse((o) => {
      if (!(o instanceof Mesh)) return;
      for (const m of (Array.isArray(o.material) ? o.material : [o.material]) as Material[]) {
        if (m.userData.blend !== 'multiply' || blends.has(m)) continue;
        blends.set(m, m.blending);
        m.blending = NormalBlending;
      }
    });
    isolate(scene, selected, () => renderer.render(scene, camera));
  } finally {
    for (const [m, blending] of blends) m.blending = blending;
  }
}
