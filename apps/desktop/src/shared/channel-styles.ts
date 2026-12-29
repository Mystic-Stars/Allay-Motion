// 频道风格独立于模板预设。跨模板只传有明确用途的样式值，文件选择始终用主进程签发的引用。
import { COLOR_RE, FILE_REF_RE, FontDefaultSchema, isResourceId, PARAM_KEY_RE, SkinValueSchema, TemplateIdSchema, VersionSchema } from '@allay/template-sdk';
import { z } from 'zod';

export const MAX_CHANNEL_STYLES = 64;
export const ChannelStyleId = z.string().regex(/^[0-9a-f]{32}$/);
export const StyleSlot = z.enum(['keep', 'channel', 'tagline', 'logo', 'avatar', 'primary', 'secondary', 'foreground', 'background', 'heading', 'body', 'skin']);
export type StyleSlot = z.infer<typeof StyleSlot>;
export const StyleImage = z.string().max(256).refine((s) => !s || isResourceId(s) || FILE_REF_RE.test(s));
const Color = z.string().regex(COLOR_RE);
const Font = FontDefaultSchema.required();
// 每个模板仅记手动改过的对应关系。模板更新后按参数名复用，并在套用时再次核对类型。
const Mapping = z.record(z.string().max(64).regex(PARAM_KEY_RE), StyleSlot).refine((m) => Object.keys(m).length <= 128);
export const ChannelStyleSchema = z.strictObject({
  name: z.string().trim().min(1).max(80),
  channel: z.string().max(200),
  tagline: z.string().max(500),
  logo: StyleImage,
  avatar: StyleImage,
  primary: Color,
  secondary: Color,
  foreground: Color,
  background: Color,
  heading: Font,
  body: Font,
  skin: SkinValueSchema.nullable(),
  outro: z.strictObject({ id: TemplateIdSchema, version: VersionSchema }).nullable(),
  mappings: z.record(TemplateIdSchema, Mapping).refine((m) => Object.keys(m).length <= 512),
});
export const SaveChannelStyleSchema = z.strictObject({ id: ChannelStyleId.nullable(), style: ChannelStyleSchema });
export type SaveChannelStyle = z.infer<typeof SaveChannelStyleSchema>;
export type ChannelStyle = z.infer<typeof ChannelStyleSchema>;
export type ChannelStyleSummary = { id: string; name: string };
export type ChannelStyleEntry = { id: string; style: ChannelStyle; missing: ('logo' | 'avatar')[] };
