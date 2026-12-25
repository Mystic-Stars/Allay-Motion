// 脚本用 param(…) 声明的参数（docs/animation-editor.md 15.7）：改的是文档里的 script.values，脚本的文字不动。
import { Button } from '@allay/ui/components/button';
import { Switch } from '@allay/ui/components/switch';
import { ColorField, EnumField, ScrubNumberField, TextField } from '@allay/ui/editor';
import { ICON } from '@allay/ui/lib/icons';
import { ArrowCounterClockwise } from '@phosphor-icons/react';
import { useTranslation } from 'react-i18next';
import { compileScript, type ScriptParam, type ScriptValue } from '../../../shared/animation/script';
import type { AnimationDoc } from '../../../shared/animation/schema';
import { trigger } from '../../app/registry';
import { useProjectStore } from '../../stores/projectStore';
import { Group, Row } from './InspectorFields';

/** 写到一半编译不过时接着用上一次的，控件不会一闪一闪 */
let last: { key: string; params: readonly ScriptParam[] } = { key: '', params: [] };
function paramsOf(key: string, code: string | undefined): readonly ScriptParam[] {
  const compiled = code === undefined ? null : compileScript(code);
  if (!compiled) last = { key, params: [] };
  else if (compiled.ok) last = { key, params: compiled.params };
  return last.key === key ? last.params : [];
}

function Control({ p, value, label }: { p: ScriptParam; value: ScriptValue; label: string }) {
  const set = (v: ScriptValue) => trigger('animSetScriptValue', { key: p.key, value: v });
  const testId = `script-param-${p.key}`;
  if (typeof p.default === 'boolean') return <Switch checked={value === true} onCheckedChange={set} aria-label={label} data-testid={testId} />;
  if (typeof p.default === 'number') {
    const whole = p.step === undefined && Number.isInteger(p.default) && (p.max === undefined || p.max - (p.min ?? 0) > 10);
    return <ScrubNumberField value={Number(value)} {...(p.min !== undefined && { min: p.min })} {...(p.max !== undefined && { max: p.max })} step={p.step ?? (whole ? 1 : 0.01)} decimals={4} label={label} testId={testId} onChange={set} />;
  }
  if (p.options) return <EnumField value={String(value)} options={p.options.map((o) => ({ value: o, label: o }))} label={label} testId={testId} onChange={set} />;
  if (/^#[0-9a-f]{6}$/i.test(p.default)) return <ColorField value={String(value)} label={label} testId={testId} onChange={set} />;
  return <TextField value={String(value)} maxLength={500} label={label} testId={testId} onChange={set} />;
}

export function ScriptParams({ doc }: { doc: AnimationDoc }) {
  const { t } = useTranslation();
  const key = useProjectStore((s) => s.template?.ref.id ?? '');
  const params = paramsOf(key, doc.script?.code);
  if (params.length === 0) return null;
  return (
    <Group id="script-params" title={t('anim.script.params')} extra={String(params.length)}>
      {params.map((p) => {
        const value = doc.script?.values?.[p.key];
        const own = typeof value === typeof p.default ? value : undefined;
        const label = p.label ?? p.key;
        const reset = t('anim.script.reset', { name: label });
        return (
          <Row key={p.key} label={label} bind={
            <Button variant="ghost" size="icon-xs" disabled={own === undefined} className="disabled:opacity-0" aria-label={reset} title={reset} data-testid={`script-param-reset-${p.key}`} onClick={() => trigger('animSetScriptValue', { key: p.key, value: null })}>
              <ArrowCounterClockwise size={ICON.xs} />
            </Button>
          }>
            <Control p={p} value={own ?? p.default} label={label} />
          </Row>
        );
      })}
    </Group>
  );
}
