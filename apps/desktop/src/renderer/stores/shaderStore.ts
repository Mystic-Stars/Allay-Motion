import type { ShaderPackInfo } from '@allay/template-sdk';
import { create } from 'zustand';
import { invalidateShaderCache, shaderOptions } from '../engine-host/shaders';

// 光影包列表与选项的缓存（2026-12-15）。不可撤销，不进工程：工程里只记 projectStore.shader。
// 列表由主进程扫描本机的 shaderpacks 目录得到（只读，不联网）；选项由引擎侧解析 shaders.properties 得到，按光影包缓存。

export type ShaderOptionsInfo = Awaited<ReturnType<typeof shaderOptions>>;

interface ShaderState {
  /** null 是还没读过 */
  packs: ShaderPackInfo[] | null;
  loading: boolean;
  /** 上次读列表失败（主进程出错） */
  failed: boolean;
  /** 光影包 id → 选项；'loading' 是正在读 */
  options: Record<string, ShaderOptionsInfo | 'loading'>;
  /** 重新扫描本机光影包；失败时返回 null（保留上次的列表） */
  refresh(): Promise<ShaderPackInfo[] | null>;
  /** 读一个光影包的选项（已缓存的直接返回） */
  loadOptions(id: string): Promise<ShaderOptionsInfo | null>;
}

let pending: Promise<ShaderPackInfo[] | null> | null = null;

export const useShaderStore = create<ShaderState>((set, get) => ({
  packs: null,
  loading: false,
  failed: false,
  options: {},
  refresh: () => {
    // 同时多处要列表（打开工程、打开光影面板）只扫一次
    if (pending) return pending;
    invalidateShaderCache();
    set({ loading: true });
    pending = window.allay.resources
      .shaderPacks()
      .then((packs) => {
        // 光影包换了内容时 id 跟着变（按内容哈希），旧的选项缓存只留还在列表里的
        const keep = new Set(packs.filter(p => !p.error).map((p) => p.id));
        set((s) => ({ packs, failed: false, options: Object.fromEntries(Object.entries(s.options).filter(([id, info]) => keep.has(id) && info !== 'loading' && !info.error)) }));
        return packs;
      })
      .catch(() => {
        set({ failed: true });
        return null;
      })
      .finally(() => {
        set({ loading: false });
        pending = null;
      });
    return pending;
  },
  loadOptions: async (id) => {
    const cached = get().options[id];
    if (cached && cached !== 'loading') return cached;
    if (cached === 'loading') return null;
    set((s) => ({ options: { ...s.options, [id]: 'loading' } }));
    let info: ShaderOptionsInfo;
    try {
      info = await shaderOptions(id);
    } catch (error) {
      info = { options: [], profiles: {}, sliders: [], screens: {}, lang: {}, error: { code: 'options', detail: String(error).slice(0, 2048) } };
    }
    set((s) => ({ options: { ...s.options, [id]: info } }));
    return info;
  },
}));
