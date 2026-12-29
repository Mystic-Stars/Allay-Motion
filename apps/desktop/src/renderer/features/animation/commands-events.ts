// 事件编排以一次经过校验的文档替换提交，弹窗草稿不进工程或撤销栈。
import { Sword } from '@phosphor-icons/react';
import i18next from 'i18next';
import { z } from 'zod';
import { create } from 'zustand';
import { EventGroupId, EventInputSchema } from '../../../shared/animation/event-plan';
import { arrangeEvent, EVENT_ERRORS, removeEvent, type EventName } from '../../../shared/animation/event-sequence';
import { docDuration } from '../../../shared/animation/resolve';
import { defineCommand } from '../../app/registry';
import { projectRevision, useProjectStore } from '../../stores/projectStore';
import { useTransportStore } from '../../stores/transportStore';
import { keepSkins } from '../skins/clientSkins';
import { currentAnimation, replaceDoc } from './source';
import { useAnimationUi } from './uiState';

export const useEventEditor = create<{ revision: number | null }>(() => ({ revision: null }));
export const eventName: EventName = (key, lng) => i18next.t(`eventsFlow.names.${key}`, { lng });
export const EventResult = z.union([z.strictObject({ id: z.string() }), z.strictObject({ error: z.enum(EVENT_ERRORS) })]);

function available() {
  const animation = useProjectStore.getState().template?.animation;
  return !!animation && !animation.doc.cover && !useAnimationUi.getState().inside;
}

export const EVENT_COMMANDS = [
  defineCommand({
    id: 'animEventComposer',
    titleKey: 'eventsFlow.title',
    category: 'edit',
    icon: Sword,
    effect: 'read',
    enabled: available,
    run: () => {
      useTransportStore.getState().setPlaying(false);
      useEventEditor.setState({ revision: projectRevision() });
    },
  }),
  defineCommand({
    id: 'animRemoveEvent',
    titleKey: 'eventsFlow.remove',
    category: 'edit',
    effect: 'write',
    hideInPalette: true,
    enabled: available,
    input: z.strictObject({ id: EventGroupId, revision: z.int().nonnegative() }),
    output: EventResult,
    run: ({ id, revision }) => {
      const cur = currentAnimation();
      if (!cur || cur.issues.length || projectRevision() !== revision) return { error: 'changed' as const };
      const doc = removeEvent(cur.doc, id, eventName);
      if (!doc) return { error: 'edited' as const };
      if (!replaceDoc(doc)) return { error: 'commit' as const };
      useAnimationUi.getState().selectLayers([]);
      return { id };
    },
  }),
  defineCommand({
    id: 'animArrangeEvent',
    titleKey: 'eventsFlow.history',
    category: 'edit',
    effect: 'write',
    hideInPalette: true,
    enabled: available,
    input: EventInputSchema,
    output: EventResult,
    run: (input) => {
      const cur = currentAnimation();
      if (!cur || cur.issues.length || (input.revision !== undefined && projectRevision() !== input.revision)) return { error: 'changed' as const };
      const canvas = useProjectStore.getState().output;
      const result = arrangeEvent(cur.doc, input, canvas, i18next.language.startsWith('zh') ? 'zh-CN' : 'en', eventName);
      if ('error' in result) return result;
      if (!replaceDoc(result.doc)) return { error: 'commit' as const };
      for (const source of [input.lead, input.rival]) if (source && 'source' in source && source.source === 'user') keepSkins([source.id]);
      useAnimationUi.getState().select({ layer: result.id, key: null });
      useTransportStore.getState().setPlaying(false);
      if (input.plan.at > useTransportStore.getState().duration) useTransportStore.getState().setTimeline(docDuration(result.doc), result.doc.cutTime);
      useTransportStore.getState().setTime(input.plan.at);
      return { id: result.id };
    },
  }),
];
