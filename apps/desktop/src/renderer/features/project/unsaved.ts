import { diffFromDefaults } from '@allay/template-sdk';
import i18next from 'i18next';
import { DEFAULT_OUTPUT, isDirty, type useProjectStore } from '../../stores/projectStore';

type Project = ReturnType<typeof useProjectStore.getState>;

/**
 * 现在丢掉这个工程可不可惜。比“有改动”（isDirty）窄一点：没存过的工程只是换着看了几个模板、
 * 参数和画布都还是默认的，没有什么可保存的，不问。光影是全局设定，另外记在设置里，也不算。
 */
export function hasUnsavedWork(s: Pick<Project, 'revision' | 'savedRevision' | 'handle' | 'template' | 'params' | 'output'>): boolean {
  if (!isDirty(s) || !s.template) return false;
  if (s.handle || s.template.animation) return true;
  const { width, height, fps } = s.output;
  if (width !== DEFAULT_OUTPUT.width || height !== DEFAULT_OUTPUT.height || fps !== DEFAULT_OUTPUT.fps) return true;
  return Object.keys(diffFromDefaults(s.template.params, s.params, { locale: i18next.language })).length > 0;
}
