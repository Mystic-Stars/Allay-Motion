import { z } from 'zod';
import { DigestSchema, MAX_SUPPORTER_DEVICES } from '../../desktop/src/shared/supporters';

// 只有明确选择公开的昵称能进入鸣谢墙。排除控制字符和双向排版控制符。
export const NameSchema = z.string().trim().min(1).max(40)
  .regex(/^[^\p{Cc}\p{Bidi_Control}\p{Zl}\p{Zp}]+$/u)
  .refine((name) => !/(?:https?:\/\/|www\.|AM-[ADKC]1\.)/i.test(name));
const Frame = z.int().min(1).max(999999);
const Platform = z.enum(['bilibili', 'douyin']);
const Key = z.string().trim().max(80);
const Note = z.string().trim().max(120);
const Review = z.strictObject({
  id: z.uuidv4(),
  state: z.enum(['pending', 'approved', 'rejected']),
  note: Note,
});
const Links = {
  platform: Platform,
  profileUrl: z.string().max(256),
  videoUrl: z.string().max(256),
};
// 不接受短链接、重定向或追踪参数。审核员在浏览器中手动查验，服务端不请求这些 URL。
function validLinks(data: { platform: z.infer<typeof Platform>; profileUrl: string; videoUrl: string }) {
  return data.platform === 'bilibili'
    ? /^https:\/\/space\.bilibili\.com\/\d+\/?$/.test(data.profileUrl) &&
        /^https:\/\/www\.bilibili\.com\/video\/(?:BV[\w]+|av\d+)\/?$/.test(data.videoUrl)
    : /^https:\/\/www\.douyin\.com\/user\/[\w-]+\/?$/.test(data.profileUrl) &&
        /^https:\/\/www\.douyin\.com\/video\/\d+\/?$/.test(data.videoUrl);
}

export const ApplicationRow = Review.extend({
  ...Links,
  digest: DigestSchema,
  grantId: z.uuidv4().nullable(),
  at: z.int().nonnegative(),
}).refine(validLinks);
export const ProfileRow = z.strictObject({ grantId: z.uuidv4(), name: NameSchema });
export const ProfileSchema = z.strictObject({
  roles: z.array(z.enum(['supporter', 'creator', 'gift'])).max(3),
  frame: z.int().positive().optional(),
  name: NameSchema.nullable(),
  used: z.int().min(0).max(MAX_SUPPORTER_DEVICES),
  application: Review.optional(),
});
export type Profile = z.infer<typeof ProfileSchema>;
export const WallRowSchema = z.strictObject({ frame: z.int().positive(), name: NameSchema.nullable(), creator: z.boolean() });
export type WallRow = z.infer<typeof WallRowSchema>;
export const CommunityRequest = z.discriminatedUnion('action', [
  z.strictObject({ action: z.literal('wall') }),
  z.strictObject({ action: z.literal('profile'), key: Key }),
  z.strictObject({ action: z.literal('save'), key: Key, name: NameSchema.nullable(), frame: Frame.optional() }),
  z.strictObject({ action: z.literal('apply'), key: Key, ...Links }).refine(validLinks),
]);
export const CommunityReply = z.union([
  z.strictObject({ status: z.literal('ok'), rows: z.array(WallRowSchema) }),
  z.strictObject({ status: z.literal('ok'), profile: ProfileSchema }),
  z.strictObject({
    status: z.enum(['invalid_key', 'invalid_request', 'frame_taken', 'forbidden', 'conflict', 'unavailable', 'rate_limited']),
  }),
]);
export const CommunityCommands = [
  z.strictObject({ action: z.literal('applications') }),
  z.strictObject({ action: z.literal('review'), id: z.uuidv4(), approve: z.boolean(), note: Note }),
  z.strictObject({ action: z.literal('hide'), grantId: z.uuidv4() }),
] as const;
export type CommunityCommand = z.infer<(typeof CommunityCommands)[number]>;
