// 玩家的表情（docs/animation-editor.md 6.29）：开关、快速表情、在皮肤的脸上框出五官、颜色，和各条属性。
import { Button } from '@allay/ui/components/button';
import { BooleanField, ColorField, ScrubNumberField } from '@allay/ui/editor';
import { cn } from '@allay/ui/lib/utils';
import { ArrowCounterClockwise, X } from '@phosphor-icons/react';
import { useEffect, useRef, useState, type KeyboardEvent, type PointerEvent, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { EXPRESSIONS, FACE_COLORS, FACE_PROPS, FACE_RECTS, type ROLE_PROPS } from '../../../shared/animation/roles';
import type { ResolvedLayer } from '../../../shared/animation/resolve';
import { trigger } from '../../app/registry';
import { skinFace } from '../skins/skinLibrary';
import { Group, patchLayer, Row } from './InspectorFields';
import { DialogueButton } from './speech/DialogueButton';

type Player = Extract<ResolvedLayer, { type: 'player' }>;
type Face = NonNullable<Player['expression']>;
type Part = keyof typeof FACE_RECTS;
type Rect = [number, number, number, number];
const PARTS = Object.keys(FACE_RECTS) as Part[];
/** 点“改颜色”时先给的颜色 */
const START = { iris: '#3B6FD4', white: '#FFFFFF', lid: '#C68E6E', brow: '#3A2618', mouth: '#4A1E22' } as const;
const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));

export function FaceFields({ layer, track }: { layer: Player; track(prop: (typeof ROLE_PROPS)[number]): ReactNode }) {
  const { t } = useTranslation();
  const face = layer.expression;
  const set = (patch: Partial<Face> | Record<string, undefined>) => {
    const next = Object.fromEntries(Object.entries({ ...face, ...patch }).filter(([, v]) => v !== undefined));
    patchLayer(layer.id, { expression: next });
  };
  const color = (key: (typeof FACE_COLORS)[number], value: string | undefined) => {
    const colors = Object.fromEntries(Object.entries({ ...face?.colors, [key]: value }).filter(([, v]) => v !== undefined));
    set({ colors: Object.keys(colors).length > 0 ? colors : undefined });
  };
  return (
    <Group id="face" title={t('anim.face.title')}>
      <DialogueButton />
      <Row label={t('anim.face.on')}>
        <BooleanField value={!!face} label={t('anim.face.on')} testId="anim-face-on" onChange={(on) => patchLayer(layer.id, { expression: on ? { blink: { every: 3.5 } } : undefined })} />
      </Row>
      {face && <>
        <Row label={t('anim.face.quick')}>
          <div className="grid grid-cols-3 gap-1 py-1" title={t('anim.face.quickHint')}>
            {(Object.keys(EXPRESSIONS) as (keyof typeof EXPRESSIONS)[]).map((name) => (
              <Button key={name} size="sm" variant="secondary" className="min-w-0 px-1" data-testid={`anim-face-${name}`}
                onClick={() => trigger('animSetPropValues', { layer: layer.id, values: { ...Object.fromEntries(FACE_PROPS.map((p) => [p, 0])), ...EXPRESSIONS[name] } })}>{t(`anim.face.expressions.${name}`)}</Button>
            ))}
          </div>
        </Row>
        {FACE_PROPS.map(track)}
        <Row label={t('anim.face.blink')}>
          <BooleanField value={!!face.blink} label={t('anim.face.blink')} testId="anim-face-blink" onChange={(on) => set({ blink: on ? { every: 3.5 } : undefined })} />
        </Row>
        {face.blink && <Row label={t('anim.face.every')}>
          <ScrubNumberField value={face.blink.every} min={0.5} max={60} step={0.1} unit="s" label={t('anim.face.every')} testId="anim-face-every" onChange={(every) => set({ blink: { ...face.blink, every } })} />
        </Row>}
        <FaceMap skin={layer.skin} face={face} onChange={set} />
        <Row label={t('anim.face.brows')}>
          <BooleanField value={face.brows !== false} label={t('anim.face.brows')} testId="anim-face-brows" onChange={(on) => set({ brows: on ? undefined : false })} />
        </Row>
        <Row label={t('anim.face.over')}>
          <span title={t('anim.face.overHint')}><BooleanField value={face.over === true} label={t('anim.face.over')} testId="anim-face-over" onChange={(on) => set({ over: on ? true : undefined })} /></span>
        </Row>
        {FACE_COLORS.map((key) => {
          const value = face.colors?.[key];
          const label = t(`anim.face.colors.${key}`);
          return (
            <Row key={key} label={label} bind={value ? <Button size="icon-xs" variant="ghost" aria-label={t('anim.face.clear')} title={t('anim.face.clear')} data-testid={`anim-face-${key}-clear`} onClick={() => color(key, undefined)}><X /></Button> : <span className="size-5 shrink-0" aria-hidden="true" />}>
              {value ? <ColorField value={value} onChange={(v) => color(key, v)} label={label} testId={`anim-face-${key}`} />
                : <Button size="sm" variant="ghost" className="h-control w-full justify-start border border-dashed border-border text-fg-muted" data-testid={`anim-face-${key}-add`} onClick={() => color(key, START[key])}>{t(key === 'mouth' ? 'anim.face.default' : 'anim.face.fromSkin')}</Button>}
            </Row>
          );
        })}
      </>}
    </Group>
  );
}

/** 皮肤的脸放大显示，选一个五官再拖出方框 */
function FaceMap({ skin, face, onChange }: { skin: Player['skin']; face: Face; onChange(patch: Partial<Face> | Record<string, undefined>): void }) {
  const { t } = useTranslation();
  const [part, pick] = useState<Part>('rightEye');
  const [url, setUrl] = useState<string | null>(null);
  const [draft, setDraft] = useState<Rect | null>(null);
  const start = useRef<[number, number] | null>(null);
  const key = JSON.stringify(skin);
  useEffect(() => {
    let live = true;
    void skinFace(JSON.parse(key) as Parameters<typeof skinFace>[0]).then((u) => live && setUrl(u));
    return () => {
      live = false;
    };
  }, [key]);
  const rect = (p: Part): Rect => (draft && p === part ? draft : ([...(face[p] ?? FACE_RECTS[p])] as Rect));
  const cell = (e: PointerEvent<HTMLElement>): [number, number] => {
    const box = e.currentTarget.getBoundingClientRect();
    return [clamp(Math.floor(((e.clientX - box.left) / box.width) * 8), 0, 7), clamp(Math.floor(((e.clientY - box.top) / box.height) * 8), 0, 7)];
  };
  const span = (a: [number, number], b: [number, number]): Rect => [Math.min(a[0], b[0]), Math.min(a[1], b[1]), Math.abs(a[0] - b[0]) + 1, Math.abs(a[1] - b[1]) + 1];
  const nudge = (e: KeyboardEvent) => {
    const step = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[e.key];
    if (!step) return;
    e.preventDefault();
    e.stopPropagation();
    const [x, y, w, h] = rect(part);
    onChange({ [part]: e.shiftKey ? [x, y, clamp(w + step[0]!, 1, 8 - x), clamp(h + step[1]!, 1, 8 - y)] : [clamp(x + step[0]!, 0, 8 - w), clamp(y + step[1]!, 0, 8 - h), w, h] });
  };
  return (
    <Row label={t('anim.face.map')}>
      <div className="flex flex-col gap-1.5 py-1">
        <div role="radiogroup" aria-label={t('anim.face.map')} className="flex gap-1">
          {PARTS.map((p) => (
            <Button key={p} size="sm" role="radio" aria-checked={p === part} variant={p === part ? 'default' : 'secondary'} className="min-w-0 flex-1 px-1" data-testid={`anim-face-pick-${p}`} onClick={() => pick(p)}>{t(`anim.face.parts.${p}`)}</Button>
          ))}
          <Button size="icon-sm" variant="ghost" aria-label={t('anim.face.reset')} title={t('anim.face.reset')} data-testid="anim-face-reset" onClick={() => onChange({ rightEye: undefined, leftEye: undefined, mouth: undefined })}><ArrowCounterClockwise /></Button>
        </div>
        <div
          tabIndex={0} role="application" aria-label={`${t(`anim.face.parts.${part}`)} ${rect(part).join(' ')}`} title={t('anim.face.mapHint')} data-testid="anim-face-map"
          className="relative aspect-square w-32 cursor-crosshair touch-none overflow-hidden rounded-md bg-control outline-offset-2 outline-primary select-none focus-visible:outline-2"
          onKeyDown={nudge}
          onPointerDown={(e) => {
            if (e.button !== 0) return;
            e.currentTarget.setPointerCapture(e.pointerId);
            start.current = cell(e);
            setDraft(span(start.current, start.current));
          }}
          onPointerMove={(e) => start.current && setDraft(span(start.current, cell(e)))}
          onPointerUp={(e) => {
            if (!start.current) return;
            onChange({ [part]: span(start.current, cell(e)) });
            start.current = null;
            setDraft(null);
          }}
          onPointerCancel={() => {
            start.current = null;
            setDraft(null);
          }}
        >
          {url && <img src={url} alt="" draggable={false} className="pointer-events-none size-full" style={{ imageRendering: 'pixelated' }} />}
          {PARTS.map((p) => {
            const [x, y, w, h] = rect(p);
            return <span key={p} aria-hidden="true" className={cn('pointer-events-none absolute border-2', p === part ? 'border-primary' : 'border-white/70 mix-blend-difference')} style={{ left: `${x * 12.5}%`, top: `${y * 12.5}%`, width: `${w * 12.5}%`, height: `${h * 12.5}%` }} />;
          })}
        </div>
      </div>
    </Row>
  );
}
