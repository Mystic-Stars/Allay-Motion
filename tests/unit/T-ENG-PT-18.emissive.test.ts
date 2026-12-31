// 高质量渲染里实体的发光层（docs/path-tracing.md）：按贴图的透明度叠在本体上，全透明的地方露出本体。
import { createRequire } from 'node:module';
import { pathToFileURL } from 'node:url';
import { describe, expect, it } from 'vitest';
import { createEntityModel } from '../../packages/engine/src/entity';
import type { EntityModelDef, ModelLayer } from '../../packages/engine/src/entity-models';
import { LightState } from '../../packages/engine/src/lighting';
import { buildTraceScene } from '../../packages/engine/src/path-trace/scene';
import type { SetupContext } from '../../packages/template-sdk/src/index';

const THREE = (await import(pathToFileURL(createRequire(new URL('../../packages/engine/package.json', import.meta.url)).resolve('three')).href)) as SetupContext['THREE'];
type Physical = InstanceType<typeof THREE.MeshPhysicalMaterial>;

const BOX = [{ uv: [0, 0], from: [-8, -8, -8], size: [16, 16, 16] }] as const;
const glow = (opacity?: ModelLayer['opacity']): ModelLayer => ({ texture: 'test:glow', texSize: [64, 32], kind: 'emissive', boxes: { body: BOX }, ...(opacity && { opacity }) });
const def = (layers: ModelLayer[]): EntityModelDef => ({ id: 'test:glowing', texSize: [64, 32], variants: { default: 'test:body' }, space: { kind: 'raw' }, parts: [{ name: 'body', pivot: [0, 0, 0], boxes: BOX }], layers, controls: {} });
/** 纯色贴图；alpha 是左右两半的不透明度 */
const texture = (color: number[], alpha: [number, number]) => new THREE.DataTexture(Uint8Array.from({ length: 64 * 32 * 4 }, (_, i) => (i % 4 < 3 ? color[i % 4]! : alpha[(i >> 2) % 64 < 32 ? 0 : 1])), 64, 32);

/** 边长 200 的实体换成追踪场景：每个网格的材质、比本体高出多少（以一格为单位） */
function traced(layers: ModelLayer[]) {
  const model = createEntityModel(def(layers), texture([200, 100, 50], [255, 255]), { layers: layers.map((layer) => ({ layer, texture: texture([0, 255, 255], [0, 128]) })) });
  model.object.scale.setScalar(200);
  const source = new THREE.Scene();
  source.add(model.object);
  const { scene } = buildTraceScene(source, new THREE.PerspectiveCamera(), new LightState(), null, new THREE.DataTexture(new Uint8Array(4), 1, 1), 100, 100, 1);
  const out: { material: Physical; out: number }[] = [];
  scene.traverse((o) => {
    if (!(o instanceof THREE.Mesh)) return;
    const g = o.geometry as InstanceType<typeof THREE.BufferGeometry>;
    g.computeBoundingBox();
    const b = g.boundingBox!;
    out.push({ material: o.material as Physical, out: ((b.max.x - b.min.x) / 200 - 1) / 2 });
  });
  return out;
}

describe('T-ENG-PT-18 高质量渲染：实体的发光层', () => {
  it('发光层按贴图的透明度穿过去，不是盖住本体的黑壳；本体照旧不透明', () => {
    const [body, layer] = traced([glow()]);
    expect([body!.material.transparent, body!.material.opacity]).toEqual([false, 1]);
    const m = layer!.material;
    expect(m.color.toArray()).toEqual([0, 0, 0]);
    expect(m.emissive.toArray()).toEqual([1, 1, 1]);
    expect(m.emissiveMap).toBe(m.map);
    // 库只有在 transparent 或 alphaTest > 0 时才看贴图的 alpha；半透明的像素不能被阈值切掉
    expect([m.transparent, m.alphaTest, m.opacity]).toEqual([true, 0, 1]);
    expect(traced([glow(() => 0.25)])[1]!.material).toMatchObject({ transparent: true, alphaTest: 0, opacity: 0.25 });
  });

  it('和本体同一个形状的几层依次抬高，光线穿过上面一层还碰得到下面一层', () => {
    const heights = traced([glow(), glow(() => 0.5)]).map((m) => m.out);
    expect(heights[0]).toBeCloseTo(0, 6);
    // 和方块的叠加层一样每层 0.002 格，朝外
    expect(heights[1]).toBeCloseTo(0.002, 5);
    expect(heights[2]).toBeCloseTo(0.004, 5);
  });
});
