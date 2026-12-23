// 给独立进程（apps/desktop/src/gl-host）用的入口：同一份光影渲染代码，换一个 GL。
export { prepare, type Pack } from './programs';
export { ShaderRenderer, type Surface } from './render';
export { decodeTextures, type TextureSource, type TextureSources } from './textures';
export { isNative, type GL, type NativeGL } from './device';
export { markLayer, type Draw, type Layer } from './scene';
export { HostSession } from './session';
export { pixelBytes } from './verify';
