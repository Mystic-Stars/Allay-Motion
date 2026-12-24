import { describe, expect, it } from 'vitest';
import { StructureView, type ViewCamera } from '../../packages/engine/src/structure-view';

// 结构编辑器视口的相机（docs/structures.md 13.3）：没建渲染器时 setCamera 只摆相机，不画

const camera = (view: StructureView) => (view as unknown as { camera: { matrixWorld: { elements: number[] } } }).camera;

/** 相机实际看的方向（世界矩阵第三列取反） */
function direction(view: StructureView): number[] {
  const e = camera(view).matrixWorld.elements;
  return [-e[8]!, -e[9]!, -e[10]!];
}

function expected(cam: ViewCamera): number[] {
  const d = cam.target.map((v, i) => v - cam.position[i]!);
  const l = Math.hypot(...d);
  return d.map((v) => v / l);
}

describe('T-STR-ED-11 视口相机', () => {
  it.each(['persp', 'ortho'] as const)('一次跳到很远的位置，朝向当场就对（%s）', (mode) => {
    const view = new StructureView();
    const cams: ViewCamera[] = [
      { mode, position: [0, 10, 0], target: [0, 0, 40], fov: 35, orthoHeight: 10 },
      { mode, position: [300, 80, -120], target: [310, 60, 0], fov: 35, orthoHeight: 10 },
      { mode, position: [-50, 5, 200], target: [-90, 5, 200], fov: 35, orthoHeight: 10 },
    ];
    for (const cam of cams) {
      view.setCamera(cam);
      direction(view).forEach((v, i) => expect(v).toBeCloseTo(expected(cam)[i]!, 6));
      expect(camera(view).matrixWorld.elements.slice(12, 15)).toEqual([...cam.position]);
    }
  });
});
