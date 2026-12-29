import { Button } from '@allay/ui/components/button';
import { Subtitles } from '@phosphor-icons/react';
import { useTranslation } from 'react-i18next';
import { trigger } from '../../../app/registry';
import { useProjectStore } from '../../../stores/projectStore';
import { Row } from '../InspectorFields';

export function DialogueButton() {
  const { t } = useTranslation();
  const cover = useProjectStore((s) => s.template?.animation?.doc.cover);
  if (cover) return null;
  return (
    <Row label={t('speechFlow.title')}>
      <Button size="sm" variant="secondary" data-testid="anim-dialogue-edit" onClick={() => trigger('animOpenDialogue')}>
        <Subtitles />{t('speechFlow.edit')}
      </Button>
    </Row>
  );
}
