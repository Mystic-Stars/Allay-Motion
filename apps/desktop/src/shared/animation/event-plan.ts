// 事件编排只在编辑器写普通图层。重新编排需要的输入单独校验，避免把旧角色 ID、资源副本带进工程。
import { isResourceId, MAX_DURATION_SECONDS, SkinValueSchema } from '@allay/template-sdk';
import { z } from 'zod';

export const EVENT_CAMERAS = ['steady', 'push', 'arc'] as const;
export const EVENT_ENDINGS = ['rollCounter', 'roll', 'counter'] as const;
export const EVENT_TARGETS = ['high', 'middle', 'low'] as const;
export const EVENT_ATTACKS = ['sweep', 'thrust', 'chop'] as const;
export const EVENT_CUE_NAMES = ['dash', 'draw', 'slash', 'guard', 'shove', 'roll', 'counter', 'mine', 'tap', 'fracture', 'pickup', 'reward', 'fly', 'slot'] as const;
export type EventCueName = typeof EVENT_CUE_NAMES[number];
export const HOTBAR = { slot: 5, travel: 0.62 };
export const PAIRING = { attack: 'sweep' as const };
const resource = z.string().max(256).refine(isResourceId);
const common = {
  at: z.number().min(0).max(MAX_DURATION_SECONDS),
  speed: z.number().min(0.5).max(2),
  camera: z.enum(EVENT_CAMERAS),
  backdrop: z.boolean(),
  particles: z.boolean(),
  sound: z.boolean(),
  /** 不写跟随默认音效，显式的 null 表示这一项静音。多次敲击使用同一种音效。 */
  soundOverrides: z.partialRecord(z.enum(EVENT_CUE_NAMES), resource.nullable()).optional(),
  /** 从这个动作到下一动作的倍速，叠加在全段速度上。 */
  stepSpeeds: z.partialRecord(z.enum(EVENT_CUE_NAMES), z.number().min(0.5).max(1.5)).optional(),
  gain: z.number().min(0).max(1.5),
  markers: z.boolean(),
};

export const EventPlanSchema = z.discriminatedUnion('kind', [
  z.strictObject({
    ...common, kind: z.literal('duel'),
    weapon: resource, rivalWeapon: resource, shield: z.boolean(),
    distance: z.number().min(3).max(12),
    impact: z.number().min(0.85).max(2.5),
    target: z.enum(EVENT_TARGETS),
    knockback: z.number().min(0.75).max(3.5),
    hurt: z.number().min(0).max(1),
    ending: z.enum(EVENT_ENDINGS),
    /** 旧编排不写这一项，保留原来的两人站位和标记。未指定有效长度时按武器种类估算。 */
    pairing: z.strictObject({
      attack: z.enum(EVENT_ATTACKS),
      reverse: z.boolean().optional(),
      reach: z.number().min(0.3).max(1.35).optional(),
      rivalReach: z.number().min(0.3).max(1.35).optional(),
    }).optional(),
  }),
  z.strictObject({
    ...common, kind: z.literal('mine'),
    tool: resource, block: resource, loot: resource,
    swings: z.int().min(1).max(8),
    period: z.number().min(0.3).max(0.9),
    pieces: z.int().min(2).max(6),
    achievement: z.string().trim().min(1).max(36).regex(/^[^\r\n]+$/),
    hotbar: z.strictObject({ slot: z.int().min(1).max(9), travel: z.number().min(0.35).max(1.3) }).optional(),
    quickZoom: z.boolean().optional(),
  }),
]);

/** 生成后只保存参数和当时的画幅、语言，人物外观始终以组内角色为准。 */
export const EventSequenceSchema = z.strictObject({
  version: z.literal(1),
  language: z.enum(['zh-CN', 'en']),
  aspect: z.number().min(0.01).max(100),
  plan: EventPlanSchema,
});
const layerId = z.string().regex(/^[a-z0-9][a-z0-9-]{0,31}$/);
export const EventGroupId = z.string().regex(/^event-[1-9]\d{0,3}$/);
const ActorSchema = z.union([z.strictObject({ layer: layerId }), SkinValueSchema]);
export const EventInputSchema = z.strictObject({
  plan: EventPlanSchema,
  lead: ActorSchema,
  rival: ActorSchema.optional(),
  replace: EventGroupId.optional(),
  revision: z.int().nonnegative().optional(),
}).refine((v) => (v.plan.kind === 'duel') === !!v.rival)
  .refine((v) => !v.rival || !('layer' in v.rival) || !('layer' in v.lead) || v.lead.layer !== v.rival.layer);
export type EventPlan = z.infer<typeof EventPlanSchema>;
export type DuelPlan = Extract<EventPlan, { kind: 'duel' }>;
export type MiningPlan = Extract<EventPlan, { kind: 'mine' }>;
export type EventSequence = z.infer<typeof EventSequenceSchema>;
export type EventInput = z.infer<typeof EventInputSchema>;

export function defaultDuel(at: number): DuelPlan {
  return {
    kind: 'duel', at, speed: 1, distance: 7.5, impact: 1.2, target: 'middle', knockback: 2.2,
    hurt: 0.75, ending: 'rollCounter', weapon: 'minecraft:diamond_sword', rivalWeapon: 'minecraft:iron_sword',
    shield: true, pairing: { ...PAIRING }, camera: 'arc', particles: true, backdrop: true, sound: true, gain: 0.8, markers: true,
  };
}

export function defaultMining(at: number, achievement: string): MiningPlan {
  return {
    kind: 'mine', at, speed: 1, swings: 3, period: 0.49, pieces: 4, tool: 'minecraft:iron_pickaxe',
    block: 'minecraft:diamond_ore', loot: 'minecraft:diamond', achievement, camera: 'push',
    particles: true, backdrop: true, sound: true, gain: 0.8, markers: true, hotbar: { ...HOTBAR }, quickZoom: true,
  };
}
