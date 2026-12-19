import type { SetupContext } from '@allay/template-sdk';
import type { extrudedTitle } from '../../_lib/src/extruded-title';

type Row = ReturnType<typeof extrudedTitle>;

// 倒角字的横画偏细。只挤压内部坐标，外框和孔洞的连接关系不变。
export function press(n: number) {
  const v = Math.abs(n);
  if (v >= 1) return n;
  return Math.sign(n) * (v < 5 / 7 ? v * .77 : .55 + (v - 5 / 7) * 1.575);
}

export function finishRow(ctx: SetupContext, row: Row, unit: number, glint: { value: number },
  height: number, depth: number, heavy: boolean, small: boolean) {
  const { THREE } = ctx;
  const patched = new Set<InstanceType<typeof THREE.Material>>();
  row.group.rotation.x = -.21;
  for (const { object, center } of row.letters) {
    for (const part of object.children) {
      part.matrixAutoUpdate = false;
      part.matrix.elements[4] = -center * (small ? .0022 : .00175);
      if (!(part instanceof THREE.Mesh)) continue;
      if (heavy) {
        const p = part.geometry.getAttribute('position');
        if (!p) throw new Error('字形缺少顶点位置');
        for (let j = 0; j < p.count; j++) {
          // 背面的下沉量要先扣掉，使前后沿完全对应。
          const dy = p.getZ(j) < -depth / 2 ? -.79 * depth : 0;
          p.setXYZ(j, p.getX(j), press((p.getY(j) - dy) * 2 / height) * height / 2 + dy, p.getZ(j));
        }
      }
      const m = part.material;
      if (!(m instanceof THREE.MeshBasicMaterial) || patched.has(m)) continue;
      patched.add(m);
      const key = m.customProgramCacheKey();
      m.customProgramCacheKey = () => key + '|fault-light';
      m.onBeforeCompile = (shader) => {
        shader.uniforms.faultUnit = { value: unit };
        shader.uniforms.faultX = glint;
        shader.uniforms.faultGain = { value: small ? .09 : .47 };
        shader.vertexShader = 'varying vec2 faultPoint;\n' + shader.vertexShader.replace(
          '#include <project_vertex>',
          '#include <project_vertex>\nfaultPoint = (modelMatrix * vec4(transformed, 1.)).xy;',
        );
        shader.fragmentShader = /* glsl */ `
          varying vec2 faultPoint;
          uniform float faultUnit;
          uniform float faultX;
          uniform float faultGain;
        ` + shader.fragmentShader.replace('#include <color_fragment>', /* glsl */ `
          #include <color_fragment>
          vec2 p = faultPoint / faultUnit;
          float d = p.x + 320. - faultX - .68 * (p.y + 10.);
          float band = exp(-d * d / 535.);
          diffuseColor.rgb = mix(diffuseColor.rgb, vec3(1.), band * faultGain);
        `);
      };
    }
  }
}
