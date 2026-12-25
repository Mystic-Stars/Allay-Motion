// 脚本里能用的东西的说明（docs/animation-editor.md 15.2）：代码编辑器的补全和悬停、外部客户端的指南都从这里取。
// 名字和 script.ts 的 SCRIPT_API 对得上由 T-ANIM-184 核对。
import { ANIM_PROPS } from './schema';

type Text = { 'zh-CN': string; en: string };
export interface ScriptName {
  name: string;
  kind: 'function' | 'value';
  signature: string;
  doc: Text;
  members?: readonly ScriptName[];
}
const fn = (name: string, signature: string, zh: string, en: string): ScriptName => ({ name, kind: 'function', signature, doc: { 'zh-CN': zh, en } });
const value = (name: string, signature: string, zh: string, en: string, members?: readonly ScriptName[]): ScriptName => ({ name, kind: 'value', signature, doc: { 'zh-CN': zh, en }, ...(members && { members }) });

const CAMERA: readonly ScriptName[] = [
  fn('lookAt', 'lookAt(x, y, z) | lookAt(layer)', '对准一个点，或者一个图层（副本也行）', 'Aim at a point, or at a layer or one copy'),
  fn('set', 'set({ x, y, z, pitch, yaw, roll, fov })', '一次写几个', 'Write several values at once'),
  ...['x', 'y', 'z'].map((p) => value(p, `${p}: number`, '镜头的位置，设计单位', 'Camera position in design units')),
  ...['pitch', 'yaw', 'roll'].map((p) => value(p, `${p}: number`, '镜头的朝向，度', 'Camera direction in degrees')),
  value('fov', 'fov: number', '视角，度', 'Field of view in degrees'),
];

/** layer()、copies() 给出的东西；补全在任意 `某某.` 后面列它 */
export const SCRIPT_LAYER_MEMBERS: readonly ScriptName[] = [
  value('index', 'index: number', '第几份副本，从 0 开始', 'Which copy this is, from 0'),
  value('count', 'count: number', '一共几份', 'How many copies there are'),
  value('id', 'id: string', '图层编号', 'Layer id'),
  value('name', 'name: string', '图层名字', 'Layer name'),
  fn('at', "at('x', seconds): number", '这个属性在另一时刻的关键帧值', 'The keyframed value of a property at another time'),
  fn('set', 'set({ x: 1, y: 2 })', '一次写几个属性', 'Write several properties at once'),
  value('camera', 'camera', '三维场景自己的镜头', 'The own camera of a 3D scene layer', CAMERA),
  ...ANIM_PROPS.map((p) => value(p, `${p}: number`, '可以读，也可以在 onFrame 里写', 'Readable; writable inside onFrame')),
];

export const SCRIPT_NAMES: readonly ScriptName[] = [
  fn('onFrame', 'onFrame((t) => { … })', '每一帧跑一次，t 是秒。图层的属性只能在这里面写', 'Runs once per frame; t is in seconds. Layer properties can only be written in here'),
  fn('layer', "layer('id or name')", '一个图层，属性直接读写，例如 layer(\'box\').x = 100', "One layer. Read and write its properties directly, for example layer('box').x = 100"),
  fn('layers', "layers('block-*')", '编号或名字对得上的图层，* 代表任意字；不写是全部', 'Layers whose id or name matches; * stands for any text; leave it out for all layers'),
  fn('copies', "copies('id', 100, { delay: 0.05, blocks: ['minecraft:stone'] })", '声明一批副本，每份单独摆放。只能写在顶层', 'Declares copies of a layer that can each be placed on their own. Only at the top of the script'),
  fn('param', "param('speed', 1, { min: 0, max: 5, step: 0.1, label: 'Speed' })", '声明一个能在检查器里调的参数。只能写在顶层', 'Declares a value that can be adjusted in the inspector. Only at the top of the script'),
  value('params', 'params.key', '动画参数表里的取值，只读', 'The values of the animation parameters, read-only'),
  value('camera', 'camera', '透视镜头：位置、朝向、视角', 'The perspective camera: position, direction and field of view', CAMERA),
  fn('random', 'random(...keys): 0..1', '键相同，结果就相同，例如 random(c.index)', 'The same keys always give the same number, for example random(c.index)'),
  fn('randomRange', 'randomRange(min, max, ...keys)', 'min 到 max 之间的随机数，键相同结果相同', 'A random number from min to max; the same keys give the same number'),
  fn('noise', "noise(x, y?, key?): -1..1", '连续变化的噪声，适合飘动', 'Smooth noise, good for drifting'),
  value('ease', "ease.cubicInOut(p) | ease.bezier(x1, y1, x2, y2)", '缓动函数，名字和关键帧的一样', 'Easing functions, with the same names as in keyframes'),
  fn('segment', "segment(t, from, to, 'cubicOut'): 0..1", 't 走到 from 和 to 之间的哪里，可以带缓动', 'How far t is between from and to, optionally eased'),
  fn('clamp', 'clamp(v, min = 0, max = 1)', '限制在范围里', 'Keeps a value within a range'),
  fn('lerp', 'lerp(a, b, p)', '从 a 到 b 的 p 处', 'The value at p between a and b'),
  fn('remap', 'remap(v, a, b, c, d)', '把 a…b 里的 v 换算到 c…d', 'Maps v from the range a…b to c…d'),
  fn('smoothstep', 'smoothstep(from, to, v): 0..1', '两头平缓地从 0 到 1', 'Goes from 0 to 1 with soft ends'),
  value('duration', 'duration: number', '动画的时长，秒', 'The length of the animation in seconds'),
  value('cutTime', 'cutTime: number | null', '剪辑点，秒', 'The cut point in seconds'),
  value('stage', 'stage.width, stage.height', '画布大小，设计单位', 'The canvas size in design units', [value('width', 'width: number', '宽', 'Width'), value('height', 'height: number', '高', 'Height')]),
  fn('log', 'log(...values)', '输出一行，显示在脚本下面', 'Prints a line below the script'),
  value('Math', 'Math', 'JavaScript 自带的数学函数，没有 random', 'The JavaScript math functions, without random', ['sin', 'cos', 'tan', 'atan2', 'abs', 'min', 'max', 'floor', 'ceil', 'round', 'sqrt', 'hypot', 'pow', 'sign', 'exp', 'log', 'PI'].map((m) => value(m, m === 'PI' ? 'PI: number' : `${m}(…)`, '', ''))),
];

export const SCRIPT_EXAMPLE = `const speed = param('speed', 1, { min: 0, max: 3 });

onFrame((t) => {
  for (const l of layers()) {
    l.y += Math.sin(t * speed * 4) * 20;
  }
});
`;
