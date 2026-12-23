import * as THREE from 'three';
import type { Program } from './programs';

export type GL = WebGL2RenderingContext;
export type Value = number | boolean | number[] | THREE.Vector3 | THREE.Matrix4 | THREE.Matrix3;
export type Values = Record<string, Value>;
export interface Image { handle: WebGLTexture; width: number; height: number; mip: boolean; integer?: 'i' | 'u' }
export interface Linked {
  handle: WebGLProgram;
  attributes: Map<string, number>;
  /** 声明成整数的 attribute：没有数据时要用整数的默认值，否则绘制报错 */
  integers: Map<number, 'i' | 'u'>;
  uniforms: { name: string; type: number; location: WebGLUniformLocation }[];
}

/**
 * 资源分三组释放：program 是程序和固定对象，只在 dispose 时释放；targets 是渲染目标和包内纹理，关闭光影时释放；
 * scene 是模板几何的顶点缓冲和材质贴图，换场景时释放。三组共用一个显存预算。
 */
export type Pool = 'program' | 'targets' | 'scene';
const POOLS: readonly Pool[] = ['scene', 'targets', 'program'];

/** 所有分配先登记、后初始化，包含编译失败和中途超预算的路径。 */
export class Device {
  private readonly pools: Record<Pool, { cleanup: (() => void)[]; bytes: number }> = {
    program: { cleanup: [], bytes: 0 }, targets: { cleanup: [], bytes: 0 }, scene: { cleanup: [], bytes: 0 },
  };
  private used = 0;
  readonly limit: number;
  readonly maxDraw: number;
  readonly maxUnits: number;
  private framebuffer?: WebGLFramebuffer;
  private vertexArray?: WebGLVertexArrayObject;
  get fbo() { return this.framebuffer ??= this.gl.createFramebuffer(); }
  get vao() { return this.vertexArray ??= this.gl.createVertexArray(); }
  readonly compare: WebGLSampler;
  private previousCount = 0;
  /** 逐附件设置混合。Chrome 在 D3D11、Metal、GL 4 上都有；没有时整组附件共用一种混合。 */
  private indexed?: OES_draw_buffers_indexed | null;
  get perTarget() { return this.indexed === undefined ? this.indexed = this.gl.getExtension('OES_draw_buffers_indexed') : this.indexed; }
  private norm16?: { on: boolean; snorm: boolean };
  constructor(readonly gl: GL) {
    this.limit = gl.getParameter(gl.MAX_TEXTURE_SIZE) as number;
    this.maxDraw = gl.getParameter(gl.MAX_DRAW_BUFFERS) as number;
    this.maxUnits = gl.getParameter(gl.MAX_COMBINED_TEXTURE_IMAGE_UNITS) as number;
    this.framebuffer = gl.createFramebuffer();
    this.vertexArray = gl.createVertexArray();
    this.compare = gl.createSampler();
    gl.samplerParameteri(this.compare, gl.TEXTURE_COMPARE_MODE, gl.COMPARE_REF_TO_TEXTURE);
    gl.samplerParameteri(this.compare, gl.TEXTURE_COMPARE_FUNC, gl.LEQUAL);
    gl.samplerParameteri(this.compare, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.samplerParameteri(this.compare, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.samplerParameteri(this.compare, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.samplerParameteri(this.compare, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    this.pools.program.cleanup.push(() => gl.deleteSampler(this.compare));
  }
  /** 先记账后分配。超限时这笔不计入，已分配的照常由所属组释放。 */
  reserve(bytes: number, pool: Pool = 'scene') {
    const used = this.used + bytes;
    if (!Number.isSafeInteger(used) || used > 1024 ** 3) throw new Error('Shader pack GPU budget exceeded (1024 MiB)');
    this.used = used;
    this.pools[pool].bytes += bytes;
  }
  /** 未绑定的 VAO 和 FBO 也会保留对缓冲和纹理的引用，连同所属组释放，下次绘制时重建。 */
  release(pool: Pool) {
    if (pool === 'scene' && this.vertexArray) {
      this.gl.deleteVertexArray(this.vertexArray);
      this.vertexArray = undefined;
    }
    if (pool === 'targets' && this.framebuffer) {
      this.gl.deleteFramebuffer(this.framebuffer);
      this.framebuffer = undefined;
      this.previousCount = 0;
    }
    const entry = this.pools[pool];
    for (const free of entry.cleanup.splice(0).reverse()) free();
    this.used -= entry.bytes;
    entry.bytes = 0;
  }
  /** 已记账的字节数，不传组时为总数。 */
  bytes(pool?: Pool) { return pool ? this.pools[pool].bytes : this.used; }
  dispose() {
    for (const pool of POOLS) this.release(pool);
    this.used = 0;
    this.previousCount = 0;
  }
  buffer(pool: Pool = 'scene') {
    const b = this.gl.createBuffer();
    this.pools[pool].cleanup.push(() => this.gl.deleteBuffer(b));
    return b;
  }
  image(width: number, height: number, format = 'RGBA8', mip = false, repeat = false, pool: Pool = 'targets'): Image {
    const { gl } = this;
    if (![width, height].every((n) => Number.isInteger(n) && n >= 1 && n <= this.limit)) throw new Error(`Invalid shader texture size ${width}×${height}`);
    // 16 位归一化格式和有符号格式靠扩展；没有扩展时换成能装下同样精度的浮点格式
    const norm16 = this.norm16 ??= { on: !!gl.getExtension('EXT_texture_norm16'), snorm: !!gl.getExtension('EXT_render_snorm') };
    format = format.toUpperCase();
    const formats: Record<string, [number, number]> = {
      R16: norm16.on ? [0x822a, 2] : [gl.R32F, 4], RG16: norm16.on ? [0x822c, 4] : [gl.RG32F, 8],
      RGB16: norm16.on ? [0x805b, 8] : [gl.RGBA32F, 16], RGBA16: norm16.on ? [0x805b, 8] : [gl.RGBA32F, 16],
      R8_SNORM: norm16.snorm ? [gl.R8_SNORM, 1] : [gl.R16F, 2], RG8_SNORM: norm16.snorm ? [gl.RG8_SNORM, 2] : [gl.RG16F, 4],
      RGB8_SNORM: norm16.snorm ? [gl.RGBA8_SNORM, 4] : [gl.RGBA16F, 8], RGBA8_SNORM: norm16.snorm ? [gl.RGBA8_SNORM, 4] : [gl.RGBA16F, 8],
      R16_SNORM: [gl.R32F, 4], RG16_SNORM: [gl.RG32F, 8], RGB16_SNORM: [gl.RGBA32F, 16], RGBA16_SNORM: [gl.RGBA32F, 16],
      R3_G3_B2: [gl.RGBA8, 4], RGB5_A1: [gl.RGB5_A1, 2], RGBA2: [gl.RGBA8, 4], RGBA4: [gl.RGBA4, 2], RGB9_E5: [gl.RGBA16F, 8], RGB10_A2UI: [gl.RGB10_A2UI, 4],
      R8I: [gl.R8I, 1], RG8I: [gl.RG8I, 2], RGB8I: [gl.RGBA8I, 4], RGBA8I: [gl.RGBA8I, 4], R8UI: [gl.R8UI, 1], RG8UI: [gl.RG8UI, 2], RGB8UI: [gl.RGBA8UI, 4], RGBA8UI: [gl.RGBA8UI, 4],
      R16I: [gl.R16I, 2], RG16I: [gl.RG16I, 4], RGB16I: [gl.RGBA16I, 8], RGBA16I: [gl.RGBA16I, 8], R16UI: [gl.R16UI, 2], RG16UI: [gl.RG16UI, 4], RGB16UI: [gl.RGBA16UI, 8], RGBA16UI: [gl.RGBA16UI, 8],
      R32I: [gl.R32I, 4], RG32I: [gl.RG32I, 8], RGB32I: [gl.RGBA32I, 16], RGBA32I: [gl.RGBA32I, 16], R32UI: [gl.R32UI, 4], RG32UI: [gl.RG32UI, 8], RGB32UI: [gl.RGBA32UI, 16], RGBA32UI: [gl.RGBA32UI, 16],
      R8: [gl.R8, 1], RG8: [gl.RG8, 2], RGB8: [gl.RGBA8, 4], RGBA8: [gl.RGBA8, 4], RGBA: [gl.RGBA8, 4],
      R16F: [gl.R16F, 2], RG16F: [gl.RG16F, 4], RGB16F: [gl.RGBA16F, 8], RGBA16F: [gl.RGBA16F, 8],
      R32F: [gl.R32F, 4], RG32F: [gl.RG32F, 8], RGB32F: [gl.RGBA32F, 16], RGBA32F: [gl.RGBA32F, 16],
      R11F_G11F_B10F: [gl.R11F_G11F_B10F, 4], RGB10_A2: [gl.RGB10_A2, 4], DEPTH: [gl.DEPTH_COMPONENT24, 4],
    };
    if (!Object.hasOwn(formats, format)) throw new Error(`Unsupported colortex format ${format}`);
    const [internal, bytes] = formats[format]!;
    const integer = /U?I$/.test(format);
    if (integer) mip = false;
    const levels = mip ? 1 + Math.floor(Math.log2(Math.max(width, height))) : 1;
    let size = 0;
    for (let l = 0; l < levels; l++) size += Math.max(width >> l, 1) * Math.max(height >> l, 1) * bytes;
    this.reserve(size, pool);
    const handle = gl.createTexture();
    this.pools[pool].cleanup.push(() => gl.deleteTexture(handle));
    gl.bindTexture(gl.TEXTURE_2D, handle);
    gl.texStorage2D(gl.TEXTURE_2D, levels, internal, width, height);
    const linear = format !== 'DEPTH' && !integer && (!([gl.R32F, gl.RG32F, gl.RGBA32F] as number[]).includes(internal) || gl.getExtension('OES_texture_float_linear'));
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, linear ? (mip ? gl.LINEAR_MIPMAP_LINEAR : gl.LINEAR) : gl.NEAREST);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, linear ? gl.LINEAR : gl.NEAREST);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, repeat ? gl.REPEAT : gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, repeat ? gl.REPEAT : gl.CLAMP_TO_EDGE);
    return { handle, width, height, mip, ...(integer && { integer: format.endsWith('UI') ? 'u' as const : 'i' as const }) };
  }
  /** written 是程序实际写的输出序号，没写的附件不参与绘制（桌面驱动任其不变，WebGL2 会报错）。 */
  target(colors: Image[], depth?: Image, written?: ReadonlySet<number>) {
    const { gl } = this;
    if (colors.length > this.maxDraw) throw new Error(`MRT ${colors.length} > MAX_DRAW_BUFFERS ${this.maxDraw}`);
    const first = colors[0] ?? depth!;
    gl.bindFramebuffer(gl.FRAMEBUFFER, this.fbo);
    const attach = (n: number, image?: Image) => {
      if (image && (image.width !== first.width || image.height !== first.height)) throw new Error('Mixed framebuffer sizes');
      gl.framebufferTexture2D(gl.FRAMEBUFFER, n, gl.TEXTURE_2D, image?.handle ?? null, 0);
    };
    for (let i = 0; i < Math.max(this.previousCount, colors.length); i++) attach(gl.COLOR_ATTACHMENT0 + i, colors[i]);
    this.previousCount = colors.length;
    attach(gl.DEPTH_ATTACHMENT, depth);
    gl.drawBuffers(colors.map((_, i) => !written || written.has(i) ? gl.COLOR_ATTACHMENT0 + i : gl.NONE));
    gl.readBuffer(colors.length ? gl.COLOR_ATTACHMENT0 : gl.NONE);
    if (gl.checkFramebufferStatus(gl.FRAMEBUFFER) !== gl.FRAMEBUFFER_COMPLETE) throw new Error('Incomplete shader framebuffer');
    gl.viewport(0, 0, first.width, first.height);
  }
  /**
   * 只提交编译和链接，不查询状态。驱动（ANGLE 的 D3D11 尤其慢，一个大包合计几十秒）可以在后台线程并行编译；
   * 查询状态会一直等到那个程序完成，所以调用方先提交全部，再逐个 finish。
   */
  start(p: Program, instanced = false): () => Linked {
    const gl = this.gl;
    const handle = gl.createProgram();
    this.pools.program.cleanup.push(() => gl.deleteProgram(handle));
    const attach = (type: number, source: string) => {
      const shader = gl.createShader(type);
      if (!shader) throw new Error('Cannot allocate WebGL shader');
      try {
        gl.shaderSource(shader, '#version 300 es\n' + (instanced ? '#define AM_INSTANCED\n' : '') + source);
        gl.compileShader(shader);
        gl.attachShader(handle, shader);
        return { type, shader };
      } finally { gl.deleteShader(shader); } // 仍附着在程序上，随程序一起释放
    };
    const shaders = [attach(gl.VERTEX_SHADER, p.vertex), attach(gl.FRAGMENT_SHADER, p.fragment)];
    gl.linkProgram(handle);
    let linked: Linked | undefined;
    return () => linked ??= this.finish(p, handle, shaders);
  }
  /** 清当前帧缓冲的第一个颜色附件。整数格式不能用 gl.clear。 */
  clear(image: Image, color: number[]) {
    const { gl } = this;
    if (image.integer === 'u') gl.clearBufferuiv(gl.COLOR, 0, color);
    else if (image.integer) gl.clearBufferiv(gl.COLOR, 0, color);
    else gl.clearBufferfv(gl.COLOR, 0, color);
  }
  link(p: Program, instanced = false): Linked { return this.start(p, instanced)(); }
  private finish(p: Program, handle: WebGLProgram, shaders: { type: number; shader: WebGLShader }[]): Linked {
    const gl = this.gl;
    if (!gl.getProgramParameter(handle, gl.LINK_STATUS)) {
      for (const { type, shader } of shaders) {
        if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) throw new Error(`${p.name}.${type === gl.VERTEX_SHADER ? 'vsh' : 'fsh'} ${gl.getShaderInfoLog(shader)?.slice(0, 350)}`);
      }
      throw new Error(`${p.name}: ${gl.getProgramInfoLog(handle)?.slice(0, 350)}`);
    }
    const attributes = new Map<string, number>();
    const integers: Linked['integers'] = new Map();
    for (let i = 0; i < gl.getProgramParameter(handle, gl.ACTIVE_ATTRIBUTES); i++) {
      const { name, type } = gl.getActiveAttrib(handle, i)!;
      if (name.startsWith('gl_')) continue;
      const at = gl.getAttribLocation(handle, name);
      attributes.set(name, at);
      if (([gl.INT, gl.INT_VEC2, gl.INT_VEC3, gl.INT_VEC4] as number[]).includes(type)) integers.set(at, 'i');
      if (([gl.UNSIGNED_INT, gl.UNSIGNED_INT_VEC2, gl.UNSIGNED_INT_VEC3, gl.UNSIGNED_INT_VEC4] as number[]).includes(type)) integers.set(at, 'u');
    }
    const uniforms: Linked['uniforms'] = [];
    for (let i = 0; i < gl.getProgramParameter(handle, gl.ACTIVE_UNIFORMS); i++) {
      const { name, type } = gl.getActiveUniform(handle, i)!;
      const location = gl.getUniformLocation(handle, name);
      if (location) uniforms.push({ name, type, location });
    }
    const linked = { handle, attributes, integers, uniforms };
    if (p.defaults && Object.keys(p.defaults).length) this.bind(linked, p.defaults);
    return linked;
  }
  bound = 0;
  /** 不给 sampler 时只写数值（uniform 默认值）。 */
  bind(program: Linked, values: Values, sampler?: (name: string) => WebGLTexture) {
    const gl = this.gl;
    gl.useProgram(program.handle);
    let unit = 0;
    for (const { name: full, type, location: loc } of program.uniforms) {
      const name = full.replace(/\[0\]$/, '');
      if (type === gl.SAMPLER_2D || type === gl.SAMPLER_2D_SHADOW || type === gl.INT_SAMPLER_2D || type === gl.UNSIGNED_INT_SAMPLER_2D) {
        if (!sampler) continue;
        if (unit >= this.maxUnits) throw new Error('Too many shader textures');
        gl.activeTexture(gl.TEXTURE0 + unit);
        gl.bindTexture(gl.TEXTURE_2D, sampler(full));
        gl.bindSampler(unit, type === gl.SAMPLER_2D_SHADOW ? this.compare : null);
        gl.uniform1i(loc, unit++);
        this.bound = Math.max(this.bound, unit);
        continue;
      }
      if (!Object.hasOwn(values, name)) continue;
      const v = values[name]!;
      const a = v instanceof THREE.Vector3 ? v.toArray() : Array.isArray(v) ? v : [Number(v)];
      switch (type) {
        case gl.FLOAT: gl.uniform1f(loc, a[0]!); break;
        case gl.BOOL: case gl.INT: gl.uniform1i(loc, a[0]!); break;
        case gl.UNSIGNED_INT: gl.uniform1ui(loc, a[0]!); break;
        case gl.FLOAT_VEC2: gl.uniform2fv(loc, a); break;
        case gl.FLOAT_VEC3: gl.uniform3fv(loc, a); break;
        case gl.FLOAT_VEC4: gl.uniform4fv(loc, a); break;
        case gl.UNSIGNED_INT_VEC2: gl.uniform2uiv(loc, a); break;
        case gl.UNSIGNED_INT_VEC3: gl.uniform3uiv(loc, a); break;
        case gl.UNSIGNED_INT_VEC4: gl.uniform4uiv(loc, a); break;
        case gl.BOOL_VEC2: case gl.INT_VEC2: gl.uniform2iv(loc, a); break;
        case gl.BOOL_VEC3: case gl.INT_VEC3: gl.uniform3iv(loc, a); break;
        case gl.BOOL_VEC4: case gl.INT_VEC4: gl.uniform4iv(loc, a); break;
        case gl.FLOAT_MAT4: if (v instanceof THREE.Matrix4) gl.uniformMatrix4fv(loc, false, v.elements); break;
        case gl.FLOAT_MAT2: if (a.length === 4) gl.uniformMatrix2fv(loc, false, a); break;
        case gl.FLOAT_MAT3: if (v instanceof THREE.Matrix3) gl.uniformMatrix3fv(loc, false, v.elements); break;
      }
    }
  }
}
