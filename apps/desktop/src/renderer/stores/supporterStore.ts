import { create } from 'zustand';
import { SupporterStateSchema, type SupporterState } from '../../shared/supporters';

export const useSupporterStore = create<SupporterState>(() => ({ available: false, grants: [] }));
export function displaySupporters(raw: unknown) {
  useSupporterStore.setState(SupporterStateSchema.parse(raw), true);
}
export async function refreshSupporters() {
  try {
    displaySupporters(await window.allay.supporters.get());
  } catch {
    displaySupporters({ available: true, grants: [], problem: 'unavailable' });
  }
}
