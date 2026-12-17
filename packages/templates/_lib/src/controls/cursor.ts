import type { SetupContext } from '@allay/template-sdk';

// 按钮与指针分开缩放。尖端是指针的局部原点，按压时不随文字宽度漂移。
export function cursor(ctx: SetupContext) {
  const { THREE } = ctx;
  const shape = new THREE.BufferGeometry();
  const points = [0, 0, 0, 0, -33, 0, 8, -26, 0, 13, -37, 0, 19, -34, 0, 14, -24, 0, 24, -24, 0];
  shape.setAttribute('position', new THREE.BufferAttribute(new Float32Array(points), 3));
  shape.setIndex([0, 1, 2, 0, 2, 5, 0, 5, 6, 2, 3, 4, 2, 4, 5]);
  const root = new THREE.Group();
  const inks = [0x080808, 0xffffff].map((color, i) => {
    const material = new THREE.MeshBasicMaterial({ color, transparent: true, depthWrite: false });
    const mesh = new THREE.Mesh(shape, material);
    if (i) {
      mesh.position.set(2.2, -5.1, 0.1);
      mesh.scale.set(0.725, 0.735, 1);
    }
    root.add(mesh);
    return material;
  });
  return {
    root,
    update(p: { x: number; y: number; scale: number; alpha: number }) {
      root.visible = p.alpha > 0 && p.scale > 0;
      root.position.set(p.x - 320, 180 - p.y, 5);
      root.scale.setScalar(p.scale);
      for (const ink of inks) ink.opacity = p.alpha;
    },
    dispose() { shape.dispose(); for (const ink of inks) ink.dispose(); },
  };
}
