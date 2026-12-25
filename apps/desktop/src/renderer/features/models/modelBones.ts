// 一个模型里的骨骼名（docs/model-editor.md）：从模型库的原文件读，选中模型图层、打开右键菜单时才读
import { parseBbmodel } from '@allay/assets';
import { useEffect, useState } from 'react';
import { refreshModels, useModelLibrary } from './modelLibrary';

export interface ModelBone {
  name: string;
  /** 在骨骼层级里的深度，列表里照它缩进 */
  depth: number;
}

/** 按内容的哈希记：换了内容重新读 */
const cache = new Map<string, Promise<ModelBone[]>>();

async function load(id: string): Promise<ModelBone[]> {
  const bytes = await window.allay.models?.read(id);
  if (!bytes) return [];
  const { bones } = parseBbmodel(new TextDecoder().decode(bytes)).data;
  const depth: number[] = [];
  const names = new Set<string>();
  return bones.flatMap((b, i) => {
    depth[i] = b.parent < 0 ? 0 : depth[b.parent]! + 1;
    // 重名的一起动，列一次就够；没有名字的认不出来
    if (b.name === '' || names.has(b.name)) return [];
    names.add(b.name);
    return [{ name: b.name, depth: depth[i]! }];
  });
}

/** 模型的骨骼；还没读到、没有骨骼、不在这台电脑上时是空的 */
export function useModelBones(id: string): readonly ModelBone[] {
  const hash = useModelLibrary((s) => s.list.find((m) => m.id === id && m.bones > 0)?.hash);
  const [found, setFound] = useState<{ hash: string; bones: ModelBone[] } | null>(null);
  useEffect(() => void refreshModels(), []);
  useEffect(() => {
    if (!hash) return;
    let live = true;
    const pending = cache.get(hash) ?? load(id).catch(() => []);
    cache.set(hash, pending);
    void pending.then((bones) => {
      if (bones.length === 0) cache.delete(hash);
      if (live) setFound({ hash, bones });
    });
    return () => {
      live = false;
    };
  }, [id, hash]);
  return found && found.hash === hash ? found.bones : [];
}

/** 最上面那一块骨骼的名字；没有骨骼、读不到时没有 */
export async function firstBone(id: string): Promise<string | undefined> {
  return (await load(id).catch(() => []))[0]?.name;
}
