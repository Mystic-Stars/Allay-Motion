// 相机路径点的控件（docs/structures.md 13.4，S6）：不是通用时间轴，只是一串点。
// “从结构编辑器的视角添加”把结构编辑器最后的视角（相对结构中心）记成一个点；每个点可以改时间（整段时长里的位置）、删掉；清空回到镜头预设。
import { Crosshair, Trash, X } from '@phosphor-icons/react';
import { useState } from 'react';
import { Button } from '../components/ui/button';
import { useEditor } from './context';
import { ScrubNumberField } from './ScrubNumberField';

export interface CameraPathPoint {
  t: number;
  pos: [number, number, number];
  look: [number, number, number];
}

export interface CameraPathFieldProps {
  value: readonly CameraPathPoint[];
  onChange(value: CameraPathPoint[]): void;
  max: number;
  label: string;
  testId?: string;
}

const sortByT = (pts: CameraPathPoint[]) => [...pts].sort((a, b) => a.t - b.t);

export function CameraPathField({ value, onChange, max, label, testId }: CameraPathFieldProps) {
  const editor = useEditor();
  const view = editor.structureEditorView;
  // 编辑器的视角不是响应式的（关掉编辑器回来时面板不一定重画），按钮只看有没有这项服务；点了没有视角就提示
  const [missing, setMissing] = useState(false);
  const add = () => {
    const v = view?.();
    setMissing(!v);
    if (!v) return;
    // 新点的时间：没有点时在开头，否则在最后一个点和结尾的中间（最后一个已经在结尾时挤在最后两个点中间）
    const last = value[value.length - 1];
    let t = 0;
    if (last) t = last.t < 1 ? (last.t + 1) / 2 : value.length > 1 ? (value[value.length - 2]!.t + 1) / 2 : 1;
    onChange(sortByT([...value, { t: Math.round(t * 1000) / 1000, pos: v.pos, look: v.look }]).slice(0, max));
  };
  const canAdd = value.length < max && !!view;
  return (
    <div className="flex w-full flex-col gap-1.5" data-testid={testId}>
      <div className="flex flex-wrap items-center gap-1">
        <Button size="xs" variant="secondary" disabled={!canAdd} onClick={add} title={editor.t('cameraPath.addHint')} data-testid={testId && `${testId}-add`}>
          <Crosshair />
          {editor.t('cameraPath.add')}
        </Button>
        <span className="ml-auto text-xs whitespace-nowrap text-fg-subtle">{editor.t('cameraPath.count', { count: value.length, max })}</span>
        {value.length > 0 && (
          <Button size="icon-xs" variant="ghost" aria-label={editor.t('cameraPath.clear')} title={editor.t('cameraPath.clear')} onClick={() => onChange([])} data-testid={testId && `${testId}-clear`}>
            <Trash />
          </Button>
        )}
      </div>
      {missing && <p className="text-xs text-fg-muted">{editor.t('cameraPath.noEditorView')}</p>}
      {value.length === 0 && !missing && <p className="text-xs text-fg-subtle">{editor.t('cameraPath.empty')}</p>}
      {value.map((p, i) => (
        <div key={i} className="flex items-center gap-1.5" aria-label={`${label} ${i + 1}`}>
          <span className="w-4 text-right text-xs text-fg-subtle tabular-nums">{i + 1}</span>
          <div className="min-w-0 flex-1">
            <ScrubNumberField
              value={Math.round(p.t * 100)}
              min={0}
              max={100}
              step={1}
              unit="%"
              label={editor.t('cameraPath.time')}
              onChange={(v) => onChange(sortByT(value.map((q, j) => (j === i ? { ...q, t: Math.min(1, Math.max(0, v / 100)) } : q))))}
              testId={testId && `${testId}-t-${i}`}
            />
          </div>
          <Button size="icon-xs" variant="ghost" aria-label={editor.t('cameraPath.remove')} title={editor.t('cameraPath.remove')} onClick={() => onChange(value.filter((_, j) => j !== i))}>
            <X />
          </Button>
        </div>
      ))}
    </div>
  );
}
