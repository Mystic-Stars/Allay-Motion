import { createRequire } from 'node:module';
import { pathToFileURL } from 'node:url';
import { expect, it, vi } from 'vitest';
import type { SetupContext } from '../../packages/template-sdk/src/index';
import { dressFeather } from '../../packages/templates/polished-facet/src/feather';
import { sectionAt } from '../../packages/templates/polished-facet/src/layout';

const resolve = createRequire(new URL('../../packages/engine/package.json', import.meta.url)).resolve;
const THREE = await import(pathToFileURL(resolve('three')).href) as SetupContext['THREE'];

it('T-TPL-C128-5 羽尖只在入画和出画时左移，两次过侧面分别补偿厚度', () => {
  expect(sectionAt(22).tip).toBe(-8.5);
  expect(sectionAt(241).tip).toBe(-7);
  expect(sectionAt(32).span).toBeCloseTo(2.05);
  expect(sectionAt(38).depth).toBeCloseTo(1.17);
  expect(sectionAt(225).depth).toBeCloseTo(1.08);
  expect(sectionAt(112)).toEqual({ span: 1.22, depth: 1, tip: 0 });
  for (let n = 29; n <= 236; n++) expect(sectionAt(n).tip).toBe(0);
  for (const f of [22, 37.5, 38, 80, 111, 224, 225, 240.9]) {
    const section = sectionAt(f);
    expect(section.span).toBeGreaterThanOrEqual(1);
    expect(section.depth).toBeGreaterThanOrEqual(1);
    expect(sectionAt(f)).toEqual(section);
  }
});

it('T-TPL-C128-6 羽片和羽轴颜色独立，复用模型贴图和侧壁，不改变共享材质', () => {
  const geometry = new THREE.PlaneGeometry();
  geometry.setAttribute('color', new THREE.Float32BufferAttribute(new Float32Array(12).fill(1), 3));
  const image = new THREE.Texture();
  const source = new THREE.MeshBasicMaterial({ map: image, vertexColors: true });
  const mesh = new THREE.Mesh(geometry, source);
  const rim = mesh.clone();
  const paint = dressFeather({ THREE } as SetupContext, mesh, 0x903868, '#D8921D');
  expect(paint.active).toBe(true);
  expect(rim.material).toBe(source);
  expect(mesh.geometry).toBe(geometry);
  const material = mesh.material as unknown as InstanceType<typeof THREE.ShaderMaterial>;
  expect(material.uniforms.image!.value).toBe(image);
  expect(material.uniforms.blade!.value.getHex()).toBe(0x903868);
  expect(material.uniforms.shaft!.value.getHex()).toBe(0xd8921d);
  paint.facing.value = 0;
  expect(material.uniforms.facing!.value).toBe(0);
  const dispose = vi.spyOn(material, 'dispose');
  const shared = vi.spyOn(image, 'dispose');
  paint.dispose();
  expect(dispose).toHaveBeenCalledOnce();
  expect(shared).not.toHaveBeenCalled();
  image.dispose();
  source.dispose();
  geometry.dispose();
});
