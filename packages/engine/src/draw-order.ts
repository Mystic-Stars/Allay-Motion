// 三维场景里几个面离镜头一样远时谁后画。Three.js 最后按材质、物体的编号排，编号是建出来的先后；
// 图层用到才装（docs/02-engine.md 2.14）以后，先后取决于先看哪一段，预览和导出就可能不一样。
// 模板给物体写了 userData.rank 的，先比它。都没写时和 Three.js 原来的排法一样。
import type { RenderItem, WebGLRenderer } from 'three';

const rank = (item: RenderItem): number => (item.object.userData.rank as number | undefined) ?? 0;

function opaque(a: RenderItem, b: RenderItem): number {
  return a.groupOrder - b.groupOrder || a.renderOrder - b.renderOrder || rank(a) - rank(b) || a.material.id - b.material.id || a.z - b.z || a.id - b.id;
}

function transparent(a: RenderItem, b: RenderItem): number {
  return a.groupOrder - b.groupOrder || a.renderOrder - b.renderOrder || b.z - a.z || rank(a) - rank(b) || a.id - b.id;
}

export function useStableOrder(renderer: WebGLRenderer): void {
  renderer.setOpaqueSort(opaque);
  renderer.setTransparentSort(transparent);
}
