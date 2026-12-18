import { readFileSync } from 'node:fs';
import { expect, it } from 'vitest';
import { PROJECT_FORMAT_VERSION, ProjectFileSchema } from '../../apps/desktop/src/shared/project';
import { sanitizeParams, TemplateManifestSchema } from '../../packages/template-sdk/src/index';

it.each(['difficulty-confirm', 'difficulty-focus', 'detent-slider', 'binary-latch', 'signal-enchant', 'one-rune-pair', 'quick-slot-tooltip', 'power-dial', 'arrival-log', 'profile-handoff', 'summons-slip'])('T-TPL-3 %s 的动态模糊默认值及切换后的工程重读', (slug) => {
  const manifest = TemplateManifestSchema.parse(JSON.parse(readFileSync(new URL(`../../packages/templates/${slug}/manifest.json`, import.meta.url), 'utf8')));
  const defs = manifest.params ?? [];
  expect(defs.find((p) => p.controlsMotionBlur)).toMatchObject({ key: 'motionBlur', group: 'look', label: { 'zh-CN': '动态模糊', en: 'Motion blur' } });
  expect(sanitizeParams(defs, {}).motionBlur).toBe(slug !== 'power-dial');
  const params = sanitizeParams(defs, { motionBlur: slug === 'power-dial' });
  const file = { formatVersion: PROJECT_FORMAT_VERSION, template: { id: manifest.id, version: manifest.version }, params };
  const saved = ProjectFileSchema.parse(JSON.parse(JSON.stringify(file)));
  expect(sanitizeParams(defs, saved.params).motionBlur).toBe(slug === 'power-dial');
});
