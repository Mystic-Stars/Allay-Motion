import type { SkinValue } from '@allay/template-sdk';
import { Plus, User } from '@phosphor-icons/react';
import { useEffect, useRef, useState } from 'react';
import { ToggleGroupItem } from '../components/ui/misc';
import { Select, SelectContent, SelectItem, SelectSeparator, SelectTrigger, SelectValue } from '../components/ui/select';
import { ICON } from '../lib/icons';
import { useEditor } from './context';

// SkinField（skin 参数，docs/04-templates.md 4.4）：皮肤下拉（原版默认的粗手臂、细手臂，皮肤库里导入的皮肤，以及“导入皮肤…”），
// 左边是所选皮肤的脸（宿主从皮肤图里取，没有时是占位图标）；选了皮肤库里的皮肤时下面多一个“粗手臂 / 细手臂”的开关。
// 写法照 FontField。皮肤库里没有了的皮肤照原样留着（显示“找不到这个皮肤”），模板运行时退回同一种手臂的默认皮肤。

export interface SkinFieldProps {
  value: SkinValue;
  onChange(value: SkinValue): void;
  label: string;
  testId?: string;
}

const IMPORT = '__import__';
const keyOf = (v: SkinValue): string => (v.source === 'default' ? `default:${v.model}` : `user:${v.id}`);

/** 所选皮肤的脸（宿主给的 blob: URL）；取不到时为 null。按“来源 + ID + 手臂”取，同一个皮肤换了对象不重取 */
function useFace(value: SkinValue): string | null {
  const editor = useEditor();
  const face = editor.skins?.face;
  const [url, setUrl] = useState<{ key: string; url: string | null } | null>(null);
  const key = `${value.source}|${value.source === 'user' ? value.id : ''}|${value.model}`;
  useEffect(() => {
    if (!face) return;
    const [source, id, model] = key.split('|') as [string, string, 'wide' | 'slim'];
    const v: SkinValue = source === 'user' ? { source: 'user', id, model } : { source: 'default', model };
    let alive = true;
    void face(v).then((u) => alive && setUrl({ key, url: u }));
    return () => {
      alive = false;
    };
  }, [key, face, editor.resourceStamp]);
  return url?.key === key ? url.url : null;
}

export function SkinField({ value, onChange, label, testId }: SkinFieldProps) {
  const editor = useEditor();
  const library = editor.skins?.library ?? [];
  const importSkin = editor.skins?.importSkin;
  const face = useFace(value);
  const current = keyOf(value);
  // 导入是异步的：等待期间用户可能切了手臂，导入完成时用最新的选择
  const model = useRef(value.model);
  model.current = value.model;
  const known = value.source === 'default' || library.some((s) => s.id === value.id);
  const nameOf = (k: string): string => {
    if (k === 'default:wide') return editor.t('skin.defaultWide');
    if (k === 'default:slim') return editor.t('skin.defaultSlim');
    const id = k.slice('user:'.length);
    return library.find((s) => s.id === id)?.name ?? editor.t('skin.missing');
  };
  const pick = (k: string) => {
    if (k === 'default:wide' || k === 'default:slim') onChange({ source: 'default', model: k === 'default:slim' ? 'slim' : 'wide' });
    else if (k.startsWith('user:')) onChange({ source: 'user', id: k.slice('user:'.length), model: value.model });
  };

  return (
    <div className="flex min-w-0 flex-col gap-1.5" data-testid={testId}>
      <div className="flex min-w-0 items-center gap-1.5">
        <div className="flex size-control shrink-0 items-center justify-center overflow-hidden rounded-md bg-well" aria-hidden="true">
          {face ? <img src={face} alt="" draggable={false} className="size-5 [image-rendering:pixelated]" data-testid={testId ? `${testId}-face` : undefined} /> : <User size={ICON.md} className="text-fg-subtle" />}
        </div>
        <Select
          value={current}
          onValueChange={(v) => {
            if (v === IMPORT) {
              void importSkin?.().then((id) => {
                if (id) onChange({ source: 'user', id, model: model.current });
              });
              return;
            }
            if (typeof v === 'string' && v !== current) pick(v);
          }}
        >
          <SelectTrigger aria-label={label} data-testid={testId ? `${testId}-select` : undefined} className="min-w-0 flex-1">
            <SelectValue>{(v: unknown) => <span className="truncate">{nameOf(String(v))}</span>}</SelectValue>
          </SelectTrigger>
          <SelectContent>
            <div role="presentation">
              <div className="px-2 pt-1.5 pb-0.5 text-xs text-fg-subtle" aria-hidden="true">
                {editor.t('skin.groups.default')}
              </div>
              <SelectItem value="default:wide" title={editor.t('skin.defaultHint')}>
                <span className="truncate">{editor.t('skin.defaultWide')}</span>
              </SelectItem>
              <SelectItem value="default:slim" title={editor.t('skin.defaultHint')}>
                <span className="truncate">{editor.t('skin.defaultSlim')}</span>
              </SelectItem>
            </div>
            {(library.length > 0 || !known) && (
              <div role="presentation">
                <div className="px-2 pt-1.5 pb-0.5 text-xs text-fg-subtle" aria-hidden="true">
                  {editor.t('skin.groups.library')}
                </div>
                {!known && (
                  <SelectItem value={current}>
                    <span className="truncate">{nameOf(current)}</span>
                  </SelectItem>
                )}
                {library.map((s) => (
                  <SelectItem key={s.id} value={`user:${s.id}`}>
                    <span className="truncate">{s.name}</span>
                  </SelectItem>
                ))}
              </div>
            )}
            {importSkin && <SelectSeparator />}
            {importSkin && (
              <SelectItem value={IMPORT} data-testid={testId ? `${testId}-import` : undefined}>
                <span className="inline-flex items-center gap-1.5">
                  <Plus size={ICON.sm} />
                  {editor.t('skin.import')}
                </span>
              </SelectItem>
            )}
          </SelectContent>
        </Select>
      </div>
      {/* 默认皮肤和导入的皮肤都在这里切换粗细手臂（下拉里的两个默认项仍保留） */}
      <div className="inline-flex h-control items-stretch gap-0.5 self-start rounded-lg bg-well p-0.5" role="group" aria-label={editor.t('skin.arms')} title={editor.t('skin.armsHint')}>
        {(['wide', 'slim'] as const).map((m) => (
          <ToggleGroupItem
            key={m}
            value={m}
            pressed={value.model === m}
            onPressedChange={(p: boolean) => p && value.model !== m && onChange({ ...value, model: m })}
            aria-label={editor.t(`skin.${m}`)}
            data-testid={testId ? `${testId}-arms-${m}` : undefined}
            className="px-2 text-xs"
          >
            {editor.t(`skin.${m}`)}
          </ToggleGroupItem>
        ))}
      </div>
      {!known && <p className="text-xs text-fg-subtle">{editor.t('skin.missingHint')}</p>}
    </div>
  );
}
