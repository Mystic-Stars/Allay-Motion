// 裁切的绑定、材质钩子和释放。真实场景的像素与深度在 tests/engine/engine.spec.ts 验收。
import { createRequire } from 'node:module';
import { pathToFileURL } from 'node:url';
import { describe, expect, it, vi } from 'vitest';
import { makeMaterial } from '../../packages/engine/src/blocks';
import { Clipper } from '../../packages/engine/src/clip';
import { FontRegistry } from '../../packages/engine/src/fonts';
import { displayTexture, EngineResources } from '../../packages/engine/src/resources';
import { createSprite } from '../../packages/engine/src/sprite';
import { makeCrisp, textObjectFrom } from '../../packages/engine/src/text';
import type { SetupContext } from '../../packages/template-sdk/src/index';

const { resolve } = createRequire(new URL('../../packages/engine/package.json', import.meta.url));
const THREE = await import(new URL('./three.module.js', pathToFileURL(resolve('three'))).href) as SetupContext['THREE'];
const stage = { width: 1920, height: 1080 };
const rect = { x: 20, y: -10, width: 80, height: 20 };
type Material = InstanceType<typeof THREE.MeshBasicMaterial>;

function compile(material: Material) {
  const shader = {
    vertexShader: THREE.ShaderLib.basic.vertexShader,
    fragmentShader: THREE.ShaderLib.basic.fragmentShader,
    uniforms: {} as Record<string, { value: unknown }>,
  };
  material.onBeforeCompile(shader as unknown as Parameters<Material['onBeforeCompile']>[0], {} as never);
  return shader;
}

describe('T-ENG-CLIP-3 绑定与更新边界', () => {
  it('先检查整棵子树，拒绝不支持的材质、重复裁切和 setup 后新增绑定', () => {
    let open = true;
    const clips = new Clipper(stage, () => open);
    const a = new THREE.Mesh();
    const b = new THREE.Mesh();
    const unsupported = new THREE.Mesh(new THREE.PlaneGeometry(), new THREE.ShaderMaterial());
    const group = new THREE.Group().add(a, new THREE.Group().add(b, unsupported));
    const original = a.material;
    expect(() => clips.clip(new THREE.Line(), rect)).toThrow(/MeshBasicMaterial/);
    expect(() => clips.clip(group, rect)).toThrow(/MeshBasicMaterial/);
    expect(a.material).toBe(original);
    unsupported.removeFromParent();
    clips.clip(b, rect);
    expect(() => clips.clip(group, rect)).toThrow(/already clipped/);
    expect(a.material).toBe(original);
    expect(() => clips.clip(b.clone(), rect)).toThrow(/already clipped/);
    clips.clip(a, rect);
    expect(() => clips.clip(a, rect)).toThrow(/already clipped/);
    // C248 允许文字全空，之后添加的底板和边框不属于这个裁区。
    const empty = new THREE.Group();
    clips.clip(empty, rect);
    empty.add(unsupported);
    open = false;
    expect(() => clips.clip(new THREE.Group(), rect)).toThrow(/setup/);
    clips.dispose();
    expect(a.material).toBe(original);
  });

  it('非法矩形不能改坏上一组边界，零宽或零高可用，遮罩和开关检查类型', () => {
    const clips = new Clipper(stage, () => true);
    const mesh = new THREE.Mesh(new THREE.PlaneGeometry(), new THREE.MeshBasicMaterial());
    expect(() => clips.clip(mesh, { ...rect, mask: {} as never })).toThrow(/mask/);
    expect(() => clips.clip(mesh, { ...rect, mask: new THREE.CubeTexture() })).toThrow(/2D texture/);
    expect(() => clips.clip(mesh, { ...rect, invert: 1 as never })).toThrow(/invert/);
    expect(() => clips.clip(mesh, { ...rect, width: -1 })).toThrow(RangeError);
    const handle = clips.clip(mesh, { ...rect, invert: true });
    const { uniforms } = compile(mesh.material);
    const bounds = uniforms.uClipBounds!.value as InstanceType<typeof THREE.Vector4>;
    expect(bounds.toArray()).toEqual([-20, -20, 60, 0]);
    expect(uniforms.uClipInvert!.value).toBe(true);
    expect(uniforms.uClipMask).toBeUndefined();
    expect(uniforms.uClipMaskTransform).toBeUndefined();
    expect(() => handle.setRect(0, 0, 1, -1)).toThrow(RangeError);
    expect(() => handle.setRect(NaN, 0, 1, 1)).toThrow(RangeError);
    expect(() => handle.setRect(0, Infinity, 1, 1)).toThrow(RangeError);
    expect(() => handle.setRect(Number.MAX_VALUE, 0, 1, 1)).toThrow(RangeError);
    expect(bounds.toArray()).toEqual([-20, -20, 60, 0]);
    handle.setRect(0, 1, 0, 2);
    expect(bounds.toArray()).toEqual([0, 0, 0, 2]);
    handle.setRect(2, 3, 4, 0);
    expect(bounds.toArray()).toEqual([0, 3, 4, 3]);
    expect(handle.enabled).toBe(true);
    handle.enabled = false;
    expect(() => { handle.enabled = 1 as never; }).toThrow(/enabled/);
    expect(uniforms.uClipEnabled!.value).toBe(false);
    clips.dispose();
  });
});

describe('T-ENG-CLIP-4 材质与重载', () => {
  it.each([false, true])('遮罩按子帧取样，乱序回跳和循环时仍取当前帧的 alpha（interpolate=%s）', async (interpolate) => {
    // 2 × 2 图集，每帧一个像素，按右上、左下、左上、右下播放。中间两档跨过遮罩阈值。
    const resources = new EngineResources(async () => ({
      kind: 'rgba' as const,
      width: 2,
      height: 2,
      data: new Uint8Array([0, 0, 0, 0, 0, 0, 0, 128, 0, 0, 0, 127, 0, 0, 0, 255]),
      mcmeta: JSON.stringify({ animation: { width: 1, height: 1, frames: [1, 2, 0, 3], frametime: 2, interpolate } }),
    }), () => undefined);
    const clips = new Clipper(stage, () => true);
    try {
      const mask = await resources.texture('test:mask', () => undefined);
      const mesh = new THREE.Mesh(new THREE.PlaneGeometry(), new THREE.MeshBasicMaterial());
      clips.clip(mesh, { ...rect, mask });
      const { uniforms, fragmentShader } = compile(mesh.material);
      expect(fragmentShader).toContain('uClipMaskTransform * vec3((p - uClipBounds.xy) / span, 1.0)');
      expect(fragmentShader).toContain('texture2D(uClipMask, maskUv).a');
      const texture = uniforms.uClipMask!.value as InstanceType<typeof THREE.Texture>;
      const display = displayTexture(mask);
      expect(display === mask).toBe(!interpolate);
      expect(texture === display).toBe(interpolate);
      expect(texture.image).toMatchObject({ width: 1, height: 1 });
      const release = vi.spyOn(display, 'dispose');
      const { width, height, data } = texture.image as { width: number; height: number; data: Uint8Array };
      // 只编译一次，按 Three 上传 uniform 的时机先取贴图后取矩阵。单帧不能再缩放一次。
      const sample = (t: number) => {
        resources.applyAnimations(t);
        expect(uniforms.uClipMask!.value).toBe(texture);
        const transform = uniforms.uClipMaskTransform!.value as InstanceType<typeof THREE.Matrix3>;
        const uv = new THREE.Vector2(0.25, 0.75).applyMatrix3(transform);
        const x = uv.x * width;
        const y = uv.y * height;
        expect([x % 1, y % 1]).toEqual([0.25, 0.75]);
        return data[4 * (Math.floor(y) * width + Math.floor(x)) + 3];
      };
      expect([0, 0.05, 0.1, 0.3, 0.2, 0.4, 0.15].map(sample)).toEqual([128, 128, 127, 255, 0, 128, 127]);
      clips.dispose();
      expect(release).not.toHaveBeenCalled();
    } finally {
      clips.dispose();
      resources.dispose();
    }
  });

  it('非插值多行图集只用当前帧生成 mipmap，线性放大不混入相邻帧，同帧复用缓冲', async () => {
    // 每帧 3×2，四帧分两行。第一帧底边是 127，下方相邻帧是 255，跨帧线性采样会把 127 抬过阈值。
    const pixels = new Uint8Array(6 * 4 * 4);
    const rows = [[0, 11], [127, 12], [255, 21], [128, 22]];
    for (const [y, row] of rows.entries()) for (let x = 0; x < 6; x++) {
      pixels[(y * 6 + x) * 4 + 3] = row[Math.floor(x / 3)]!;
    }
    const resources = new EngineResources(async () => ({
      kind: 'rgba' as const, width: 6, height: 4, data: pixels,
      mcmeta: JSON.stringify({ animation: { width: 3, height: 2, frames: [0, 3, 1, 2], frametime: 2 } }),
    }), () => undefined);
    const clips = new Clipper(stage, () => true);
    try {
      const atlas = await resources.texture('test:linear_mask', () => undefined, false, 'linear');
      if (!atlas) throw new Error('缺少测试图集');
      const original = vi.spyOn(atlas, 'dispose');
      const bind = (mask = atlas) => {
        const mesh = new THREE.Mesh(new THREE.PlaneGeometry(), new THREE.MeshBasicMaterial());
        clips.clip(mesh, { ...rect, mask });
        return compile(mesh.material).uniforms;
      };
      const a = bind(), b = bind();
      const frame = a.uClipMask!.value as InstanceType<typeof THREE.DataTexture>;
      const release = vi.spyOn(frame, 'dispose');
      expect(frame).not.toBe(atlas);
      expect(frame.image).toMatchObject({ width: 3, height: 2 });
      expect(frame.magFilter).toBe(THREE.LinearFilter);
      expect(frame.minFilter).toBe(THREE.LinearMipmapLinearFilter);
      expect(frame.generateMipmaps).toBe(true);
      expect([frame.wrapS, frame.wrapT]).toEqual([THREE.ClampToEdgeWrapping, THREE.ClampToEdgeWrapping]);
      const data = frame.image.data;
      if (!(data instanceof Uint8Array)) throw new Error('缺少 RGBA8 缓冲');
      const sample = (t: number, uniforms: typeof a) => {
        resources.applyAnimations(t);
        const transform = uniforms.uClipMaskTransform!.value as InstanceType<typeof THREE.Matrix3>;
        expect(new THREE.Vector2(0.25, 0.125).applyMatrix3(transform).toArray()).toEqual([0.25, 0.125]);
        expect(uniforms.uClipMask!.value).toBe(frame);
        expect(frame.image.data).toBe(data);
        return Array.from(data).filter((_, i) => i % 4 === 3);
      };
      expect(sample(0, a)).toEqual([127, 127, 127, 0, 0, 0]);
      const version = frame.version;
      expect(sample(0.05, b)).toEqual([127, 127, 127, 0, 0, 0]);
      expect(frame.version).toBe(version);
      expect(sample(0.1, b)).toEqual([22, 22, 22, 21, 21, 21]);
      expect(frame.version).toBe(version + 1);
      expect(sample(0.3, a)).toEqual([128, 128, 128, 255, 255, 255]);
      expect(sample(0.2, b)).toEqual([12, 12, 12, 11, 11, 11]);
      expect(sample(0.4, a)).toEqual([127, 127, 127, 0, 0, 0]);
      // Three 克隆时共享 image，但会把 userData 中的类型化数组序列化成普通对象。
      const clone = atlas.clone();
      clone.matrixAutoUpdate = false;
      clone.matrix.setUvTransform(0.5, 0, 0.5, 0.5, 0, 0, 0);
      const custom = bind(clone);
      const chosen = custom.uClipMask!.value as InstanceType<typeof THREE.DataTexture>;
      expect(chosen).not.toBe(frame);
      expect(chosen.image.data?.[3]).toBe(22);
      const uv = custom.uClipMaskTransform!.value as InstanceType<typeof THREE.Matrix3>;
      expect(new THREE.Vector2(0.25, 0.125).applyMatrix3(uv).toArray()).toEqual([0.25, 0.125]);
      clone.dispose();
      clips.dispose();
      expect(release).toHaveBeenCalledOnce();
      expect(original).not.toHaveBeenCalled();
    } finally {
      clips.dispose();
      resources.dispose();
    }
  });

  it('纵向图集整帧复制不翻行，原地更新同一帧时按贴图版本刷新', async () => {
    const resources = new EngineResources(async () => ({
      kind: 'rgba' as const, width: 2, height: 4,
      data: Uint8Array.from([0, 1, 127, 128, 2, 3, 254, 255].flatMap(a => [0, 0, 0, a])),
      mcmeta: JSON.stringify({ animation: { frametime: 2 } }),
    }), () => undefined);
    const clips = new Clipper(stage, () => true);
    try {
      const atlas = await resources.texture('test:vertical_mask', () => undefined);
      if (!(atlas instanceof THREE.DataTexture) || !atlas.image.data) throw new Error('缺少测试图集');
      const mesh = new THREE.Mesh(new THREE.PlaneGeometry(), new THREE.MeshBasicMaterial());
      clips.clip(mesh, { ...rect, mask: atlas });
      const sampler = compile(mesh.material).uniforms.uClipMask!;
      const sample = () => {
        const frame = sampler.value as InstanceType<typeof THREE.DataTexture>;
        return Array.from(frame.image.data!).filter((_, i) => i % 4 === 3);
      };
      expect(sample()).toEqual([127, 128, 0, 1]);
      resources.applyAnimations(0.1);
      expect(sample()).toEqual([254, 255, 2, 3]);
      atlas.image.data[3] = 0;
      atlas.needsUpdate = true;
      expect(sample()).toEqual([0, 255, 2, 3]);
      resources.applyAnimations(0);
      expect(sample()).toEqual([127, 128, 0, 1]);
    } finally {
      clips.dispose();
      resources.dispose();
    }
  });

  it('遮罩关闭矩阵自动更新时沿用提供方设置的 UV 矩阵', () => {
    const mask = new THREE.Texture();
    mask.matrixAutoUpdate = false;
    const clips = new Clipper(stage, () => true);
    const mesh = new THREE.Mesh(new THREE.PlaneGeometry(), new THREE.MeshBasicMaterial());
    clips.clip(mesh, { ...rect, mask });
    const { uniforms } = compile(mesh.material);
    mask.matrix.makeTranslation(0.25, 0.5);
    const transform = uniforms.uClipMaskTransform!.value as InstanceType<typeof THREE.Matrix3>;
    expect(new THREE.Vector2().applyMatrix3(transform).toArray()).toEqual([0.25, 0.5]);
    clips.dispose();
  });

  it('原版字形缺失时，首次矢量排版与缓存命中的裁切文字都能调透明度', async () => {
    const paint = vi.fn();
    vi.stubGlobal('OffscreenCanvas', class {
      getContext() {
        return {
          measureText: () => ({ width: 8 }),
          fillText: paint,
          getImageData: (_x: number, _y: number, w: number, h: number) => ({ data: new Uint8ClampedArray(w * h * 4) }),
        };
      }
    });
    const clips = new Clipper(stage, () => true);
    const resources = new EngineResources(async () => null, () => undefined);
    const owned: InstanceType<typeof THREE.Texture>[] = [];
    try {
      const fonts = await FontRegistry.load(resources, ['minecraft:default']);
      const create = () => fonts.create({ text: 'A', size: 1 }, () => undefined, owned, { pixelScale: 1 });
      const first = create();
      expect(paint).toHaveBeenCalled();
      paint.mockClear();
      const cached = create();
      expect(paint).not.toHaveBeenCalled();
      for (const text of [first, cached]) {
        clips.clip(text.object, rect);
        text.setOpacity(0.375);
        expect(text.object.children[0]).toMatchObject({ material: { opacity: 0.375 } });
      }
    } finally {
      vi.unstubAllGlobals();
      clips.dispose();
      for (const texture of owned) texture.dispose();
      resources.dispose();
    }
  });

  it('不改变外部共享材质，复用同组材质槽，保留实例方块着色和遮罩所有权', () => {
    const clips = new Clipper(stage, () => true);
    const map = new THREE.Texture();
    const mask = new THREE.Texture();
    const original = makeMaterial(map, 'cutout', false, true);
    const slots = [original, original];
    const mesh = new THREE.Mesh(new THREE.BoxGeometry(), slots);
    const other = mesh.clone();
    const releaseMask = vi.spyOn(mask, 'dispose');
    const releaseMap = vi.spyOn(map, 'dispose');
    clips.clip(mesh, { ...rect, mask });
    const copy = mesh.material[0]!;
    expect(copy).not.toBe(original);
    expect(copy).toBe(mesh.material[1]);
    expect(copy.map).toBe(map);
    expect(copy.alphaTest).toBe(0.5);
    copy.opacity = 0.3;
    expect(other.material[0]).toBe(original);
    expect(original.opacity).toBe(1);
    expect(copy.customProgramCacheKey()).toContain('allay-block-instanced|clip-mask');
    const shader = compile(copy);
    expect(shader.vertexShader).toContain('instanceOpacity');
    expect(shader.fragmentShader).toContain('diffuseColor.a *= vInstanceOpacity');
    expect(shader.uniforms.uClipMask!.value).toBe(mask);
    const release = vi.spyOn(copy, 'dispose');
    clips.dispose();
    clips.dispose();
    expect(release).toHaveBeenCalledOnce();
    expect(mesh.material).toBe(slots);
    expect(releaseMask).not.toHaveBeenCalled();
    expect(releaseMap).not.toHaveBeenCalled();
  });

  it('就地换掉一个槽后保留新材质，还原其余共享槽，每份副本只释放一次', () => {
    const clips = new Clipper(stage, () => true);
    const a = new THREE.MeshBasicMaterial();
    const b = new THREE.MeshBasicMaterial();
    const replacement = new THREE.MeshBasicMaterial();
    const slots = [a, b, a];
    const mesh = new THREE.Mesh(new THREE.BoxGeometry(), slots);
    const other = new THREE.Mesh(mesh.geometry, slots);
    const owners = [a, b, replacement].map((m) => vi.spyOn(m, 'dispose'));
    clips.clip(mesh, rect);
    const current = mesh.material;
    const shared = vi.spyOn(current[0]!, 'dispose');
    const removed = vi.spyOn(current[1]!, 'dispose');
    current[1] = replacement;
    clips.dispose();
    clips.dispose();
    expect(mesh.material).toBe(current);
    expect(mesh.material[0]).toBe(a);
    expect(mesh.material[1]).toBe(replacement);
    expect(mesh.material[2]).toBe(a);
    expect(other.material).toBe(slots);
    expect(other.material[1]).toBe(b);
    expect(shared).toHaveBeenCalledOnce();
    expect(removed).toHaveBeenCalledOnce();
    for (const release of owners) expect(release).not.toHaveBeenCalled();
  });

  it('材质在数组和单槽之间切换，重载时只还原仍在用的副本', () => {
    const clips = new Clipper(stage, () => true);
    const a = new THREE.MeshBasicMaterial(), b = new THREE.MeshBasicMaterial();
    const next = new THREE.MeshBasicMaterial();
    const slots = [a, b];
    const geometry = new THREE.BoxGeometry();
    const many: InstanceType<typeof THREE.Mesh> = new THREE.Mesh(geometry, slots);
    const one: InstanceType<typeof THREE.Mesh> = new THREE.Mesh(geometry, a);
    const swapped: InstanceType<typeof THREE.Mesh> = new THREE.Mesh(geometry, slots);
    clips.clip(new THREE.Group().add(many, one, swapped), rect);
    if (!Array.isArray(many.material) || Array.isArray(one.material)) throw new Error('材质形态错误');
    const copy = many.material[1]!;
    const release = vi.spyOn(copy, 'dispose');
    many.material = copy;
    one.material = [next, one.material, copy];
    swapped.material = next;
    clips.dispose();
    expect(many.material).toBe(b);
    expect(one.material[0]).toBe(next);
    expect(one.material[1]).toBe(a);
    expect(one.material[2]).toBe(b);
    expect(swapped.material).toBe(next);
    expect(release).toHaveBeenCalledOnce();
    expect(slots).toEqual([a, b]);
    const reload = new Clipper(stage, () => true);
    reload.clip(many, rect);
    expect(many.material.customProgramCacheKey()).toBe(b.customProgramCacheKey() + '|clip-rect');
    reload.dispose();
    expect(many.material).toBe(b);
  });

  it('文字与两种精灵的 setOpacity 跟随裁切副本，保留 crisp，换掉的材质不会被覆写', () => {
    const clips = new Clipper(stage, () => true);
    const texture = new THREE.Texture();
    const text = textObjectFrom(texture, new THREE.PlaneGeometry(), 30, 40);
    makeCrisp(text);
    const label = text.object.children[0] as InstanceType<typeof THREE.Mesh>;
    const sprite = createSprite(texture, {});
    const tiled = createSprite(texture, { nineSlice: [1, 1, 1, 1], nineSliceFill: 'tile' });
    clips.clip(new THREE.Group().add(text.object, sprite.object, tiled.object), rect);
    const material = label.material as Material;
    expect(compile(material).uniforms.uAllayOutputPixel).toBeDefined();
    expect(material.customProgramCacheKey()).toBe('allay-text-crisp|clip-rect');
    text.setOpacity(0.25);
    sprite.setOpacity(0.5);
    tiled.setOpacity(0.75);
    expect(material.opacity).toBe(0.25);
    for (const [obj, alpha] of [[sprite.object, 0.5], [tiled.object, 0.75]] as const) {
      expect(obj).toBeInstanceOf(THREE.Mesh);
      expect((obj as InstanceType<typeof THREE.Mesh>).material).toMatchObject({ opacity: alpha });
    }
    const swapped = new THREE.MeshBasicMaterial();
    label.material = swapped;
    const release = vi.spyOn(material, 'dispose');
    clips.dispose();
    expect(label.material).toBe(swapped);
    expect(release).toHaveBeenCalledOnce();
  });
});
