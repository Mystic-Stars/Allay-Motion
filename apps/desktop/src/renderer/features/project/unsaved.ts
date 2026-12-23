import { hasOwnWork, type useProjectStore } from '../../stores/projectStore';

type Project = ReturnType<typeof useProjectStore.getState>;

/**
 * 现在丢掉这个工程可不可惜。比“有改动”（isDirty）窄一点：没存过的工程只是换着看了几个模板、
 * 参数和画布都还是默认的，没有什么可保存的，不问。光影是全局设定，另外记在设置里，也不算。
 * 换模板时替换掉过没保存的内容（leftWork），眼前这份再干净也算：保存、新建、打开之后才清掉。
 */
export function hasUnsavedWork(s: Pick<Project, 'revision' | 'savedRevision' | 'handle' | 'template' | 'params' | 'output' | 'keptText' | 'leftWork'>): boolean {
  return s.leftWork || hasOwnWork(s);
}
