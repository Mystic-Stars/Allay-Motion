// 脚本页的补全和悬停（docs/animation-editor.md 15.7）：说明取自 script-api.ts，图层的编号和名字现取。面板和代码窗口共用。
import type { CodeViewName, CodeViewNames } from '@allay/host-api';
import { EASING_NAMES } from '@allay/template-sdk';
import { SCRIPT_LAYER_MEMBERS, SCRIPT_NAMES, type ScriptName } from '../../../shared/animation/script-api';
import type { AnimationDoc } from '../../../shared/animation/schema';

export function scriptNames(language: string, doc: () => AnimationDoc | null | undefined): CodeViewNames {
  const lang = language === 'en' ? 'en' : 'zh-CN';
  const view = (n: ScriptName): CodeViewName => ({
    name: n.name,
    kind: n.kind,
    signature: n.signature,
    doc: n.doc[lang],
    ...(n.name === 'ease' ? { members: ['bezier', ...EASING_NAMES].map((name) => ({ name, kind: 'function' as const, signature: name === 'bezier' ? 'bezier(x1, y1, x2, y2): (p) => number' : `${name}(p): number`, doc: '' })) } : n.members && { members: n.members.map(view) }),
  });
  return {
    globals: SCRIPT_NAMES.map(view),
    members: SCRIPT_LAYER_MEMBERS.map(view),
    strings: {
      after: ['layer', 'layers', 'copies', 'lookAt'],
      list: () => (doc()?.layers ?? []).map((l) => ({ value: l.id, detail: l.name })),
    },
  };
}
