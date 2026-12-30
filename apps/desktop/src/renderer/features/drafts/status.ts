import { create } from 'zustand';
import type { DraftSlot } from '../../../shared/editor-drafts';
import type { DraftStatusValue } from './tracker';

export const useDraftStatus = create<Record<DraftSlot, DraftStatusValue | null>>(() => ({ structure: null, paint: null }));
