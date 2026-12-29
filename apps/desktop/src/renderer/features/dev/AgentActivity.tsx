import { useEffect, useState } from 'react';
import type { ServiceCall } from '../../../shared/service-activity';
import { AgentPointer } from './AgentPointer';
import { recordActivity } from './activityTrail';
import './agent-activity.css';

/** 只保留当前光标所需的调用。断开或关闭显示时立即卸载，不记录历史。 */
export function AgentActivity() {
  const [current, setCurrent] = useState<ServiceCall | null>(null);
  useEffect(() => window.allay.host.onServiceActivity((event) => {
    setCurrent((previous) => recordActivity(previous, event));
  }), []);
  useEffect(() => {
    if (!current || current.phase === 'running') return;
    const timer = setTimeout(() => setCurrent((last) => last === current ? null : last), 1360);
    return () => clearTimeout(timer);
  }, [current]);
  return current && <AgentPointer entry={current} />;
}
