// 用记录调用的渲染器检查每个子帧的接线、缓冲生命周期和异常路径。颜色与深度取样由 WebGL2 测试覆盖。
import { createRequire } from 'node:module';
import { pathToFileURL } from 'node:url';
import { describe, expect, it, vi } from 'vitest';
import { Clipper } from '../../packages/engine/src/clip';
import { Compositor } from '../../packages/engine/src/compositor';
import { DeterminismGuard, DeterminismViolation } from '../../packages/engine/src/harden';
import { FramePipeline, ScenePost } from '../../packages/engine/src/pipeline';
import { computeStage } from '../../packages/engine/src/stage';
import type { SetupContext } from '../../packages/template-sdk/src/index';

const { resolve } = createRequire(new URL('../../packages/engine/package.json', import.meta.url));
const THREE = await import(new URL('./three.module.js', pathToFileURL(resolve('three'))).href) as SetupContext['THREE'];
type Scene = InstanceType<typeof THREE.Scene>;
type Target = InstanceType<typeof THREE.WebGLRenderTarget>;
const fragment = 'uniform float gain; vec4 post(vec2 uv) { return texture(sceneColor, uv) * gain; }';
const output = { width: 96, height: 54, fps: 60 };

function setup(guardPost?: (t: number, draw: () => void) => void) {
  const scene = new THREE.Scene();
  const camera = new THREE.OrthographicCamera();
  const gain = { value: 1 };
  const post = new ScenePost(fragment, { gain });
  const targets: Target[] = [];
  const cleared: Target[] = [];
  let current: Target | null = null;
  const renderer = {
    autoClear: true,
    info: { programs: [] },
    getContext: () => ({ MAX_TEXTURE_SIZE: 1, MAX_RENDERBUFFER_SIZE: 2, getParameter: () => 256 }),
    setRenderTarget(target: Target | null) {
      current = target;
    },
    setClearColor() {},
    clear() {
      if (current) cleared.push(current);
    },
    compile: vi.fn((_scene: Scene) => {}),
    render: vi.fn((_scene: Scene) => {}),
    readRenderTargetPixels() {},
  };
  const pipeline = new FramePipeline(renderer as never, output.width, output.height, true, guardPost);
  const opts = { scene, camera, post, times: [0], update(_t: number) { post.syncUniforms(); } };
  renderer.render.mockImplementation(() => {
    if (current) targets.push(current);
  });
  return { scene, camera, post, gain, renderer, pipeline, opts, targets, cleared, current: () => current };
}

describe('T-ENG-POST-3 参数和预编译', () => {
  it('保护内置输入，校验 uniform 和开关', () => {
    expect(() => new ScenePost('  ')).toThrow(/source/);
    expect(() => new ScenePost(fragment, null as never)).toThrow(/uniforms/);
    for (const key of ['sceneColor', 'sceneDepth', 'pixelScale', 'resolution', '__proto__', 'gl_FragCoord', 'bad-key', '1x', 'post', 'fragColor']) {
      expect(() => new ScenePost(fragment, { [key]: { value: 0 } })).toThrow(/reserved or invalid/);
    }
    expect(() => new ScenePost(fragment, { gain: {} as never })).toThrow(/invalid post uniform/);
    const { post, gain, pipeline } = setup();
    expect(Object.keys(post.handle)).toEqual(['enabled']);
    expect(() => Object.defineProperty(post.handle, 'enabled', { get: () => false })).toThrow(TypeError);
    expect(post.handle.enabled).toBe(true);
    expect(() => { post.handle.enabled = 1 as never; }).toThrow(/enabled/);
    expect(post.material.uniforms.gain).not.toBe(gain);
    expect(post.material.uniforms.gain!.value).toBe(gain.value);
    expect(post.material.blending).toBe(THREE.NoBlending);
    post.material.dispose();
    pipeline.dispose();
  });

  it('拒绝 Three 在全屏通道中写入的名字，保留精灵专用的 center 和相近名字', () => {
    for (const name of [
      'modelMatrix', 'modelViewMatrix', 'normalMatrix', 'viewMatrix', 'projectionMatrix',
      'cameraPosition', 'isOrthographic', 'logDepthBufFC', 'receiveShadow', 'toneMappingExposure', 'dfgLUT',
      'SHADER_TYPE', 'SHADER_NAME', 'main',
    ]) {
      expect(() => new ScenePost(fragment, { [name]: { value: 1 } })).toThrow(`reserved or invalid post uniform: ${name}`);
    }
    const post = new ScenePost(fragment, { center: { value: 307 }, uModelMatrix: { value: 2 } });
    expect(post.material.uniforms.center!.value).toBe(307);
    expect(post.material.uniforms.uModelMatrix!.value).toBe(2);
    post.material.dispose();
  });

  it('注册时不执行映射、自有或继承的 value 访问器', () => {
    const read = vi.fn(() => 1);
    const accessor = { get value() { return read(); } };
    const inherited = Object.create(accessor) as { value: number };
    expect(() => new ScenePost(fragment, { get gain() { return { value: read() }; } })).toThrow(/invalid post uniform: gain/);
    expect(() => new ScenePost(fragment, { gain: accessor })).toThrow(/invalid post uniform: gain/);
    expect(() => new ScenePost(fragment, { gain: inherited })).toThrow(/invalid post uniform: gain/);
    expect(read).not.toHaveBeenCalled();
  });

  it('注册后替换的 getter 只在启用的子帧受保护地读取，Three 取值不会回调模板', () => {
    const guard = new DeterminismGuard(true);
    const gain = { value: 1, get needsUpdate(): boolean { throw new Error('unexpected needsUpdate'); } };
    const post = new ScenePost(fragment, { gain });
    const slot = post.material.uniforms.gain!;
    Object.defineProperty(gain, 'value', { configurable: true, get: () => Date.now() });
    post.handle.enabled = false;
    guard.run(() => post.syncUniforms());
    post.handle.enabled = true;
    expect(() => guard.run(() => post.syncUniforms())).toThrow(DeterminismViolation);
    expect(Reflect.get(slot, 'needsUpdate')).not.toBe(false);
    expect(slot.value).toBe(1);
    Object.defineProperty(gain, 'value', { value: 3, writable: true });
    guard.run(() => post.syncUniforms());
    expect(post.material.uniforms.gain).toBe(slot);
    expect(slot.value).toBe(3);
    post.material.dispose();
  });

  it('每次同步只读一次源值，复用包装对象，支持原地修改向量和更换贴图', () => {
    const read = vi.fn((source: { value: number }) => source.value);
    const gain = new Proxy({ value: 0 }, { get: read });
    const center = new THREE.Uniform(new THREE.Vector2());
    const image = { value: new THREE.Texture() };
    const first = image.value;
    const post = new ScenePost(fragment, { gain, secondGain: gain, center, image });
    const { uniforms } = post.material;
    const slot = uniforms.gain!;
    expect(read).not.toHaveBeenCalled();
    gain.value = 4;
    center.value.set(5, 6);
    image.value = new THREE.Texture();
    post.syncUniforms();
    expect(uniforms.gain).toBe(slot);
    expect(uniforms.secondGain).toBe(slot);
    expect(slot.value).toBe(4);
    expect(uniforms.center!.value).toBe(center.value);
    expect(uniforms.image!.value).toBe(image.value);
    expect(read).toHaveBeenCalledOnce();
    post.material.dispose();
    first.dispose();
    image.value.dispose();
  });

  it('T-ENG-POST-9 逐次报告预编译异常，仍检查关闭的后处理及已生成程序的链接状态', () => {
    const { scene, camera, renderer, pipeline, current, post } = setup();
    post.handle.enabled = false;
    const linked = vi.fn();
    Object.assign(renderer.info, { programs: [{ getUniforms: linked }] });
    renderer.compile.mockImplementation(s => { throw new Error(s === scene ? 'scene' : 'unknown include'); });
    const errors: string[] = [];
    pipeline.compileScene(scene, camera, post, error => errors.push(String(error)));
    expect(errors).toEqual(['Error: scene', 'Error: unknown include']);
    expect(linked).toHaveBeenCalledOnce();
    expect(current()).toBeNull();
    post.material.dispose();
    pipeline.dispose();
  });

  it('预编译包含关闭的后处理，编译抛错也解除材质与目标绑定', () => {
    const { scene, camera, renderer, pipeline, current, post } = setup();
    post.handle.enabled = false;
    renderer.compile.mockImplementation((s) => {
      if (s === scene) return;
      expect((s.children[0] as InstanceType<typeof THREE.Mesh>).material).toBe(post.material);
      throw new Error('compile failed');
    });
    expect(() => pipeline.compileScene(scene, camera, post)).toThrow('compile failed');
    expect(current()).toBeNull();
    const fullscreen = renderer.compile.mock.calls[1]![0].children[0] as InstanceType<typeof THREE.Mesh>;
    expect(fullscreen.material).not.toBe(post.material);
    post.material.dispose();
    pipeline.dispose();
  });
});

describe('T-ENG-POST-4 子帧和渲染生命周期', () => {
  it('逐子帧按 update 的开关选输入，第一次启用才分配，先解绑合成再执行后处理', () => {
    const { scene, renderer, pipeline, current, post, gain, opts, cleared } = setup();
    const calls: string[] = [];
    const outputs: Target[] = [];
    let main: Target | null = null;
    let source: unknown;
    renderer.render.mockImplementation((s) => {
      if (s === scene) {
        main = current()!;
        expect(!!main.depthTexture).toBe(gain.value > 0);
        source = main.texture;
        calls.push('scene');
        return;
      }
      const material = (s.children[0] as InstanceType<typeof THREE.Mesh>).material as InstanceType<typeof THREE.RawShaderMaterial>;
      const u = material.uniforms;
      if (material === post.material) {
        calls.push('post');
        const target = current()!;
        expect(cleared.at(-1)).toBe(target);
        expect(target.depthBuffer).toBe(false);
        expect(u.sceneColor!.value).toBe(main!.texture);
        expect(u.sceneDepth!.value).toBe(main!.depthTexture);
        expect(u.gain!.value).toBe(gain.value);
        expect(u.resolution!.value.toArray()).toEqual([192, 108]);
        expect(u.pixelScale!.value).toBe(2);
        outputs.push(target);
        source = target.texture;
      } else if (u.uWeight) {
        calls.push('accumulate');
        expect(u.tSrc!.value).toBe(source);
        expect(u.uWeight.value).toBe(0.25);
      } else calls.push('resolve');
    });
    pipeline.renderToPixels({
      ...opts,
      times: [0, 1, 2, 3],
      update(t) {
        expect(post.material.uniforms.sceneColor!.value).toBeNull();
        expect(post.material.uniforms.sceneDepth!.value).toBeNull();
        gain.value = t;
        post.handle.enabled = t % 2 === 1;
        post.syncUniforms();
      },
      afterScene: () => { calls.push('unbind'); },
    }, 'straight', [0, 0, 0]);
    expect(calls).toEqual([
      'scene', 'unbind', 'accumulate',
      'scene', 'unbind', 'post', 'accumulate',
      'scene', 'unbind', 'accumulate',
      'scene', 'unbind', 'post', 'accumulate', 'resolve',
    ]);
    expect(outputs[0]).toBe(outputs[1]);
    expect(cleared.filter((rt) => rt === outputs[0])).toHaveLength(2);
    expect(current()).toBeNull();
    post.material.dispose();
    pipeline.dispose();
  });

  it('尺寸和采样倍率随预览变化，命中已处理的帧缓存，切换模板释放附加目标和深度', () => {
    const { pipeline, opts, post, targets } = setup();
    expect(pipeline.renderToCanvas(opts, 't')).toBe(false);
    const [scene, outputTarget] = targets;
    expect(scene!.depthTexture).toBeInstanceOf(THREE.DepthTexture);
    expect(outputTarget!.width).toBe(192);
    expect(pipeline.renderToCanvas(opts, 't')).toBe(true);
    expect(targets).toHaveLength(3);
    pipeline.setSize(160, 90);
    expect(pipeline.renderToCanvas(opts, 't')).toBe(false);
    expect(post.resolution.toArray()).toEqual([160, 90]);
    expect(post.material.uniforms.pixelScale!.value).toBe(1);
    expect([outputTarget!.width, outputTarget!.height]).toEqual([160, 90]);
    const release = vi.spyOn(outputTarget!, 'dispose');
    pipeline.clearPreviewFrames();
    pipeline.releasePost();
    pipeline.releasePost();
    expect(release).toHaveBeenCalledOnce();
    expect(scene!.depthTexture).toBeNull();
    targets.length = 0;
    pipeline.renderToPixels({ ...opts, post: undefined }, 'straight', [0, 0, 0]);
    expect(targets).toHaveLength(3);
    expect(targets[0]!.depthTexture).toBeNull();
    post.material.dispose();
    pipeline.dispose();
  });

  it('T-ENG-POST-10 只保护启用子帧的后处理上传，嵌套分量和数组访问仍能触发确定性诊断', () => {
    const guard = new DeterminismGuard(true);
    const times: number[] = [];
    const { pipeline, renderer, current, post, opts } = setup((t, draw) => {
      times.push(t);
      guard.run(draw);
    });
    const vector = new THREE.Vector2(1, 2);
    const matrix = new THREE.Matrix3();
    const data = new Float32Array([3, 4, 5]);
    const list = [{ vector, matrix, data }];
    const effect = new ScenePost(fragment, { list: { value: list } });
    const now = Date.now;
    const check = { ...opts, post: effect, times: [0.25, 0.75], update(t: number) {
      effect.handle.enabled = t > 0.5;
      effect.syncUniforms();
    } };
    const values: number[] = [];
    renderer.render.mockImplementation(s => {
      const mesh = s.children[0] as InstanceType<typeof THREE.Mesh> | undefined;
      if (mesh?.material !== effect.material) {
        if (Date.now !== now) throw new Error('保护范围超出了后处理');
        return;
      }
      // 模拟 Three 在 render 中才展开结构数组、向量、矩阵和扁平数组。
      const uploaded = effect.material.uniforms.list!.value as typeof list;
      const point = uploaded[0]!;
      values.push(point.vector.x, point.matrix.elements[0], point.data[2]!);
    });
    const draw = () => pipeline.renderToCanvas(check);
    draw();
    expect(values).toEqual([1, 1, 5]);
    expect(times).toEqual([0.75]);
    Object.defineProperty(vector, 'x', { configurable: true, get: () => Date.now() });
    expect(draw).toThrow(DeterminismViolation);
    Object.defineProperty(vector, 'x', { configurable: true, value: 6 });
    Object.defineProperty(list, 0, { configurable: true, get: () => { Math.random(); return { vector, matrix, data }; } });
    expect(draw).toThrow(DeterminismViolation);
    expect(Date.now).toBe(now);
    expect(current()).toBeNull();
    expect(effect.material.uniforms.sceneColor!.value).toBeNull();
    expect(effect.material.uniforms.sceneDepth!.value).toBeNull();
    Object.defineProperty(list, 0, { value: { vector, matrix, data } });
    data[2] = 8;
    draw();
    expect(values).toEqual([1, 1, 5, 6, 1, 8]);
    effect.material.dispose();
    post.material.dispose();
    pipeline.dispose();
  });

  it('异常不缓存残帧，清空临时引用和渲染目标，下一次可继续渲染', () => {
    const { pipeline, renderer, current, post, opts } = setup();
    const afterScene = vi.fn();
    renderer.render.mockImplementationOnce(() => {}).mockImplementationOnce(() => { throw new Error('post failed'); });
    expect(() => pipeline.renderToCanvas({ ...opts, afterScene }, 'failed')).toThrow('post failed');
    expect(afterScene).toHaveBeenCalledOnce();
    expect(renderer.autoClear).toBe(true);
    expect(current()).toBeNull();
    expect(post.material.uniforms.sceneColor!.value).toBeNull();
    expect(post.material.uniforms.sceneDepth!.value).toBeNull();
    expect(pipeline.renderToCanvas(opts, 'failed')).toBe(false);
    post.material.dispose();
    pipeline.dispose();
  });

  it('里层、外层和主场景逐次重设裁切坐标，后处理只用于主场景', () => {
    const { pipeline, renderer, opts, post, scene, targets } = setup();
    const stage = computeStage(output);
    const clipper = new Clipper(stage, () => true);
    const viewport = vi.spyOn(clipper, 'setViewport');
    const compositor = new Compositor(renderer as never, pipeline, stage, () => true, clipper);
    const outer = compositor.api().create({ width: 560, height: 300 });
    const inner = compositor.api().create({ width: 202, height: 104 });
    outer.scene.add(inner.object);
    scene.add(outer.object);
    pipeline.renderToPixels({
      ...opts,
      clipper,
      update: (t) => compositor.render(scene, t),
      afterScene: () => compositor.unbind(),
    }, 'straight', [0, 0, 0]);
    expect(viewport.mock.calls.map(([rt, local = stage]) => [rt.width, rt.height, local.width, local.height])).toEqual([
      [20, 10, 202, 104], [56, 30, 560, 300], [192, 108, 1920, 1080],
    ]);
    expect(targets.map((rt) => !!rt.depthTexture)).toEqual([false, false, true, false, false, false]);
    clipper.dispose();
    compositor.dispose();
    post.material.dispose();
    pipeline.dispose();
  });
});
