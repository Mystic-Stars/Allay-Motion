import { z } from 'zod';

// 与宿主分别校验协议边界。只列出调用方可以控制的字段。
const empty = z.strictObject({});
const layer = z.string().regex(/^(rect|ellipse|line)-[1-9][0-9]{0,2}$/);
const t = z.number().min(0).max(30);
const size = z.number().min(1).max(4000);
const definitions = [
  ['create_animation', 'Create one blank animation after the user allows creation in the app. Duration in seconds.', z.strictObject({ duration: z.number().min(0.1).max(30) })],
  ['add_shape', 'Add a geometric shape to this connection’s animation. Returns its layer ID.', z.strictObject({ type: z.enum(['rect', 'ellipse', 'line']) })],
  ['edit_shape', 'Set shape dimensions and RGB fill.', z.strictObject({ layer, width: size, height: size, color: z.string().regex(/^#[0-9a-fA-F]{6}$/) })],
  ['set_keyframe', 'Set or replace a keyframe at t seconds. Opacity 0–1, scale 0–20, rotZ in degrees.', z.strictObject({
    layer, prop: z.enum(['x', 'y', 'rotZ', 'scale', 'opacity']), t, v: z.number().min(-8000).max(8000),
    ease: z.enum(['linear', 'quadIn', 'quadOut', 'cubicIn', 'cubicOut', 'hold']).optional(),
  })],
  ['seek_preview', 'Pause the local preview and seek to t seconds. No image is returned.', z.strictObject({ t })],
  ['start_export', 'Request confirmation in the app to export this animation with local settings.', empty],
  ['get_export', 'Read progress for the most recent export started by this connection.', empty],
  ['cancel_export', 'Cancel the most recent export started by this connection.', empty],
] as const;

export const animationTools = definitions.map(([name, description, schema]) => ({
  name, description, inputSchema: z.toJSONSchema(schema, { target: 'draft-7' }),
  annotations: { readOnlyHint: name === 'get_export', openWorldHint: false },
}));

export function parseAction(name: string, args: unknown) {
  const schema = definitions.find(([key]) => name === key)?.[2];
  const result = schema?.safeParse(args);
  return result?.success ? { name, args: result.data } : null;
}

export const AnimationReply = z.union([
  z.strictObject({ ok: z.literal(true) }), z.strictObject({ layer }), z.strictObject({ time: t }),
  z.strictObject({ status: z.enum(['preparing', 'rendering', 'muxing', 'done', 'failed', 'canceled']), progress: z.number().min(0).max(1) }),
  z.strictObject({ error: z.enum(['inactive', 'busy', 'unavailable', 'invalid']) }),
]);
