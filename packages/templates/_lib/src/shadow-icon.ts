// 物品和硬边投影独立于资源栈的共享材质。偏移量以图标边长为单位，随图标一同缩放。
import type { SetupContext } from '@allay/template-sdk';
import { str } from './gui-kit';

type Three = SetupContext['THREE'];
type Material = InstanceType<Three['Material']>;

export async function shadowIcon(ctx: SetupContext, key: string, mark: string, offset: number, strength: number) {
  const { THREE } = ctx;
  const id = str(ctx.params[key], '').trim();
  const handle = id ? await ctx.resources.item(id, { optional: true }) : null;
  const root = new THREE.Group();
  const layers: { material: Material; opacity: number }[] = [];
  const number = handle ? null : ctx.text.create({ text: mark, size: 0.09, align: 'center', color: '#FFFFFF', font: { family: 'embedded:default', shadow: true } });
  if (number) root.add(number.object);
  if (handle) {
    for (const shadow of [true, false]) {
      const item = handle.single({ view: 'gui', glint: false });
      // 只给当前实例换材质。没有可投影贴图的特效层不参与投影。
      const copy = (m: Material) => {
        if (!shadow && !(m instanceof THREE.MeshBasicMaterial)) return m;
        const map = m instanceof THREE.MeshBasicMaterial ? m.map : null;
        const material = new THREE.MeshBasicMaterial({
          color: !shadow && m instanceof THREE.MeshBasicMaterial ? m.color : 0x000000,
          map, side: m.side, vertexColors: !shadow && m.vertexColors,
          transparent: true, alphaTest: 0.001, depthWrite: !shadow && m.depthWrite,
        });
        material.visible = m.visible && (!shadow || !!map);
        material.opacity = shadow ? strength : m.opacity;
        layers.push({ material, opacity: material.opacity });
        return material;
      };
      item.traverse((o) => {
        if (!(o instanceof THREE.Mesh)) return;
        o.material = Array.isArray(o.material) ? o.material.map(copy) : copy(o.material);
        o.renderOrder = shadow ? 1 : 2;
      });
      const group = new THREE.Group();
      group.add(item);
      if (shadow) group.position.set(offset, -offset, -0.1);
      root.add(group);
    }
  }
  return {
    root,
    fade(alpha: number) {
      number?.setOpacity(alpha);
      for (const layer of layers) layer.material.opacity = layer.opacity * alpha;
    },
    dispose() { for (const layer of layers) layer.material.dispose(); },
  };
}
