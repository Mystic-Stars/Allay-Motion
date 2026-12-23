import * as THREE from 'three';
import type { Pack } from './programs';
import { ShaderRenderer, WARMUPS } from './render';
import type { Draw } from './scene';
import type { TextureSources } from './textures';

/** 预热遍数够不够：和最多那档的平均差（线性值）。不需要预热的包正好是 0，需要的至少大一个数量级 */
const CONVERGED = 0.0002;

/**
 * 返回需要预热几遍。
 * 有的包能编译，画的时候才失败：附件大小不一、输出对不上，或者 D3D 在画的时候重编译出错、连上下文一起丢掉。
 * 所以先在一次性的小上下文里用每种物体各画一个，画不出来就换 OpenGL 进程。浏览器会缓存编译结果，正式的那次很快。
 */
export function rehearse(pack: Pack, images: TextureSources): number | undefined {
  const width = 256, height = 144;
  const renderer = new THREE.WebGLRenderer({ canvas: new OffscreenCanvas(width, height) });
  renderer.autoClear = false;
  const target = new THREE.WebGLRenderTarget(width, height, { type: THREE.HalfFloatType });
  const geometry = new THREE.BoxGeometry();
  const kinds = [['terrain', {}], ['terrain', { alphaTest: 0.5 }], ['entities', { alphaTest: 0.1 }], ['block', {}], ['water', { transparent: true, opacity: 0.5 }]] as const;
  const draws: Draw[] = kinds.map(([layer, options], i) => {
    const mesh = new THREE.Mesh(geometry, new THREE.MeshBasicMaterial(options));
    mesh.position.x = i - 2;
    mesh.updateMatrixWorld();
    return { mesh, info: { layer } };
  });
  const camera = new THREE.PerspectiveCamera(50, width / height, 0.1, 100);
  camera.position.z = 5;
  camera.updateMatrixWorld();
  let active: ShaderRenderer | undefined;
  try {
    active = new ShaderRenderer(renderer, pack, width, height, images);
    // 开天空：天空的几个程序也要试
    const shot = (warmup: number, sky: boolean) => {
      active!.warmup = warmup;
      active!.render(target, camera, draws, {}, 0, 60, true, [], sky);
      const pixels = new Uint16Array(width * height * 4);
      renderer.readRenderTargetPixels(target, 0, 0, width, height, pixels);
      if (renderer.getContext().isContextLost()) throw new Error('WebGL context lost');
      return Array.from(pixels, (value) => THREE.DataUtils.fromHalfFloat(value));
    };
    // 有天空和没有天空时曝光差很多，两种都要够
    const most = WARMUPS[WARMUPS.length - 1]!;
    const needed = [true, false].map((sky) => {
      const settled = shot(most, sky);
      if (!pack.history) return 0;
      return WARMUPS.find((count) => count === most || shot(count, sky).reduce((sum, value, i) => sum + Math.abs(value - settled[i]!), 0) / settled.length < CONVERGED)!;
    });
    return pack.history ? Math.max(...needed) : undefined;
  } finally {
    active?.dispose();
    target.dispose();
    geometry.dispose();
    for (const { mesh } of draws) (mesh.material as THREE.Material).dispose();
    renderer.dispose();
    renderer.forceContextLoss();
  }
}
