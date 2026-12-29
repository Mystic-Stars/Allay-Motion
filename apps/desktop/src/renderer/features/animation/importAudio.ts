import i18next from 'i18next';
import { dispatch } from '../../app/registry';
import { soundBank } from '../../audio/sound-files';
import { eventFiles, importSounds } from '../../audio/sound-library';
import { notify } from '../../stores/noticeStore';
import { useTransportStore } from '../../stores/transportStore';
import { currentAnimation } from './source';

/** 本机导入进库和插入时间轴分开。文件选择或解码期间切了工程，不把音效插到新工程。 */
export async function importOnTrack(track = 1): Promise<string[]> {
  const before = currentAnimation();
  if (!before) return [];
  const { setPlaying, time } = useTransportStore.getState();
  setPlaying(false);
  try {
    const ids = await importSounds();
    if (ids.length === 0) return [];
    const lengths = await Promise.all(ids.map(async (sound) => {
      const [file] = await eventFiles(sound);
      const buffer = file ? await soundBank.buffer(file) : null;
      return buffer ? { sound, seconds: buffer.duration } : null;
    }));
    const files = lengths.filter((f) => f !== null);
    if (!files.length || currentAnimation()?.source.animation?.doc !== before.source.animation?.doc) {
      notify('info', i18next.t('audioEdit.libraryOnly'));
      return [];
    }
    const inserted = await dispatch('animInsertSounds', { track, at: time, files });
    if (!Array.isArray(inserted)) return [];
    const result = inserted.filter((id): id is string => typeof id === 'string');
    if (result.length < ids.length) notify('info', i18next.t('audioEdit.noRoom', { count: result.length, skipped: ids.length - result.length }));
    return result;
  } catch {
    notify('error', i18next.t('audio.importFailed'));
    return [];
  }
}
