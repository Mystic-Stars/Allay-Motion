// 给外部客户端看的脚本指南（docs/animation-editor.md 15.11）：名字和说明取自 script-api.ts，和编辑器的补全是同一份。
import { ANIM_PROPS, AnimationDocSchema, MAX_COPIES, MAX_DRAWN_COPIES, newAnimationDoc } from './schema';
import { SCRIPT_LAYER_MEMBERS, SCRIPT_NAMES, type ScriptName } from './script-api';
import { SCRIPT_EXAMPLES, scriptExample } from './script-examples';
import { MAX_SCRIPT_CHARS, MAX_SCRIPT_PARAMS } from './script';

const RULES = [
  'A script is JavaScript stored in the document as script.code. The top runs once when it loads: declare params and copies there. onFrame runs for every frame and writes layer properties. Order in each frame: keyframes and links first, then the script, then links again, so whatever the script writes wins, and links follow it. A property the script does not write in a frame keeps its keyframed value.',
  'The picture must depend only on t. Frames are drawn in any order, so do not count frames or keep state between calls: values declared outside onFrame cannot be changed inside it, and assigning to such a variable is refused. Compute the state at t directly, for example x = speed * t instead of x += speed. Math.random, Date, timers, network, DOM and imports do not exist. Use random(key) and noise.',
  'Reading a property in onFrame gives its keyframed value (or what the script wrote earlier in the same frame), so l.y += 20 offsets the keyframes and does not add up over time.',
  `copies('id', n) turns one layer into n that are placed one by one: up to ${MAX_COPIES} for block layers, 64 for players and entities, ${MAX_DRAWN_COPIES} for the others. They all start at the place of the layer. Use index and count to spread them out, and prefer copies to many layers: they are drawn together and stay fast. delay starts each copy later, blocks picks block ids in turn. Groups, lights, effects, bones and layers with shatter or chars cannot be copied.`,
  'camera needs a perspective camera in the document ({"type":"perspective","fov":40}). A 3D scene group with its own camera has it as layer("scene").camera. camera.lookAt aims at a point, a layer or one copy.',
  'Loops are limited to 2000000 steps per run. A script that takes too long is stopped.',
  'The words param declares appear in the inspector, where the user adjusts them. The values are in script.values of the document; set_script changes them without touching the code.',
  'Workflow: set_script with dryRun true reports errors with line and column, what is controlled and what log() printed, and changes nothing. Then call it without dryRun and look with render_frames at several moments close together. bake_script turns the result into ordinary keyframes when the user wants to adjust it by hand.',
] as const;

const entry = (n: ScriptName): Record<string, unknown> => ({ signature: n.signature, doc: n.doc.en, ...(n.members && { members: n.members.map((m) => m.signature) }) });

export function scriptGuide() {
  const doc = AnimationDocSchema.parse({
    ...newAnimationDoc('Example', undefined, { blank: true, duration: 4 }), camera: { type: 'perspective', fov: 40 },
    layers: ['cube', 'second'].map((id) => ({ id, name: id, type: 'block', block: 'minecraft:stone', size: 60, props: {} })),
  });
  return {
    rules: [...RULES],
    globals: Object.fromEntries(SCRIPT_NAMES.map((n) => [n.name, entry(n)])),
    // 图层的属性很多：这里只列名字，写法都一样
    layerMembers: Object.fromEntries(SCRIPT_LAYER_MEMBERS.slice(0, SCRIPT_LAYER_MEMBERS.findIndex((m) => m.name === 'x')).map((n) => [n.name, entry(n)])),
    layerProperties: { note: 'Numbers you can read, and write inside onFrame. Defaults are in propDefaults of get_animation_format, which also says which layer types and fields a property needs.', names: [...ANIM_PROPS] },
    examples: Object.fromEntries(SCRIPT_EXAMPLES.map((kind) => [kind, scriptExample(kind, doc, 'en')])),
    limits: { chars: MAX_SCRIPT_CHARS, params: MAX_SCRIPT_PARAMS },
  };
}
