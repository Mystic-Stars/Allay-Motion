// 预览里跑哪一份脚本（docs/animation-editor.md 15.6）：改到一半写错、跑起来出错、卡死时，接着用上一份能跑的。
import { create } from 'zustand';
import type { ParamValues, ScriptReport } from '@allay/template-sdk';
import { DOC_PARAM } from '../../../shared/animation/schema';
import { compileScript, type ScriptIssue } from '../../../shared/animation/script';
import { scriptCodeOf, scriptIssueOf, scriptTrusted } from '../../engine-host/anim-script';
import type { TemplateSource } from '../../templates/catalog';

/** 脚本现在怎么样：代码面板、预览上的提示、检查器的标记看它 */
interface ScriptStatus {
  issue: ScriptIssue | null;
  report: ScriptReport | null;
}
export const useScriptStatus = create<ScriptStatus>(() => ({ issue: null, report: null }));

export interface ScriptPick {
  params: ParamValues;
  /** 交给引擎的模块；null 是不跑脚本 */
  module: string | null;
  /** 跑的是哪份原文 */
  code: string | null;
}

export class PreviewScript {
  /** 最近一份跑起来的 */
  private good: string | null = null;
  /** 在这份文档上跑不起来的：图层改了名字之类，脚本没变也可能又行了 */
  private failed: { doc: unknown; codes: Map<string, ScriptIssue> } = { doc: null, codes: new Map() };

  constructor(private readonly report: (s: Partial<ScriptStatus>) => void = (s) => useScriptStatus.setState(s)) {}

  pick(source: TemplateSource, params: ParamValues): ScriptPick {
    const doc = params[DOC_PARAM];
    if (this.failed.doc !== doc) this.failed = { doc, codes: new Map() };
    const code = scriptCodeOf(source);
    if (code === null || !scriptTrusted(code)) {
      this.good = null;
      this.report({ issue: null, report: null });
      return { params, module: null, code: null };
    }
    const wanted = compileScript(code);
    this.report({ issue: wanted.ok ? (this.failed.codes.get(code) ?? null) : wanted.issues[0]! });
    for (const c of [code, this.good]) {
      if (c === null || this.failed.codes.has(c)) continue;
      const compiled = compileScript(c);
      if (!compiled.ok) continue;
      return { params: c === code ? params : swap(params, c), module: compiled.module, code: c };
    }
    return { params, module: null, code: null };
  }

  /** 装上去了 */
  worked(pick: ScriptPick, report: ScriptReport | null): void {
    if (pick.code !== null) this.good = pick.code;
    this.report({ report });
  }

  /** 装的时候出错：是脚本的错就记下来，返回 true 表示换一份再装 */
  loadFailed(pick: ScriptPick, error: unknown): boolean {
    if (pick.code === null) return false;
    const issue = scriptIssueOf(error, pick.code);
    return issue !== null && this.reject(pick.code, issue);
  }

  /** 看门狗停掉了 Worker：卡在自带的函数里，数循环数不到 */
  hung(pick: ScriptPick | null, message: string): boolean {
    return pick?.code != null && this.reject(pick.code, { message });
  }

  /** 画某一刻时出错：画面留在上一帧，换个时刻还能画 */
  frameFailed(pick: ScriptPick | null, error: unknown, wanted: string | null): boolean {
    const issue = pick?.code == null ? null : scriptIssueOf(error, pick.code);
    if (!issue) return false;
    if (pick!.code === wanted) this.report({ issue });
    return true;
  }

  private reject(code: string, issue: ScriptIssue): boolean {
    this.failed.codes.set(code, issue);
    if (this.good === code) this.good = null;
    return true;
  }
}

/** 文档换上另一份脚本的原文（引擎按它判断脚本用到了哪些属性） */
function swap(params: ParamValues, code: string): ParamValues {
  const doc = JSON.parse(String(params[DOC_PARAM])) as { script?: { code: string } };
  return { ...params, [DOC_PARAM]: JSON.stringify({ ...doc, script: { ...doc.script, code } }) };
}
