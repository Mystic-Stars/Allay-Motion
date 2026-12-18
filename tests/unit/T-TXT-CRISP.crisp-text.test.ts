// T-TXT-CRISP：按输出像素取样的文字（ctx.text.create 的 crisp，docs/04-templates.md 4.5；batch-1-review R-12）。
// 引擎在 2×2 超采样里渲染，字边落在半个输出像素上时平均成半透明；crisp 让一个输出像素的子样本取同一个 texel。
// 这里核对材质的改动（着色器替换、共用的 uniform、程序缓存键）不碰贴图和几何；像素级的是 T-TXT-CRISP-ENG（tests/engine/m2.spec.ts）。
import { createRequire } from 'node:module';
import { pathToFileURL } from 'node:url';
import { describe, expect, it } from 'vitest';
import type { SetupContext } from '../../packages/template-sdk/src/index';
import { makeCrisp, textObjectFrom } from '../../packages/engine/src/text';
import { outputPixelUniform, SUPERSAMPLE } from '../../packages/engine/src/pipeline';

// three 从引擎包解析（同 T-ITEM-GUI），和引擎代码用同一份模块
const THREE = (await import(pathToFileURL(createRequire(new URL('../../packages/engine/package.json', import.meta.url)).resolve('three')).href)) as SetupContext['THREE'];
type Obj = InstanceType<SetupContext['THREE']['Object3D']>;
type Mesh = InstanceType<SetupContext['THREE']['Mesh']>;
type Basic = InstanceType<SetupContext['THREE']['MeshBasicMaterial']>;
type Renderer = InstanceType<SetupContext['THREE']['WebGLRenderer']>;

function text() {
  const tex = new THREE.DataTexture(new Uint8Array([255, 255, 255, 255]), 1, 1);
  const geometry = new THREE.PlaneGeometry(1, 1);
  return { text: textObjectFrom(tex, geometry, 1, 1), tex, geometry };
}

const materialOf = (o: Obj) => (o.children[0] as Mesh).material as Basic;

describe('T-TXT-CRISP 按输出像素取样', () => {
  it('T-TXT-CRISP-1 换掉 map 的取样，挂上共用的输出像素 uniform；程序缓存键单独一个', () => {
    const { text: t, tex, geometry } = text();
    const before = Array.from(geometry.getAttribute('position').array);
    makeCrisp(t);
    const m = materialOf(t.object);
    const shader = { uniforms: {} as Record<string, { value: unknown }>, vertexShader: THREE.ShaderLib.basic.vertexShader, fragmentShader: THREE.ShaderLib.basic.fragmentShader };
    m.onBeforeCompile(shader as unknown as Parameters<typeof m.onBeforeCompile>[0], undefined as unknown as Renderer);
    expect(shader.fragmentShader).not.toContain('#include <map_fragment>');
    expect(shader.fragmentShader).toContain('uniform float uAllayOutputPixel;');
    expect(shader.fragmentShader).toContain('dFdx( vMapUv )');
    expect(shader.uniforms.uAllayOutputPixel).toBe(outputPixelUniform);
    expect(outputPixelUniform.value).toBe(SUPERSAMPLE);
    expect(m.customProgramCacheKey()).toBe('allay-text-crisp');
    // 贴图、几何不变
    expect(m.map).toBe(tex);
    expect(Array.from(geometry.getAttribute('position').array)).toEqual(before);
  });

  it('T-TXT-CRISP-2 不开 crisp 的文字材质照旧（没有 onBeforeCompile 的改动）', () => {
    const { text: t } = text();
    const m = materialOf(t.object);
    const shader = { uniforms: {}, vertexShader: 'v', fragmentShader: '#include <common>\n#include <map_fragment>' };
    m.onBeforeCompile(shader as unknown as Parameters<typeof m.onBeforeCompile>[0], undefined as unknown as Renderer);
    expect(shader.fragmentShader).toBe('#include <common>\n#include <map_fragment>');
    expect(m.customProgramCacheKey()).not.toBe('allay-text-crisp');
  });
});
