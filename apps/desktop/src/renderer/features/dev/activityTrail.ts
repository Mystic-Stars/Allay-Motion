import { ServiceActivity, type ServiceCall, type ServiceTool } from '../../../shared/service-activity';

/** 主进程统一递增编号。连续调用只跟随最新目标，迟到的结果不能让光标折返或重现。 */
export function recordActivity(previous: ServiceCall | null, raw: unknown): ServiceCall | null {
  const message = ServiceActivity.safeParse(raw);
  if (!message.success) return previous;
  const event = message.data;
  if (event.type === 'clear') return previous?.service === event.service ? null : previous;
  if (event.phase === 'running') return !previous || event.sequence > previous.sequence ? event : previous;
  if (previous?.phase !== 'running' || previous.service !== event.service ||
    previous.sequence !== event.sequence || previous.tool !== event.tool) return previous;
  return event;
}

/** 标出实际操作的工作区，不模拟鼠标点击。仅查询协议、状态的调用不指向编辑控件。 */
const areas = {
  get_template_api: null, unknown: null, get_animation_format: null, get_editor_state: null, review_animation: 'preview',
  get_animation: 'project', create_animation: 'project', set_animation: 'project', update_animation: 'project',
  edit_layers: 'outliner', select_layers: 'outliner', undo_last_edit: 'project', save_animation: 'project',
  get_script_guide: null, get_script: 'properties', set_script: 'properties', bake_script: 'timeline',
  set_canvas: 'preview', create_model: 'preview', update_model: 'preview',
  create_skin: 'resources', update_skin: 'resources', create_structure: 'resources', update_structure: 'resources',
  get_structure: 'resources', list_structures: 'resources', list_assets: 'resources',
  list_motions: 'properties', save_motion: 'properties', update_motion: 'properties',
  render_frames: 'preview', cancel_render: 'preview', seek_preview: 'timeline',
  start_export: 'export', get_export: 'export', cancel_export: 'export',
} as const satisfies Record<ServiceTool, string | null>;

export function activityArea(entry: ServiceCall): string | null {
  if (entry.phase === 'denied' || entry.phase === 'failed' || entry.phase === 'canceled') return null;
  if (entry.tool === 'edit_layers' && entry.detail?.kind === 'timeline') return 'timeline';
  return areas[entry.tool];
}
