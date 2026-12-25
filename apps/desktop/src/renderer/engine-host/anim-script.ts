// 动画脚本交给引擎之前的一步（docs/animation-editor.md 15.5、15.6）：同意过没有、编译得过没有、出错的是原文的哪一行。
// 预览自己有一套退回上一份的办法（features/preview/previewScript.ts）；其余取图、导出都经 scriptForRender。
import { diagnosticOf } from '@allay/template-sdk';
import i18next from 'i18next';
import { create } from 'zustand';
import { compileScript, type ScriptIssue } from '../../shared/animation/script';
import type { TemplateSource } from '../templates/catalog';

interface ScriptState {
  /** 这次运行里认过的脚本原文：在这里写的、用户点过“运行脚本”的、主进程记着的 */
  trusted: ReadonlySet<string>;
}
export const useScriptTrust = create<ScriptState>(() => ({ trusted: new Set() }));

export function addTrusted(code: string): void {
  useScriptTrust.setState((s) => (s.trusted.has(code) ? s : { trusted: new Set([...s.trusted, code]) }));
}

/** 动画里的脚本；没有、空白时为 null */
export function scriptCodeOf(source: TemplateSource | null): string | null {
  const code = source?.animation?.doc.script?.code;
  return code?.trim() ? code : null;
}

export const scriptTrusted = (code: string): boolean => useScriptTrust.getState().trusted.has(code);

/** 脚本不能跑：还没同意，或者写得不对 */
export class ScriptProblem extends Error {
  constructor(
    readonly kind: 'waiting' | 'broken',
    readonly issue?: ScriptIssue,
  ) {
    super(kind === 'waiting' ? 'the script of this animation has not been allowed to run' : `the script has an error${issue?.line ? ` at line ${issue.line}` : ''}: ${issue?.message ?? ''}`);
    this.name = 'ScriptProblem';
  }

  /** 界面上说的 */
  get text(): string {
    return this.kind === 'waiting' ? i18next.t('anim.script.renderWaiting') : i18next.t('anim.script.renderBroken', { message: this.issue?.message ?? '' });
  }
}

/** 导出、封面、取一帧：脚本有问题就不画，免得悄悄少了一半动作 */
export function scriptForRender(source: TemplateSource): { script?: string } {
  const code = scriptCodeOf(source);
  if (code === null) return {};
  if (!scriptTrusted(code)) throw new ScriptProblem('waiting');
  const compiled = compileScript(code);
  if (!compiled.ok) throw new ScriptProblem('broken', compiled.issues[0]);
  return { script: compiled.module };
}

/** 常猜错的属性名 */
const MEANT = new Map([...['rot', 'rotation', 'angle', 'rotate'].map((k) => [k, 'rotX, rotY or rotZ (degrees)'] as const), ...['size', 'width', 'height'].map((k) => [k, 'scale, scaleX, scaleY or scaleZ'] as const), ['alpha', 'opacity'], ['visible', 'opacity']]);

/** 引擎自带的说法里，写错属性名的那句看不懂；“Error:”这样的开头也不要 */
const readable = (message: string) =>
  message
    .replace(/^(?:[A-Z]\w*)?Error: /, '')
    .replace(/^Cannot (?:add property|assign to read only property) '?([\w$]+)'?.*$/, (_, name: string) =>
      MEANT.has(name) ? `there is no property "${name}"; use ${MEANT.get(name)!}` : `cannot set "${name}": there is no such property, or it is fixed once the top of the script has run`);

/** 引擎报的错出在脚本里时，换算成原文的行列；不是脚本的错时为 null */
export function scriptIssueOf(error: unknown, code: string): ScriptIssue | null {
  const d = diagnosticOf(error);
  if (d?.code !== 'script-failed') return null;
  const compiled = compileScript(code);
  // 数出来的循环行号已经是原文的
  const counted = /at line (\d+)/.exec(d.message);
  if (counted) return { message: readable(d.message), line: Number(counted[1]) };
  const at = compiled.ok && d.line !== undefined ? compiled.locate(d.line, d.column ?? 1) : {};
  return { message: readable(d.message), ...at };
}
