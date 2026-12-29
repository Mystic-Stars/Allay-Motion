import type { LocalToolOutcome } from '@allay/host-api';
import { z } from 'zod';

// 与宿主分别校验协议边界：这里只列调用方可以控制的字段，动画文档的内容由宿主按自己的 schema 完整校验。
const empty = z.strictObject({});
const layer = z.string().regex(/^[a-z0-9][a-z0-9-]{0,31}$/);
/** 和应用里动画的时长上限一致；更长的由宿主拒绝 */
const MAX_SECONDS = 300;
const MAX_REVIEW_PAGE = 100;
const t = z.number().min(0).max(MAX_SECONDS).describe('Seconds');
const revision = z.int().min(0).describe('Revision returned by the last read or write');
const fields = z.record(z.string().max(64), z.json());
const index = z.int().min(0).max(1000).describe('Place in the layers array, 0 is the back. Later layers are drawn in front');
const canvas = { width: z.int().min(16).max(4096), height: z.int().min(16).max(4096), fps: z.union([z.literal(24), z.literal(25), z.literal(30), z.literal(50), z.literal(60)]) };
const prop = z.string().regex(/^[a-zA-Z][a-zA-Z0-9]{0,31}$/).describe('Animatable property name, see get_animation_format');
const loopMode = z.enum(['repeat', 'pingpong', 'accumulate']).nullable();
const limb = z.enum(['rightHand', 'leftHand', 'rightFoot', 'leftFoot']);
const ease = z.union([z.string().max(32), z.tuple([z.number(), z.number(), z.number(), z.number()])]);
const ids = z.array(layer).min(1).max(200);
/** 一个图层的一段关键帧 */
const keys = { id: layer, props: z.array(prop).min(1).optional().describe('Default: every property'), from: t.optional(), to: t.optional() };
const workspace = z.enum(['layout', 'animate', 'model', 'light', 'code']);
const slot = z.int().min(1).max(4);
const overlayMode = z.enum(['replace', 'add']);
const overlayParts = z.array(z.enum(['head', 'body', 'rightArm', 'leftArm', 'rightLeg', 'leftLeg', 'rightWing', 'leftWing', 'tail', 'jaw'])).min(1);
const operation = z.discriminatedUnion('op', [
  z.strictObject({ op: z.literal('add'), layer: fields.describe('Layer object. id and name are optional'), index: index.optional() }),
  z.strictObject({ op: z.literal('update'), id: layer, fields: fields.describe('Changed fields only. null removes a field. props merge one by one. parent: null detaches') }),
  z.strictObject({ op: z.literal('remove'), id: layer }),
  z.strictObject({ op: z.literal('duplicate'), id: layer }),
  z.strictObject({ op: z.literal('move'), id: layer, index }),
  z.strictObject({ op: z.literal('setKey'), id: layer, prop, t, v: z.number(), ease: ease.optional().describe('How the value moves from this key to the next: an easing name from list_assets, "hold", or a cubic bezier [x1,y1,x2,y2]. Without it a new key copies the ease of the key before it, or moves at constant speed (linear) when that has none') }),
  z.strictObject({ op: z.literal('removeKey'), id: layer, prop, t }),
  z.strictObject({
    op: z.literal('placeClip'), id: layer, clip: layer.describe('Built-in clip or an id from clips, see get_animation_format, or a motion from list_motions'), at: t,
    speed: z.number().min(0.1).max(10).optional(), repeat: z.int().min(1).max(100).optional(), mirror: z.boolean().optional(),
    fadeIn: z.number().min(0).max(10).optional(), hold: z.number().min(0).max(MAX_SECONDS).optional(), fadeOut: z.number().min(0).max(10).optional(),
    inPlace: z.boolean().optional().describe('For walk, sprint, climb and swim: stay on the spot because the layer already moves'),
  }).describe('Write a motion clip as keyframes on a character or model'),
  z.strictObject({ op: z.literal('saveClip'), id: layer, name: z.string().trim().min(1).max(60), from: t.optional(), to: t.optional() }).describe('Store the keyframes of a character or model as a reusable clip'),
  z.strictObject({
    op: z.literal('setIk'), id: layer, limb: limb.optional().describe('Required for a character, left out for a bone layer'), on: z.boolean().optional().describe('false removes the goal and its keyframes'),
    target: layer.nullable().optional().describe('Layer to reach for. null is a fixed point'), create: z.string().trim().min(1).max(60).optional().describe('Name of a new null layer to use as the target, placed where the hand or foot is'), at: t.optional(),
  }).describe('Make a hand, foot or bone reach a point or a layer; the elbow or knee bends by itself'),
  z.strictObject({
    op: z.literal('setGaze'), id: layer, on: z.boolean().optional().describe('false removes the gaze and its keyframes'), target: layer.nullable().optional().describe('Layer to look at. null is a fixed point'),
    create: z.string().trim().min(1).max(60).optional().describe('Name of a new null layer to look at, placed in front of the face'), at: t.optional(),
    limit: z.number().min(0).max(180).optional().describe('How far the head may turn, degrees, default 75'), body: z.number().min(0).max(1).optional().describe('Share of the turn taken by the whole body, default 0.2'), delay: z.number().min(0).max(2).optional().describe('Seconds the head lags behind the target, default 0.15'),
  }).describe('Make the head of a character keep looking at a layer or point'),
  z.strictObject({ op: z.literal('strike'), id: layer, kind: z.enum(['hit', 'death']), at: t }).describe('Keyframe a red flash (hit), or a red flash and falling over for good (death), on a player or entity'),
  z.strictObject({
    op: z.literal('addOverlay'), id: layer, clip: layer.describe('Same as for placeClip'), at: t, name: z.string().trim().min(1).max(60).optional(), mode: overlayMode.optional(), parts: overlayParts.optional().describe('Default: head, body and arms, or everything for a motion without them'),
    speed: z.number().min(0.1).max(10).optional(), repeat: z.int().min(1).max(100).optional(), mirror: z.boolean().optional(), fadeIn: z.number().min(0).max(10).optional(), hold: z.number().min(0).max(MAX_SECONDS).optional(), fadeOut: z.number().min(0).max(10).optional(),
  }).describe('Lay a motion over the existing one without changing its keyframes, such as waving while walking. Takes the first free slot (1 to 4)'),
  z.strictObject({ op: z.literal('setOverlay'), id: layer, slot, name: z.string().trim().min(1).max(60).optional(), mode: overlayMode.optional(), parts: overlayParts.optional(), off: z.boolean().optional(), at: t.optional().describe('Also moves the keyframes of its strength') }),
  z.strictObject({ op: z.literal('removeOverlay'), id: layer, slot }),
  z.strictObject({ op: z.literal('mergeOverlay'), id: layer, slot }).describe('Write this overlay and the active ones below it into the keyframes. The picture stays the same'),
  z.strictObject({ op: z.literal('holdLimb'), id: layer, limb, at: t, to: t.optional() }).describe('Keep a hand or foot where it is at this time, however the character moves'),
  z.strictObject({
    op: z.literal('attach'), id: layer, to: layer.nullable().describe('Player, entity or model layer. null takes it off'), part: z.string().min(1).max(256).optional().describe('Part of the character (head, body, rightHand, leftHand, rightFoot, leftFoot, tail, rightWing, leftWing, jaw) or bone name of the model'),
    at: t.optional().describe('Time at which the picture must not change, default 0'), split: z.boolean().optional().describe('Change only from at on: cuts the layer there, ids lists the later half. For picking up and putting down'),
    snap: z.boolean().optional().describe('Move it onto the part instead of keeping it where it is'),
  }).describe('Make a layer follow a hand, foot, head or bone'),
  z.strictObject({ op: z.literal('plantFeet'), id: layer, from: t.optional(), to: t.optional() }).describe('Walking or running character: keep each foot still on the ground during its step. Over a structure each foot steps on the stairs or slope below it and the body rises and sinks with it (writes y keys)'),
  z.strictObject({ op: z.literal('setLoop'), id: layer, prop, before: loopMode.optional(), after: loopMode.optional() }).describe('Repeat the keyframes of a track before its first key or after its last key. null stops it'),
  z.strictObject({ op: z.literal('setEase'), ...keys, ease }).describe('Set the easing of many keyframes at once. Each easing shapes the way to the next keyframe'),
  z.strictObject({ op: z.literal('smoothKeys'), ...keys, ends: z.enum(['stop', 'keep']).optional().describe('stop (default): start and finish at rest. keep: keep the speed at both ends, for motion already going when the shot starts') })
    .describe('Turn the linear stretches of whole tracks into one smooth curve through every keyframe, without speed jumps or overshoot. Holds, equal values and keyframes with their own easing stay. Run it again after moving keyframes. props picks tracks; from and to limit it to stretches fully inside'),
  z.strictObject({ op: z.literal('shiftKeys'), ...keys, by: z.number().min(-MAX_SECONDS).max(MAX_SECONDS) }).describe('Move keyframes in time by seconds'),
  z.strictObject({ op: z.literal('scaleKeys'), ...keys, factor: z.number().positive().max(100), pivot: t.optional() }).describe('Stretch or squeeze keyframes in time around pivot (default: the first of them)'),
  z.strictObject({ op: z.literal('group'), ids, name: z.string().trim().min(1).max(60).optional(), composite: z.boolean().optional().describe('true draws the group as one picture with its own time (precompose)') }),
  z.strictObject({ op: z.literal('ungroup'), id: layer }),
  z.strictObject({ op: z.literal('split'), ids, t }).describe('Cut layers in two at t. ids of the result are the later halves'),
  z.strictObject({ op: z.literal('align'), ids, to: z.enum(['left', 'centerX', 'right', 'top', 'centerY', 'bottom', 'distributeX', 'distributeY']), t: t.optional() }).describe('One layer aligns to the canvas, several to each other. Uses what is seen at t'),
  z.strictObject({ op: z.literal('ground'), id: layer, t: t.optional(), path: z.boolean().optional().describe('Follow the ground the whole time instead of only at t') }).describe('Stand a character on the structure below it'),
  z.strictObject({
    op: z.literal('blockMotion'), id: layer.describe('A structure, cell or block layer'), motion: z.enum(['open', 'close', 'hide', 'show', 'dig', 'place']), t,
    at: z.tuple([z.int().min(0).max(1023), z.int().min(0).max(1023), z.int().min(0).max(1023)]).optional().describe('Structure layer only: which block, [x, y, z] from its lowest corner'),
    duration: z.number().min(0.1).max(20).optional().describe('dig only: seconds from the first crack until it breaks (1.2)'),
  }).describe('Swing a door, trapdoor or gate, lift a chest or shulker box lid, flip a lever, press a button, make one block vanish or appear, dig one out (cracks spread, chips fall, it breaks into debris) or place one, with natural timing. On a structure it adds the cell layer when needed and returns its id'),
  z.strictObject({
    op: z.literal('throw'), id: layer.describe('What flies: an arrow, a trident, an item with mode "thrown", or anything else'), t,
    to: z.union([layer, z.tuple([z.number(), z.number(), z.number()])]).describe('The layer it hits (where that layer is at the moment of the hit), or a point [x, y, z] in the same coordinates as its own x, y, z'),
    duration: z.number().min(0.05).max(60).optional().describe('Seconds of flight (default: about 22 blocks per second)'),
    height: z.number().min(0).max(100_000).optional().describe('How far the middle of the arc is above the straight line, in units (default: gravity decides)'),
  }).describe('Throw a layer from where it is at t to a target along an arc. Arrows and tridents point along the flight and quiver when they hit'),
  z.strictObject({ op: z.literal('ride'), id: layer.describe('A player or creature'), on: layer.describe('An entity layer that is a boat or a minecart') }).describe('Seat a character in a boat or minecart for the whole layer: sets parent, place and the sitting pose. Then move only the vehicle. A boat without chest seats two'),
  z.strictObject({ op: z.literal('scenePreset'), id: layer.describe('A 3D scene'), preset: z.enum(['sunset', 'day', 'night']), look: z.boolean().optional().describe('false changes only the lights, not sky, fog and depth of field') }).describe('Light a 3D scene'),
]);

const color = z.string().regex(/^#[0-9a-fA-F]{6}([0-9a-fA-F]{2})?$/);
const position = z.number().min(-512).max(512);
const triple = <T extends z.ZodType>(s: T) => z.tuple([s, s, s]);
const face = z.union([color, z.array(z.string().max(64)).min(1).max(64)]).optional();
const boneName = z.string().trim().min(1).max(60);
const model = {
  palette: z.record(z.string().regex(/^[^.\s]$/u), color).optional().describe('One-character keys for pixel rows, e.g. {"r":"#C02030"}. "." is always transparent'),
  boxes: z.array(z.strictObject({
    name: z.string().trim().min(1).max(60).optional(),
    from: triple(position).describe('Corner with the smallest x, y, z'),
    size: triple(z.int().min(1).max(64)).describe('Width, height, depth in model pixels, whole numbers'),
    rotation: triple(z.number().min(-360).max(360)).optional().describe('Degrees around x, then y, then z, about origin'),
    origin: triple(position).optional().describe('Pivot of the rotation. Default: centre of the box'),
    color: color.optional().describe('All faces. #RRGGBB or #RRGGBBAA'),
    faces: z.strictObject({ front: face, back: face, left: face, right: face, top: face, bottom: face }).optional()
      .describe('Overrides color per face: a colour, or pixel rows of palette keys, top row first, exactly one character per model pixel. Sides as seen from outside, left and right being the viewer\'s. top and bottom as seen from above with the back row first'),
    bone: boneName.optional().describe('Name of the bone that carries this box'),
  })).min(1).max(256),
  bones: z.array(z.strictObject({ name: boneName, origin: triple(position).describe('Joint it turns around'), parent: boneName.optional().describe('A bone listed before this one') })).max(64).optional()
    .describe('Only for a model whose parts move. Animate them with bone layers. The user can edit the bones and pose them on the canvas in the app'),
};

const skinModel = z.enum(['wide', 'slim']);
const skinPaint = {
  palette: z.record(z.string().regex(/^[^.\s]$/u), color).refine((p) => Object.keys(p).length <= 256, 'at most 256 colours').describe('One-character keys for the pixel rows, at most 256, e.g. {"s":"#E0A888","h":"#4A2F1B"}. "." is always transparent'),
  pixels: z.array(z.string().max(128)).min(1).max(64).describe('The 64 by 64 skin texture: exactly 64 rows of 64 palette keys, top row first'),
};
const skinName = z.string().trim().min(1).max(60);
const SkinValue = z.strictObject({ source: z.literal('user'), id: z.string().max(64), model: skinModel });

const cell = z.int().min(-256).max(256);
const at = triple(cell);
const block = z.string().min(1).max(300).describe('Palette key, or a block state such as oak_stairs[facing=east,half=top]. air clears');
const onlyAir = z.boolean().optional().describe('Leave cells that already have a block');
const axis = z.int().min(1).max(256);
const motionId = z.string().regex(/^[0-9a-f]{32}$/).describe('Id from list_motions or save_motion');
const motionCategory = z.string().trim().max(30);
const MotionItem = { motion: z.string().max(32), name: z.string().max(60), category: z.string().max(30), length: z.number(), moves: z.array(z.string().max(300)).max(80) };
const structureId = z.string().min(1).max(256).describe('Id from create_structure or list_structures');
const count = z.int().min(0);
const blockPalette = z.record(z.string().regex(/^[^.\s]$/u), z.string().min(1).max(300)).optional().describe('One-character keys for blocks, e.g. {"p":"spruce_planks","s":"spruce_stairs[facing=east,half=bottom]"}');
const steps = z.array(z.discriminatedUnion('op', [
  z.strictObject({ op: z.literal('place'), block, at: z.array(at).min(1).max(2000).describe('Single cells. Give half=lower for a door or part=foot for a bed and the other half is added') }),
  z.strictObject({
    op: z.literal('fill'), block, from: at, to: at,
    shape: z.enum(['box', 'ellipsoid', 'cylinder', 'cone']).optional().describe('Fits the box from..to. A cone has its base at from and its tip at to. Default box'),
    axis: z.enum(['x', 'y', 'z']).optional().describe('Length of a cylinder or cone. Default y'), hollow: z.boolean().optional().describe('Only the outer shell'), onlyAir,
  }),
  z.strictObject({ op: z.literal('rows'), at: at.describe('Cell of the first character'), layers: z.array(z.array(z.string().max(256)).min(1).max(256)).min(1).max(256).describe('Layers from bottom to top, each a list of rows from back to front, each row palette keys from left to right. "." leaves the cell as it is') }),
  z.strictObject({
    op: z.literal('copy'), from: at, to: at, at: at.describe('Smallest corner of the copy. Air is not copied'), times: axis.optional().describe('Number of copies, each moved on by step'), step: at.optional(),
    mirror: z.enum(['x', 'z']).optional().describe('Flip left-right (x) or front-back (z). Block states follow'), turns: z.int().min(1).max(3).optional().describe('Quarter turns clockwise seen from above, after mirror'), onlyAir,
  }),
  z.strictObject({ op: z.literal('replace'), block: block.describe('Blocks to change. States left out match any value'), with: block, from: at.optional(), to: at.optional() }),
])).min(1).max(500).describe('Run in order. If any fails, nothing is written');
const StructureInfo = { structure: structureId, size: triple(count), blocks: count };

const KIB = 1024;
/** 一条消息的缺省上限；整份文档和画面按工具单独放宽 */
export const MAX_MESSAGE = 64 * KIB;
/** 能带整份文档的写入工具，请求最多这么大 */
export const MAX_DOCUMENT_MESSAGE = 960 * KIB;

const MAX_SCRIPT = 100_000;
const scriptSetting = z.union([z.number(), z.boolean(), z.string().max(500)]);
const scriptRun = {
  params: z.array(z.strictObject({ key: z.string().max(32), value: scriptSetting, default: scriptSetting, label: z.string().max(500).optional(), min: z.number().optional(), max: z.number().optional(), step: z.number().optional(), options: z.array(z.string().max(500)).max(1000).optional() })).max(32),
  controls: z.record(z.string().max(200), z.array(z.string().max(64)).max(200)).optional(), logs: z.array(z.string().max(1000)).max(200).optional(),
};
const Written = z.strictObject({ revision, ids: z.array(layer).max(200).optional(), model: z.string().max(60).optional(), notes: z.array(z.string().max(500)).max(200).optional() });
const Ok = z.strictObject({ ok: z.literal(true) });
const Saved = z.strictObject({ saved: z.boolean(), unsaved: z.boolean() });
const Export = z.strictObject({ status: z.enum(['preparing', 'rendering', 'muxing', 'done', 'failed', 'canceled']), progress: z.number().min(0).max(1), reason: z.string().max(300).optional() });
const Frames = z.strictObject({
  revision, width: z.int(), height: z.int(),
  frames: z.array(z.strictObject({ t, mimeType: z.enum(['image/png', 'image/webp']), data: z.string().max(2_800_000).refine((v) => !/[^A-Za-z0-9+/=]/.test(v)) })).min(1).max(6),
  notes: z.array(z.string().max(500)).max(20).optional(),
});

/** 高质量渲染还没画完 */
const Rendering = z.strictObject({ rendering: z.strictObject({ stage: z.enum(['prepare', 'trace', 'denoise']), progress: z.number().min(0).max(1) }) });
const STILL_RENDERING = 'Not finished yet. Call render_frames again with exactly the same arguments to keep waiting for this render, or cancel_render to stop it. It is dropped when nobody asks for 60 seconds, and starts over if the animation was changed meanwhile.';

interface Tool { description: string; input: z.ZodType; reply: z.ZodType; readOnly?: boolean; destructive?: boolean; largeInput?: boolean; maxReply?: number }

// 固定白名单。每个工具只认自己的结果形状，多出来的字段（路径、任务快照、内部错误）一律不转发。
const tools = {
  get_animation_format: {
    description: 'Read the animation document format: units, limits, layer types and the JSON Schema of the document. Pass layer to get the schema of one layer type. Read this before writing.',
    input: z.strictObject({ layer: z.string().max(32).optional() }), reply: z.strictObject({ format: z.json() }), readOnly: true, maxReply: 1024 * KIB,
  },
  get_animation: {
    description: 'Read the open animation: document, canvas, duration, revision and whether it has unsaved changes. outline lists layers without their contents. layers limits the result to some layer ids; use both for long films.',
    input: z.strictObject({ outline: z.boolean().optional(), layers: z.array(layer).min(1).max(1000).optional() }),
    reply: z.strictObject({ revision, canvas: z.strictObject(canvas), duration: z.number(), unsaved: z.boolean(), codeEditPending: z.boolean(), animation: z.json() }), readOnly: true, maxReply: 5 * 1024 * KIB,
  },
  review_animation: {
    description: 'Check the open animation for foot sliding or floating, intersections, off-screen subjects, abrupt cuts, sound timing and missing media. Read-only. No scripts run. Each issue has a zero-based index, at and optional until in main timeline seconds, and relevant layer or sound IDs when available. Use select_layers to locate an issue. Verify estimates (verified=false) with render_frames. An action names a repair the creator can review in the app. This tool never applies it. Offset amount is in milliseconds (positive means late), float in blocks. Page with offset and limit (1–100, default 100). Pass the first revision to detect edits. Check total and the sparse, limited, skippedScript, partialMedia and partialGround flags before drawing conclusions.',
    input: z.strictObject({ revision: revision.optional(), offset: z.int().nonnegative().optional(), limit: z.int().min(1).max(MAX_REVIEW_PAGE).optional() }),
    reply: z.strictObject({
      revision, samples: z.int().nonnegative(), sparse: z.boolean(), limited: z.boolean(), skippedScript: z.boolean(),
      partialMedia: z.boolean(), partialGround: z.boolean(), total: z.int().nonnegative(),
      issues: z.array(z.strictObject({
        index: z.int().nonnegative(), code: z.enum(['slide', 'float', 'body', 'weapon', 'outside', 'jump', 'flash', 'offset', 'lostCue', 'missing', 'changed', 'stale']),
        at: t, until: t.optional(), layer: layer.optional(), other: layer.optional(), sound: layer.optional(),
        amount: z.number().optional(), verified: z.boolean(), action: z.enum(['sound', 'plant', 'ground']).optional(),
      })).max(MAX_REVIEW_PAGE),
    }),
    readOnly: true,
  },
  create_animation: {
    description: 'Create a blank animation and open it in the app. Fails with "unsaved" while the current one has unsaved changes. Duration in seconds.',
    input: z.strictObject({ name: z.string().trim().min(1).max(60).optional(), duration: z.number().min(0.1).max(MAX_SECONDS), category: z.enum(['overlay', 'transition', 'title']).optional(), canvas: z.strictObject(canvas).optional() }), reply: Written, destructive: true,
  },
  set_animation: {
    description: 'Replace the whole animation document. One undo step. A request holds up to 960 KiB; build longer films by adding layers with several edit_layers calls.',
    input: z.strictObject({ revision, animation: fields }), reply: Written, destructive: true, largeInput: true,
  },
  update_animation: {
    description: 'Change top-level document fields such as name, duration, camera, sounds, markers or params. Each given field is replaced as a whole. null removes it. Use edit_layers for layers. One undo step.',
    input: z.strictObject({ revision, changes: fields }), reply: Written, destructive: true, largeInput: true,
  },
  edit_layers: {
    description: 'Run layer operations in order as one undo step. If any fails, nothing changes. Returns ids of added and duplicated layers, new groups, the later halves of split layers and saved clips, and notes about things to check.',
    input: z.strictObject({ revision, operations: z.array(operation).min(1).max(200) }), reply: Written, destructive: true, largeInput: true,
  },
  get_script_guide: {
    description: 'Read how to write an animation script: rules, functions, examples and limits. A script moves layers by JavaScript on every frame: many copies flying by a rule, staggered characters, a camera that follows a formula. Read this before set_script.',
    input: empty, reply: z.strictObject({ guide: z.json() }), readOnly: true, maxReply: 256 * KIB,
  },
  get_script: {
    description: 'Read the script of the open animation, its adjustable params with their values, which properties it controls, what log() printed, and what is wrong with it. status waiting means it came with the file and the user has not allowed it to run.',
    input: empty, reply: z.strictObject({ revision, code: z.string().max(MAX_SCRIPT).nullable(), status: z.enum(['none', 'running', 'failing', 'waiting']), issues: z.array(z.strictObject({ path: z.string().max(300), message: z.string().max(500) })).max(20).optional(), ...scriptRun }), readOnly: true, maxReply: 512 * KIB,
  },
  set_script: {
    description: 'Write, test or remove the script of the animation. It is always run over the whole animation first; if that fails, nothing changes and issues give the line and column. dryRun true only tests. Leave code out to change values only; code null removes the script. msPerFrame is the time one frame of the script took at most. One undo step.',
    input: z.strictObject({ revision, code: z.string().max(MAX_SCRIPT).nullable().optional(), values: z.record(z.string().max(32), scriptSetting.nullable()).optional().describe('Params to change by key. null goes back to the default'), dryRun: z.boolean().optional() }),
    reply: z.strictObject({ revision, dryRun: z.boolean(), msPerFrame: z.number().optional(), notes: z.array(z.string().max(500)).max(200).optional(), ...scriptRun }), destructive: true, largeInput: true, maxReply: 512 * KIB,
  },
  bake_script: {
    description: 'Turn the result of the script into ordinary keyframes and remove the script, so that the user can adjust everything in the timeline. Copies become separate layers in a group. tolerance is the largest position error in stage units (default 0.5); more gives fewer keyframes. One undo step.',
    input: z.strictObject({ revision, tolerance: z.number().min(0.05).max(20).optional() }), reply: z.strictObject({ revision, keys: z.int(), bakedLayers: z.int() }), destructive: true,
  },
  set_canvas: { description: 'Set output size in pixels and frame rate. Stage units stay the same (the short side is 1080), so layers keep their place relative to the short side; a different aspect ratio shows more or less at the edges. Check the framing with render_frames afterwards. One undo step.', input: z.strictObject({ revision, ...canvas }), reply: Written, destructive: true },
  create_model: {
    description: 'Build a small model from coloured boxes, such as a glass, a syringe or a pair of glasses, and add it as a model layer. One undo step. Units are model pixels, 16 to a block: +x right, +y up, +z toward the viewer. The layer position is the point 0,0,0, so build around it. Alpha makes glass. A box shows its near and its far side, so alpha 80 (half) looks about three quarters solid, and boxes seen through each other add up; alpha below 1A (10%) is not drawn at all. Boxes with alpha are drawn after the solid ones and from back to front as seen from the front; from other sides a clear box can hide the clear boxes behind it. For a glow use few layers with low alpha, or bloom, or a light, instead of many nested boxes. Give parts that move a bone and animate them with bone layers under the model layer. layer sets other layer fields such as id, parent, size (stage units per 16 model pixels, default 400) and props. insert false only stores the model and leaves the animation alone: put the returned model value in the model field of layers you add with edit_layers. Returns the layer id and the model value. Models you made stay until the app closes even when no layer uses them. Check it with render_frames from several angles.',
    input: z.strictObject({ revision, name: z.string().trim().min(1).max(60), ...model, layer: fields.optional(), insert: z.boolean().optional().describe('Default true. false stores the model without adding a layer; do not give layer then') }), reply: Written, destructive: true, largeInput: true,
  },
  update_model: {
    description: 'Replace the boxes of a model layer. Give the whole model again, not only the changed boxes. Position, size and keyframes of the layer stay. Other layers with the same model do not change. One undo step.',
    input: z.strictObject({ revision, id: layer, ...model }), reply: Written, destructive: true, largeInput: true,
  },
  create_skin: {
    description: 'Draw a player skin and store it in the skin library of the app, where the user can keep editing it. Returns skin, the value for the skin field of a player layer: {"type":"player","skin":skin} with edit_layers. It uses the standard 64 by 64 skin layout. Base layer, x,y of the top left corner: head 0,0 (8x8x8); right leg 0,16; body 16,16 (8x12x4); right arm 40,16; left leg 16,48; left arm 32,48 (limbs 4x12x4). A part of width w, height h and depth d has top and bottom side by side at x+d (w by d each), and below them, from x: its right side (d wide), front (w), left side (d), back (w), each h high; right and left are those of the character. So the face is 8,8 to 15,15. model "slim" has arms 3 wide. Outer layer, optional, same shapes: hat 32,0; right trouser leg 0,32; jacket 16,32; right sleeve 40,32; left trouser leg 0,48; left sleeve 48,48. Use "." where there is none. The base layer must be opaque. Check it with render_frames from the front and back.',
    input: z.strictObject({ name: skinName, model: skinModel.optional().describe('Arm width, default wide'), ...skinPaint }), reply: z.strictObject({ skin: SkinValue }), destructive: true,
  },
  update_skin: {
    description: 'Redraw a skin made with create_skin since the app was started. Give all 64 rows again. The result is stored as a new skin with a new id, and every player of this animation that wore the old one switches to it. One undo step. Skins of the user cannot be read or changed.',
    input: z.strictObject({ revision, skin: z.string().min(1).max(64).describe('id from create_skin or update_skin'), name: skinName.optional(), model: skinModel.optional(), ...skinPaint }),
    reply: z.strictObject({ skin: SkinValue, revision }), destructive: true,
  },
  create_structure: {
    description: 'Build a structure out of game blocks, such as a train carriage, a tree or a room, and store it in the app. Returns its id. It shows once a structure layer uses it: add {"type":"structure","structure":id} with edit_layers. Cells are whole blocks from [0,0,0]: +x right (east), +y up, +z toward the viewer (south), corners included. At most 256 cells per side, 2000000 cells and 256 block states. Long builds can be split: create the first part, then update_structure. Block states not given use the defaults; fences, panes and stairs do not join by themselves. A structure that no animation uses is removed when access ends.',
    input: z.strictObject({ name: z.string().trim().min(1).max(60), size: triple(axis).describe('Width x, height y, depth z'), palette: blockPalette, steps }), reply: z.strictObject(StructureInfo), destructive: true, largeInput: true,
  },
  update_structure: {
    description: 'Run more steps on a structure made with create_structure. The result is stored as a new structure with a new id, and every layer of this animation that used the old one switches to it. One undo step. size grows or crops it from [0,0,0]. Give the revision of the animation.',
    input: z.strictObject({ revision, structure: structureId, size: triple(axis).optional(), palette: blockPalette, steps: steps.optional() }),
    reply: z.strictObject({ ...StructureInfo, revision }), destructive: true, largeInput: true,
  },
  get_structure: {
    description: 'Read back a structure made with create_structure: size, palette, block counts, and layers written like the rows step, "." for air. from and to limit the part, at most 200000 cells at a time.',
    input: z.strictObject({ structure: structureId, from: at.optional(), to: at.optional() }),
    reply: z.strictObject({ structure: structureId, name: z.string().max(256), size: triple(count), from: triple(count), palette: z.record(z.string().max(2), z.string().max(4096)), counts: z.record(z.string().max(2), count), layers: z.array(z.array(z.string().max(512))) }),
    readOnly: true, maxReply: 1024 * KIB,
  },
  list_structures: {
    description: 'List structures made with create_structure and those this animation uses, with name, size and number of blocks. editable ones work with get_structure and update_structure. Structures of the game are in list_assets.',
    input: empty, reply: z.strictObject({ structures: z.array(z.strictObject({ ...StructureInfo, name: z.string().max(256), editable: z.boolean(), used: z.boolean() })).max(500) }), readOnly: true, maxReply: 512 * KIB,
  },
  list_motions: {
    description: 'List the motions stored with save_motion, also from other projects and earlier sessions: name, category, length in seconds and which properties each motion moves. Place one with placeClip or addOverlay in edit_layers, giving its id as clip. Motions the user made are not listed and cannot be used. Built-in clips are in get_animation_format.',
    input: z.strictObject({ query: z.string().max(100).optional().describe('Part of the name or category'), category: motionCategory.optional() }), reply: z.strictObject({ motions: z.array(z.strictObject(MotionItem)).max(500) }), readOnly: true, maxReply: 1024 * KIB,
  },
  save_motion: {
    description: 'Copy the keyframes of a character or model from "from" to "to" (default all) into the motion library of the user, to reuse in any project. The animation does not change. To keep a clip only in this document use saveClip in edit_layers.',
    input: z.strictObject({ layer, name: z.string().trim().min(1).max(60), category: motionCategory.optional(), from: t.optional(), to: t.optional() }), reply: z.strictObject(MotionItem), destructive: true,
  },
  update_motion: {
    description: 'Rename a motion stored with save_motion or move it to another category. An empty category means none. Only the user can delete motions, in the app.',
    input: z.strictObject({ motion: motionId, name: z.string().trim().min(1).max(60).optional(), category: motionCategory.optional() }), reply: z.strictObject(MotionItem), destructive: true,
  },
  list_assets: {
    description: 'Search ids usable in the document: blocks, items, entities with variants, sounds, fonts, textures, structures of the game and easing names. query matches ids and English or Chinese names.',
    input: z.strictObject({ kind: z.enum(['block', 'item', 'entity', 'sound', 'font', 'texture', 'structure', 'easing']), query: z.string().max(100).optional(), offset: z.int().min(0).max(100_000).optional(), limit: z.int().min(1).max(200).optional() }),
    reply: z.strictObject({ total: z.int(), offset: z.int(), items: z.array(z.strictObject({ id: z.string().max(256), name: z.string().max(300).optional(), nameZh: z.string().max(300).optional(), variants: z.array(z.string().max(64)).max(64).optional(), baby: z.boolean().optional() })).max(200) }),
    readOnly: true, maxReply: 512 * KIB,
  },
  render_frames: {
    description: 'Render 1 to 6 moments with the same engine as preview and export, returned as images. maxEdge limits the longest side (default 640, at most 1024). Frames are transparent unless background is set. motionBlur uses the export quality and is slower. view looks at one 3D scene from another side, to check what is in front of what: from is a side or { yaw, pitch } in degrees (yaw 90 is the right side, pitch 90 looks straight down). It frames everything visible in the scene at these times, or only target (a layer id); with several scenes target is required. zoom 2 shows it twice as large. Layers outside the scene, fog, focus blur and motes are left out. quality high path traces lit 3D scenes like the high quality setting of cover and video export: real reflections, soft shadows and bounced light. It allows at most 2 times per call, needs a perspective camera and a light layer, and takes from seconds to minutes. After 20 seconds it answers {rendering: {stage, progress}} instead of images; call again with the same arguments until the images come. It never falls back to realtime: when it cannot be done, such as with a shader pack on, it fails with "unsupported" and the reason. Lower maxEdge is faster. The document and the preview in the app do not change. notes lists layers that were left out because their model or structure is not in the library. When a render fails, issues says why.',
    input: z.strictObject({ times: z.array(t).min(1).max(6), maxEdge: z.int().min(64).max(1024).optional(), background: z.string().regex(/^#[0-9a-fA-F]{6}$/).optional(), motionBlur: z.boolean().optional(),
      quality: z.enum(['realtime', 'high']).optional().describe('Default realtime'),
      view: z.strictObject({ from: z.union([z.enum(['front', 'back', 'left', 'right', 'top', 'bottom']), z.strictObject({ yaw: z.number().min(-360).max(360), pitch: z.number().min(-90).max(90) })]), target: layer.optional(), zoom: z.number().min(0.1).max(20).optional() }).optional(),
    }),
    reply: z.union([Frames, Rendering]), readOnly: true, maxReply: 18 * 1024 * KIB,
  },
  cancel_render: { description: 'Stop the high quality render_frames call that is still rendering. Returns "unavailable" when there is none.', input: empty, reply: Ok },
  seek_preview: { description: 'Pause the preview in the app and move it to t seconds. Use render_frames to see the picture.', input: z.strictObject({ t }), reply: z.strictObject({ time: t }) },
  get_editor_state: {
    description: 'See what the user is looking at in the app: selected layers and keyframes, the preview time, the workspace, and the composite group that is open. Use it when the user says "this layer" or "here". busy means the user is dragging, painting or modelling. canUndo means undo_last_edit would work.',
    input: empty, readOnly: true,
    reply: z.strictObject({
      revision, time: z.number(), playing: z.boolean(), workspace, timeline: z.enum(['keys', 'graph', 'clips', 'closed']), composition: z.strictObject({ id: layer, time: z.number() }).nullable(),
      selected: z.array(layer).max(200), selectedCount: z.int(), keys: z.array(z.strictObject({ id: layer, prop, t: z.number() })).max(200), busy: z.boolean(), canUndo: z.boolean(),
    }),
  },
  select_layers: {
    description: 'Select layers in the app so the user sees which ones you mean. Changes nothing in the animation. workspace switches the panels to a task, t pauses the preview and moves it to a time of the whole animation. An empty ids clears the selection.',
    input: z.strictObject({ ids: z.array(layer).max(200), workspace: workspace.optional(), t: t.optional() }), reply: z.strictObject({ selectedCount: z.int(), time: z.number() }),
  },
  undo_last_edit: {
    description: 'Undo the last change made by this connection. Works only while nothing was changed after it, so the edits of the user are never undone. Can be repeated.',
    input: z.strictObject({ revision }), reply: Written, destructive: true,
  },
  save_animation: { description: 'Save the animation. The user picks the file in the app the first time after granting access. unsaved is true when the user kept editing meanwhile. Returns "waiting" after 45 seconds if the save window is still open; call it again to keep waiting for the same save.', input: empty, reply: Saved, destructive: true },
  start_export: { description: 'Ask the user in the app to export this animation with the export settings of the app. Waits for the answer, then returns ok as soon as the export has started, not when it is done: follow it with get_export. Fails with "unavailable" when the user declines and with "busy" while another export runs. The file and its path are not returned.', input: empty, reply: Ok },
  get_export: { description: 'Read status and progress (0 to 1) of the last export started by this connection. done, failed and canceled are final. Fails with "unavailable" when this connection has not started one. When it failed, reason says why.', input: empty, reply: Export, readOnly: true },
  cancel_export: { description: 'Cancel the last export started by this connection and return its status. Exports started by the user are not affected.', input: empty, reply: Export },
} as const satisfies Record<string, Tool>;

export type ToolName = keyof typeof tools;
export const isTool = (name: string): name is ToolName => Object.hasOwn(tools, name);
export const toolOf = (name: ToolName): Tool => tools[name];

export const animationTools = Object.entries<Tool>(tools).map(([name, tool]) => ({
  name, description: tool.description, inputSchema: z.toJSONSchema(tool.input, { target: 'draft-7', io: 'input' }),
  annotations: { readOnlyHint: tool.readOnly === true, destructiveHint: tool.destructive === true, openWorldHint: false },
}));

const Issues = z.array(z.strictObject({ path: z.string().max(300), message: z.string().max(500) })).max(20);
const Failure = z.strictObject({ error: z.enum(['inactive', 'busy', 'waiting', 'unavailable', 'invalid', 'conflict', 'unsaved', 'failed', 'tooLarge', 'unsupported', 'timeout']), issues: Issues.optional(), revision: revision.optional() });
type ErrorCode = z.infer<typeof Failure>['error'];

/** 客户端看到错误码之外还要知道下一步怎么办 */
const HINTS: Record<ErrorCode, string> = {
  inactive: 'Not allowed to edit an animation. Ask the user to allow it in the app: Settings, AI and external connections, Allow animation access.',
  busy: 'The app is exporting, loading, or the user is in the middle of an edit. Try again shortly.',
  waiting: 'A save started by this connection is still open: the app waits for the user to pick a place or cancel. Nothing failed and nothing changed. Ask the user to finish it, then call save_animation again to get the result of the same save. Edits work after it ends.',
  unavailable: 'Nothing to act on, or the user declined.',
  invalid: 'The input was rejected and nothing changed. See issues.',
  conflict: 'The animation changed since you read it. Read it again, then redo the edit with the new revision.',
  unsaved: 'The current animation has unsaved changes. Save it first, or ask the user.',
  failed: 'The app could not finish this. Check the state before retrying.',
  tooLarge: 'The result or document is too large. Use fewer or smaller frames, read fewer layers at once, or split the edit into several calls.',
  unsupported: 'This cannot be rendered in high quality and nothing was rendered. See issues for the reason.',
  timeout: 'The render took too long and was stopped. See issues for what to try.',
};

const REVIEW_HINTS: Partial<Record<ErrorCode, string>> = {
  invalid: 'Only revision, offset and limit are accepted. Use nonnegative integers and a limit from 1 to 100.',
  conflict: 'The animation or assets changed. Start again from offset 0.',
  timeout: 'Animation review timed out. Try again when the app is less busy.',
  tooLarge: 'Request fewer issues with a smaller limit.',
};

// 仅向轨迹提供固定状态。导出启动成功只表示请求已受理，实际进度由 get_export 报告。
const ERROR_OUTCOMES: Record<ErrorCode, LocalToolOutcome> = {
  inactive: 'denied', busy: 'denied', unavailable: 'denied', invalid: 'denied', conflict: 'denied', unsaved: 'denied', unsupported: 'denied',
  waiting: 'waiting', failed: 'failed', tooLarge: 'failed', timeout: 'failed',
};
const EXPORT_OUTCOMES: Record<z.infer<typeof Export>['status'], LocalToolOutcome> = {
  preparing: 'waiting', rendering: 'waiting', muxing: 'waiting', done: 'ok', failed: 'failed', canceled: 'canceled',
};

export async function callTool(name: ToolName, args: unknown, animation: (action: unknown) => Promise<unknown>, report?: (outcome: LocalToolOutcome) => void) {
  const failure = (error: ErrorCode, more: { issues?: z.infer<typeof Issues>; revision?: number } = {}) => {
    report?.(ERROR_OUTCOMES[error]);
    // 检查接口没有自由文本。连畸形字段名和宿主报错的原文也不回传。
    const body = name === 'review_animation'
      ? { error, hint: REVIEW_HINTS[error] ?? HINTS[error], revision: error === 'conflict' ? more.revision : undefined }
      : { error, hint: HINTS[error], ...more };
    return { isError: true, content: [{ type: 'text', text: JSON.stringify(body) }] };
  };
  const tool = toolOf(name);
  const input = tool.input.safeParse(args);
  if (!input.success) return failure('invalid', { issues: input.error.issues.slice(0, 20).map((i) => ({ path: i.path.join('.').slice(0, 300), message: i.message.slice(0, 500) })) });
  const raw = await animation({ name, args: input.data });
  const failed = Failure.safeParse(raw);
  if (failed.success) return failure(failed.data.error, { issues: failed.data.issues, revision: failed.data.revision });
  const reply = tool.reply.parse(raw);
  let content: object[];
  const waiting = Rendering.safeParse(reply);
  if (waiting.success) content = [{ type: 'text', text: JSON.stringify({ ...waiting.data, hint: STILL_RENDERING }) }];
  else if (name === 'render_frames') {
    const { frames, ...info } = Frames.parse(reply);
    content = [{ type: 'text', text: JSON.stringify({ ...info, times: frames.map((f) => f.t) }) }, ...frames.map((f) => ({ type: 'image', data: f.data, mimeType: f.mimeType }))];
  } else content = [{ type: 'text', text: JSON.stringify(reply) }];
  if (Buffer.byteLength(JSON.stringify(content)) > (tool.maxReply ?? MAX_MESSAGE)) return failure('tooLarge');
  if (waiting.success) report?.('waiting');
  else if (name === 'save_animation' && !Saved.parse(reply).saved) report?.('canceled');
  else if (name === 'get_export' || name === 'cancel_export') report?.(EXPORT_OUTCOMES[Export.parse(reply).status]);
  else report?.('ok');
  return { content };
}
