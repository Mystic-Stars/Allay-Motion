import type { ItemHandle, SetupContext } from '@allay/template-sdk';
import { rgbOf } from '../../_lib/src/gui-kit';
import { bladeAt } from './layout';

type Material = InstanceType<SetupContext['THREE']['Material']>;

// 只读取真实模型的挤出侧壁。前后两张带 alpha 的面片包含透明边距，不能当成剑长。
export function bladeModel(ctx: SetupContext, handle: ItemHandle) {
  const { THREE, scene } = ctx;
  const pivot = new THREE.Group();
  const turn = new THREE.Group();
  const model = handle.single({ view: 'model' });
  scene.add(pivot);
  pivot.add(turn);
  turn.add(model);
  model.rotation.z = Math.PI / 4;
  model.scale.z = 1.38;
  const sweep = { value: 0 };
  const lamp = { value: new THREE.Color(rgbOf(ctx.params.bladeColor, '#FF142D')) };
  const materials = new Set<Material>();
  let hi = -Infinity, lo = Infinity;
  model.traverse(node => {
    if (!(node instanceof THREE.Mesh)) return;
    const pos = node.geometry.getAttribute('position');
    // 一个侧壁四边形同时有正面和背面的 z 值。
    if (pos) for (let i = 0; i + 3 < pos.count; i += 4) {
      if (pos.getZ(i) === pos.getZ(i + 2)) continue;
      for (let j = i; j < i + 4; j++) {
        const y = (pos.getX(j) + pos.getY(j)) * Math.SQRT1_2;
        hi = Math.max(hi, y);
        lo = Math.min(lo, y);
      }
    }
    for (const mat of Array.isArray(node.material) ? node.material : [node.material]) {
      if (!(mat instanceof THREE.MeshBasicMaterial) || materials.has(mat)) continue;
      materials.add(mat);
      const key = mat.customProgramCacheKey();
      const before = mat.onBeforeCompile.bind(mat);
      mat.customProgramCacheKey = () => key + '|readout-metal';
      mat.onBeforeCompile = (...[shader, renderer]: Parameters<Material['onBeforeCompile']>) => {
        before(shader, renderer);
        shader.uniforms.bladeTint = lamp;
        shader.uniforms.bladeSweep = sweep;
        shader.vertexShader = 'varying float bladeAxis;\n' + shader.vertexShader.replace('#include <begin_vertex>',
          '#include <begin_vertex>\n bladeAxis = (position.x+position.y)*.70710678;');
        shader.fragmentShader = 'varying float bladeAxis; uniform vec3 bladeTint; uniform float bladeSweep;\n'
          + shader.fragmentShader.replace('#include <opaque_fragment>', `
          #include <opaque_fragment>
          float luma=dot(gl_FragColor.rgb,vec3(.2126,.7152,.0722));
          float gleam=1.-smoothstep(.02,.2,abs(bladeAxis-bladeSweep));
          vec3 lit=bladeTint*(.035+1.35*luma)+vec3(.31,.19,.17)*smoothstep(.47,.91,luma);
          gl_FragColor.rgb=lit+gleam*(.32*bladeTint+vec3(.085,.064,.051));
        `);
      };
    }
  });
  if (!(hi > lo)) { hi = .65; lo = -.65; }
  model.position.y = -hi;
  return (f: number, visible: boolean, fit: number, yaw: number) => {
    const p = bladeAt(f);
    pivot.visible = visible;
    pivot.position.set((p.x * 1.5 - 480) * fit, (270 - p.y * 1.5) * fit, 0);
    pivot.rotation.z = -p.tilt;
    pivot.scale.setScalar(1.5 * fit * p.length / (hi - lo));
    turn.rotation.y = yaw * Math.PI / 180;
    sweep.value = p.sweep;
  };
}
