import type { ClipHandle, ClipOptions, StageInfo } from '@allay/template-sdk';
import { Mesh, MeshBasicMaterial, Object3D, Texture, Vector4, type Material, type RenderItem } from 'three';
import { displayTexture } from './resources';

type Size = Pick<StageInfo, 'width' | 'height'>;

/** 先在双精度下算出四条边。相邻文字带共用同一个边值，避免在着色器中各自减中心产生缝隙。 */
function setBounds(bounds: Vector4, x: number, y: number, width: number, height: number): void {
  if (!Number.isFinite(x) || !Number.isFinite(y) || !Number.isFinite(width) || !Number.isFinite(height) || width < 0 || height < 0) {
    throw new RangeError('invalid clip rectangle');
  }
  const left = x - width / 2;
  const bottom = y - height / 2;
  const right = x + width / 2;
  const top = y + height / 2;
  if (!Number.isFinite(Math.fround(Math.max(Math.abs(left), Math.abs(bottom), Math.abs(right), Math.abs(top), width, height)))) {
    throw new RangeError('clip rectangle exceeds shader precision');
  }
  bounds.set(left, bottom, right, top);
}

/** 每个 setup 一份。合成和主场景各自在绘制前写入当前缓冲的像素尺寸和设计尺寸。 */
export class Clipper {
  private readonly viewport = new Vector4();
  private readonly bindings = new Map<Mesh, { original: Mesh['material']; clipped: Mesh['material'] }>();
  private readonly originalByCopy = new Map<Material, MeshBasicMaterial>();

  constructor(
    private readonly stage: Size,
    private readonly canCreate: () => boolean,
  ) {}

  setViewport(target: Size, design: Size = this.stage): void {
    this.viewport.set(target.width, target.height, design.width, design.height);
  }

  /** 仅有裁切副本时使用。沿用 Three r187 的不透明队列顺序，以原材质编号排序，避免共面物体换层。 */
  get opaqueSort(): ((a: RenderItem, b: RenderItem) => number) | null {
    if (!this.originalByCopy.size) return null;
    const id = (item: RenderItem) => (this.originalByCopy.get(item.material) ?? item.material).id;
    return (a, b) => a.groupOrder - b.groupOrder || a.renderOrder - b.renderOrder
      || id(a) - id(b) || a.materialVariant - b.materialVariant || a.z - b.z || a.id - b.id;
  }

  clip(object: Object3D, opts: ClipOptions): ClipHandle {
    if (!this.canCreate()) throw new Error('clip() may only be called during setup()');
    if (!(object instanceof Object3D)) throw new TypeError('clip() expects an Object3D');
    const { mask, invert = false } = opts;
    if (mask !== undefined) {
      if (!(mask instanceof Texture) || 'isCubeTexture' in mask || 'isData3DTexture' in mask || 'isDataArrayTexture' in mask || 'isCompressedArrayTexture' in mask) {
        throw new TypeError('invalid clip mask: expected a 2D texture');
      }
    }
    if (typeof invert !== 'boolean') throw new TypeError('invalid clip invert');
    const bounds = new Vector4();
    const enabled = { value: true };
    setBounds(bounds, opts.x, opts.y, opts.width, opts.height);

    // 一个裁区内共享副本。先准备完全部材质再换入，非法子节点或重复绑定不会留下半裁切的树。
    const local = new Map<MeshBasicMaterial, MeshBasicMaterial>();
    const patch = (base: Material) => {
      if (!(base instanceof MeshBasicMaterial)) throw new TypeError('clip() requires MeshBasicMaterial');
      if (this.originalByCopy.has(base)) throw new Error('material already clipped');
      const existing = local.get(base);
      if (existing) return existing;
      const copy = base.clone();
      copy.onBeforeRender = base.onBeforeRender;
      copy.customProgramCacheKey = () => `${base.customProgramCacheKey()}|clip-${mask ? 'mask' : 'rect'}`;
      copy.onBeforeCompile = (shader, renderer) => {
        // 文字的 crisp、方块的实例透明度及染色均有自己的编译钩子。
        base.onBeforeCompile.call(copy, shader, renderer);
        shader.uniforms.uClipViewport = { value: this.viewport };
        shader.uniforms.uClipBounds = { value: bounds };
        shader.uniforms.uClipEnabled = enabled;
        shader.uniforms.uClipInvert = { value: invert };
        if (mask) {
          // 插值动画已有单帧贴图。其余动画每个子帧改图集的 offset，Three 不会自动刷新自定义采样器的 UV 矩阵。
          const texture = displayTexture(mask);
          shader.uniforms.uClipMask = { value: texture };
          shader.uniforms.uClipMaskTransform = {
            get value() {
              if (texture.matrixAutoUpdate) texture.updateMatrix();
              return texture.matrix;
            },
          };
        }
        // 原材质的纹理采样和导数先算完，再丢弃片元，裁掉的部分也不写深度。
        const marker = '#include <opaque_fragment>';
        if (!shader.fragmentShader.includes(marker)) throw new Error('clip() requires the MeshBasicMaterial output stage');
        shader.fragmentShader = /* glsl */ `
          uniform vec4 uClipViewport, uClipBounds;
          uniform bool uClipEnabled, uClipInvert;
          ${mask ? 'uniform sampler2D uClipMask; uniform mat3 uClipMaskTransform;' : ''}
        ` + shader.fragmentShader.replace(marker, /* glsl */ `
          if (uClipEnabled) {
            vec2 p = (gl_FragCoord.xy - 0.5 * uClipViewport.xy) * (uClipViewport.zw / uClipViewport.xy);
            bool keepPixel = all(greaterThanEqual(p, uClipBounds.xy)) && all(lessThan(p, uClipBounds.zw));
            ${mask ? MASK_TEST : ''}
            if (keepPixel == uClipInvert) discard;
          }
          ${marker}
        `);
      };
      local.set(base, copy);
      return copy;
    };
    const pending = new Map<Mesh, Mesh['material']>();
    object.traverse((mesh) => {
      if (!(mesh instanceof Mesh)) {
        if ('material' in mesh) throw new TypeError('clip() requires meshes with MeshBasicMaterial');
        return;
      }
      if (this.bindings.has(mesh)) throw new Error('mesh already clipped');
      const material: Mesh['material'] = mesh.material;
      pending.set(mesh, Array.isArray(material) ? material.map(patch) : patch(material));
    });
    for (const [base, copy] of local) this.originalByCopy.set(copy, base);
    for (const [mesh, clipped] of pending) {
      this.bindings.set(mesh, { original: mesh.material, clipped });
      mesh.material = clipped;
    }

    return {
      setRect(x, y, width, height) {
        setBounds(bounds, x, y, width, height);
      },
      get enabled() {
        return enabled.value;
      },
      set enabled(value: boolean) {
        if (typeof value !== 'boolean') throw new TypeError('invalid clip enabled');
        enabled.value = value;
      },
    };
  }

  /** 恢复原材质以便同一模块重载时复用网格。已从场景摘掉的副本也要释放，贴图留给提供方。 */
  dispose(): void {
    for (const [mesh, { original, clipped }] of this.bindings) {
      const current = mesh.material;
      if (!Array.isArray(current)) {
        if (current === clipped) mesh.material = original;
        continue;
      }
      if (
        current === clipped && Array.isArray(original) && current.length === original.length &&
        current.every((slot, i) => this.originalByCopy.get(slot) === original[i])
      ) {
        mesh.material = original;
        continue;
      }
      // 模板可能就地换槽或重排。只还原仍在使用的副本，不把新材质写回共享的原数组。
      current.forEach((slot, i) => {
        const base = this.originalByCopy.get(slot);
        if (base) current[i] = base;
      });
    }
    this.bindings.clear();
    for (const copy of this.originalByCopy.keys()) copy.dispose();
    this.originalByCopy.clear();
  }
}

// 仅根据 uniform 决定是否采样。空矩形无需除法，边界处的采样导数不依赖相邻片元是否在裁区内。
const MASK_TEST = /* glsl */ `
  vec2 span = uClipBounds.zw - uClipBounds.xy;
  if (all(greaterThan(span, vec2(0.0)))) {
    vec2 maskUv = (uClipMaskTransform * vec3((p - uClipBounds.xy) / span, 1.0)).xy;
    float alpha = texture2D(uClipMask, maskUv).a;
    keepPixel = keepPixel && alpha >= 0.5;
  }
`;
