import {
  DropdownMenuGroup, DropdownMenuItem, DropdownMenuLabel, DropdownMenuSub, DropdownMenuSubContent, DropdownMenuSubTrigger,
} from '@allay/ui/components/dropdown-menu';
import { useTranslation } from 'react-i18next';
import { MAX_PARAMS, type AnimationDoc } from '../../../shared/animation/schema';
import { notify } from '../../stores/noticeStore';
import { withOrigin } from '../../stores/projectStore';
import { currentAnimation, replaceDoc } from './source';
import { linkTemplateSource, templateBindingSources, type TemplateTarget } from './templateBindings';

/** 仅在打开链接菜单时列举来源，不在预览逐帧或参数面板滚动时扫描图层。 */
export function TemplateBindingMenu({ doc, target }: { doc: AnimationDoc; target: TemplateTarget }) {
  const { t } = useTranslation();
  const sources = templateBindingSources(doc, target);
  if (!sources.length) return null;
  const menuLabel = target.type === 'skin' ? 'linkPlayer' : target.type === 'text' ? 'linkText' : 'linkValue';
  const field = target.type === 'skin' ? t('anim.props.skin') : target.type === 'text' ? t('anim.layerTypes.text') : target.key;
  const link = (id: string, name: string) => {
    const current = currentAnimation();
    if (!current || current.doc !== doc || current.issues.length) {
      notify('info', t('layersFlow.linkChanged'));
      return;
    }
    const next = linkTemplateSource(doc, target, id, `${name} · ${field}`);
    if (!next) {
      notify('info', t('layersFlow.linkFailed', { max: MAX_PARAMS }));
      return;
    }
    withOrigin({ source: 'ui', labelKey: 'layersFlow.link' }, () => replaceDoc(next));
  };
  return (
    <DropdownMenuSub>
      <DropdownMenuSubTrigger data-testid={`template-bind-source-${target.key}`}>{t(`layersFlow.${menuLabel}`)}</DropdownMenuSubTrigger>
      <DropdownMenuSubContent className="max-h-72 w-56 overflow-y-auto">
        <DropdownMenuGroup>
          <DropdownMenuLabel className="whitespace-normal">{t('layersFlow.shared')}</DropdownMenuLabel>
          {sources.map((s) => (
            <DropdownMenuItem key={s.id} data-testid={`template-bind-from-${s.id}`} title={s.name} onClick={() => link(s.id, s.name)}>
              <span className="min-w-0 flex-1 truncate">{s.name}</span>
              <span className="num max-w-24 shrink-0 truncate text-xs text-fg-subtle">{s.id}</span>
            </DropdownMenuItem>
          ))}
        </DropdownMenuGroup>
      </DropdownMenuSubContent>
    </DropdownMenuSub>
  );
}
