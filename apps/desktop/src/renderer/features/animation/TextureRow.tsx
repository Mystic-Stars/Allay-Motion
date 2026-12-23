// 检查器里的“纹理”一行：在画面上改这个图层的纹理，改过的可以用回原来的（docs/model-editor.md 1）
import { Button } from '@allay/ui/components/button';
import { ICON } from '@allay/ui/lib/icons';
import { PaintBrush } from '@phosphor-icons/react';
import { useTranslation } from 'react-i18next';
import type { ResolvedLayer } from '../../../shared/animation/resolve';
import { trigger } from '../../app/registry';
import { Row } from './InspectorFields';
import { texturedContent } from './paintSession';

export function TextureRow({ layer }: { layer: ResolvedLayer }) {
  const { t } = useTranslation();
  if (texturedContent(layer) === null) return null;
  const changed = 'textures' in layer && layer.textures !== undefined && Object.keys(layer.textures).length > 0;
  return (
    <Row label={t('anim.texturePaint.row')}>
      <div className="flex flex-wrap gap-1.5">
        <Button variant="secondary" size="sm" onClick={() => trigger('animEditTextures', { layer: layer.id })} data-testid="anim-edit-textures">
          <PaintBrush size={ICON.sm} />
          {t('anim.commands.editTextures')}
        </Button>
        {changed && (
          <Button variant="ghost" size="sm" onClick={() => trigger('animSetTextures', { layers: [layer.id], textures: null })} data-testid="anim-restore-textures">
            {t('anim.texturePaint.restore')}
          </Button>
        )}
      </div>
    </Row>
  );
}
