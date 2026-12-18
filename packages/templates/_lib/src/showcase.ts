// 属性卡的 640×360 坐标、可替换物品与着色器平面。相机不动，物件坐标向右、向下为正。
import type { SetupContext } from '@allay/template-sdk';
import { createGui, fontOf, str } from './gui-kit';
import { recipeClock } from './recipe-grid';
import type { RefSegments } from './ref-track';

type Three = SetupContext['THREE'];
type Node = InstanceType<Three['Object3D']>;
type Uniforms = Record<string, { value: unknown }>;
export function showcase(ctx: SetupContext, seg: RefSegments, width = 640, height = 360) {
  const { THREE, stage, params } = ctx;
  const gui = createGui(ctx, 1);
  const fit = Math.min(stage.width / width, stage.height / height);
  gui.root.scale.setScalar(fit);
  const clock = recipeClock(ctx, seg);
  const owned: { dispose(): void }[] = [];
  const keep = <T extends { dispose(): void }>(value: T) => (owned.push(value), value);
  function group(x: number, y: number, z = 0, parent: Node = gui.root) {
    const g = new THREE.Group();
    parent.add(g);
    g.position.set(x, -y, z);
    return g;
  }
  function plane(parent: Node, w: number, h: number, z: number, fragmentShader: string, uniforms: Uniforms, mask = false) {
    const mat = keep(new THREE.ShaderMaterial({ uniforms, fragmentShader, transparent: !mask, colorWrite: !mask,
      depthWrite: mask, vertexShader: `varying vec2 screen;
        void main(){screen=vec2(uv.x,1.-uv.y);gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}` }));
    const mesh = new THREE.Mesh(keep(new THREE.PlaneGeometry(w, h)), mat);
    mesh.position.z = z;
    if (mask) mesh.renderOrder = -500;
    parent.add(mesh);
    return mesh;
  }
  function backdrop(fragmentShader: string, uniforms: Uniforms, mask = false) {
    return plane(gui.root, stage.width / fit, stage.height / fit, (mask ? 1800 : -1800) / fit, fragmentShader, {
      ...uniforms, aspect: { value: stage.aspect },
    }, mask);
  }
  function label(parent: Node, key: string, x: number, y: number, size: number, maxWidth: number, color: string,
    align: 'left' | 'center' | 'right' = 'center', text = str(params[key], ''), fontKey = `${key}Font`) {
    const line = ctx.text.create({ text: text.trim() || ' ', color, font: fontOf(params[fontKey]), align: align === 'left' || align === 'right' ? align : 'center', size });
    const holder = group(x, y, 2, parent);
    holder.add(line.object);
    line.object.scale.setScalar(Math.min(1, maxWidth / Math.max(1, line.width)));
    return { holder, line };
  }
  async function item(parent: Node, key: string, size: number, glint = false) {
    const id = str(params[key], '').trim();
    const handle = id ? await ctx.resources.item(id, { optional: true }) : null;
    const holder = group(0, 0, 0, parent);
    if (handle) {
      const model = handle.single({ view: 'gui', glint });
      model.scale.setScalar(size);
      holder.add(model);
    } else if (id) {
      label(holder, key, 0, 0, size / 13, size, '#F3E9CC', 'center', '?', 'font');
    }
    return holder;
  }
  return { ...clock, ...gui, fit, keep, group, plane, backdrop, label, item,
    dispose() { for (const obj of owned) obj.dispose(); },
  };
}
