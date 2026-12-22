import { z } from 'zod';

const Name = z.string().regex(/^[A-Za-z_][A-Za-z0-9_]{0,63}$/);
export const SdkMetadataSchema = z.strictObject({ formatVersion: z.literal(1), members: z.array(Name).max(256), easings: z.array(Name).max(256) });
export const ServiceId = z.string().regex(/^[a-z][a-z0-9-]{0,31}$/);
export const ServiceAction = z.enum(['start', 'copy', 'grant', 'revoke', 'disconnect', 'stop']);
const Status = z.enum(['off', 'starting', 'listening', 'connected', 'editing', 'blocked', 'failed']);
const Text = z.string().min(1).max(600);
const Labels = z.strictObject({
  title: Text, detail: Text, prompt: Text, allow: Text, cancel: Text,
  off: Text, starting: Text, listening: Text, connected: Text, failed: Text,
  grant: Text, grantOpen: Text, grantNew: Text, grantWarning: Text, revoke: Text, editing: Text, blocked: Text, exportPrompt: Text, exportWarning: Text, exportAllow: Text,
  start: Text, copy: Text, warning: Text, disconnect: Text, stop: Text,
});
export const ServiceMessages = z.strictObject({ 'zh-CN': Labels, en: Labels });
export const ServicesSchema = z.array(z.strictObject({ id: ServiceId, status: Status, messages: ServiceMessages }));
export type ServiceInfo = z.infer<typeof ServicesSchema>[number];
export type ServiceAction = z.infer<typeof ServiceAction>;
