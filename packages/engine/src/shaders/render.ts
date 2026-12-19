import * as THREE from 'three';
import type { ShaderScene } from '@allay/template-sdk';
import { Device, type GL, type Image, type Linked, type Values } from './device';
import { CAMERA_POSITION_UNIFORM, FOG_UNIFORMS } from './glsl';
import { RENDER_STAGES } from './preprocess';
import { Geometry, mappedId } from './geometry';
import { resolveLayer, type Pack, type Program } from './programs';
import { skyAt, type Draw } from './scene';
import { colorIndex, outputs, Targets } from './targets';
import type { ExpressionEnv } from './expression';

const base: Program = {
  name: 'builtin', targets: [0], constants: {}, fullscreen: false,
  vertex: `precision highp float;
    in vec3 position; in vec2 uv; in vec4 amColor;
    uniform mat4 projectionMatrix, modelViewMatrix; uniform mat3 amMapMatrix;
    uniform vec3 amLightPosition; uniform float amLightLevel;
    #ifdef AM_INSTANCED
    in mat4 instanceMatrix; in vec3 amInstanceColor; in float amInstanceOpacity;
    #endif
    out vec2 vUv; out vec4 tint; out float blockLight;
    void main(){vec4 p=vec4(position,1.); tint=amColor;
    #ifdef AM_INSTANCED
      p=instanceMatrix*p; tint*=vec4(amInstanceColor,amInstanceOpacity);
    #endif
      p=modelViewMatrix*p; blockLight=max(0.,amLightLevel-distance(p.xyz,amLightPosition))/15.;
      gl_Position=projectionMatrix*p; vUv=(amMapMatrix*vec3(uv,1.)).xy;}`,
  fragment: `precision highp float;
    in vec2 vUv; in vec4 tint; in float blockLight;
    uniform sampler2D gtexture; uniform float alphaTestRef;
    uniform vec3 amLightColor;
    out vec4 outColor;
    void main(){vec4 c=texture(gtexture,vUv)*tint; if(c.a<=alphaTestRef)discard;
      c.rgb+=c.rgb*amLightColor*blockLight; outColor=c;}`,
};
// 常规混合写到透明黑上，得到的是包的颜色空间里的预乘值。必须先除掉混合产生的 alpha，再做后处理或 sRGB 解码。
// 包的 alpha 可能另有用途，只在原几何确实半透明时校正，最终覆盖率始终取 Three 的原材质。
const foreground = `vec3 straight(vec4 c,float a){return a>0. && a<1. && c.a>0. && c.a<1. ? c.rgb/c.a : c.rgb;}`;
// 只写颜色，Three 的深度原样留给之后的叠层。
const resolve: Program = {
  name: 'resolve', targets: [], constants: {}, fullscreen: true,
  vertex: `in vec3 position; void main(){gl_Position=vec4(position.xy*2.-1.,0.,1.);}`,
  fragment: `precision highp float; precision highp sampler2D;
    uniform sampler2D coverage, result; uniform bool blended; out vec4 outColor;
    ${foreground}
    void main(){ivec2 p=ivec2(gl_FragCoord.xy); float a=clamp(texelFetch(coverage,p,0).a,0.,1.);
      vec4 c=texture(result,gl_FragCoord.xy/vec2(textureSize(coverage,0)));
      vec3 rgb=clamp(blended?straight(c,a):c.rgb,0.,1.);
      vec3 linear=mix(pow((rgb+0.055)/1.055,vec3(2.4)),rgb/12.92,lessThanEqual(rgb,vec3(0.04045)));
      outColor=a>0.?vec4(linear*a,a):vec4(0.);}`,
};
const unpremultiply: Program = {
  name: 'foreground', targets: [], constants: {}, fullscreen: true, vertex: resolve.vertex,
  fragment: `precision highp float; precision highp sampler2D;
    uniform sampler2D coverage, result; out vec4 outColor;
    ${foreground}
    void main(){ivec2 p=ivec2(gl_FragCoord.xy); vec4 c=texelFetch(result,p,0);
      outColor=vec4(straight(c,texelFetch(coverage,p,0).a),c.a);}`,
};
// 在远平面画一个全屏三角形，深度测试 LEQUAL 只通过深度仍为清除值 1 的像素，即没有任何几何的地方。
// 不采样也不写深度，不与正在写的 colortex0 形成反馈环。
const voidMask: Program = {
  name: 'void', targets: [], constants: {}, fullscreen: true,
  vertex: `in vec3 position; void main(){gl_Position=vec4(position.xy*2.-1.,1.,1.);}`,
  fragment: `precision highp float; out vec4 outColor; void main(){outColor=vec4(0.);}`,
};

function blend(gl: GL, spec: string | undefined, transparent: boolean) {
  if (spec === 'off' || (!spec && !transparent)) { gl.disable(gl.BLEND); return false; }
  const factors: Record<string, number> = {
    ZERO: gl.ZERO, ONE: gl.ONE, SRC_ALPHA: gl.SRC_ALPHA, ONE_MINUS_SRC_ALPHA: gl.ONE_MINUS_SRC_ALPHA,
    SRC_COLOR: gl.SRC_COLOR, ONE_MINUS_SRC_COLOR: gl.ONE_MINUS_SRC_COLOR, DST_COLOR: gl.DST_COLOR, ONE_MINUS_DST_COLOR: gl.ONE_MINUS_DST_COLOR,
    DST_ALPHA: gl.DST_ALPHA, ONE_MINUS_DST_ALPHA: gl.ONE_MINUS_DST_ALPHA
  };
  const [s, d, sa, da] = (spec ?? 'SRC_ALPHA ONE_MINUS_SRC_ALPHA ONE ONE_MINUS_SRC_ALPHA').split(/\s+/).map((name) => factors[name]);
  if (s === undefined || d === undefined) throw new Error(`Unsupported blend ${spec}`);
  gl.enable(gl.BLEND);
  // 常规直通混合的 alpha 只乘一次，供后续恢复前景色。显式指定的其他混合方式保留包的语义。
  const standard = s === gl.SRC_ALPHA && d === gl.ONE_MINUS_SRC_ALPHA;
  gl.blendFuncSeparate(s, d, sa ?? (standard ? gl.ONE : s), da ?? d);
  return standard && (sa === undefined || sa === gl.ONE) && (da === undefined || da === gl.ONE_MINUS_SRC_ALPHA);
}
const stage = {
  basic: 'NONE', textured: 'PARTICLES', skybasic: 'SKY', skytextured: 'CUSTOM_SKY', terrain: 'TERRAIN_SOLID',
  entities: 'ENTITIES', block: 'BLOCK_ENTITIES', hand: 'HAND_SOLID', water: 'TERRAIN_TRANSLUCENT', overlay: 'NONE',
} as const;
const identity = new THREE.Matrix4();
const identityUv = new THREE.Matrix3();
const ortho = new THREE.Matrix4().makeOrthographic(0, 1, 1, 0, -1, 1);

/**
 * 已链接的程序活到 dispose。渲染目标和包内纹理在 suspend() 时释放、下次 render() 用构造时的 images 重建，
 * 调用方在本对象存活期间不能关闭这些 ImageBitmap。模板几何的缓冲和材质贴图在 resetScene() 时释放。
 */
export class ShaderRenderer {
  private readonly linked = new Map<Program, Linked>();
  private readonly instanced = new Map<Program, Linked>();
  private readonly geometry: Geometry;
  private readonly dev: Device;
  private targets?: Targets;
  private readonly gl: GL;
  private values: Values = {};
  private readonly view = new THREE.Matrix4();
  private blended = false;
  constructor(private readonly renderer: THREE.WebGLRenderer, private readonly pack: Pack, readonly width: number, readonly height: number, private readonly images: Map<string, ImageBitmap>) {
    this.gl = renderer.getContext() as GL;
    this.dev = new Device(this.gl);
    try {
      this.geometry = new Geometry(this.dev, pack.config.ids);
      for (const program of [base, resolve, unpremultiply, voidMask, ...pack.programs.values()]) this.linked.set(program, this.dev.link(program));
      this.allocate();
    } catch (error) { this.dispose(); throw error; }
    finally { renderer.resetState(); }
  }
  dispose() { this.dev.dispose(); this.targets = undefined; }
  /** 换场景：释放旧几何的顶点缓冲和材质贴图，保留程序和渲染目标。 */
  resetScene() {
    this.values = {};
    this.geometry.resetScene();
    this.targets?.resetScene();
    this.dev.release('scene');
  }
  /** 关闭光影：再释放全部渲染目标和包内纹理，只留程序。 */
  suspend() {
    this.resetScene();
    this.targets = undefined;
    this.dev.release('targets');
  }
  /** 上传前固定解包状态，Three 上一次上传可能留下 FLIP_Y 或预乘。 */
  private allocate() {
    const gl = this.gl;
    gl.bindBuffer(gl.PIXEL_UNPACK_BUFFER, null);
    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, 0);
    gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, 0);
    gl.pixelStorei(gl.UNPACK_COLORSPACE_CONVERSION_WEBGL, gl.NONE);
    gl.pixelStorei(gl.UNPACK_ALIGNMENT, 4);
    gl.pixelStorei(gl.UNPACK_ROW_LENGTH, 0);
    gl.pixelStorei(gl.UNPACK_SKIP_ROWS, 0);
    gl.pixelStorei(gl.UNPACK_SKIP_PIXELS, 0);
    if (this.targets) return this.targets;
    try {
      this.targets = new Targets(this.dev, this.pack, this.width, this.height, this.images);
      this.check('allocate');
    } catch (error) { this.targets = undefined; this.dev.release('targets'); throw error; }
    return this.targets;
  }
  private get live() {
    if (!this.targets) throw new Error('Shader targets released');
    return this.targets;
  }
  private check(stage: string) {
    const code = this.gl.getError();
    if (code !== this.gl.NO_ERROR) throw new Error(`${stage}: WebGL 0x${code.toString(16)}`);
  }
  private sampler(pass: Program, name: string, map: Image, writing: Image[]) {
    const b = this.live;
    const group = pass.name.startsWith('gbuffers_') ? 'gbuffers' : pass.name.replace(/\d+$/, '');
    const custom = b.custom.get(`texture.${group}.${name}`) ?? b.custom.get(`texture.${name}`);
    if (custom) return custom.handle;
    const index = colorIndex(name);
    if (index >= 0) {
      const image = b.color(index);
      return (writing.includes(image) ? b.black : image).handle;
    }
    if (/^depthtex[0-2]$/.test(name)) return (b.depth[Number(name.at(-1))] ?? b.depth[0]!).handle;
    if (name === 'shadow' || name === 'shadowtex0') return b.shadow[0]!.handle;
    if (name === 'watershadow' || name === 'shadowtex1') return (b.shadow[1] ?? b.shadow[0]!).handle;
    if (/^shadowcolor[01]?$/.test(name)) {
      const image = b.color(name.endsWith('1') ? 1 : 0, false, true);
      return (writing.includes(image) ? b.black : image).handle;
    }
    switch (name) {
      case 'gtexture': case 'texture': case 'am_texture': case 'tex': return map.handle;
      case 'lightmap': return b.lightmap.handle;
      case 'noisetex': return (b.custom.get('texture.noise') ?? b.noise).handle;
      case 'normals': return b.normal.handle;
      default: return b.black.handle;
    }
  }
  private draw(draw: Draw, camera: THREE.Camera, shadow: boolean) {
    const { gl, pack } = this;
    const b = this.live;
    const { mesh, info } = draw;
    if (mesh instanceof THREE.InstancedMesh && !mesh.count) return;
    const geometry = mesh.geometry as THREE.BufferGeometry;
    const end = geometry.index?.count ?? geometry.getAttribute('position').count;
    const groups = Array.isArray(mesh.material) ? geometry.groups : [{ start: 0, count: end, materialIndex: 0 }];
    const modelViewMatrix = new THREE.Matrix4().multiplyMatrices(camera.matrixWorldInverse, mesh.matrixWorld);
    const normalMatrix = new THREE.Matrix3().getNormalMatrix(modelViewMatrix);
    const projectionMatrix = camera.projectionMatrix;
    // 镜头灯在主镜头的局部坐标里。阴影遍的 camera 是阴影相机，距离仍按主镜头量（glsl.ts 的 amLightCoords）。
    const amLampModelView = shadow ? new THREE.Matrix4().multiplyMatrices(this.view, mesh.matrixWorld) : modelViewMatrix;
    const props = pack.config.properties;
    for (const group of groups) {
      const mat = (Array.isArray(mesh.material) ? mesh.material[group.materialIndex ?? 0] : mesh.material) as THREE.MeshBasicMaterial | undefined;
      if (!mat?.visible || !mat.opacity) continue;
      const start = Math.max(group.start, geometry.drawRange.start);
      const count = Math.min(group.start + group.count, end, geometry.drawRange.start + geometry.drawRange.count) - start;
      if (count <= 0) continue;
      const pass = shadow ? pack.programs.get('shadow')! : resolveLayer(info.layer, pack.programs) ?? base;
      let program = this.linked.get(pass)!;
      if (mesh instanceof THREE.InstancedMesh) {
        if (!this.instanced.has(pass)) this.instanced.set(pass, this.dev.link(pass, true));
        program = this.instanced.get(pass)!;
      }
      const colors = outputs(pass).map(i => b.color(i, false, shadow));
      this.dev.target(colors, shadow ? b.shadow[0] : b.depth[0]);
      gl.enable(gl.DEPTH_TEST);
      gl.depthMask(true);
      if (mat.side === THREE.DoubleSide) gl.disable(gl.CULL_FACE);
      else { gl.enable(gl.CULL_FACE); gl.cullFace(mat.side === THREE.BackSide ? gl.FRONT : gl.BACK); }
      gl.frontFace(mesh.matrixWorld.determinant() < 0 ? gl.CW : gl.CCW);
      const standard = blend(gl, props[`blend.${pass.name}`], !shadow && mat.transparent);
      if (!shadow && standard && colors.includes(b.color(0))) this.blended = true;
      if (mat.map?.matrixAutoUpdate) mat.map.updateMatrix();
      const map = b.map(mat.map);
      const values = {
        ...this.values, renderStage: RENDER_STAGES.indexOf(stage[info.layer]), modelViewMatrix, normalMatrix, projectionMatrix, modelMatrix: mesh.matrixWorld, amLampModelView,
        entityId: mappedId(pack.config.ids.entity, info.id), blockEntityId: mappedId(pack.config.ids.block, info.id), heldItemId: mappedId(pack.config.ids.item, info.id),
        alphaTestRef: mat.alphaTest, amMapMatrix: mat.map?.matrix ?? identityUv, atlasSize: [map.width, map.height], entityColor: [0, 0, 0, 0]
      };
      this.dev.bind(program, values, (name) => this.sampler(pass, name, map, colors));
      this.geometry.draw(program, draw, mat, start, count);
    }
  }
  private screen(pass: Program) {
    const { gl, pack } = this;
    const b = this.live;
    const props = pack.config.properties;
    const final = pass.name === 'final';
    const shadow = pass.name.startsWith('shadowcomp');
    const slots = outputs(pass);
    const colors = final ? [b.result] : slots.map(i => b.color(i, true, shadow));
    const { width, height } = colors[0]!;
    this.dev.target(colors);
    gl.disable(gl.DEPTH_TEST);
    gl.disable(gl.CULL_FACE);
    blend(gl, props[`blend.${pass.name}`], false);
    const [scale = 1, x = 0, y = 0] = (props[`scale.${pass.name}`] ?? '1').split(/\s+/).map(Number);
    gl.viewport(Math.round(x * width), Math.round(y * height), Math.round(scale * width), Math.round(scale * height));
    const program = this.linked.get(pass)!;
    this.dev.bind(program, { ...this.values, modelViewMatrix: identity, projectionMatrix: ortho }, (name) => this.sampler(pass, name, b.white, colors));
    this.geometry.screen(program);
    if (!final) for (const i of slots) {
      b.mip(b.color(i, true, shadow));
      const name = shadow ? `shadowcolor${i}` : `colortex${i}`;
      if (props[`flip.${pass.name}.${name}`] !== 'false') b.flip(i, shadow);
    }
    this.check(pass.name);
  }
  /** 包可能在 prepare 或 deferred 里画满天空。在下一批几何混合前，只清掉尚无几何深度的底色。 */
  private clearVoid(beforeGeometry: boolean) {
    const { gl, dev, live: b } = this;
    const color = b.color(0);
    if (beforeGeometry) {
      dev.target([color]);
      gl.clearColor(0, 0, 0, 0);
      gl.clear(gl.COLOR_BUFFER_BIT);
      b.mip(color);
      return;
    }
    dev.target([color], b.depth[0]);
    gl.enable(gl.DEPTH_TEST);
    gl.depthMask(false);
    gl.disable(gl.BLEND);
    gl.disable(gl.CULL_FACE);
    const program = this.linked.get(voidMask)!;
    gl.useProgram(program.handle);
    this.geometry.screen(program);
    b.mip(color);
  }
  /** 包的后处理通常忽略或重写 alpha，在交给它之前还原直通颜色。没有后处理时合并到 resolve。 */
  private restoreForeground() {
    if (!this.blended) return;
    const { gl, dev, live: b } = this;
    const { src, dst } = b.replaceForeground();
    dev.target([dst]);
    gl.disable(gl.DEPTH_TEST);
    gl.disable(gl.BLEND);
    gl.disable(gl.CULL_FACE);
    const program = this.linked.get(unpremultiply)!;
    dev.bind(program, {}, (name) => name === 'coverage' ? b.coverage.handle : src.handle);
    this.geometry.screen(program);
    b.mip(dst);
    this.blended = false;
  }
  private copyDepth(images: Image[]) {
    if (images.length < 2) return;
    const gl = this.gl;
    const { width, height } = images[0]!;
    this.dev.target([], images[0]);
    const copy = gl.createFramebuffer();
    try {
      gl.bindFramebuffer(gl.DRAW_FRAMEBUFFER, copy);
      gl.drawBuffers([]);
      for (const dst of images.slice(1)) {
        gl.framebufferTexture2D(gl.DRAW_FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.TEXTURE_2D, dst.handle, 0);
        gl.blitFramebuffer(0, 0, width, height, 0, 0, width, height, gl.DEPTH_BUFFER_BIT, gl.NEAREST);
      }
    } finally { gl.deleteFramebuffer(copy); }
  }
  render(target: THREE.WebGLRenderTarget, camera: THREE.Camera, draws: Draw[], settings: ShaderScene, t: number, fps: number) {
    const { gl, pack, dev, width, height, renderer } = this;
    const { constants: c } = pack;
    this.view.copy(camera.matrixWorldInverse);
    this.blended = false;
    const sky = skyAt(t, camera, settings, Number(c.sunPathRotation ?? 0), Number(c.shadowDistance ?? 128));
    const view = camera as THREE.PerspectiveCamera;
    const position = camera.getWorldPosition(new THREE.Vector3());
    this.values = {
      ...sky.values,
      amLampPosition: sky.values.amLightPosition, amLampLevel: sky.values.amLightLevel,
      [FOG_UNIFORMS.color]: [...sky.values.fogColor, 1], [FOG_UNIFORMS.start]: view.near,
      [FOG_UNIFORMS.end]: view.far, [FOG_UNIFORMS.density]: 0, renderStage: 0,
      frameTimeCounter: t, frameTime: 1 / fps, frameCounter: Math.floor(t * fps + 1e-6), rainStrength: 0, wetness: 0,
      viewWidth: width, viewHeight: height, aspectRatio: width / height, near: view.near, far: view.far, screenBrightness: 1,
      cameraPosition: position, [CAMERA_POSITION_UNIFORM]: position, previousCameraPosition: position, chunkOffset: [0, 0, 0], gbufferModelView: camera.matrixWorldInverse, gbufferModelViewInverse: camera.matrixWorld,
      gbufferProjection: camera.projectionMatrix, gbufferProjectionInverse: camera.projectionMatrixInverse,
      gbufferPreviousModelView: camera.matrixWorldInverse, gbufferPreviousProjection: camera.projectionMatrix,
    };
    const input: ExpressionEnv = Object.create(null);
    for (const [name, value] of Object.entries(this.values)) input[name] = value instanceof THREE.Vector3 ? value.toArray() : value instanceof THREE.Matrix3 || value instanceof THREE.Matrix4 ? [...value.elements] : value;
    Object.assign(this.values, pack.config.uniforms(input));
    renderer.setRenderTarget(target);
    const output = gl.getParameter(gl.FRAMEBUFFER_BINDING) as WebGLFramebuffer;
    try {
      gl.bindVertexArray(dev.vao);
      gl.activeTexture(gl.TEXTURE0);
      const b = this.allocate();
      gl.disable(gl.SCISSOR_TEST);
      gl.colorMask(true, true, true, true);
      gl.depthFunc(gl.LEQUAL);
      gl.blendEquation(gl.FUNC_ADD);
      gl.bindTexture(gl.TEXTURE_2D, b.coverage.handle);
      gl.copyTexSubImage2D(gl.TEXTURE_2D, 0, 0, 0, 0, 0, width, height);
      b.reset(sky.values.skyColor[2]!, sky.values.amLightColor);
      if (pack.programs.has('shadow')) {
        for (const draw of draws) if (!draw.info.layer.startsWith('sky') && draw.info.layer !== 'water') this.draw(draw, sky.shadow, true);
        this.copyDepth(b.shadow);
        for (const draw of draws) if (draw.info.layer === 'water') this.draw(draw, sky.shadow, true);
      }
      for (const pass of [...pack.shadowcomp, ...pack.prepare]) this.screen(pass);
      const writesColor = (pass: Program) => outputs(pass).includes(0);
      // 保留包在 prepare 里使用的清屏色和其他附件。只在几何即将向场景颜色做混合时去掉底色。
      const mixesColor = (draw: Draw) => {
        const pass = resolveLayer(draw.info.layer, pack.programs) ?? base;
        if (!writesColor(pass)) return false;
        const spec = pack.config.properties[`blend.${pass.name}`];
        if (spec) return spec !== 'off';
        const { material } = draw.mesh;
        return Array.isArray(material) ? material.some(mat => mat.transparent) : material.transparent;
      };
      if ((c.colortex0ClearColor || pack.prepare.some(writesColor)) && draws.some(mixesColor)) this.clearVoid(true);
      for (const draw of draws) if (draw.info.layer !== 'water') this.draw(draw, camera, false);
      this.copyDepth(b.depth);
      // 只在 deferred 接管场景颜色前反预乘。若它只更新辅助附件，水面仍需在原预乘颜色上混合。
      const deferredColor = pack.deferred.some(writesColor);
      if (deferredColor) this.restoreForeground();
      for (const pass of pack.programs.values()) if (pass.name.startsWith('gbuffers_')) for (const i of outputs(pass)) b.mip(b.color(i));
      this.check('gbuffers');
      for (const pass of pack.deferred) this.screen(pass);
      if (deferredColor && draws.some(draw => draw.info.layer === 'water' && mixesColor(draw))) this.clearVoid(false);
      for (const draw of draws) if (draw.info.layer === 'water') this.draw(draw, camera, false);
      const final = pack.programs.get('final');
      if (pack.composite.length || final) this.restoreForeground();
      for (const pass of pack.composite) this.screen(pass);
      if (final) this.screen(final);
      const result = final ? b.result : b.color(0);
      gl.bindFramebuffer(gl.FRAMEBUFFER, output);
      gl.viewport(0, 0, width, height);
      gl.disable(gl.BLEND); gl.disable(gl.CULL_FACE); gl.disable(gl.DEPTH_TEST);
      gl.depthMask(false);
      const program = this.linked.get(resolve)!;
      this.dev.bind(program, { blended: this.blended }, (name) => name === 'coverage' ? b.coverage.handle : result.handle);
      this.geometry.screen(program);
      this.check('resolve');
    } finally {
      for (let i = 0; i < dev.bound; i++) gl.bindSampler(i, null);
      gl.bindVertexArray(null);
      renderer.resetState();
      renderer.setRenderTarget(target);
    }
  }
}
