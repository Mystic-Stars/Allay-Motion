// 皮肤库（主进程的 skins IPC，Codex）在渲染进程里的一份：列表、导入、每个皮肤的脸。
// skin 参数控件（params/editorServices）和结构编辑器第一人称背包里的皮肤选择共用这一份。
// 默认皮肤（steve、alex）运行时从资源栈里的原版素材读，不打包；脸只在界面里显示，不存文件。
import type { SkinValue } from '@allay/template-sdk';
import { create } from 'zustand';
import type { ImportSkinResult, UserSkinInfo } from '../../../shared/skins';
import { decodeImage } from '../../engine-host/resource-client';
import { currentStamp } from '../../stores/resourceStore';
import { keepSkins } from './clientSkins';

export const useSkinLibrary = create<{ list: UserSkinInfo[]; loaded: boolean }>(() => ({ list: [], loaded: false }));

let subscribed = false;

/** 重新取皮肤库的列表（第一次调用时顺便订阅变更事件） */
export async function refreshSkins(): Promise<void> {
  const api = window.allay.skins;
  if (!api) {
    useSkinLibrary.setState({ list: [], loaded: true });
    return;
  }
  if (!subscribed) {
    subscribed = true;
    api.onChanged(([id]) => {
      faces.delete(`user:${id}`);
      void refreshSkins();
    });
  }
  const list = await api.list().catch(() => null);
  useSkinLibrary.setState({ list: list ?? useSkinLibrary.getState().list, loaded: true });
}

export type ImportSkinError = Extract<ImportSkinResult, { ok: false }>['error'];

/** 弹文件对话框导入一张皮肤；返回新皮肤的 ID，取消为 null，失败时给出原因 */
export async function importSkin(): Promise<{ id: string } | { error: ImportSkinError | 'unsupported' } | null> {
  const api = window.allay.skins;
  if (!api) return { error: 'unsupported' };
  const r = await api.import().catch((): ImportSkinResult => ({ ok: false, error: 'unreadable' }));
  if ('canceled' in r) return null;
  if (!r.ok) return { error: r.error };
  await refreshSkins();
  return { id: r.skin.id };
}

/** 把画好的皮肤（PNG）存进皮肤库；和已有的一模一样时就是那一张 */
export async function saveSkin(name: string, png: Uint8Array): Promise<{ id: string } | { error: ImportSkinError | 'unsupported' }> {
  const api = window.allay.skins;
  if (!api) return { error: 'unsupported' };
  const r = await api.save(name, png);
  if ('canceled' in r) return { error: 'write-failed' };
  if (!r.ok) return { error: r.error };
  await refreshSkins();
  return { id: r.skin.id };
}

/** 改名；false 是没改成（已经不在库里、写不进磁盘） */
export async function renameSkin(id: string, name: string): Promise<boolean> {
  keepSkins([id]);
  const done = (await window.allay.skins?.rename(id, name).catch(() => null)) ?? null;
  await refreshSkins();
  return done !== null;
}

/** 从皮肤库删掉；用到它的动画退回同一种手臂的默认皮肤 */
export async function removeSkin(id: string): Promise<boolean> {
  const done = (await window.allay.skins?.remove(id).catch(() => false)) ?? false;
  await refreshSkins();
  return done;
}

const faces = new Map<string, Promise<string | null>>();

/** 皮肤图（64 × 64 或旧版 64 × 32）里的脸：8 × 8 的脸 (8, 8)，再叠上帽子那一层 (40, 8) */
async function faceOf(png: Uint8Array): Promise<string | null> {
  const img = await decodeImage(png);
  if (img.width !== 64 || (img.height !== 64 && img.height !== 32)) return null;
  const out = new Uint8ClampedArray(8 * 8 * 4);
  for (let y = 0; y < 8; y++)
    for (let x = 0; x < 8; x++) {
      const o = (y * 8 + x) * 4;
      const base = ((8 + y) * 64 + 8 + x) * 4;
      const hat = ((8 + y) * 64 + 40 + x) * 4;
      const a = img.data[hat + 3]! / 255;
      for (let c = 0; c < 3; c++) out[o + c] = Math.round(img.data[hat + c]! * a + img.data[base + c]! * (1 - a));
      out[o + 3] = 255;
    }
  const canvas = new OffscreenCanvas(8, 8);
  canvas.getContext('2d')!.putImageData(new ImageData(out, 8, 8), 0, 0);
  return URL.createObjectURL(await canvas.convertToBlob({ type: 'image/png' }));
}

/** 这个皮肤的脸（blob: URL，按皮肤缓存；默认皮肤跟着资源栈变）；读不到时为 null */
export function skinFace(value: SkinValue): Promise<string | null> {
  const api = window.allay.skins;
  if (!api) return Promise.resolve(null);
  const key = value.source === 'user' ? `user:${value.id}` : `${value.source === 'preset' ? value.texture : 'default'}:${value.model}:${currentStamp()}`;
  let p = faces.get(key);
  if (!p) {
    const bytes = value.source === 'preset' ? window.allay.resources.readTexture(value.texture).then((raw) => raw?.png)
      : value.source === 'user' ? api.read(value.id) : api.readDefault(value.model);
    p = bytes
      .then((bytes) => (bytes ? faceOf(bytes) : null))
      .catch(() => null);
    faces.set(key, p);
    // 读不到的不缓存（皮肤导回来、原版素材接上以后能再取到）
    void p.then((u) => {
      if (u === null && faces.get(key) === p) faces.delete(key);
    });
  }
  return p;
}
