// 脚本页空着时给的几个例子（docs/animation-editor.md 15.7）。按现在的动画写好图层编号，放进去就能动。
import type { AnimationDoc, Layer } from './schema';

export const SCRIPT_EXAMPLES = ['swarm', 'stagger', 'orbit'] as const;
export type ScriptExample = (typeof SCRIPT_EXAMPLES)[number];

const COPYABLE = new Set<Layer['type']>(['block', 'item', 'rect', 'shape', 'image', 'text', 'player', 'entity', 'model']);
/** 拿来做副本的图层：给了的那个，不然是第一个能复制的 */
const copyable = (doc: AnimationDoc, prefer?: string | null) => {
  const fits = doc.layers.filter((l) => COPYABLE.has(l.type) && !l.locked);
  return fits.find((l) => l.id === prefer) ?? fits.find((l) => l.type === 'block' || l.type === 'item') ?? fits[0];
};

/** 例子的代码；这份动画用不上时是 null（没有能复制的图层、镜头不是透视） */
export function scriptExample(kind: ScriptExample, doc: AnimationDoc, language: 'zh-CN' | 'en', prefer?: string | null): string | null {
  const zh = language === 'zh-CN';
  if (kind === 'swarm') {
    const layer = copyable(doc, prefer);
    if (!layer) return null;
    const count = layer.type === 'player' || layer.type === 'entity' ? 12 : 100;
    return `// ${zh ? `${count} 份副本绕着圈飞` : `${count} copies flying in rings`}
const all = copies('${layer.id}', ${count});
const speed = param('speed', 1, { min: 0, max: 4, step: 0.1, label: '${zh ? '速度' : 'Speed'}' });
const radius = param('radius', 420, { min: 0, max: 1200, step: 10, label: '${zh ? '半径' : 'Radius'}' });

onFrame((t) => {
  for (const c of all) {
    const angle = (c.index / c.count) * Math.PI * 10 + t * speed;
    const r = radius * (0.4 + 0.6 * random(c.index));
    c.x = Math.cos(angle) * r;
    c.y = Math.sin(angle * 2 + c.index) * r * 0.5;
    c.rotY = t * 90 + c.index * 20;
  }
});
`;
  }
  if (kind === 'stagger') {
    if (doc.layers.length < 2) return null;
    return `// ${zh ? '每个图层比前一个晚一点，照着自己的关键帧走' : 'Each layer follows its own keyframes, a little later than the one before'}
const delay = param('delay', 0.2, { min: 0, max: 2, step: 0.05, label: '${zh ? '间隔' : 'Delay'}' });

onFrame((t) => {
  layers().forEach((l, i) => {
    l.set({ x: l.at('x', t - i * delay), y: l.at('y', t - i * delay) });
  });
});
`;
  }
  if (doc.camera.type !== 'perspective') return null;
  return `// ${zh ? '镜头绕着原点转一圈' : 'The camera circles the origin once'}
onFrame((t) => {
  const angle = (t / duration) * Math.PI * 2;
  const far = stage.height / 2 / Math.tan((camera.fov * Math.PI) / 360);
  camera.set({ x: Math.sin(angle) * far, y: far * 0.25, z: Math.cos(angle) * far - far });
  camera.lookAt(0, 0, 0);
});
`;
}
