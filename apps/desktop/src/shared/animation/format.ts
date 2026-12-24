// 动画文档的格式说明：全部从 schema.ts 生成，新的图层类型、字段、属性自动出现在这里（docs/code-editing-and-mcp-plan.md 第 10 节）。
import { z } from 'zod';
import { BUILTIN_CLIPS } from './clip-library';
import { AnimationDocShape, ANIMATION_FORMAT_VERSION, LayerSchema, MAX_ANIMATION_CHARS, MAX_ANIMATION_DURATION, MAX_KEYS, MAX_COPIES, MAX_DRAWN_COPIES, MAX_LAYERS, MAX_LIVE_COMPOSITIONS, MAX_MOTES, PROP_DEFAULTS } from './schema';

type Json = z.core.util.JSONType;
const convert = (schema: z.ZodType) => z.toJSONSchema(schema, { target: 'draft-7', io: 'input', reused: 'ref', unrepresentable: 'any' }) as Record<string, Json>;
const layers = new Map(LayerSchema.options.map((option) => [option.shape.type.value as string, option as z.ZodType]));
export const FORMAT_LAYER_TYPES = [...layers.keys()];

/** schema 里写不出的约定。只写读图和下笔必须知道的，字段本身看 schema */
const NOTES = [
  'Stage units: the short side of the canvas is 1080, origin at the centre, +x right, +y up. Rotation in degrees, time in seconds.',
  'layers are painted in array order: later layers are drawn in front. Inside a 3D scene depth decides instead.',
  'A track in props is a constant, or {"keys":[{t,v,ease}]} sorted by t. ease applies from that key to the next. "hold" keeps the value until the next key.',
  'Before the first key and after the last key a track holds the end value. Add loop to a keyed track to continue it instead: {"keys":[...],"loop":{"after":"repeat"}}. repeat starts over, pingpong goes back and forth, accumulate starts each round where the last one ended (steps, spins, a walk that moves on). before does the same ahead of the first key. The setLoop operation of edit_layers changes it without rewriting the keys. Key one cycle and loop it rather than copying keys. For a seamless repeat give the last key the value of the first.',
  `Acting: the placeClip operation of edit_layers writes a ready-made motion as keyframes onto a player, entity or model layer, starting at "at". Built-in clips: ${Object.entries(BUILTIN_CLIPS).map(([id, c]) => `${id} ${c.length}s${c.stay ? ' (ends in the pose)' : ''}`).join(', ')}. look also works on animals. speed and repeat stretch it, mirror swaps left and right (the held item stays in its hand). It eases in from the current pose over fadeIn seconds, keeps the last pose for hold seconds, then returns to the earlier pose over fadeOut seconds; fadeOut 0 stays. Only the properties of the clip change, so a wave can go on top of a walk. Place clips one after another with overlapping times to blend them. mine is one stroke: use repeat.`,
  'saveClip stores the keyframes of a character or model from "from" to "to" (default all) in clips of the document under a name and returns the clip id. placeClip accepts that id, on any layer and time. Movement is stored in blocks relative to the start and facing of the character. Change clips with update_animation to rename or delete.',
  'A layer is visible in [from, to). parent chains transforms. A group with composite:true renders its children offscreen on its own clock.',
  'progress moves a layer along its path (0 to 1). draw reveals a stroke. blur, glow and colour props only work on composite groups and adjust layers.',
  'A composite group with scene3d:true is a 3D scene. Its blocks, items, players, creatures, structures and models share one space seen by the document camera. It may also hold lights, plain groups and nulls, nothing else, and no blend modes or mattes.',
  'Lights work only inside a 3D scene and light only that scene. Without any light it keeps the built-in face shading. A directional light with no rotation points straight down (its -Y axis). intensity and colorMix are light props. One directional light per scene may have castShadow. Any point or spot light may: at each moment the four nearest to the camera cast shadows, and the rest shine through things. Area lights cast soft shadows, two at a time.',
  'Light kinds: spot sits at the layer position and shines a cone along its -Y axis (straight down when not rotated) up to range; angle is the full cone in degrees, softness 0 to 1 blurs its edge. area is a width by height panel shining along its -Y axis, with width along X and height along Z; it has no range, gets dimmer with distance by how large it looks, and a bigger panel gives softer shadows. The panel itself is not drawn. Aim either with rotX and rotZ. For a window or softbox use area, for a stage beam or flashlight use spot.',
  'look on a 3D scene group adds the picture around it: sky, fog, focus (depth of field), bloom, motes (floating dust), ao (ambient occlusion: darker creases and contact points), edge (sunlit rims on silhouettes and corners), shine (highlights and sky reflection on armor, metal and enchanted items), reflect (mirror ground or water), lines (drawn outlines), tone. sky.glowColor tints the side of the sky facing the sun, over glowSize; sky.curve sets how high the horizon colour reaches. Each part is on when its object is present; {} uses its defaults. Its animated values are props of the group: sky, skyMix, clouds, cloudShift, fog, focus, aperture, bloom, motes, ao, edge, shine, reflect, lines, exposure, warmth, vignette. The sun disc, its glow and the fog colour follow the shadow-casting directional light.',
  'look.reflect puts reflections on the horizontal plane at height, which must be below the camera. kind ground makes floor surfaces already at that height glossy, so set height to the top of the floor blocks; roughness 0 is a mirror, about 0.3 is polished stone. kind water lays an endless sheet of water there; things below it fade out over clarity, things above stick out of it. ripple 0 to 1 bends the reflection, rippleSize is the wave size, rippleSpeed how fast it flows. The reflect prop (0 to 2, 1 is normal) is the strength.',
  'look.lines draws line art over blocks, structures, models and characters, in the live picture and in high quality rendering: silhouette (outer edges and things in front of other things), crease (where two faces meet at more than angle degrees) and material (where the texture changes on one surface). Turn each off with false. width is in design units and stays the same at any distance until fade, beyond which lines get thinner (0 never thins them). The lines prop (0 to 1) is the opacity. Text and images get no lines.',
  `look.motes also makes snow and rain: shape square, stretch for streaks along drift (seconds of travel, 0.02 to 0.1), near to fade out what comes close to the camera, up to ${MAX_MOTES} of them. A blizzard is about { count: 8000, size: 5, spread: 2400, color: "#F4F8FF", drift: { x: -1800, y: -900, z: 300 }, shape: "square", stretch: 0.03, near: 300 } plus fog. Motes add light, so keep the background darker than the snow. drift y is up.`,
  'For a back-lit sunset: a low shadow-casting directional light from behind the subject (rotX -78, warm, intensity 2 to 3), a violet ambient light around 0.5, a weak warm directional light from below in front as bounce, and look with sky, fog, focus on the subject, bloom and motes.',
  'Humanoid characters (player, zombie, skeleton) also bend at rightElbow, leftElbow, rightKnee and leftKnee (0 to 150 degrees). mainHandX/Y/Z (in 1/16 block: character left, up, forward), mainHandRotX/RotY/RotZ and mainHandScale adjust the held item around the grip; offHand likewise.',
  'camera.motion.target aims the camera at a layer. follow:true makes the key positions relative to that layer, so the camera travels with it. targetOffset aims beside its origin (a character origin is mid-body). aim on a key (0 to 1) blends between free rotation and aiming.',
  'A 3D scene may have its own camera: put camera:{type:"perspective",fov,motion} on the scene group, same shape as the document camera. That scene then ignores the document camera (which may stay ortho) and is shown full frame. Its key times are on the same timeline as the scene group\'s own keyframes, so it keeps moving while the scene is frozen by remap. Without it the scene uses the document camera.',
  'pinned:true keeps a layer (or everything in a group) in place on screen while the camera moves: captions, full-screen flashes, frames. It is laid out as if the camera stood still. Inside a 3D scene set it on the scene group.',
  `repeat copies a layer: grid is cols (x) by rows (y) by layers (z), centred on the layer, so a forest floor is rows 1 with layers > 1 and spacing.z set. Up to ${MAX_COPIES} copies on a block layer, ${MAX_DRAWN_COPIES} on others. Copy offsets apply around the parent, so layers with the same parent, grid, spacing, jitter and randomGroup stay together copy by copy: give a trunk and the snow on it the same randomGroup name to scatter them as one. jitter.rotY turns copies about the vertical axis.`,
  'emission makes a layer in a 3D scene glow without lighting its surroundings; add a point light for that. On a structure only light-emitting blocks glow.',
  'A structure stands on its origin (centre of the bottom face); size is stage units per block. Build your own with create_structure, which returns the id for the structure field. Block layers take state such as {"facing":"north","lit":"true"}; values are always strings.',
  'A model layer shows a .bbmodel the user imported; size is stage units per 16 model pixels, and its origin is the origin of the model. Build small props from coloured boxes with create_model and change them with update_model. animation is one of the clip names in that file and starts at the layer in point, sped up by speed. loop "file" follows the file. model itself is set by those tools or by the user, so keep it as it is; duplicate the layer to use a model again.',
  'A bone layer poses one bone of the model layer that is its parent. bone is the name of the bone in the model. x, y, z (model pixels, right, up, toward the front of the model), rotX, rotY, rotZ and scale are keyframed like any other layer and are added to the rest pose, or to the clip the model is playing. Child bones follow. It draws nothing itself and has no other props. For your own models, list bones in create_model; for a model the user imported, ask for the bone names, or let the user drag the joints on the canvas, which adds the bone layers.',
  'At most 8 layers may need a full-stage buffer at the same moment (judged by from, to and hidden, not opacity), any number over the whole film. These need one each: composite groups, adjust layers, players, creatures, structures and models outside a 3D scene, mattes and overlay, softLight or difference blending.',
  'Values like local:image-1 stand for something the user picked on this computer. Keep them as they are; new ones can only be added by the user in the app.',
  'The document is data only. There is no field for code, file paths or URLs.',
];

export function animationFormat(layer?: string): Json | null {
  if (layer !== undefined) {
    const schema = layers.get(layer);
    return schema ? { type: layer, schema: convert(schema) } : null;
  }
  // 图层在这里只写外形，每种类型的字段另取：全部展开太长
  const layerOutline = z.array(z.looseObject({ id: z.string(), type: z.enum(FORMAT_LAYER_TYPES) }).describe('The full schema of each type comes from this tool with {"layer": type}')).max(MAX_LAYERS);
  return {
    formatVersion: ANIMATION_FORMAT_VERSION,
    notes: NOTES,
    layerTypes: FORMAT_LAYER_TYPES,
    layerTypesHint: 'Call this tool again with {"layer": type} for the fields of one layer type.',
    limits: { layers: MAX_LAYERS, fullStageCompositionsAtOnce: MAX_LIVE_COMPOSITIONS, documentChars: MAX_ANIMATION_CHARS, keysPerTrack: MAX_KEYS, durationSeconds: MAX_ANIMATION_DURATION },
    propDefaults: { ...PROP_DEFAULTS },
    document: convert(z.strictObject({ ...AnimationDocShape.shape, layers: layerOutline })),
  };
}
