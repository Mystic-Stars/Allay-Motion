// 选中方块的状态（docs/structures.md 13.3 第 3 步）：每个属性一行，“自动”按放置规则定（点到的面、点到的高度、视角），
// 也可以手动定成某个值。属性和能取的值来自资源栈的方块状态文件；常见的属性名和值有中英文，其余显示原文。
import { EnumField, type EnumOption } from '@allay/ui/editor';
import { useTranslation } from 'react-i18next';
import { pinProp, useStructureEditor } from './store';

const AUTO = '__auto';

export function StatePanel() {
  const { t, i18n } = useTranslation();
  const spec = useStructureEditor((s) => s.spec);
  const pins = useStructureEditor((s) => s.pins);
  const keys = Object.keys(spec).sort();
  const label = (group: 'props' | 'values', key: string) => (i18n.exists(`structureEditor.state.${group}.${key}`) ? t(`structureEditor.state.${group}.${key}`) : key);
  if (keys.length === 0) return <p className="px-1 text-xs text-fg-subtle" data-testid="structure-editor-state-none">{t('structureEditor.state.none')}</p>;
  return (
    <div className="flex flex-col gap-1.5" data-testid="structure-editor-state">
      {keys.map((k) => {
        const options: EnumOption[] = [{ value: AUTO, label: t('structureEditor.state.auto') }, ...spec[k]!.map((v) => ({ value: v, label: label('values', v) }))];
        return (
          <label key={k} className="grid grid-cols-[72px_1fr] items-center gap-2 text-xs">
            <span className="truncate text-fg-muted" title={k}>
              {label('props', k)}
            </span>
            <EnumField value={pins[k] ?? AUTO} onChange={(v) => pinProp(k, v === AUTO ? null : v)} options={options} label={label('props', k)} testId={`structure-editor-prop-${k}`} />
          </label>
        );
      })}
    </div>
  );
}
