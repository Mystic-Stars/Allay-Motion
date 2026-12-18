import type { SetupContext } from '@allay/template-sdk';

type Three = SetupContext['THREE'];
type Material = InstanceType<Three['Material']>;

/** 只替换当前实例的内置材质。保留原着色器扩展和共享贴图，副本跟随源材质的不透明度。 */
export function materialCopies(THREE: Three, root: InstanceType<Three['Object3D']>, patch: (material: Material) => void) {
  const copies = new Map<Material, Material>();
  function copy(source: Material) {
    if (source instanceof THREE.ShaderMaterial) return source;
    const cached = copies.get(source);
    if (cached) return cached;
    const m = source.clone();
    m.onBeforeCompile = source.onBeforeCompile;
    // Three 默认缓存键取决于 onBeforeCompile，须在替换回调之前取值。
    const key = source.customProgramCacheKey();
    m.customProgramCacheKey = () => key;
    patch(m);
    copies.set(source, m);
    return m;
  }
  root.traverse(o => {
    if (!(o instanceof THREE.Mesh)) return;
    o.material = Array.isArray(o.material) ? o.material.map(copy) : copy(o.material);
  });
  return {
    syncOpacity() {
      for (const [source, m] of copies) m.opacity = source.opacity;
    },
    dispose() {
      for (const m of copies.values()) m.dispose();
      copies.clear();
    },
  };
}
