// three-gpu-pathtracer 里没有带类型的几个深层模块；只写用到的部分（版本锁死在 0.0.31）
declare module 'three-gpu-pathtracer/src/objects/PhysicalCamera.js' {
  import type { PerspectiveCamera } from 'three';
  export const PhysicalCamera: new (fov: number, aspect: number, near: number, far: number) => PerspectiveCamera & { focusDistance: number; bokehSize: number };
}
declare module 'three-gpu-pathtracer/src/webgpu/compute/UnpackAuxKernel.js' {
  import type { ComputeNode, Texture } from 'three/webgpu';
  export class UnpackAuxKernel {
    kernel: ComputeNode;
    auxTarget: Texture;
    albedoTarget: Texture;
    normalTarget: Texture;
    setWorkgroupSize(x: number, y: number, z: number): this;
    getDispatchSize(width: number, height: number): number[];
    dispose(): void;
  }
}
declare module 'three-gpu-pathtracer/src/webgpu/compute/targets.js' {
  import type { StorageTexture } from 'three/webgpu';
  export function createAuxImageTarget(name?: string): StorageTexture;
}
