// 独立进程里的 OpenGL 4.6：用 koffi 直接调系统的 opengl32.dll，隐藏窗口上建一个兼容档上下文，
// 再包成引擎光影代码用的 WebGL2 写法（只实现用到的那些调用），预览和导出因此能共用同一份渲染代码。
// 只在 Windows 上有。建不出来时抛错，由调用方退回 WebGL2。
import koffi from 'koffi';
import type { NativeGL } from '@allay/engine/shaders';

type Fn = (...args: unknown[]) => unknown;

/** 引擎用到的常量，值和 WebGL2 相同 */
const CONSTANTS = {
  ACTIVE_ATTRIBUTES: 0x8B89, ACTIVE_UNIFORMS: 0x8B86, ARRAY_BUFFER: 0x8892, BACK: 0x0405, BLEND: 0x0BE2, BOOL: 0x8B56, CCW: 0x0901,
  CLAMP_TO_EDGE: 0x812F, COLOR: 0x1800, COLOR_ATTACHMENT0: 0x8CE0, COLOR_BUFFER_BIT: 0x00004000, COMPARE_REF_TO_TEXTURE: 0x884E,
  COMPILE_STATUS: 0x8B81, CULL_FACE: 0x0B44, CW: 0x0900, DEPTH_ATTACHMENT: 0x8D00, DEPTH_BUFFER_BIT: 0x00000100, DEPTH_COMPONENT24: 0x81A6,
  DEPTH_TEST: 0x0B71, DRAW_FRAMEBUFFER: 0x8CA9, DST_ALPHA: 0x0304, DST_COLOR: 0x0306, DYNAMIC_DRAW: 0x88E8, ELEMENT_ARRAY_BUFFER: 0x8893,
  FLOAT: 0x1406, FLOAT_MAT3: 0x8B5B, FLOAT_MAT4: 0x8B5C, FLOAT_VEC2: 0x8B50, FLOAT_VEC3: 0x8B51, FLOAT_VEC4: 0x8B52, FRAGMENT_SHADER: 0x8B30,
  FRAMEBUFFER: 0x8D40, FRAMEBUFFER_BINDING: 0x8CA6, FRAMEBUFFER_COMPLETE: 0x8CD5, FRONT: 0x0404, FUNC_ADD: 0x8006, INT: 0x1404, INT_VEC2: 0x8B53,
  INT_VEC3: 0x8B54, INT_VEC4: 0x8B55, LEQUAL: 0x0203, LINEAR: 0x2601, LINEAR_MIPMAP_LINEAR: 0x2703, LINK_STATUS: 0x8B82,
  MAX_COMBINED_TEXTURE_IMAGE_UNITS: 0x8B4D, MAX_DRAW_BUFFERS: 0x8824, MAX_TEXTURE_SIZE: 0x0D33, MIRRORED_REPEAT: 0x8370, NEAREST: 0x2600, NONE: 0,
  NO_ERROR: 0, ONE: 1, ONE_MINUS_DST_ALPHA: 0x0305, ONE_MINUS_DST_COLOR: 0x0307, ONE_MINUS_SRC_ALPHA: 0x0303, ONE_MINUS_SRC_COLOR: 0x0301,
  PIXEL_UNPACK_BUFFER: 0x88EC, R11F_G11F_B10F: 0x8C3A, R16F: 0x822D, R16I: 0x8233, R16UI: 0x8234, R32F: 0x822E, R32I: 0x8235, R32UI: 0x8236,
  R8: 0x8229, R8I: 0x8231, R8UI: 0x8232, R8_SNORM: 0x8F94, REPEAT: 0x2901, RG16F: 0x822F, RG16I: 0x8239, RG16UI: 0x823A, RG32F: 0x8230, RG32I: 0x823B,
  RG32UI: 0x823C, RG8: 0x822B, RG8I: 0x8237, RG8UI: 0x8238, RG8_SNORM: 0x8F95, RGB10_A2: 0x8059, RGB10_A2UI: 0x906F, RGB5_A1: 0x8057, RGB565: 0x8D62, RGBA: 0x1908,
  RGBA16F: 0x881A, RGBA16I: 0x8D88, RGBA16UI: 0x8D76, RGBA32F: 0x8814, RGBA32I: 0x8D82, RGBA32UI: 0x8D70, RGBA4: 0x8056, RGBA8: 0x8058, RGBA8I: 0x8D8E,
  RGBA8UI: 0x8D7C, RGBA8_SNORM: 0x8F97, SCISSOR_TEST: 0x0C11, SRC_ALPHA: 0x0302, SRC_COLOR: 0x0300, STATIC_DRAW: 0x88E4, TEXTURE0: 0x84C0,
  TEXTURE_2D: 0x0DE1, TEXTURE_3D: 0x806F, TEXTURE_COMPARE_FUNC: 0x884D, TEXTURE_COMPARE_MODE: 0x884C, TEXTURE_MAG_FILTER: 0x2800,
  TEXTURE_MIN_FILTER: 0x2801, TEXTURE_WRAP_R: 0x8072, TEXTURE_WRAP_S: 0x2802, TEXTURE_WRAP_T: 0x2803, TRIANGLES: 0x0004, TRIANGLE_STRIP: 0x0005, UNPACK_ALIGNMENT: 0x0CF5,
  UNPACK_COLORSPACE_CONVERSION_WEBGL: 0x9243, UNPACK_FLIP_Y_WEBGL: 0x9240, UNPACK_PREMULTIPLY_ALPHA_WEBGL: 0x9241, UNPACK_ROW_LENGTH: 0x0CF2,
  UNPACK_SKIP_PIXELS: 0x0CF4, UNPACK_SKIP_ROWS: 0x0CF3, UNSIGNED_BYTE: 0x1401, UNSIGNED_INT: 0x1405, UNSIGNED_INT_2_10_10_10_REV: 0x8368,
  UNSIGNED_INT_VEC2: 0x8DC6, UNSIGNED_INT_VEC3: 0x8DC7, UNSIGNED_INT_VEC4: 0x8DC8, VERTEX_SHADER: 0x8B31, ZERO: 0,
} as const;

function context() {
  if (process.platform !== 'win32') throw new Error('OpenGL host is only available on Windows');
  const user = koffi.load('user32.dll'), gdi = koffi.load('gdi32.dll'), wgl = koffi.load('opengl32.dll');
  const createWindow = user.func('void* __stdcall CreateWindowExA(uint32 ex, const char* cls, const char* name, uint32 style, int x, int y, int w, int h, void* parent, void* menu, void* instance, void* param)') as Fn;
  const getDc = user.func('void* __stdcall GetDC(void* window)') as Fn;
  const choose = gdi.func('int __stdcall ChoosePixelFormat(void* dc, const uint8* pfd)') as Fn;
  const setFormat = gdi.func('int __stdcall SetPixelFormat(void* dc, int format, const uint8* pfd)') as Fn;
  const create = wgl.func('void* __stdcall wglCreateContext(void* dc)') as Fn;
  const current = wgl.func('int __stdcall wglMakeCurrent(void* dc, void* rc)') as Fn;
  const remove = wgl.func('int __stdcall wglDeleteContext(void* rc)') as Fn;
  const address = wgl.func('void* __stdcall wglGetProcAddress(const char* name)') as Fn;

  const pfd = Buffer.alloc(40);
  pfd.writeUInt16LE(40, 0);
  pfd.writeUInt16LE(1, 2);
  pfd.writeUInt32LE(0x24, 4); // PFD_DRAW_TO_WINDOW | PFD_SUPPORT_OPENGL
  pfd[9] = 32;
  pfd[23] = 24;
  // 只收消息的窗口（父窗口 HWND_MESSAGE）：这里没有消息循环，普通窗口会拖住系统的广播消息
  const window = createWindow(0, 'STATIC', '', 0, 0, 0, 16, 16, -3n, null, null, null);
  const dc = window && getDc(window);
  if (!dc || !setFormat(dc, choose(dc, pfd), pfd)) throw new Error('No OpenGL pixel format');
  const first = create(dc);
  if (!first || !current(dc, first)) throw new Error('No OpenGL context');
  const attribs = address('wglCreateContextAttribsARB');
  if (!attribs) throw new Error('OpenGL 4.6 is not supported');
  const createAttribs = koffi.decode(attribs, koffi.proto('void* __stdcall wglCreateContextAttribsARB(void* dc, void* share, const int* list)')) as Fn;
  // 4.6 兼容档，越界访问有定义，显卡重置时能查到
  const rc = createAttribs(dc, null, [0x2091, 4, 0x2092, 6, 0x9126, 2, 0x2094, 4, 0x8256, 0x8252, 0]);
  if (!rc || !current(dc, rc)) throw new Error('OpenGL 4.6 is not supported');
  remove(first);

  return (signature: string): Fn => {
    const name = /(\w+)\s*\(/.exec(signature)![1]!;
    const typed = signature.replace(name, `__stdcall ${name}`);
    const pointer = address(name);
    // 1.1 的函数不在驱动的表里，要从 opengl32.dll 取。有的驱动这时返回 1、2、3 或 -1
    const value = pointer ? BigInt.asIntN(64, koffi.address(pointer)) : 0n;
    return value > 3n || value < -1n ? koffi.decode(pointer, koffi.proto(typed)) as Fn : wgl.func(typed) as Fn;
  };
}

export interface HostGL extends NativeGL {
  readonly renderer: string;
  readonly vendor: string;
  /** 显卡重置过，上下文已经失效 */
  lost(): boolean;
}

/** pixelBytes 算出驱动会按尺寸和格式读写多少字节，由引擎的 verify.ts 提供 */
export function openGL(pixelBytes: (format: number, type: number, width: number, height: number, depth: number, alignment: number) => number): HostGL {
  const load = context();
  const cache = new Map<string, Fn>();
  /** 第一次用到时才取地址 */
  const call = (signature: string): Fn => {
    let fn = cache.get(signature);
    if (!fn) cache.set(signature, fn = load(signature));
    return fn;
  };
  const lazy = (signature: string): Fn => (...args) => call(signature)(...args);
  const u = (name: string, count: number) => lazy(`void ${name}(${Array.from({ length: count }, (_, i) => `uint32 a${i}`).join(', ')})`);
  const i = (name: string, count: number) => lazy(`void ${name}(${Array.from({ length: count }, (_, k) => `int a${k}`).join(', ')})`);
  const f = (name: string, count: number, head = '') => lazy(`void ${name}(${[...(head ? [head] : []), ...Array.from({ length: count }, (_, k) => `float a${k}`)].join(', ')})`);
  const gen = (name: string) => { const fn = lazy(`void ${name}(int n, _Out_ uint32* ids)`); return () => { const out = [0]; fn(1, out); return out[0]!; }; };
  const free = (name: string) => { const fn = lazy(`void ${name}(int n, const uint32* ids)`); return (id: number | null) => { if (id) fn(1, [id]); }; };
  const int = (signature: string) => { const fn = lazy(signature); return (...args: unknown[]) => { const out = [0]; fn(...args, out); return out[0]!; }; };
  const vector = (name: string, size: number, type: 'float' | 'int') => {
    const fn = lazy(`void ${name}(int location, int count, const ${type}* v)`);
    return (location: number, v: ArrayLike<number>) => fn(location, Math.floor(v.length / size), type === 'float' ? Float32Array.from(v) : Int32Array.from(v));
  };
  const matrix = (name: string, size: number) => {
    const fn = lazy(`void ${name}(int location, int count, uint8 transpose, const float* v)`);
    return (location: number, _: boolean, v: ArrayLike<number>) => fn(location, Math.floor(v.length / size), 0, Float32Array.from(v));
  };
  const log = (query: Fn, read: Fn, id: number) => {
    const length = Math.min(65536, (query as (...a: unknown[]) => number)(id, 0x8b84));
    if (length < 2) return '';
    const out = Buffer.alloc(length);
    read(id, length, null, out);
    return out.toString('utf8').split('\0')[0]!;
  };
  const shaderiv = int('void glGetShaderiv(uint32 id, uint32 name, _Out_ int* v)');
  const programiv = int('void glGetProgramiv(uint32 id, uint32 name, _Out_ int* v)');
  const integer = int('void glGetIntegerv(uint32 name, _Out_ int* v)');
  const shaderLog = lazy('void glGetShaderInfoLog(uint32 id, int size, void* length, _Out_ uint8* text)');
  const programLog = lazy('void glGetProgramInfoLog(uint32 id, int size, void* length, _Out_ uint8* text)');
  const string = lazy('const char* glGetString(uint32 name)');
  const source = lazy('void glShaderSource(uint32 id, int count, const char** text, const int* length)');
  const active = (name: string) => {
    const fn = lazy(`void ${name}(uint32 id, uint32 index, int size, _Out_ int* length, _Out_ int* count, _Out_ uint32* type, _Out_ uint8* name)`);
    return (id: number, index: number) => {
      const length = [0], size = [0], type = [0], text = Buffer.alloc(1024);
      fn(id, index, text.length, length, size, type, text);
      return { name: text.toString('utf8', 0, length[0]), size: size[0]!, type: type[0]! };
    };
  };
  const bufferData = lazy('void glBufferData(uint32 target, intptr size, const void* data, uint32 usage)');
  const sub2D = lazy('void glTexSubImage2D(uint32 target, int level, int x, int y, int w, int h, uint32 format, uint32 type, const void* data)');
  const sub3D = lazy('void glTexSubImage3D(uint32 target, int level, int x, int y, int z, int w, int h, int d, uint32 format, uint32 type, const void* data)');
  const sub1D = lazy('void glTexSubImage1D(uint32 target, int level, int x, int w, uint32 format, uint32 type, const void* data)');
  // 驱动按尺寸和格式自己算要读写多少内存，不知道数组有多长。每次都在这里核对，短了就不调用
  let alignment = 4;
  const fits = (data: unknown, format: number, type: number, w: number, h: number, d = 1) => {
    if (!ArrayBuffer.isView(data) || data.byteLength < pixelBytes(format, type, w, h, d, alignment)) throw new Error('pixel data is too short');
    return data;
  };
  const pixels = lazy('void glReadPixels(int x, int y, int w, int h, uint32 format, uint32 type, _Out_ void* data)');
  const clearTex = lazy('void glClearTexImage(uint32 texture, int level, uint32 format, uint32 type, const void* data)');
  const clearBuffer = lazy('void glClearBufferData(uint32 target, uint32 internal, uint32 format, uint32 type, const void* data)');
  const copyImage = i('glCopyImageSubData', 15);
  const attachTexture = lazy('void glFramebufferTexture(uint32 target, uint32 attachment, uint32 texture, int level)');
  const programSize = lazy('void glGetProgramiv(uint32 id, uint32 name, _Out_ int* v)');
  const drawBuffers = lazy('void glDrawBuffers(int n, const uint32* list)');
  const attrib = lazy('void glVertexAttribPointer(uint32 at, int size, uint32 type, uint8 normalized, int stride, intptr offset)');
  const reset = lazy('uint32 glGetGraphicsResetStatus()');
  const store = i('glPixelStorei', 2);
  const mask = (name: string, count: number) => lazy(`void ${name}(${Array.from({ length: count }, (_, k) => `uint8 a${k}`).join(', ')})`);
  const colorMask = mask('glColorMask', 4), depthMask = mask('glDepthMask', 1);
  const clearDepth = lazy('void glClearDepth(double v)');
  const bind = (name: string) => { const fn = u(name, 2); return (a: number, b: number | null) => fn(a, b ?? 0); };
  const enablei = u('glEnablei', 2), disablei = u('glDisablei', 2), blendi = u('glBlendFuncSeparatei', 5);
  const indexed = { enableiOES: enablei, disableiOES: disablei, blendFuncSeparateiOES: blendi };
  const image = lazy('void glBindImageTexture(uint32 unit, uint32 texture, int level, uint8 layered, int layer, uint32 access, uint32 format)');
  const clearv = (name: string, type: 'float' | 'int' | 'uint32', array: (v: readonly number[]) => ArrayBufferView) => {
    const fn = lazy(`void ${name}(uint32 buffer, int index, const ${type}* v)`);
    return (buffer: number, index: number, v: readonly number[]) => {
      if (v.length < 4) throw new Error('clear value is too short');
      fn(buffer, index, array(v));
    };
  };

  const api = {
    native: true as const,
    ...CONSTANTS,
    getError: lazy('uint32 glGetError()'),
    lost: () => reset() !== 0,
    isContextLost: () => false,
    getExtension: (name: string) => name === 'OES_draw_buffers_indexed' ? indexed : {},
    getParameter: (name: number) => integer(name),
    enable: u('glEnable', 1), disable: u('glDisable', 1),
    viewport: i('glViewport', 4), scissor: i('glScissor', 4),
    clear: u('glClear', 1), clearColor: f('glClearColor', 4), clearDepth: (v: number) => clearDepth(v),
    clearBufferfv: clearv('glClearBufferfv', 'float', (v) => Float32Array.from(v)),
    clearBufferiv: clearv('glClearBufferiv', 'int', (v) => Int32Array.from(v)),
    clearBufferuiv: clearv('glClearBufferuiv', 'uint32', (v) => Uint32Array.from(v)),
    colorMask: (...v: boolean[]) => colorMask(...v.map(Number)), depthMask: (v: boolean) => depthMask(Number(v)),
    depthFunc: u('glDepthFunc', 1), cullFace: u('glCullFace', 1), frontFace: u('glFrontFace', 1),
    blendFunc: u('glBlendFunc', 2), blendFuncSeparate: u('glBlendFuncSeparate', 4), blendEquation: u('glBlendEquation', 1),
    // WebGL 自己的解包开关（0x9240 起）在这里没有意义
    pixelStorei: (name: number, value: number) => {
      if (name >= 0x9000) return;
      if (name === CONSTANTS.UNPACK_ALIGNMENT) alignment = Number(value);
      else if (Number(value)) throw new Error('unsupported pixel layout');
      store(name, Number(value));
    },

    createTexture: gen('glGenTextures'), deleteTexture: free('glDeleteTextures'),
    activeTexture: u('glActiveTexture', 1), bindTexture: bind('glBindTexture'),
    texParameteri: i('glTexParameteri', 3), generateMipmap: u('glGenerateMipmap', 1),
    texStorage1D: i('glTexStorage1D', 4), texStorage2D: i('glTexStorage2D', 5), texStorage3D: i('glTexStorage3D', 6),
    texSubImage1D: (target: number, level: number, x: number, w: number, format: number, type: number, data: unknown) => sub1D(target, level, x, w, format, type, fits(data, format, type, w, 1)),
    texSubImage3D: (target: number, level: number, x: number, y: number, z: number, w: number, h: number, d: number, format: number, type: number, data: unknown) => sub3D(target, level, x, y, z, w, h, d, format, type, fits(data, format, type, w, h, d)),
    texSubImage2D: (...a: unknown[]) => {
      if (a.length > 7) {
        const [target, level, x, y, w, h, format, type, data] = a as [number, number, number, number, number, number, number, number, unknown];
        sub2D(target, level, x, y, w, h, format, type, fits(data, format, type, w, h));
        return;
      }
      // WebGL 传图片对象的写法。这边的图片是已经解码的 RGBA 字节
      const { width, height, data } = a[6] as { width: number; height: number; data: Uint8Array };
      sub2D(a[0], a[1], a[2], a[3], width, height, a[4], a[5], fits(data, a[4] as number, a[5] as number, width, height));
    },
    copyTexSubImage2D: i('glCopyTexSubImage2D', 8),
    readPixels: (x: number, y: number, w: number, h: number, format: number, type: number, data: unknown) => pixels(x, y, w, h, format, type, fits(data, format, type, w, h)),
    createSampler: gen('glGenSamplers'), deleteSampler: free('glDeleteSamplers'), bindSampler: bind('glBindSampler'), samplerParameteri: i('glSamplerParameteri', 3),

    createFramebuffer: gen('glGenFramebuffers'), deleteFramebuffer: free('glDeleteFramebuffers'), bindFramebuffer: bind('glBindFramebuffer'),
    framebufferTexture2D: (target: number, attachment: number, _: number, texture: number | null, level: number) => attachTexture(target, attachment, texture ?? 0, level),
    checkFramebufferStatus: lazy('uint32 glCheckFramebufferStatus(uint32 target)'),
    drawBuffers: (list: number[]) => list.length ? drawBuffers(list.length, list) : drawBuffers(1, [0]),
    readBuffer: u('glReadBuffer', 1),
    blitFramebuffer: i('glBlitFramebuffer', 10),

    createBuffer: gen('glGenBuffers'), deleteBuffer: free('glDeleteBuffers'), bindBuffer: bind('glBindBuffer'), bindBufferBase: u('glBindBufferBase', 3),
    bufferData: (target: number, data: ArrayBufferView | number, usage: number) => typeof data === 'number' ? bufferData(target, data, null, usage) : bufferData(target, data.byteLength, data, usage),
    createVertexArray: gen('glGenVertexArrays'), deleteVertexArray: free('glDeleteVertexArrays'), bindVertexArray: ((fn) => (id: number | null) => fn(id ?? 0))(u('glBindVertexArray', 1)),
    enableVertexAttribArray: u('glEnableVertexAttribArray', 1), disableVertexAttribArray: u('glDisableVertexAttribArray', 1),
    vertexAttribPointer: (at: number, size: number, type: number, normalized: boolean, stride: number, offset: number) => attrib(at, size, type, Number(normalized), stride, offset),
    vertexAttribDivisor: u('glVertexAttribDivisor', 2),
    vertexAttrib4f: f('glVertexAttrib4f', 4, 'uint32 at'), vertexAttrib2f: f('glVertexAttrib2f', 2, 'uint32 at'),
    vertexAttribI4i: lazy('void glVertexAttribI4i(uint32 at, int x, int y, int z, int w)'), vertexAttribI4ui: u('glVertexAttribI4ui', 5),
    drawArrays: i('glDrawArrays', 3), drawArraysInstanced: i('glDrawArraysInstanced', 4),
    drawElementsInstanced: lazy('void glDrawElementsInstanced(uint32 mode, int count, uint32 type, intptr offset, int instances)'),

    createShader: lazy('uint32 glCreateShader(uint32 type)'), deleteShader: u('glDeleteShader', 1), compileShader: u('glCompileShader', 1),
    shaderSource: (id: number, text: string) => source(id, 1, [text], null),
    getShaderParameter: (id: number, name: number) => shaderiv(id, name),
    getShaderInfoLog: (id: number) => log(shaderiv, shaderLog, id),
    createProgram: lazy('uint32 glCreateProgram()'), deleteProgram: ((fn) => (id: number | null) => { if (id) fn(id); })(u('glDeleteProgram', 1)),
    attachShader: u('glAttachShader', 2), linkProgram: u('glLinkProgram', 1), useProgram: ((fn) => (id: number | null) => fn(id ?? 0))(u('glUseProgram', 1)),
    getProgramParameter: (id: number, name: number) => programiv(id, name),
    getProgramInfoLog: (id: number) => log(programiv, programLog, id),
    getActiveAttrib: active('glGetActiveAttrib'), getActiveUniform: active('glGetActiveUniform'),
    getAttribLocation: lazy('int glGetAttribLocation(uint32 id, const char* name)'),
    getUniformLocation: ((fn) => (id: number, name: string) => { const at = fn(id, name) as number; return at < 0 ? null : at; })(lazy('int glGetUniformLocation(uint32 id, const char* name)')),
    uniform1f: f('glUniform1f', 1, 'int at'), uniform1i: i('glUniform1i', 2), uniform1ui: lazy('void glUniform1ui(int at, uint32 v)'),
    uniform2fv: vector('glUniform2fv', 2, 'float'), uniform3fv: vector('glUniform3fv', 3, 'float'), uniform4fv: vector('glUniform4fv', 4, 'float'),
    uniform2iv: vector('glUniform2iv', 2, 'int'), uniform3iv: vector('glUniform3iv', 3, 'int'), uniform4iv: vector('glUniform4iv', 4, 'int'),
    uniformMatrix3fv: matrix('glUniformMatrix3fv', 9), uniformMatrix4fv: matrix('glUniformMatrix4fv', 16),

    bindImageTexture: (unit: number, texture: number, level: number, layered: boolean, layer: number, access: number, format: number) => image(unit, texture, level, Number(layered), layer, access, format),
    dispatchCompute: u('glDispatchCompute', 3), memoryBarrier: u('glMemoryBarrier', 1), patchVertices: ((fn) => (n: number) => fn(0x8e72, n))(i('glPatchParameteri', 2)),
    clearTexture: (texture: number, format: number, type: number) => clearTex(texture, 0, format, type, null),
    copyImage: (from: number, to: number, target: number, width: number, height: number, depth: number) => copyImage(from, target, 0, 0, 0, 0, to, target, 0, 0, 0, 0, width, height, depth),
    copyBufferSubData: lazy('void glCopyBufferSubData(uint32 read, uint32 write, intptr from, intptr to, intptr size)'),
    clearBuffer: (target: number) => clearBuffer(target, 0x8229, 0x1903, 0x1401, null),
    workGroupSize: (id: number) => { const v = [0, 0, 0]; programSize(id, 0x8267, v); return v as [number, number, number]; },
    vendor: '', renderer: '',
  };
  api.vendor = String(string(0x1f00));
  api.renderer = String(string(0x1f01));
  // 只实现了引擎用到的那部分 WebGL2
  return api as unknown as HostGL;
}
