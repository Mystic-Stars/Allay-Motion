// 给代理物体挂接新物品时，交互视图没有原始骨骼。只量这次请求，不让编辑器切换视图或闪回原件。
import type { RigRequest } from '@allay/template-sdk';
import i18next from 'i18next';
import type { AnimationDoc } from '../../../shared/animation/schema';
import { EngineHost } from '../../engine-host/EngineHost';
import { createResolver } from '../../engine-host/resource-client';
import { openStill } from '../../engine-host/still';
import { useProjectStore } from '../../stores/projectStore';

export async function originalRig(doc: AnimationDoc, request: RigRequest) {
  const { template, params, output, revision } = useProjectStore.getState();
  if (template?.animation?.doc !== doc) return null;
  const host = await EngineHost.create({ mode: 'utility', resolveResource: createResolver(() => template.assets) });
  try {
    if (revision !== useProjectStore.getState().revision) return null;
    await openStill(host, { source: template, params, ...output, maxEdge: 320, locale: i18next.language });
    const result = await host.rig(request);
    return revision === useProjectStore.getState().revision ? result : null;
  } finally {
    host.dispose();
  }
}
