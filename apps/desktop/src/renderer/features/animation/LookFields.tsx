// 检查器里三维场景的画面处理（docs/animation-editor.md 12.8、12.9）：灯光预设、天空、雾、景深、泛光、微粒、遮蔽、亮边、高光。
// 能做关键帧的数值（浓淡、曝光、光圈……）在“属性”里，这里只放开关、颜色和尺寸。
import { BooleanField, ColorField, EnumField, ScrubNumberField } from '@allay/ui/editor';
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from '@allay/ui/components/dropdown-menu';
import { Button } from '@allay/ui/components/button';
import { Switch } from '@allay/ui/components/switch';
import { Fragment, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { focusTargets, SCENE_PRESETS } from '../../../shared/animation/scene3d';
import { MAX_MOTES, REFLECT_DEFAULTS, SceneLookSchema, type AnimationDoc, type Layer, type SceneLook } from '../../../shared/animation/schema';
import { trigger } from '../../app/registry';
import { patchLayer, Row } from './InspectorFields';

/** 没选对焦目标。图层 id 里不会有下划线 */
const ORIGIN = '__origin__';
type Part = 'sky' | 'fog' | 'focus' | 'bloom' | 'motes' | 'ao' | 'edge' | 'shine' | 'reflect' | 'lines' | 'bevel' | 'clean' | 'shafts';

export function LookFields({ doc, layer }: { doc: AnimationDoc; layer: Extract<Layer, { type: 'group' }> }) {
  const { t } = useTranslation();
  const look = layer.look;
  const label = (key: string) => t(`anim.scene3d.look.${key}`);
  const save = (next: SceneLook | null) => patchLayer(layer.id, { look: next });
  const toggle = (part: Part, on: boolean) => {
    if (!look) return;
    const { [part]: _off, ...rest } = look;
    save(on ? SceneLookSchema.parse({ ...rest, [part]: part === 'motes' ? { near: 200 } : {} }) : rest);
  };
  const patch = <K extends Part>(part: K, fields: Partial<NonNullable<SceneLook[K]>>) => {
    if (look?.[part]) save({ ...look, [part]: { ...look[part], ...fields } });
  };
  const number = (key: string, value: number, range: { min: number; max: number; step: number }, onChange: (v: number) => void) => (
    <Row label={label(key)}>
      <ScrubNumberField value={value} {...range} label={label(key)} testId={`anim-look-${key}`} onChange={onChange} />
    </Row>
  );
  const color = (key: string, value: string, onChange: (v: string) => void) => (
    <Row label={label(key)}>
      <ColorField value={value} label={label(key)} testId={`anim-look-${key}`} onChange={onChange} />
    </Row>
  );
  const part = (key: Part, children: ReactNode) => (
    <>
      <Row label={label(key)}>
        <Switch checked={!!look?.[key]} aria-label={label(key)} data-testid={`anim-look-${key}`} onCheckedChange={(on) => toggle(key, on)} />
      </Row>
      {children && <div className="border-l border-border pl-2.5">{children}</div>}
    </>
  );
  const sky = look?.sky;
  const fog = look?.fog;
  const reflect = look?.reflect;
  const lines = look?.lines;
  const motesDrift = look?.motes?.drift ?? { x: 0, y: 0, z: 0 };
  const second = !!sky && (sky.topTo !== undefined || sky.horizonTo !== undefined || sky.groundTo !== undefined);

  return (
    <>
      <Row label={t('anim.scene3d.preset')}>
        <DropdownMenu>
          <DropdownMenuTrigger render={<Button variant="secondary" size="sm" className="w-full justify-start" data-testid="anim-scene-preset" />}>{t('anim.scene3d.presetPick')}</DropdownMenuTrigger>
          <DropdownMenuContent className="w-44">
            {SCENE_PRESETS.map((preset) => (
              <DropdownMenuItem key={preset} data-testid={`anim-scene-preset-${preset}`} onClick={() => trigger('animApplyScenePreset', { preset, scene: layer.id })}>
                {t(`anim.scene3d.presets.${preset}`)}
              </DropdownMenuItem>
            ))}
          </DropdownMenuContent>
        </DropdownMenu>
      </Row>
      <p className="pb-1 text-xs leading-snug text-fg-subtle">{t('anim.scene3d.presetHint')}</p>
      <Row label={label('enable')}>
        <Switch checked={!!look} aria-label={label('enable')} data-testid="anim-look" onCheckedChange={(on) => save(on ? SceneLookSchema.parse({ sky: {}, fog: {} }) : null)} />
      </Row>
      {look && (
        <>
          {part('sky', sky && (
            <>
              {color('top', sky.top, (top) => patch('sky', { top }))}
              {color('horizon', sky.horizon, (horizon) => patch('sky', { horizon }))}
              {color('ground', sky.ground, (ground) => patch('sky', { ground }))}
              {number('curve', sky.curve, { min: 0.1, max: 4, step: 0.01 }, (curve) => patch('sky', { curve }))}
              <Row label={label('second')}>
                <Switch
                  checked={second}
                  aria-label={label('second')}
                  data-testid="anim-look-second"
                  onCheckedChange={(on) => {
                    const { topTo: _t, horizonTo: _h, groundTo: _g, ...rest } = sky;
                    save({ ...look, sky: on ? { ...rest, topTo: '#1A2048', horizonTo: '#6A4A78', groundTo: '#1C1A28' } : rest });
                  }}
                />
              </Row>
              {second && (
                <>
                  {color('top', sky.topTo ?? sky.top, (topTo) => patch('sky', { topTo }))}
                  {color('horizon', sky.horizonTo ?? sky.horizon, (horizonTo) => patch('sky', { horizonTo }))}
                  {color('ground', sky.groundTo ?? sky.ground, (groundTo) => patch('sky', { groundTo }))}
                </>
              )}
              {number('sunSize', sky.sunSize, { min: 0, max: 45, step: 0.1 }, (sunSize) => patch('sky', { sunSize }))}
              {number('sunGlow', sky.sunGlow, { min: 0, max: 4, step: 0.05 }, (sunGlow) => patch('sky', { sunGlow }))}
              <Row label={label('sunSide')}>
                <Switch
                  checked={sky.glowColor !== undefined}
                  aria-label={label('sunSide')}
                  data-testid="anim-look-sunSide"
                  onCheckedChange={(on) => {
                    const { glowColor: _c, glowColorTo: _to, ...rest } = sky;
                    save({ ...look, sky: on ? { ...rest, glowColor: '#FFCF8A' } : rest });
                  }}
                />
              </Row>
              {sky.glowColor !== undefined && (
                <>
                  {color('glowColor', sky.glowColor, (glowColor) => patch('sky', { glowColor }))}
                  <Row label={label('glowSecond')}>
                    <Switch
                      checked={sky.glowColorTo !== undefined}
                      aria-label={label('glowSecond')}
                      data-testid="anim-look-glowSecond"
                      onCheckedChange={(on) => {
                        const { glowColorTo: _to, ...rest } = sky;
                        save({ ...look, sky: on ? { ...rest, glowColorTo: '#FF7A4A' } : rest });
                      }}
                    />
                  </Row>
                  {sky.glowColorTo !== undefined && color('glowColor', sky.glowColorTo, (glowColorTo) => patch('sky', { glowColorTo }))}
                  {number('glowSize', sky.glowSize, { min: 0, max: 1, step: 0.01 }, (glowSize) => patch('sky', { glowSize }))}
                </>
              )}
              <Row label={label('cloudStyle')}>
                <EnumField value={sky.cloudStyle} label={label('cloudStyle')} testId="anim-look-cloudStyle" options={(['soft', 'blocky'] as const).map((v) => ({ value: v, label: label(`cloudStyles.${v}`) }))} onChange={(v) => patch('sky', { cloudStyle: v === 'blocky' ? 'blocky' : 'soft' })} />
              </Row>
              {color('cloudColor', sky.cloudColor, (cloudColor) => patch('sky', { cloudColor }))}
              {number('cloudSpeed', sky.cloudSpeed, { min: -2, max: 2, step: 0.005 }, (cloudSpeed) => patch('sky', { cloudSpeed }))}
            </>
          ))}
          {part('fog', fog && (
            <>
              <Row label={label('fogLayers')}>
                <Switch
                  checked={!!fog.layers}
                  aria-label={label('fogLayers')}
                  data-testid="anim-look-fogLayers"
                  onCheckedChange={(on) => {
                    const { layers: _l, ...rest } = fog;
                    const span = fog.far - fog.near;
                    save(SceneLookSchema.parse({ ...look, fog: on ? { ...rest, layers: { near: { distance: span * 0.2 }, mid: { distance: span * 0.5 } } } : rest }));
                  }}
                />
              </Row>
              {!fog.layers && <Row label={label('fogAuto')}>
                <BooleanField
                  value={fog.color === undefined}
                  label={label('fogAuto')}
                  testId="anim-look-fogAuto"
                  onChange={(auto) => {
                    const { color: _c, colorTo: _to, ...rest } = fog;
                    save({ ...look, fog: auto ? rest : { ...rest, color: sky?.horizon ?? '#C0D8FF' } });
                  }}
                />
              </Row>}
              {!fog.layers && fog.color !== undefined && color('fogColor', fog.color, (v) => patch('fog', { color: v }))}
              {number('near', fog.near, { min: 0, max: Math.min(100_000, fog.far - 1 - (fog.layers?.mid.distance ?? 0)), step: 20 }, (near) => patch('fog', { near }))}
              {number('far', fog.far, { min: fog.near + 1 + (fog.layers?.mid.distance ?? 0), max: 1_000_000, step: 50 }, (far) => patch('fog', { far }))}
              {fog.layers && (
                <>
                  <p className="pb-1 text-xs leading-snug text-fg-subtle">{label('fogLayersHint')}</p>
                  {(['near', 'mid', 'far'] as const).map((key) => {
                    const layers = fog.layers!;
                    const set = (fields: { color?: string; distance?: number; amount?: number }) => patch('fog', { layers: { ...layers, [key]: { ...layers[key], ...fields } } });
                    const name = `fogLayer.${key}`;
                    return (
                      <Fragment key={key}>
                        {color(`${name}.color`, layers[key].color, (v) => set({ color: v }))}
                        {key !== 'far' && number(`${name}.distance`, layers[key].distance, key === 'near' ? { min: 0, max: layers.mid.distance - 1, step: 20 } : { min: layers.near.distance + 1, max: fog.far - fog.near - 1, step: 20 }, (distance) => set({ distance }))}
                        {number(`${name}.amount`, layers[key].amount, { min: 0, max: 1, step: 0.01 }, (amount) => set({ amount }))}
                      </Fragment>
                    );
                  })}
                </>
              )}
              {number('height', fog.height, { min: 0, max: 100_000, step: 20 }, (height) => patch('fog', { height }))}
              {fog.height > 0 && number('base', fog.base, { min: -100_000, max: 100_000, step: 20 }, (base) => patch('fog', { base }))}
              {number('scatter', fog.scatter, { min: 0, max: 4, step: 0.05 }, (scatter) => patch('fog', { scatter }))}
            </>
          ))}
          {part('focus', look.focus && (
            <Row label={label('target')}>
              <EnumField
                value={look.focus.target ?? ORIGIN}
                label={label('target')}
                testId="anim-look-target"
                options={[{ value: ORIGIN, label: label('origin') }, ...focusTargets(doc, layer.id).map((l) => ({ value: l.id, label: l.name }))]}
                onChange={(v) => save({ ...look, focus: v === ORIGIN ? {} : { target: v } })}
              />
            </Row>
          ))}
          {part('bloom', look.bloom && (
            <>
              {number('threshold', look.bloom.threshold, { min: 0, max: 64, step: 0.05 }, (threshold) => patch('bloom', { threshold }))}
              {number('radius', look.bloom.radius, { min: 0, max: 1, step: 0.01 }, (radius) => patch('bloom', { radius }))}
            </>
          ))}
          {part('motes', look.motes && (
            <>
              {number('count', look.motes.count, { min: 1, max: MAX_MOTES, step: 1 }, (count) => patch('motes', { count: Math.round(count) }))}
              {number('size', look.motes.size, { min: 0.1, max: 200, step: 0.1 }, (size) => patch('motes', { size }))}
              {number('spread', look.motes.spread, { min: 10, max: 100_000, step: 20 }, (spread) => patch('motes', { spread }))}
              {color('color', look.motes.color, (v) => patch('motes', { color: v }))}
              <Row label={label('shape')}>
                <EnumField value={look.motes.shape} label={label('shape')} testId="anim-look-shape" options={(['round', 'square'] as const).map((v) => ({ value: v, label: label(`shapes.${v}`) }))} onChange={(v) => patch('motes', { shape: v === 'square' ? 'square' : 'round' })} />
              </Row>
              {(['x', 'y', 'z'] as const).map((axis) => (
                <Fragment key={axis}>{number(`drift${axis.toUpperCase()}`, motesDrift[axis], { min: -10_000, max: 10_000, step: 10 }, (v) => patch('motes', { drift: { ...motesDrift, [axis]: v } }))}</Fragment>
              ))}
              {number('stretch', look.motes.stretch, { min: 0, max: 2, step: 0.005 }, (stretch) => patch('motes', { stretch }))}
              {number('nearFade', look.motes.near, { min: 0, max: 100_000, step: 10 }, (near) => patch('motes', { near }))}
            </>
          ))}
          {part('clean', look.clean && (
            <>
              {number('cleanAmount', look.clean.amount, { min: 0, max: 1, step: 0.01 }, (amount) => patch('clean', { amount }))}
              {number('cleanSkin', look.clean.skin, { min: 0, max: 1, step: 0.01 }, (skin) => patch('clean', { skin }))}
              <p className="pb-1 text-xs leading-snug text-fg-subtle">{label('cleanHint')}</p>
            </>
          ))}
          {part('ao', look.ao && number('aoRadius', look.ao.radius, { min: 1, max: 10_000, step: 1 }, (radius) => patch('ao', { radius })))}
          {part('edge', look.edge && number('edgeWidth', look.edge.width, { min: 0.1, max: 200, step: 0.1 }, (width) => patch('edge', { width })))}
          {part('bevel', look.bevel && (
            <>
              {number('bevelWidth', look.bevel.width, { min: 0.1, max: 200, step: 0.1 }, (width) => patch('bevel', { width }))}
              <p className="pb-1 text-xs leading-snug text-fg-subtle">{label('bevelHint')}</p>
            </>
          ))}
          {part('shafts', look.shafts && (
            <>
              {number('shaftsDistance', look.shafts.distance, { min: 10, max: 1_000_000, step: 20 }, (distance) => patch('shafts', { distance }))}
              {number('shaftsForward', look.shafts.forward, { min: 0, max: 0.9, step: 0.01 }, (forward) => patch('shafts', { forward }))}
              <p className="pb-1 text-xs leading-snug text-fg-subtle">{label('shaftsHint')}</p>
            </>
          ))}
          {part('shine', null)}
          {part('lines', lines && (
            <>
              {number('lineWidth', lines.width, { min: 0.1, max: 64, step: 0.1 }, (width) => patch('lines', { width }))}
              {color('lineColor', lines.color, (v) => patch('lines', { color: v }))}
              {(['silhouette', 'crease', 'material'] as const).map((key) => (
                <Row key={key} label={label(`lineKinds.${key}`)}>
                  <Switch checked={lines[key]} aria-label={label(`lineKinds.${key}`)} data-testid={`anim-look-line-${key}`} onCheckedChange={(on) => patch('lines', { [key]: on })} />
                </Row>
              ))}
              {lines.crease && number('lineAngle', lines.angle, { min: 1, max: 180, step: 1 }, (angle) => patch('lines', { angle }))}
              {number('lineFade', lines.fade, { min: 0, max: 1_000_000, step: 50 }, (fade) => patch('lines', { fade }))}
              <p className="pb-1 text-xs leading-snug text-fg-subtle">{label('linesHint')}</p>
            </>
          ))}
          {part('reflect', reflect && (
            <>
              <Row label={label('reflectKind')}>
                <EnumField value={reflect.kind} label={label('reflectKind')} testId="anim-look-reflectKind" options={(['ground', 'water'] as const).map((v) => ({ value: v, label: label(`reflectKinds.${v}`) }))} onChange={(v) => patch('reflect', { kind: v === 'water' ? 'water' : 'ground' })} />
              </Row>
              {number('reflectHeight', reflect.height, { min: -100_000, max: 100_000, step: 1 }, (height) => patch('reflect', { height }))}
              {number('roughness', reflect.roughness ?? REFLECT_DEFAULTS[reflect.kind].roughness, { min: 0, max: 1, step: 0.01 }, (roughness) => patch('reflect', { roughness }))}
              {number('ripple', reflect.ripple ?? REFLECT_DEFAULTS[reflect.kind].ripple, { min: 0, max: 1, step: 0.01 }, (ripple) => patch('reflect', { ripple }))}
              {number('rippleSize', reflect.rippleSize, { min: 1, max: 100_000, step: 10 }, (rippleSize) => patch('reflect', { rippleSize }))}
              {number('rippleSpeed', reflect.rippleSpeed, { min: -20, max: 20, step: 0.05 }, (rippleSpeed) => patch('reflect', { rippleSpeed }))}
              {reflect.kind === 'water' && color('waterColor', reflect.color, (v) => patch('reflect', { color: v }))}
              {reflect.kind === 'water' && number('clarity', reflect.clarity, { min: 1, max: 100_000, step: 10 }, (clarity) => patch('reflect', { clarity }))}
              <p className="pb-1 text-xs leading-snug text-fg-subtle">{label(`reflectHints.${reflect.kind}`)}</p>
            </>
          ))}
          <Row label={label('tone')}>
            <BooleanField value={look.tone === 'soft'} label={label('tone')} testId="anim-look-tone" onChange={(on) => save({ ...look, tone: on ? 'soft' : 'clip' })} />
          </Row>
          <p className="pt-1 text-xs leading-snug text-fg-subtle">{label('hint')}</p>
        </>
      )}
    </>
  );
}
