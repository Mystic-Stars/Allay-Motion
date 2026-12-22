// 只有独立进程的 OpenGL 4.6 才有的部分：计算程序、可读写的图像（image.*）、着色器存储缓冲（bufferObject.*）。
import type { Device, Image, Linked, NativeGL } from './device';
import type { ComputeProgram, Pack, Program } from './programs';
import { TARGETS } from './textures';

const SHADER_STORAGE = 0x90d2;
const ALL_BARRIERS = 0xffffffff;
const RGBA = 0x1908, RGBA_INTEGER = 0x8d99, UNSIGNED_BYTE = 0x1401;

export class Storage {
  readonly images = new Map<string, Image>();
  /** 用采样器读同一张图像时的名字 */
  readonly samplers = new Map<string, Image>();
  private readonly transient = new Set<Image>();
  private readonly buffers: { index: number; buffer: WebGLBuffer; size: number }[] = [];
  constructor(private readonly dev: Device, private readonly gl: NativeGL, pack: Pack, width: number, height: number) {
    for (const [key, value] of Object.entries(pack.config.properties)) {
      if (key.startsWith('image.')) {
        const [sampler, , internal, , clear, relative, ...size] = value.trim().split(/\s+/);
        const numbers = size.map(Number);
        if (!internal || !numbers.length || !numbers.every((n) => n > 0)) throw new Error(`Invalid ${key}`);
        const [w, h = 1, d = 1] = relative === 'true' ? [Math.max(1, Math.trunc(numbers[0]! * width)), Math.max(1, Math.trunc((numbers[1] ?? 1) * height))] : numbers as [number, number?, number?];
        const target = relative === 'true' ? TARGETS.TEXTURE_2D! : [TARGETS.TEXTURE_1D!, TARGETS.TEXTURE_2D!, TARGETS.TEXTURE_3D!][numbers.length - 1];
        if (!target) throw new Error(`Invalid ${key}`);
        const image = dev.volume(target, w, h, d, internal);
        this.images.set(key.slice(6), image);
        if (sampler !== 'none') this.samplers.set(sampler!, image);
        if (clear === 'true') this.transient.add(image);
      } else if (key.startsWith('bufferObject.')) {
        const index = Number(key.slice(13));
        const [bytes = 0, relative, x = '1', y = '1'] = value.trim().split(/\s+/).map((v, i) => i ? v : Number(v)) as [number, string?, string?, string?];
        if (!(bytes >= 1)) continue;
        const size = Math.ceil(bytes * (relative === 'true' ? Math.trunc(width * Number(x)) * Math.trunc(height * Number(y)) : 1));
        if (!Number.isInteger(index) || index < 0 || index > 12) throw new Error(`Invalid ${key}`);
        dev.reserve(size, 'targets');
        const buffer = dev.buffer('targets');
        gl.bindBuffer(SHADER_STORAGE, buffer);
        (gl.bufferData as (target: number, size: number, usage: number) => void)(SHADER_STORAGE, size, gl.DYNAMIC_DRAW);
        this.buffers.push({ index, buffer, size });
      }
    }
  }
  /** 每遍开头：清掉标成每帧清空的图像。fresh 时全部归零，历史从零开始。 */
  reset(fresh: boolean) {
    for (const image of this.images.values()) if (fresh || this.transient.has(image)) this.gl.clearTexture(image.handle, image.integer ? RGBA_INTEGER : RGBA, UNSIGNED_BYTE);
    for (const { index, buffer } of this.buffers) {
      if (fresh) { this.gl.bindBuffer(SHADER_STORAGE, buffer); this.gl.clearBuffer(SHADER_STORAGE); }
      this.gl.bindBufferBase(SHADER_STORAGE, index, buffer);
    }
  }
  private readonly copies = new Map<Image | WebGLBuffer, Image | WebGLBuffer>();
  /** 记下跨帧的内容，restore 换回来 */
  save() { this.exchange(false); }
  restore() { this.exchange(true); }
  private exchange(back: boolean) {
    const { gl, dev } = this;
    this.barrier();
    for (const image of this.images.values()) {
      if (this.transient.has(image)) continue;
      let copy = this.copies.get(image) as Image | undefined;
      if (!copy) this.copies.set(image, copy = dev.volume(image.target!, image.width, image.height, image.depth ?? 1, image.format!));
      const [from, to] = back ? [copy, image] : [image, copy];
      gl.copyImage(from.handle, to.handle, image.target!, image.width, image.height, image.depth ?? 1);
    }
    for (const { buffer, size } of this.buffers) {
      let copy = this.copies.get(buffer) as WebGLBuffer | undefined;
      if (!copy) {
        dev.reserve(size, 'targets');
        this.copies.set(buffer, copy = dev.buffer('targets'));
        gl.bindBuffer(SHADER_STORAGE, copy);
        (gl.bufferData as (target: number, size: number, usage: number) => void)(SHADER_STORAGE, size, gl.DYNAMIC_DRAW);
      }
      const [from, to] = back ? [copy, buffer] : [buffer, copy];
      gl.bindBuffer(gl.COPY_READ_BUFFER, from);
      gl.bindBuffer(gl.COPY_WRITE_BUFFER, to);
      gl.copyBufferSubData(gl.COPY_READ_BUFFER, gl.COPY_WRITE_BUFFER, 0, 0, size);
    }
  }
  /** 上一步可能写过图像或存储缓冲，之后的读取要等它写完 */
  barrier() { this.gl.memoryBarrier(ALL_BARRIERS); }
}

/** 编译好的计算程序，和局部工作组大小放在一起 */
export class Computes {
  private readonly ready = new Map<ComputeProgram, { linked: Linked; local: [number, number, number] }>();
  constructor(private readonly dev: Device, private readonly gl: NativeGL, passes: Iterable<Program>) {
    const waiting: [ComputeProgram, () => Linked][] = [];
    for (const pass of passes) for (const c of pass.compute ?? []) waiting.push([c, dev.compile(c.name, c.source)]);
    for (const [c, finish] of waiting) {
      const linked = finish();
      this.ready.set(c, { linked, local: gl.workGroupSize(linked.handle) });
    }
  }
  run(pass: Program, width: number, height: number, bind: (program: Linked) => void) {
    for (const c of pass.compute ?? []) {
      const { linked, local } = this.ready.get(c)!;
      bind(linked);
      const [x, y] = c.render ?? [1, 1];
      const [gx = 1, gy = 1, gz = 1] = c.groups ?? [Math.ceil(Math.ceil(width * x!) / local[0]), Math.ceil(Math.ceil(height * (y ?? x!)) / local[1]), 1];
      this.gl.dispatchCompute(gx, gy, gz);
      this.gl.memoryBarrier(ALL_BARRIERS);
    }
  }
}
