import { useEffect, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { Button } from '@allay/ui/components/button';
import { Badge, Spinner } from '@allay/ui/components/misc';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogTitle } from '@allay/ui/components/dialog';
import { ArrowsClockwise, ClipboardText, IdentificationCard, ListChecks, Moon, ShieldCheck, Sun, Ticket } from '@phosphor-icons/react';
import type { Receipt, Snapshot } from '../../../../scripts/supporter-console/protocol';
import { execute, lookupDigest, snapshot } from './api';
import { CopyValue, errorText, when, type T, type Task } from './common';
import { Grants } from './Grants';
import { Audit, Inventory, Reviews } from './Panels';
import './styles.css';

const menu = [IdentificationCard, Ticket, ListChecks, ClipboardText];
function Console() {
  const [english, setEnglish] = useState(navigator.language.toLowerCase().startsWith('en'));
  const [light, setLight] = useState(false);
  const t: T = (zh, en) => (english ? en : zh);
  const title = t('赞助管理', 'Supporter console');
  const [view, setView] = useState(0);
  const [selected, setSelected] = useState('');
  const [lookupVersion, setLookupVersion] = useState(0);
  const [batch, setBatch] = useState('');
  const [data, setData] = useState<Snapshot>();
  const [busy, setBusy] = useState(true);
  const [error, setError] = useState<unknown>();
  const [task, setTask] = useState<Task>();
  const [result, setResult] = useState<Receipt>();
  const labels = [
    t('资格与设备', 'Grants & devices'),
    t('批次与交付', 'Inventory'),
    t('创作者审核', 'Creator reviews'),
    t('审计与认领', 'Audit & claims'),
  ];
  const pending = data?.applications.filter((a) => a.state === 'pending').length ?? 0;

  useEffect(() => {
    document.documentElement.dataset.theme = light ? 'light' : 'dark';
    document.documentElement.lang = english ? 'en' : 'zh-CN';
    document.title = title;
  }, [english, light, title]);
  useEffect(() => {
    snapshot()
      .then(setData)
      .catch(setError)
      .finally(() => setBusy(false));
  }, []);

  function showGrant(id: string) {
    setSelected(id);
    if (id && (view !== 0 || window.innerWidth <= 880)) window.scrollTo(0, 0);
    if (view !== 0) setBatch('');
    setView(0);
  }

  async function run(action?: Task, query?: string) {
    if (busy) return;
    setBusy(true);
    setError(undefined);
    setResult(undefined);
    setTask(undefined);
    try {
      if (query !== undefined) {
        const receipt = await execute({ action: 'lookup', digest: await lookupDigest(query) });
        if (receipt.grantId) {
          setBatch('');
          setLookupVersion((v) => v + 1);
          showGrant(receipt.grantId);
        }
      } else if (action) {
        const receipt = await execute(action.op);
        setResult(receipt);
      }
      setData(await snapshot());
    } catch (reason) {
      setError(reason);
    } finally {
      setBusy(false);
    }
  }

  const panel = data && { t, data, ask: setTask, showGrant };
  const production = data?.stage === 'production';
  const env = data ? { local: t('本地', 'Local'), staging: t('测试', 'Staging'), production: t('正式环境', 'Production') }[data.stage] : '';
  return (
    <>
      <header>
        <h1>
          <ShieldCheck weight="fill" />
          {title}
        </h1>
        {env && <Badge variant={production ? 'warning' : 'outline'}>{env}</Badge>}
        <code>{data?.origin}</code>
        <div className="tools end">
          <Button
            variant="ghost"
            aria-label={light ? t('深色主题', 'Dark theme') : t('浅色主题', 'Light theme')}
            size="icon"
            onClick={() => setLight(!light)}
          >
            {light ? <Moon /> : <Sun />}
          </Button>
          <Button variant="secondary" onClick={() => setEnglish(!english)}>
            {t('English', '中文')}
          </Button>
        </div>
      </header>
      <div className="workspace">
        <nav aria-label={title}>
          {menu.map((Icon, i) => (
            <Button
              key={i}
              variant="ghost"
              aria-current={i === view ? 'page' : undefined}
              onClick={() => {
                setBatch('');
                setView(i);
                setResult(undefined);
                window.scrollTo(0, 0);
              }}
            >
              <Icon weight={i === view ? 'fill' : 'regular'} />
              {labels[i]}
              {i === 2 && pending > 0 && <Badge>{pending}</Badge>}
            </Button>
          ))}
          <p>
            {t('本机管理会话', 'Local session')}
            <br />
            {t('在终端按 Ctrl+C 退出', 'Ctrl+C in terminal to stop')}
          </p>
        </nav>
        <main>
          <div className="tools between">
            <h1>{labels[view]}</h1>
            <div className="tools">
              {data && (
                <small>
                  {t('最近刷新', 'Updated')} {when(data.at, t)}
                </small>
              )}
              <Button variant="secondary" disabled={busy} onClick={() => void run()}>
                {busy ? <Spinner /> : <ArrowsClockwise />}
                {t('刷新台账', 'Refresh')}
              </Button>
            </div>
          </div>
          {data?.frozen && (
            <p role="alert" className="notice warn">
              {t('台账已冻结，仅可查看和备份。', 'The ledger is frozen. Viewing and backup only.')}
            </p>
          )}
          {result && (
            <div className="notice" role="status">
              <strong className="ok">
                {result.status === 'unchanged'
                  ? t('目标设备已绑定，原名额未变更。', 'Device already bound. Original slot unchanged.')
                  : result.file
                    ? t('已保存到本机', 'Saved locally')
                    : t('操作成功', 'Operation completed')}
              </strong>
              {result.file && <CopyValue text={result.file} t={t} />}
              {result.grantId && <CopyValue text={result.grantId} t={t} />}
            </div>
          )}
          {error !== undefined && (
            <p role="alert" className="notice warn">
              {errorText(error, t)}
            </p>
          )}
          {panel && (
            <div className="content" inert={busy} aria-busy={busy}>
              {view === 0 && (
                <Grants
                  key={lookupVersion}
                  {...panel}
                  batch={batch}
                  clearBatch={() => setBatch('')}
                  selected={selected}
                  lookup={(value) => void run(undefined, value)}
                />
              )}
              {view === 1 && (
                <Inventory
                  {...panel}
                  openBatch={(name) => {
                    setSelected('');
                    setBatch(name);
                    setView(0);
                  }}
                />
              )}
              {view === 2 && <Reviews {...panel} />}
              {view === 3 && <Audit {...panel} />}
            </div>
          )}
        </main>
      </div>
      <Dialog
        open={!!task}
        onOpenChange={(open) => {
          if (!open) setTask(undefined);
        }}
      >
        {task && (
          <DialogContent closeLabel={t('关闭', 'Close')}>
            <DialogTitle>{task.title}</DialogTitle>
            <DialogDescription>{task.description}</DialogDescription>
            <strong className={production ? 'warn' : ''}>
              {env} · {data?.origin}
            </strong>
            {'grantId' in task.op && <code>{task.op.grantId}</code>}
            {'id' in task.op && <code>{task.op.id}</code>}
            <DialogFooter>
              <Button variant="secondary" onClick={() => setTask(undefined)}>
                {t('取消', 'Cancel')}
              </Button>
              <Button disabled={busy} onClick={() => void run(task)}>
                {t('确认', 'Confirm')}
              </Button>
            </DialogFooter>
          </DialogContent>
        )}
      </Dialog>
    </>
  );
}
createRoot(document.getElementById('root')!).render(<Console />);
