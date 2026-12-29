import type { ArchiveResult } from '../../../shared/project-archive';
import { useProjectStore } from '../../stores/projectStore';
import { useUiStore } from '../../stores/uiStore';
import { applyOpened, confirmDiscard } from './actions';

/** 确认期间、导入大视频时、检查模板时，别的入口都可能改了工程。最后一次检查在 reset 之前。 */
export async function openArchiveCopy(token: string): Promise<ArchiveResult> {
  const { epoch, revision } = useProjectStore.getState();
  const current = () => {
    const now = useProjectStore.getState();
    return now.epoch === epoch && now.revision === revision && useUiStore.getState().dialog === 'projectArchive';
  };
  if (!(await confirmDiscard())) return { status: 'canceled' };
  if (!current()) return { status: 'error', error: 'changed' };
  const restored = await window.allay.project.archive({ action: 'restore', token });
  if (restored.status !== 'restored') return restored;
  if (!current()) return { status: 'error', error: 'changed' };
  const opened = await applyOpened({
    ok: true, handle: null, name: restored.data.name, data: restored.data,
    missingFiles: [], missingSkins: [], missingVideos: [],
  }, true, current);
  return opened ? restored : { status: 'error', error: current() ? 'template' : 'changed' };
}
