import i18next from 'i18next';
import { MAX_FAVORITE_TEMPLATES, MAX_RECENT_TEMPLATES } from '../../../shared/settings';
import { notify } from '../../stores/noticeStore';
import { useProjectStore } from '../../stores/projectStore';
import { useTemplateStore } from '../../stores/templateStore';
import { useUiStore } from '../../stores/uiStore';

/** 只记实际进过工程的模板。启动时装的第一张、悬停预览、取消的选择和动画草稿都不算。 */
export function startTemplateRecents(): () => void {
  return useProjectStore.subscribe(({ template }, prev) => {
    if (!template || template.animation || template === prev.template) return;
    rememberTemplate(template.ref);
  });
}

/** 独立模板工程和成功插入动画的模板图层共用同一份历史。 */
export function rememberTemplate({ id, version }: { id: string; version: string }): void {
  const { settings, setEditor } = useUiStore.getState();
  const recent = settings.editor.recentTemplates;
  if (recent[0] === id || !useTemplateStore.getState().entries.some((e) => e.id === id && e.version === version && !e.baseMissing)) return;
  setEditor({ recentTemplates: [id, ...recent.filter((v) => v !== id)].slice(0, MAX_RECENT_TEMPLATES) });
}

export function toggleFavorite(id: string): void {
  const { settings, setEditor } = useUiStore.getState();
  const list = settings.editor.favoriteTemplates;
  if (list.includes(id)) setEditor({ favoriteTemplates: list.filter((v) => v !== id) });
  else if (list.length < MAX_FAVORITE_TEMPLATES) setEditor({ favoriteTemplates: [...list, id] });
  else notify('info', i18next.t('presetFlow.filters.full', { limit: MAX_FAVORITE_TEMPLATES }));
}
