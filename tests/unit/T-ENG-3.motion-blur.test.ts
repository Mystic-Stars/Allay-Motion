import { expect, it } from 'vitest';
import { PROJECT_FORMAT_VERSION, ProjectFileSchema } from '../../apps/desktop/src/shared/project';
import { resolveDerived, effectiveManifest, sanitizeParams, TemplateManifestSchema } from '../../packages/template-sdk/src/index';

const control = { type: 'boolean', key: 'exposure', label: '曝光', default: true, controlsMotionBlur: true };
const base = { formatVersion: 1, id: 'test.blur', name: '曝光', category: 'overlay', version: '1.0.0' };

it('T-ENG-3 只允许一个布尔参数控制快门', () => {
  for (const params of [[control, { ...control, key: 'another' }], [{ ...control, type: 'text', default: 'off' }], [{ ...control, controlsMotionBlur: 'true' }]]) {
    expect(TemplateManifestSchema.safeParse({ ...base, params }).success).toBe(false);
  }
});

it('T-ENG-3 派生模板继承绑定，允许覆盖默认值', () => {
  const parent = TemplateManifestSchema.parse({ ...base, params: [control] });
  const child = TemplateManifestSchema.parse({ ...base, id: 'test.child', extends: { id: base.id, version: base.version }, overrides: { defaults: { exposure: false } } });
  const effective = effectiveManifest(resolveDerived(child, parent));
  expect(effective.params).toEqual([{ ...control, default: false }]);
});

it.each([true, false])('T-ENG-3 参数名自定且工程重读保留 %s', (exposure) => {
  const manifest = TemplateManifestSchema.parse({ ...base, params: [control] });
  const defs = manifest.params!;
  const params = sanitizeParams(defs, { exposure });
  const file = { formatVersion: PROJECT_FORMAT_VERSION, template: { id: manifest.id, version: manifest.version }, params };
  const saved = ProjectFileSchema.parse(JSON.parse(JSON.stringify(file)));
  expect(sanitizeParams(defs, saved.params).exposure).toBe(exposure);
});
