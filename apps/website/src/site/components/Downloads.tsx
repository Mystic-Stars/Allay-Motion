import { buttonVariants } from '@allay/ui/components/button';
import { Dialog, DialogContent, DialogDescription, DialogTitle, DialogTrigger } from '@allay/ui/components/dialog';
import { ArrowUpRight, CloudArrowDown, DownloadSimple } from '@phosphor-icons/react';
import { useEffect, useState, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { detectPlatform, installerUrl, PLATFORMS, VERSION, type Platform, type Source } from '../downloads';
import { QUARK_URL } from '../links';

// 首屏、顶栏和试玩台共用同一次检测，不向下载站请求版本或设备信息。
const detected = detectPlatform(navigator);

export function usePlatform() {
  const [platform, setPlatform] = useState<Platform | null>(null);
  useEffect(() => { void detected.then(setPlatform); }, []);
  return platform;
}

export function QuarkLink({ className }: { className: string }) {
  const { t } = useTranslation();
  return (
    <a href={QUARK_URL} target="_blank" rel="noreferrer noopener" className={className} data-testid="cta-quark">
      <CloudArrowDown size={17} />
      {t('site.download.quark')}
      <ArrowUpRight size={13} />
    </a>
  );
}

interface DownloadProps {
  source?: Source;
  className: string;
  testId?: string;
  children: ReactNode;
}

/** 指定下载源且能匹配时直接取附件。手动选择入口和无法识别的设备共用同一份安装包列表。 */
export function DownloadLink({ source, className, testId, children }: DownloadProps) {
  const { t } = useTranslation();
  const platform = usePlatform();
  if (source && platform) {
    const label = t('site.download.direct', { source, platform: t(`site.download.${platform}`) });
    return (
      <a href={installerUrl(source, platform)} rel="noreferrer" className={className}
        aria-label={label} title={label} data-testid={testId}>
        {children}
      </a>
    );
  }

  const sources: Source[] = source ? [source] : ['GitHub', 'GitCode'];
  return (
    <Dialog>
      <DialogTrigger className={className} data-testid={testId} aria-label={source ? t('site.download.from', { source }) : undefined}>
        {children}
      </DialogTrigger>
      <DialogContent closeLabel={t('site.download.close')} className="w-[470px] overflow-y-auto">
        <DialogTitle>{t('site.download.choose')} · v{VERSION}</DialogTitle>
        <DialogDescription>{t('site.download.chipHint')}</DialogDescription>
        <ul className="divide-y divide-site-line">
          {PLATFORMS.map((id) => (
            <li key={id} className="flex flex-col justify-between gap-2 py-3 sm:flex-row sm:items-center">
              <span className="font-medium">{t(`site.download.${id}`)}</span>
              <div className="flex gap-2">
                {sources.map((host) => (
                  <a key={host} href={installerUrl(host, id)} rel="noreferrer"
                    aria-label={t('site.download.direct', { source: host, platform: t(`site.download.${id}`) })}
                    className={buttonVariants({ variant: 'secondary', size: 'lg', className: 'min-h-9 flex-1' })}>
                    <DownloadSimple size={15} />{host}
                  </a>
                ))}
              </div>
            </li>
          ))}
        </ul>
        <QuarkLink className={buttonVariants({ variant: 'secondary', size: 'lg', className: 'min-h-10' })} />
      </DialogContent>
    </Dialog>
  );
}
