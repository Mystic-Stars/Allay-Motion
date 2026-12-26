import { useLayoutEffect, useRef, useState } from 'react';
import { DownloadSimple } from '@phosphor-icons/react';
import { Button } from '@allay/ui/components/button';
import { brandMessages } from '@allay/ui/brand';
import type { Profile } from '../../../../activation/src/community-schema';
import { usePrefs } from '../prefs';
import { frameLabel, portalCopy } from './portalCopy';

// 将已经保存的展示字段直接绘成图片，下载时不包含资格码、申请记录或设备信息。
function paint(
  canvas: HTMLCanvasElement,
  brand: string,
  name: string,
  role: string,
  caption: string,
  number: string,
  accent: string,
  frame?: number,
) {
  const ctx = canvas.getContext('2d', { alpha: false });
  if (!ctx) return false;
  ctx.fillStyle = '#071221';
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.fillStyle = '#203246';
  for (let x = 628; x < canvas.width; x += 32) {
    for (let y = 14; y < canvas.height - 145; y += 32) ctx.fillRect(x, y, 3, 3);
  }

  // 错开的画框在右侧叠成一枚立体的关键帧。
  ctx.save();
  ctx.translate(975, 216);
  ctx.rotate(-Math.PI / 4);
  for (let layer = 5; layer >= 0; layer--) {
    ctx.fillStyle = layer ? '#0d253c' : accent;
    ctx.beginPath();
    ctx.roundRect(-112 - layer * 14, -112 + layer * 14, 224, 224, 23);
    ctx.fill();
    ctx.strokeStyle = accent;
    ctx.lineWidth = 4;
    ctx.stroke();
  }
  ctx.fillStyle = '#071221';
  ctx.beginPath();
  ctx.roundRect(-61, -61, 122, 122, 10);
  ctx.fill();
  ctx.restore();

  const label = (text: string, y: number, size: number, color: string, width = 640, mono = false) => {
    ctx.font = '600 ' + size + 'px ' + (mono ? 'Consolas, monospace' : 'system-ui, "Microsoft YaHei", sans-serif');
    ctx.fillStyle = color;
    ctx.fillText(text, 66, y, width);
  };
  label(brand, 98, 46, '#f1f7ff');
  label(role, 246, 38, accent);
  label(name, 352, 82, '#f1f7ff', 690);
  label(number, 514, 54, '#f1f7ff', 600, true);
  ctx.font = '500 35px system-ui, "Microsoft YaHei", sans-serif';
  ctx.fillStyle = accent;
  ctx.textAlign = 'right';
  ctx.fillText(caption, 1134, 514, 480);
  ctx.textAlign = 'left';
  for (let i = 0; i < 60; i++) {
    const current = frame && i === (frame - 1) % 60;
    ctx.fillStyle = current ? accent : '#46647f';
    ctx.fillRect(66 + i * 18, 600, 7, current ? 64 : i % 5 === 0 ? 42 : 24);
  }
  return true;
}

export function IdentityCard({ profile }: { profile: Profile }) {
  const { language } = usePrefs();
  const t = portalCopy[language];
  const ref = useRef<HTMLCanvasElement>(null);
  const [error, setError] = useState(false);
  const role = profile.roles.map((item) => item === 'creator' ? t.creatorRole : t[item]).join(' · ');
  const first = !!profile.frame && profile.frame <= 60;
  const brand = brandMessages[language].wordmark;
  const name = profile.name ?? t.anonymous;
  const number = profile.frame ? frameLabel(t, profile.frame) : t.lifetime;
  const caption = first ? t.first : profile.frame ? t.lifetime : '';
  const accent = first ? '#ffd178' : profile.roles.includes('creator') ? '#bcabff' : '#60dcfc';
  useLayoutEffect(() => {
    if (ref.current) setError(!paint(ref.current, brand, name, role, caption, number, accent, profile.frame));
  }, [brand, name, role, caption, number, accent, profile.frame]);

  function download() {
    setError(false);
    ref.current?.toBlob((blob) => {
      if (!blob) return setError(true);
      const link = document.createElement('a');
      link.download = 'identity-card.png';
      link.href = URL.createObjectURL(blob);
      link.click();
      setTimeout(() => URL.revokeObjectURL(link.href), 1000);
    }, 'image/png');
  }

  return (
    <div className="ac-card">
      <canvas
        width={1200} height={720} ref={ref} data-testid="identity-card"
        role="img" aria-label={[brand, role, name, number, caption].filter(Boolean).join(' · ')}
      />
      <Button data-testid="download-card" size="lg" variant="secondary" type="button" onClick={download}>
        <DownloadSimple size={18} />{t.download}
      </Button>
      {error && <p role="alert">{t.downloadError}</p>}
    </div>
  );
}
