// 检查器里的“挂到”（docs/animation-editor.md 6.27）：把图层挂到角色的手、头、脚或模型的骨骼上，挂上和取下时画面不动
import { Button } from '@allay/ui/components/button';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@allay/ui/components/select';
import { BooleanField } from '@allay/ui/editor';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { canAttach, hostsFor, isHost } from '../../../shared/animation/attach';
import { SOCKETS, socketsOf } from '../../../shared/animation/roles';
import type { AnimationDoc, Layer } from '../../../shared/animation/schema';
import { trigger } from '../../app/registry';
import { useProjectStore } from '../../stores/projectStore';
import { useTransportStore } from '../../stores/transportStore';
import { firstBone, useModelBones } from '../models/modelBones';
import { jointName, Row } from './InspectorFields';
import { readSockets } from './sockets';

const NONE = '_';

/** 部位叫什么：人形的手脚叫手脚，四条腿的叫前腿后腿 */
export function partName(t: (key: string) => string, host: Layer, part: string): string {
  const socket = SOCKETS[part as keyof typeof SOCKETS] as (typeof SOCKETS)[keyof typeof SOCKETS] | undefined;
  if (host.type === 'model' || !socket) return part;
  if (part === 'neck') return t('anim.role.neck');
  const joint = jointName(host, socket[0]);
  return joint === socket[0] && /Hand|Foot/.test(part) ? t(`anim.limbs.names.${part}`) : t(`anim.role.${joint}`);
}

export function AttachFields({ doc, layer }: { doc: AnimationDoc; layer: Layer }) {
  const { t } = useTranslation();
  const [later, setLater] = useState(false);
  const parent = doc.layers.find((l) => l.id === layer.parent);
  const host = layer.attach !== undefined && isHost(parent) ? parent : null;
  const bones = useModelBones(host?.type === 'model' ? host.model : '');
  const hosts = canAttach(layer) ? hostsFor(doc, layer.id) : [];
  if (hosts.length === 0) return null;
  const parts = !host ? [] : host.type === 'model' ? bones.map((b) => ({ id: b.name, depth: b.depth })) : socketsOf(host).map((id) => ({ id: id as string, depth: 0 }));
  const attach = async (to: string | null, part: string | undefined, snap = false) => {
    // 取整份文档：打开着整组合成时 doc 换算过时间，引擎用的是原来的
    const { sockets, extra } = await readSockets(useProjectStore.getState().template?.animation?.doc, useTransportStore.getState().time, to && part ? { host: to, part } : undefined);
    trigger('animAttachLayer', { layer: layer.id, to, ...(part !== undefined && { part }), ...(later && !snap && { split: true }), ...(snap && { snap }), sockets, socket: extra });
  };
  const choose = (id: string) => {
    if (id === NONE) return void attach(null, undefined);
    const next = hosts.find((l) => l.id === id);
    if (!next || next.id === host?.id) return;
    // 模型的骨骼名要先读文件：先挂在第一块上，再在“部位”里换
    if (next.type === 'model') return void firstBone(next.model).then((bone) => attach(next.id, bone));
    const has = socketsOf(next);
    void attach(next.id, has.includes('rightHand') && jointName(next, 'rightArm') === 'rightArm' ? 'rightHand' : has[0]);
  };
  return (
    <>
      <Row label={t('anim.attach.to')}>
        <Select value={host?.id ?? NONE} onValueChange={(v) => choose(String(v))}>
          <SelectTrigger className="w-full" aria-label={t('anim.attach.to')} title={t('anim.attach.hint')} data-testid="anim-attach-to">
            <SelectValue>{(v: unknown) => <span className="truncate">{v === NONE ? t('anim.props.noParent') : (doc.layers.find((l) => l.id === v)?.name ?? String(v))}</span>}</SelectValue>
          </SelectTrigger>
          <SelectContent>
            <SelectItem value={NONE}>{t('anim.props.noParent')}</SelectItem>
            {hosts.map((l) => <SelectItem key={l.id} value={l.id}>{l.name}</SelectItem>)}
          </SelectContent>
        </Select>
      </Row>
      {host && (
        <Row label={t('anim.attach.part')}>
          <div className="flex gap-1">
            <Select value={layer.attach!} onValueChange={(v) => void attach(host.id, String(v))}>
              <SelectTrigger className="min-w-0 flex-1" aria-label={t('anim.attach.part')} data-testid="anim-attach-part">
                <SelectValue>{(v: unknown) => <span className="truncate">{partName(t, host, String(v))}</span>}</SelectValue>
              </SelectTrigger>
              <SelectContent>
                {parts.map((p) => (
                  <SelectItem key={p.id} value={p.id}>
                    <span className="truncate" style={{ paddingLeft: p.depth * 12 }}>{partName(t, host, p.id)}</span>
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            <Button size="sm" variant="secondary" title={t('anim.attach.snapHint')} data-testid="anim-attach-snap" onClick={() => void attach(host.id, layer.attach, true)}>{t('anim.attach.snap')}</Button>
          </div>
        </Row>
      )}
      <Row label={t('anim.attach.later')}>
        <div title={t('anim.attach.laterHint')}>
          <BooleanField value={later} label={t('anim.attach.later')} testId="anim-attach-later" onChange={setLater} />
        </div>
      </Row>
    </>
  );
}
