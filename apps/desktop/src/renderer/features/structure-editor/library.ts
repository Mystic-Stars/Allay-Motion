// 用户结构库的前端适配层（docs/structures.md 13.4）：界面只经这里调结构库。
// 覆盖保存（save 带 replaces）、改名（rename）、导出 .schem / .litematic（export）、变更事件（onChanged）由后端提供（Codex，8cf9326）；
// preload 上这几个方法是可选的（网页版等宿主没有），没有时按钮禁用并说明，覆盖保存退到另存为。
import type { ExportStructureResult as BackendExportResult, SaveStructureRequest, SaveStructureResult, StructureExportFormat, UserStructureInfo } from '../../../shared/structures';
import { notifyStructureSaved, onStructureSaved } from './shared-state';

export type ExportFormat = StructureExportFormat;
export type ExportStructureResult = BackendExportResult | { ok: false; error: 'unsupported' | 'failed' };

const api = () => window.allay.structures;

export const structureLibrary = {
  /** 哪些功能宿主有 */
  supports(): { replace: boolean; rename: boolean; export: boolean; events: boolean } {
    const a = api();
    return { replace: true, rename: typeof a.rename === 'function', export: typeof a.export === 'function', events: typeof a.onChanged === 'function' };
  },

  /** 存成新的用户结构（ID 是内容哈希） */
  async saveAs(request: SaveStructureRequest): Promise<SaveStructureResult> {
    const r = await api().save(request);
    if (r.ok) notifyStructureSaved();
    return r;
  },

  /** 覆盖原结构：内容变了 ID 也会变，返回的 structure.id 是新的（后端把引用了旧 ID 的地方交给调用方更新） */
  async replace(id: string, request: SaveStructureRequest): Promise<SaveStructureResult | null> {
    const r = await api().save({ ...request, replaces: id });
    if (r.ok) notifyStructureSaved();
    return r;
  },

  /** 改名；宿主没有这个接口时为 null */
  async rename(id: string, name: string): Promise<UserStructureInfo | null> {
    const fn = api().rename;
    if (!fn) return null;
    const r = await fn(id, name);
    if (r) notifyStructureSaved();
    return r;
  },

  /** 导出成 .schem / .litematic（主进程弹保存对话框）；宿主没有这个接口时报 unsupported */
  async exportFile(id: string, format: ExportFormat): Promise<ExportStructureResult> {
    const fn = api().export;
    return fn ? fn(id, format) : { ok: false, error: 'unsupported' };
  },

  /** 结构库变了（导入、保存、删除、改名，可能来自别的窗口）：宿主有变更事件就订阅，同时听这个窗口自己的保存 */
  onChanged(callback: () => void): () => void {
    const off = onStructureSaved(callback);
    const fn = api().onChanged;
    if (!fn) return off;
    const offBackend = fn(() => callback());
    return () => {
      off();
      offBackend();
    };
  },
};
