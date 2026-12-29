import i18next from 'i18next';
import { compositionPath } from '../../../shared/animation/composition-time';
import { footEvents, type FootRequest } from '../../../shared/animation/foot-events';
import { groundStructures, groundUnder } from '../../../shared/animation/ground';
import { carryProp, type HandRequest } from '../../../shared/animation/hand-contact';
import { resolveShared } from '../../../shared/animation/resolve';
import type { AnimationDoc } from '../../../shared/animation/schema';
import { refreshSoundLibrary, useSoundLibraryStore } from '../../audio/sound-library';
import { notify } from '../../stores/noticeStore';
import { useProjectStore, withOrigin } from '../../stores/projectStore';
import { currentStamp } from '../../stores/resourceStore';
import { previewEngine } from '../preview/previewEngine';
import { structuresUnder } from './commands';
import { easeEval } from './easeEval';
import { readSockets, withSockets } from './sockets';
import { commitDocument } from './source';

// 使用存储的局部时刻，不把打开合成前后的时间平移写进接触记录。
const animation = () => useProjectStore.getState().template?.animation;
function fail(error: string): false {
  notify('error', i18next.t(`contactsFlow.errors.${error}`));
  return false;
}
function commit(doc: AnimationDoc, labelKey: string): boolean {
  const error = withOrigin({ labelKey, source: 'command' }, () => commitDocument(doc));
  return !error || fail('commit');
}

export async function runFootContacts(request: FootRequest): Promise<boolean> {
  const before = animation();
  if (!before || before.issues.length) return fail('commit');
  const stamp = currentStamp();
  const resolved = resolveShared(before.doc);
  if (request.sounds && useSoundLibraryStore.getState().loading) await refreshSoundLibrary();
  const structures = await structuresUnder(resolved, request.layer).catch(() => null);
  if (animation() !== before || stamp !== currentStamp()) return fail('changed');
  if (!structures || groundStructures(resolved, request.layer).some((s) => !structures.has(s.layer))) return fail('terrain');
  const available = new Set(useSoundLibraryStore.getState().events.filter((e) => e.state === 'local').map((e) => e.id));
  const ground = groundUnder(resolved, request.layer, easeEval, structures);
  const r = footEvents(before.doc, request, easeEval, ground, available, (s) => {
    const name = i18next.t(`anim.limbs.names.${s.foot}`);
    return s.block ? `${name} · ${s.block.split(':').at(-1)}` : name;
  });
  if ('error' in r) return fail(r.error);
  if (!commit(r.doc, 'anim.history.plantFeet')) return false;
  if (request.markers || request.sounds) notify('info', i18next.t('contactsFlow.generated', {
    steps: r.count, markers: r.markers, sounds: r.sounds, kept: r.protectedCount,
  }));
  return true;
}

export async function runHandContact(request: HandRequest): Promise<boolean> {
  const before = animation();
  if (!before || before.issues.length) return fail('commit');
  const { layer, limb, from, to } = request;
  const path = compositionPath(before.doc, layer);
  if (path.some((g) => g.remap)) return fail('remap');
  const offset = path.reduce((v, g) => v + (g.offset ?? 0), 0);
  const stamp = currentStamp();
  const revision = useProjectStore.getState().revision;
  const ready = () => animation() === before && stamp === currentStamp() && previewEngine.loadedProjectRevision === revision;
  if (!ready()) {
    notify('error', i18next.t('anim.attach.errors.unready'));
    return false;
  }
  const socket = (t: number) => readSockets(before.doc, t + offset, { host: layer, part: limb });
  const pickup = await socket(from);
  if (!ready()) return fail('changed');
  const release = await socket(to);
  if (!ready()) return fail('changed');
  const hand = i18next.t(`anim.limbs.names.${limb}`);
  const r = carryProp(before.doc, request, easeEval, pickup.extra, release.extra, {
    held: i18next.t('contactsFlow.held'), released: i18next.t('contactsFlow.released'),
    grab: i18next.t('contactsFlow.grab', { hand }), drop: i18next.t('contactsFlow.drop', { hand }),
  }, { pickup: withSockets({}, pickup.sockets), release: withSockets({}, release.sockets) });
  if ('error' in r) {
    if (['unsupported', 'remap', 'markerLimit', 'interval'].includes(r.error)) return fail(r.error);
    const own = ['layer', 'host', 'part', 'locked', 'unready', 'projection', 'bound', 'linked'].includes(r.error);
    notify('error', i18next.t(own ? `anim.attach.errors.${r.error}` : `anim.layerEdit.${r.error}`));
    return false;
  }
  if (!commit(r.doc, 'contactsFlow.carry')) return false;
  notify('info', i18next.t('contactsFlow.carried'));
  return true;
}
