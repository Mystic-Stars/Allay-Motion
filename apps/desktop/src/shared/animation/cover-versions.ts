import type { AnimationDoc, CoverVersion } from './schema';

/** 只有当前构图进入预览、渲染和公开模板。项目保存仍写入完整版本列表。 */
export function activeCoverDoc(doc: AnimationDoc): CoverVersion['doc'] {
  const cover = doc.cover;
  if (!cover?.label && !cover?.versions) return doc;
  const { label: _label, versions: _versions, ...frame } = cover;
  return { ...doc, cover: frame };
}

/** 工程读写和媒体重链使用同一组槽位。保留文档引用，换图同步写回对应版本。 */
export function coverDocuments(doc: AnimationDoc): { slot: string; doc: AnimationDoc }[] {
  return [
    { slot: '', doc },
    ...(doc.cover?.versions ?? []).map((v) => ({ slot: `${v.id}:`, doc: v.doc })),
  ];
}
