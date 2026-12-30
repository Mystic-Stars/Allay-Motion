import { ResizableHandle, ResizablePanel, ResizablePanelGroup } from '@allay/ui/components/resizable';
import { Fragment, useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { usePanelRef, type PanelImperativeHandle } from 'react-resizable-panels';
import { useTranslation } from 'react-i18next';
import { PreviewArea } from '../features/preview/PreviewArea';
import { TimelinePanel } from '../features/transport/TransportBar';
import { AnimSide } from '../features/animation/AnimSide';
import { AnimTimeline, TRANSPORT_H } from '../features/animation/AnimTimeline';
import { currentAreas, setAreas, useAnimArea, useAreas, useWorkspaceId } from '../features/animation/areas';
import { WorkspaceBar } from '../features/animation/WorkspaceBar';
import { SIDE_WIDTH } from '../../shared/anim-layout';
import { COVER_STRIP_H, CoverStrip, useCoverTimeline } from '../features/cover/CoverStrip';
import { fadeClass, useWorkspaceMode } from './workspaceMode';
import { useProjectStore } from '../stores/projectStore';
import { useUiStore, type Side } from '../stores/uiStore';
import { layout } from '../features/commands/commands';
import { Area } from './Area';
import { usePanels } from './registry';
import { ErrorBoundary } from './ErrorBoundary';
import { TimelineHandle, useTimelineHeight } from './TimelineHandle';
import { TabbedPanel } from './TabbedPanel';

// 主区（6.3）：一组留缝（6 px）的圆角面板，坐在底色上。
//   ┌ 左：模板库 ┬ 中：预览 ┐┌ 右：属性 ┐
//   └ 时间轴（跨左、中两列） ┘└（跨两行）┘
// 外层水平分栏是 [主列 | 右栏]，主列里上面是水平分栏 [左栏 | 预览]，下面是时间轴：模板的高度固定，动画的能拖上沿（TimelineHandle）。
// 两侧可拖、可折叠；宽度和折叠状态经主进程写进 settings.json。以后要停靠一个额外的面板（比如模板代码），
// 经注册表注册一个 region: 'dock' 的面板即可（排在右栏之前），不用改这里。左右面板的标签页同样来自注册表。
//
// 做动画时（docs/animation-editor.md 6.24）还是这一棵树，预览的画布不用搬家，只换里面的东西：上面多一条工作区标签；
// 右栏是上下两块（大纲、属性）；左栏默认收起；大小和开合按工作区各记各的，不影响模板模式的。

const LIMITS = {
  left: { min: 240, max: 360 },
  right: { min: 280, max: 420 },
} as const;

/** 停靠面板刚打开时的宽度：画面留大头，要宽自己拖 */
const DOCK_SIZE = 380;

const inAnimation = () => useWorkspaceMode.getState().shown === 'animation';
const coverEpoch = (s: ReturnType<typeof useProjectStore.getState>) => s.template?.animation?.doc.cover ? s.epoch : -1;
const layoutNow = () => `${useWorkspaceMode.getState().shown}/${useUiStore.getState().settings.layout.anim.workspace}/${coverEpoch(useProjectStore.getState())}`;

function clamp(side: Side, size: number): number {
  return Math.min(LIMITS[side].max, Math.max(LIMITS[side].min, Math.round(size)));
}

export function Workspace() {
  const { t } = useTranslation();
  const leftRef = usePanelRef();
  const rightRef = usePanelRef();
  const setPanel = useUiStore((s) => s.setPanel);
  // 主区里可停靠的额外面板（注册表的 dock 区域；核心功能目前没有）
  const docked = usePanels('dock');
  // 当前模板是自建动画时，时间轴换成图层与关键帧的时间轴（docs/animation-editor.md 6.4）：
  // 换的时候先淡出、高度平滑长到动画时间轴的高度，再淡入（workspaceMode.ts）
  const mode = useWorkspaceMode((s) => s.shown);
  const phase = useWorkspaceMode((s) => s.phase);
  const animation = mode === 'animation';
  // 每次进入封面先让人看见封面库；手动收起后，在这份工程里保持。和普通动画的五份布局互不影响。
  const epoch = useProjectStore(coverEpoch);
  const cover = animation && epoch >= 0;
  const [closedEpoch, setClosedEpoch] = useState(-1);
  const coverOpen = closedEpoch !== epoch;
  const coverWidth = useRef(280);
  const fade = fadeClass(phase, 2);
  const fullTimeline = useTimelineHeight();
  // 封面默认把时间轴收成一条细的选帧条（docs/cover-maker.md 2）
  const strip = !useCoverTimeline() && animation;
  const tracks = useAnimArea('tracks');
  const sideOpen = useAnimArea('side');
  const timeline = strip ? COVER_STRIP_H : tracks ? fullTimeline : TRANSPORT_H;
  const workspace = useWorkspaceId();
  const maximized = useAreas((s) => (animation ? s.max : null));
  const [dragging, setDragging] = useState(false);
  // 只在挂载时读一次：之后分栏组件自己是状态的主人
  const initial = useUiStore.getState().settings.layout;

  /** 面板现在摆的是哪一份布局：晚一帧才读到的尺寸只记回这一份 */
  const placed = useRef('');

  // 换模式、换工作区（和刚打开时）：两侧换成那一份布局的宽度和开合
  useLayoutEffect(() => {
    const { layout: saved } = useUiStore.getState().settings;
    const areas = currentAreas();
    const apply = (panel: PanelImperativeHandle | null, open: boolean, size: number) => {
      if (!panel) return;
      if (!open) panel.collapse();
      else {
        if (panel.isCollapsed()) panel.expand();
        panel.resize(size);
      }
    };
    apply(leftRef.current, cover ? coverOpen : animation ? areas.left : !saved.left.collapsed, cover ? coverWidth.current : clamp('left', saved.left.size));
    apply(rightRef.current, animation ? areas.side : !saved.right.collapsed, animation ? areas.width : clamp('right', saved.right.size));
    placed.current = `${mode}/${workspace}/${epoch}`;
  }, [mode, animation, workspace, leftRef, rightRef, cover, coverOpen, epoch]);

  // 从动画中的模板实例直接编辑参数时，当前工作区可能已经收起右栏。
  // 只在收到展开请求且面板确实收起时展开，尺寸仍由原来的布局回调记录。
  useLayoutEffect(() => {
    if (animation && !cover && sideOpen && rightRef.current?.isCollapsed()) rightRef.current.expand();
  }, [animation, cover, sideOpen, rightRef]);

  // 最大化的区域按主区的位置铺满
  const bodyRef = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const el = bodyRef.current;
    if (!el || !maximized) return undefined;
    const measure = () => {
      const r = el.getBoundingClientRect();
      const gap = parseFloat(getComputedStyle(el).paddingLeft) || 0;
      useAreas.setState({ rect: { left: r.left + gap, top: r.top, width: r.width - gap * 2, height: r.height } });
    };
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => ro.disconnect();
  }, [maximized]);

  const record = useCallback(
    (side: Side, panel: PanelImperativeHandle | null, from: string) => {
      // 等这一帧的时候换了模式或工作区：读到的是别的布局，记下去就串了
      if (!panel || from !== layoutNow() || placed.current !== from) return;
      const collapsed = panel.isCollapsed();
      if (inAnimation()) {
        const at = coverEpoch(useProjectStore.getState());
        if (side === 'left' && at >= 0) {
          if (!collapsed) coverWidth.current = clamp('left', panel.getSize().inPixels);
          setClosedEpoch(collapsed ? at : -1);
          return;
        }
        if (side === 'left') setAreas({ left: !collapsed });
        else setAreas({ side: !collapsed, ...(!collapsed && { width: Math.min(SIDE_WIDTH.max, Math.max(SIDE_WIDTH.min, Math.round(panel.getSize().inPixels))) }) });
        if (side === 'right' || collapsed) return;
      }
      const prevSize = useUiStore.getState().settings.layout[side].size;
      // 折叠时保留折叠前的宽度
      const size = collapsed ? prevSize : clamp(side, panel.getSize().inPixels);
      // 素材区的宽度两种模式共用，开合各记各的
      setPanel(side, { size, collapsed: inAnimation() ? useUiStore.getState().settings.layout[side].collapsed : collapsed });
    },
    [setPanel],
  );

  // 内外两层分栏各记各的那一侧（内层先挂载，那时外层的面板还没注册）
  // 回调触发时面板尺寸可能还是中间值（键盘连按、内外层联动），等这一帧布局定下来再读
  const later = useCallback((side: Side, ref: typeof leftRef) => {
    const from = placed.current;
    requestAnimationFrame(() => record(side, ref.current, from));
  }, [record]);
  const onLeftLayout = useCallback(() => later('left', leftRef), [later, leftRef]);
  const onRightLayout = useCallback(() => later('right', rightRef), [later, rightRef]);

  // 折叠或展开左栏（6.4、6.7）：toggleLeft 命令（Ctrl+B、命令面板、“视图”菜单）调用它
  useEffect(() => {
    layout.toggleLeft = () => {
      const panel = leftRef.current;
      if (!panel) return;
      if (panel.isCollapsed()) panel.expand();
      else panel.collapse();
    };
    layout.showLeft = () => leftRef.current?.isCollapsed() && leftRef.current.expand();
    // Ctrl+B 是注册表里 toggleLeft 命令的快捷键（useShortcuts 统一处理）
  }, [leftRef]);

  return (
    <>
    {animation && (
      <ErrorBoundary scope="workspace.bar">
        <WorkspaceBar coverOpen={cover ? coverOpen : undefined} />
      </ErrorBoundary>
    )}
    <div ref={bodyRef} className="flex min-h-0 flex-1 px-gap">
    <ResizablePanelGroup id="workspace" orientation="horizontal" className="min-h-0 flex-1" onLayoutChanged={onRightLayout}>
      <ResizablePanel id="main" minSize={560}>
        <div className="flex h-full min-w-0 flex-col gap-gap">
          <ResizablePanelGroup id="workspace-top" orientation="horizontal" className="min-h-0 flex-1" onLayoutChanged={onLeftLayout}>
            <ResizablePanel
              id="left"
              data-testid="panel-left"
              panelRef={leftRef}
              collapsible
              collapsedSize={0}
              defaultSize={clamp('left', initial.left.size)}
              minSize={LIMITS.left.min}
              maxSize={LIMITS.left.max}
              groupResizeBehavior="preserve-pixel-size"
            >
              <div className="h-full pr-gap" inert={maximized !== null || undefined}>
                <TabbedPanel region="left" label={t(cover ? 'cover.library.title' : 'gallery.title')} testId="gallery" />
              </div>
            </ResizablePanel>
            <ResizableHandle data-testid="handle-left" aria-label={t('layout.resizeHandle')} />
            <ResizablePanel id="center" minSize={320}>
              <Area id="preview" active={animation} className="h-full">
                <ErrorBoundary scope="preview">
                  <PreviewArea />
                </ErrorBoundary>
              </Area>
            </ResizablePanel>
          </ResizablePanelGroup>
          <ErrorBoundary scope="timeline">
            <div className="relative shrink-0">
            {animation && !strip && tracks && maximized !== 'timeline' && <TimelineHandle onDragging={setDragging} />}
            <div
              className={`overflow-hidden ease-out ${dragging ? '' : 'transition-[height] duration-(--dur-2)'} ${fade.className}`}
              style={{ ...fade.style, height: animation ? timeline : 'var(--h-timeline)', transitionProperty: dragging ? 'none' : 'height, opacity' }}
              data-testid="timeline-slot"
              data-mode={mode}
              data-phase={phase}
            >
              <Area id="timeline" active={animation && !strip} className="h-full">
                {strip ? <CoverStrip /> : animation ? <AnimTimeline /> : <TimelinePanel />}
              </Area>
            </div>
            </div>
          </ErrorBoundary>
        </div>
      </ResizablePanel>
      {docked.map((p) => (
        <Fragment key={p.id}>
          <ResizableHandle aria-label={t('layout.resizeHandle')} />
          <ResizablePanel id={`dock-${p.id}`} inert={maximized !== null || undefined} defaultSize={DOCK_SIZE} minSize={240} data-testid={p.testId}>
            <div className="h-full pl-gap">
              <section aria-label={t(p.titleKey)} className="h-full min-w-0 overflow-hidden rounded-xl bg-surface-1">
                <ErrorBoundary scope={`dock.${p.id}`}>
                  <p.component />
                </ErrorBoundary>
              </section>
            </div>
          </ResizablePanel>
        </Fragment>
      ))}
      <ResizableHandle data-testid="handle-right" aria-label={t('layout.resizeHandle')} />
      <ResizablePanel
        id="right"
        data-testid="panel-right"
        panelRef={rightRef}
        collapsible
        collapsedSize={0}
        defaultSize={clamp('right', initial.right.size)}
        minSize={animation ? SIDE_WIDTH.min : LIMITS.right.min}
        maxSize={animation ? SIDE_WIDTH.max : LIMITS.right.max}
        groupResizeBehavior="preserve-pixel-size"
      >
        <div className="h-full pl-gap">
          {animation ? <AnimSide /> : <TabbedPanel region="right" label={t('params.title')} testId="params-panel" />}
        </div>
      </ResizablePanel>
    </ResizablePanelGroup>
    </div>
    </>
  );
}
