// 脚本写着的属性旁边的标记（docs/animation-editor.md 15.7）：点它去看脚本。
import { ICON } from '@allay/ui/lib/icons';
import { FileJs } from '@phosphor-icons/react';
import { useTranslation } from 'react-i18next';
import { useScriptStatus } from '../preview/previewScript';
import { useAnimationUi } from './uiState';

/** 全片镜头在报告里的键；场景自己的镜头是“图层编号.camera” */
export const CAMERA_KEY = '$camera';

export const useScripted = (target: string, prop?: string): boolean =>
  useScriptStatus((s) => {
    const props = s.report?.controlled[target];
    return props !== undefined && (prop === undefined || props.includes(prop));
  });

export function openScript(): void {
  useAnimationUi.setState({ codeTab: 'script', codeOpen: true });
}

export function ScriptMark({ target, prop }: { target: string; prop?: string }) {
  const { t } = useTranslation();
  if (!useScripted(target, prop)) return null;
  const label = t(prop === undefined ? 'anim.script.drivesCamera' : 'anim.script.drives');
  return (
    <button type="button" title={label} aria-label={label} data-testid={`script-mark-${prop ?? 'camera'}`} className="grid size-5 shrink-0 place-items-center rounded-sm text-mark hover:bg-control" onClick={openScript}>
      <FileJs size={ICON.xs} />
    </button>
  );
}
