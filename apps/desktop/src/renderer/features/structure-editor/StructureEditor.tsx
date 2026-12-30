// 结构编辑器（docs/structures.md 13.3）：盖在工作区上面的一整页。
// 顶栏（返回、新建、打开）、左边的方块面板、上帝视角的视口（带投影切换）、状态栏。
// 视口在它自己的 Worker 里画（view.worker.ts）；指针和滚轮在这里换成轨道相机的操作（orbit.ts），
// 拾取也在这里做（pick.ts，和 Worker 用同一套相机数）：左键在指着的面外放选中的方块，右键删掉指着的方块。
import { Button } from '@allay/ui/components/button';
import { Input } from '@allay/ui/components/misc';
import { SkinField, StructureField } from '@allay/ui/editor';
import { Popover, PopoverContent, PopoverTrigger } from '@allay/ui/components/popover';
import { cn } from '@allay/ui/lib/utils';
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from '@allay/ui/components/dropdown-menu';
import { ArrowArcLeft as ArrowCounterClockwise, ArrowArcRight as ArrowClockwiseIcon, ArrowClockwise, ArrowLeft, CaretDown, ClipboardText, Copy, CornersOut, Cube, Eraser, Export, FilePlus, FilmSlate, FlipHorizontal, FloppyDisk, FlipVertical, Footprints, Ghost, PaintBrush, PaintBucket, Perspective, PersonSimpleWalk, PuzzlePiece, Scissors, SelectionPlus, Sword, TShirt } from '@phosphor-icons/react';
import { useCallback, useEffect, useRef, useState, type PointerEvent as ReactPointerEvent, type ReactNode, type WheelEvent as ReactWheelEvent } from 'react';
import { useTranslation } from 'react-i18next';
import { resolveColorVar } from '../../app/useThemeSync';
import { useResourceStore } from '../../stores/resourceStore';
import type { TFunction } from 'i18next';
import { askConfirm } from '../project/confirm';
import { notify } from '../../stores/noticeStore';
import { useUiStore } from '../../stores/uiStore';
import { keepSkins } from '../skins/clientSkins';
import { BlockPalette } from './BlockPalette';
import { registerIconRenderer, registerItemIconRenderer } from './icons';
import { registerPlayerProbe, registerProjector } from './debug';
import { structureLibrary, type ExportFormat } from './library';
import { firstPersonAvailable } from './availability';
import { autoGuiScale } from './gui-scale';
import { HotbarHud } from './Hud';
import { closeCreative, CreativeInventory, openCreative, useCreative } from './CreativeInventory';
import { closeSurvival, openSurvival, SurvivalInventory, useSurvival } from './SurvivalInventory';
import { AssembleDialog } from './AssembleDialog';
import { LabelContext, PlayerContext } from './gui';
import { bobMatrix, DEFAULT_BLOCK_DISPLAY, handMatrix, itemUsed, mul as mulMat, newHand, resolveItemDisplay, swing, tickHand, type HandState, type ItemDisplay } from './hand';
import { bakeStatesForEditor, readBlockstateJson, readModelJson } from '../../engine-host/structure-client';
import { consumeHeld, heldItem, pickBlock, scrollSlot, selectSlot, setSlot, updateInventory, useInventory, wornOf } from './inventory';
import { recordEditorView } from './shared-state';
import { crosshairRay, eyeOf, FP, lookDir, orbitFromPlayer, playerFromCamera, renderView, repeatAction, solidFromGrid, TICK_MS, tickPlayer, turn, type Player } from './firstperson';
import { cameraSpec, dragKind, fitOrbit, orbitPosition, panOrbit, projectPoint, rayAt, rotateOrbit, zoomOrbit, type CameraSpec, type Orbit } from './orbit';
import { cellIndex, pickCell, type Pick } from './pick';
import { placementState } from './states';
import { boxSize } from './selection';
import { clearSelection, clickSelect, closeStructureEditor, hasUnsavedWork, copySelection, cutSelection, displayedBlockCount, fillSelection, newStructure, openStructureEditor, pasteAt, placeAt, redo, registerViewSink, removeAt, canReplace, exportStructure, saveStructure, setStructureName, syncHeldBlock, type SaveMode, sendToAnimation, setProjection, setTool, transformSelection, undo, useFirstPerson, useHistory, useSelection, useStructureEditor } from './store';
import { DraftStatus } from '../drafts/DraftStatus';
import { createViewHost, type ViewHost } from './view-host';

/** 第一人称里开着界面（创造模式物品栏或生存背包）：按键和鼠标归界面，人不动 */
const screenOpen = () => useCreative.getState().open || useSurvival.getState().open;

/** 发给视口的相机：轨道相机的参数，加上第一人称的摇晃和手里方块的矩阵 */
type ViewCameraSpec = CameraSpec & { bob?: number[]; hand?: number[] | null };

/** 指针按下到松开移动不超过这么多像素才算点击（否则是拖动） */
const CLICK_SLOP = 4;

type Drag = { kind: 'rotate' | 'pan'; x: number; y: number; id: number } | null;
type Press = { button: number; x: number; y: number; id: number } | null;

function Viewport() {
  const { t } = useTranslation();
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const hostRef = useRef<ViewHost | null>(null);
  const [ready, setReady] = useState(false);
  const orbitRef = useRef<Orbit | null>(null);
  const frame = useRef<number | null>(null);
  const drag = useRef<Drag>(null);
  const press = useRef<Press>(null);
  const hoverKey = useRef('');
  const structure = useStructureEditor((s) => s.structure);
  const revision = useStructureEditor((s) => s.revision);
  const projection = useStructureEditor((s) => s.projection);
  const stamp = useResourceStore((s) => s.state?.stamp ?? '');
  const theme = useUiStore((s) => s.settings.theme);

  const aspect = () => {
    const c = canvasRef.current;
    return c && c.clientHeight > 0 ? c.clientWidth / c.clientHeight : 16 / 9;
  };

  // 没有原版素材时点了第一人称：显示提示
  const [fpBlocked, setFpBlocked] = useState(false);
  const fpAvailable = useResourceStore((s) => firstPersonAvailable(s.state));
  // 资源栈里的原版层没了：退出第一人称
  useEffect(() => {
    if (!fpAvailable && useFirstPerson.getState().view === 'first') leaveFirstPerson();
    if (fpAvailable) setFpBlocked(false);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [fpAvailable]);

  // 视口的 CSS 尺寸（快捷栏按它算界面缩放）
  const [viewSize, setViewSize] = useState({ width: 1280, height: 720 });
  const renderLabel = useCallback(async (text: string, color?: string, shadow?: boolean) => (hostRef.current ? hostRef.current.api.renderLabel(text, color, shadow) : null), []);
  // 背包里的玩家：每帧带上当前选的皮肤（换了皮肤下一帧就换）
  const renderPlayer = useCallback(async (o: { w: number; h: number; guiScale: number; size: number; mx: number; my: number; age: number }) => (hostRef.current ? hostRef.current.api.renderPlayer({ ...o, skin: useInventory.getState().skin, worn: wornOf(useInventory.getState().slots) }) : null), []);
  const creativeOpen = useCreative((s) => s.open);
  const survivalOpen = useSurvival((s) => s.open);
  const gameMode = useInventory((s) => s.mode);
  const skin = useInventory((s) => s.skin);

  // 第一人称的玩家（只在第一人称时有）
  const playerRef = useRef<Player | null>(null);
  /** 手里的方块（每 tick 的摆动、举起高度）和各方块的第一人称 display */
  const handRef = useRef<HandState>(newHand(null));
  const displays = useRef(new Map<string, ItemDisplay>());
  /** 换视口里画的手持方块（烘焙它、取它的 display） */
  const showHeld = useCallback((id: string | null) => {
    const host = hostRef.current;
    if (!host) return;
    if (!id) {
      void host.api.setHeld(null, null);
      return;
    }
    if (!displays.current.has(id)) {
      displays.current.set(id, DEFAULT_BLOCK_DISPLAY);
      void resolveItemDisplay(id, readBlockstateJson, readModelJson).then((d) => displays.current.set(id, d));
    }
    void bakeStatesForEditor([id])
      .then(({ baked }) => host.api.setHeld(id, baked[0] ?? null))
      .catch(() => undefined);
  }, []);
  /** 渲染插值：这一帧在上一 tick 和这一 tick 之间的位置（0–1） */
  const alphaRef = useRef(1);
  const view = useFirstPerson((s) => s.view);

  /** 现在的相机：第一人称时是眼睛，否则是轨道相机 */
  const currentCamera = (): ViewCameraSpec | null => {
    const p = playerRef.current;
    if (useFirstPerson.getState().view === 'first' && p) {
      const { eye, fov } = renderView(p, alphaRef.current);
      const d = lookDir(p);
      // 走路摇晃（世界和手都乘）和手里的方块；视角按游戏的写法（俯仰向下为正，度）
      const hand = handRef.current;
      const view = { xRot: (-p.pitch * 180) / Math.PI, yRot: (p.yaw * 180) / Math.PI };
      const bob = bobMatrix(hand, alphaRef.current);
      const held = hand.visible ? mulMat(bob, handMatrix(hand, alphaRef.current, view, displays.current.get(hand.visible) ?? DEFAULT_BLOCK_DISPLAY)) : null;
      return { mode: 'persp', position: eye, target: [eye[0] + d[0], eye[1] + d[1], eye[2] + d[2]], fov, orthoHeight: 1, bob, hand: held };
    }
    const o = orbitRef.current;
    return o ? cameraSpec(o, useStructureEditor.getState().projection) : null;
  };

  // 相机：每个动画帧最多发一次
  const pushCamera = useCallback(() => {
    if (frame.current !== null) return;
    frame.current = requestAnimationFrame(() => {
      frame.current = null;
      const cam = currentCamera();
      if (!cam || !hostRef.current) return;
      void hostRef.current.api.setCamera(cam);
      // 记下视角给相机路径点用：正交时相机放得很远，按同一轨道的透视位置记
      const size = useStructureEditor.getState().structure?.data.size;
      const o = orbitRef.current;
      if (size) {
        if (useFirstPerson.getState().view === 'first' || !o) recordEditorView(cam.position, cam.target, size);
        else recordEditorView(orbitPosition(o), o.target, size);
      }
    });
  }, []);

  // 建视口（一次）
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    let alive = true;
    let host: ViewHost | null = null;
    void createViewHost(canvas, resolveColorVar('--viewer') ?? '#121213').then((h) => {
      if (!alive) return h.dispose();
      host = h;
      hostRef.current = h;
      registerViewSink((edits) => h.api.applyEdits(edits));
      registerIconRenderer((items, size) => h.api.renderIcons(items, size));
      registerItemIconRenderer((stacks, size) => h.api.renderItemIcons(stacks, size));
      // 测试钩子：世界坐标 → 屏幕坐标（和拾取用同一套相机数）
      registerProjector((x, y, z) => {
        const cam = currentCamera();
        const c = canvasRef.current;
        if (!cam || !c) return null;
        const r = c.getBoundingClientRect();
        const ndc = projectPoint(cam, [x, y, z], r.width / Math.max(1, r.height));
        return ndc ? { clientX: r.left + ((ndc[0] + 1) / 2) * r.width, clientY: r.top + ((1 - ndc[1]) / 2) * r.height } : null;
      });
      setReady(true);
    });
    const ro = new ResizeObserver(([entry]) => {
      const r = entry?.contentRect;
      if (r) setViewSize({ width: r.width, height: r.height });
      if (r && hostRef.current) void hostRef.current.api.resize(Math.round(r.width), Math.round(r.height), window.devicePixelRatio);
    });
    ro.observe(canvas);
    return () => {
      alive = false;
      ro.disconnect();
      registerViewSink(null);
      registerIconRenderer(null);
      registerItemIconRenderer(null);
      registerProjector(null);
      if (frame.current !== null) cancelAnimationFrame(frame.current);
      host?.dispose();
      hostRef.current = null;
    };
  }, []);

  useEffect(() => {
    if (ready) void hostRef.current?.api.setBackground(resolveColorVar('--viewer') ?? '#121213');
  }, [ready, theme]);
  useEffect(() => {
    if (ready) void hostRef.current?.api.setStamp(stamp);
  }, [ready, stamp]);
  useEffect(() => {
    if (ready) pushCamera();
  }, [ready, projection, pushCamera]);

  // 换了结构：上传、对准相机
  useEffect(() => {
    const host = hostRef.current;
    if (!ready || !host || !structure) return;
    let alive = true;
    void host.api.setStructure({ data: structure.data, baked: structure.baked, warnings: structure.warnings }).then((stats) => {
      if (alive) useStructureEditor.setState({ stats });
    });
    orbitRef.current = fitOrbit(structure.data.size, aspect());
    // 换了结构回到上帝视角
    leaveFirstPerson(false);
    pushCamera();
    return () => {
      alive = false;
    };
    // revision 变了才整体重新上传（格子的改动走 editCells 的增量）
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ready, revision, pushCamera]);

  const frameAll = useCallback(() => {
    const s = useStructureEditor.getState().structure;
    if (!s) return;
    orbitRef.current = fitOrbit(s.data.size, aspect());
    pushCamera();
  }, [pushCamera]);

  /** 指针下的拾取结果 */
  const pickAt = (clientX: number, clientY: number): Pick | null => {
    const c = canvasRef.current;
    const o = orbitRef.current;
    const s = useStructureEditor.getState().structure;
    if (!c || !o || !s) return null;
    const r = c.getBoundingClientRect();
    const ndcX = ((clientX - r.left) / r.width) * 2 - 1;
    const ndcY = -(((clientY - r.top) / r.height) * 2 - 1);
    const ray = rayAt(cameraSpec(o, useStructureEditor.getState().projection), ndcX, ndcY, r.width / Math.max(1, r.height));
    const blocks = s.data.blocks;
    return pickCell(s.data.size, ray, (i) => blocks[i] !== 0);
  };

  /** 准星指着的（第一人称）：只算触及距离以内的 */
  const pickCrosshair = (): Pick | null => {
    const p = playerRef.current;
    const s = useStructureEditor.getState().structure;
    if (!p || !s) return null;
    const blocks = s.data.blocks;
    const hit = pickCell(s.data.size, crosshairRay(p), (i) => blocks[i] !== 0);
    if (!hit) return null;
    const eye = eyeOf(p);
    return Math.hypot(hit.point[0] - eye[0], hit.point[1] - eye[1], hit.point[2] - eye[2]) <= FP.reach ? hit : null;
  };

  /**
   * 对拾取到的格子做一件事：放、删、选取方块（第一人称的中键）；选择工具下是定框的角、取消框选。
   * look 是视线方向（放置规则按它定朝向）
   */
  const actOn = (hit: Pick, action: 'place' | 'remove' | 'pick', look: [number, number, number]): Promise<unknown> => {
    const s = useStructureEditor.getState().structure;
    if (!s) return Promise.resolve();
    if (useSelection.getState().tool === 'select') {
      // 选择工具：放的那个键点一下定一个角、再点一下成框；删的那个键取消框选
      const cell = hit.hit ?? hit.place;
      if (action === 'place' && cell) clickSelect(cell);
      if (action === 'remove') clearSelection();
      return Promise.resolve();
    }
    if (action === 'pick') {
      // 中键选取方块：选中指着的方块（只取方块 ID，状态照旧按规则定）
      const st = hit.hit ? s.data.palette[s.data.blocks[cellIndex(s.data.size, hit.hit)]!] : null;
      const id = st ? st.replace(/\[.*$/, '') : null;
      if (id) {
        updateInventory((inv) => pickBlock(inv, id, useInventory.getState().mode));
        syncHeldBlock();
      }
      return Promise.resolve();
    }
    if (action === 'place' && useFirstPerson.getState().view === 'first' && !heldItem(useInventory.getState())) return Promise.resolve();
    if (action === 'place' && hit.place) {
      // 放下去的状态：默认值 → 放置规则（点到的面、点到的高度、视角）→ 面板里手动定下的
      const st = useStructureEditor.getState();
      const hitY = hit.hit ? Math.min(1, Math.max(0, hit.point[1] - hit.hit[1])) : 0;
      const state = placementState(st.selected, st.spec, { normal: hit.normal, hitY, look }, st.pins);
      // 生存模式：放下以后手里那叠少一个
      const fp = useFirstPerson.getState().view === 'first';
      return placeAt(hit.place, state).then(() => {
        if (!fp) return;
        updateInventory((inv) => consumeHeld(inv, useInventory.getState().mode));
        syncHeldBlock();
      });
    }
    if (action === 'remove' && hit.hit) return removeAt(hit.hit);
    return Promise.resolve();
  };

  // 粘贴的位置：最近一次悬停时要放方块的那一格
  const lastPlace = useRef<[number, number, number] | null>(null);
  const showHover = (p: Pick | null) => {
    // 指着方块时框住那个方块（右键删的对象），指着地面时框住要放的那一格
    if (p?.place) lastPlace.current = p.place;
    const cell = p ? (p.hit ?? p.place) : null;
    const k = cell ? cell.join(',') : '';
    if (k === hoverKey.current) return;
    hoverKey.current = k;
    // 第一人称的方块选框照游戏是黑色（线宽、半透明没做，WebGL 的线只有 1 像素）
    void hostRef.current?.api.setHover(cell, useFirstPerson.getState().view === 'first' ? '#000000' : undefined);
  };

  const onPointerDown = (e: ReactPointerEvent<HTMLCanvasElement>) => {
    // 第一人称的鼠标另外处理（下面的 useEffect）
    if (useFirstPerson.getState().view === 'first') return;
    const kind = dragKind(e);
    e.currentTarget.setPointerCapture(e.pointerId);
    if (kind) {
      e.preventDefault();
      drag.current = { kind, x: e.clientX, y: e.clientY, id: e.pointerId };
      return;
    }
    if (e.button === 0 || e.button === 2) press.current = { button: e.button, x: e.clientX, y: e.clientY, id: e.pointerId };
  };
  const onPointerMove = (e: ReactPointerEvent<HTMLCanvasElement>) => {
    if (useFirstPerson.getState().view === 'first') return;
    const d = drag.current;
    const o = orbitRef.current;
    if (d && o && d.id === e.pointerId) {
      const dx = e.clientX - d.x;
      const dy = e.clientY - d.y;
      drag.current = { ...d, x: e.clientX, y: e.clientY };
      orbitRef.current = d.kind === 'rotate' ? rotateOrbit(o, dx, dy) : panOrbit(o, dx, dy, e.currentTarget.clientHeight);
      pushCamera();
      return;
    }
    showHover(pickAt(e.clientX, e.clientY));
  };
  const onPointerUp = (e: ReactPointerEvent<HTMLCanvasElement>) => {
    if (useFirstPerson.getState().view === 'first') return;
    if (drag.current?.id === e.pointerId) {
      drag.current = null;
      return;
    }
    const p = press.current;
    press.current = null;
    if (!p || p.id !== e.pointerId || Math.hypot(e.clientX - p.x, e.clientY - p.y) > CLICK_SLOP) return;
    const s = useStructureEditor.getState().structure;
    const hit = pickAt(e.clientX, e.clientY);
    if (!s || !hit) return;
    const refresh = () => {
      hoverKey.current = '';
      showHover(pickAt(e.clientX, e.clientY));
    };
    // 上帝视角：左键放、右键删
    const cam = cameraSpec(orbitRef.current!, useStructureEditor.getState().projection);
    const look: [number, number, number] = [cam.target[0] - cam.position[0], cam.target[1] - cam.position[1], cam.target[2] - cam.position[2]];
    void actOn(hit, p.button === 0 ? 'place' : 'remove', look).then(refresh);
  };

  // ---- 第一人称 ----

  const keys = useRef(new Set<string>());
  /** 鼠标键：按着的、上一 tick 之后按下过的（连续破坏、放置按 tick 算） */
  const buttons = useRef({ held: new Set<number>(), pressed: new Set<number>(), destroyTimer: -1, useTimer: -1 });
  const unlockedAt = useRef(0);

  /** 进第一人称：站在相机的位置、朝着相机看的方向。没有原版素材时不进，给提示（用户 2026-12-08） */
  const enterFirstPerson = () => {
    const o = orbitRef.current;
    if (!o) return;
    if (!firstPersonAvailable(useResourceStore.getState().state)) {
      setFpBlocked(true);
      return;
    }
    const fp = useFirstPerson.getState();
    playerRef.current = playerFromCamera(orbitPosition(o), o.target, fp.noclip);
    useFirstPerson.setState({ view: 'first', flying: true });
    if (useInventory.getState().slots.every((x) => x === null)) updateInventory((inv) => setSlot(inv, inv.selected, useStructureEditor.getState().selected));
    const p0 = playerRef.current;
    handRef.current = newHand(heldItem(useInventory.getState()), p0 ? (-p0.pitch * 180) / Math.PI : 0, p0 ? (p0.yaw * 180) / Math.PI : 0);
    showHeld(handRef.current.visible);
    hoverKey.current = '';
    void canvasRef.current?.requestPointerLock?.();
    pushCamera();
  };
  /** 回上帝视角：相机在眼睛的位置，看的方向不变 */
  function leaveFirstPerson(keepPosition = true) {
    const p = playerRef.current;
    if (keepPosition && p && orbitRef.current) orbitRef.current = orbitFromPlayer(p, Math.max(4, Math.min(orbitRef.current.distance, 64)));
    playerRef.current = null;
    keys.current.clear();
    if (document.pointerLockElement) document.exitPointerLock();
    useFirstPerson.setState({ view: 'orbit' });
    closeCreative();
    closeSurvival();
    void hostRef.current?.api.setHeld(null, null);
    hoverKey.current = '';
    pushCamera();
  }
  const toggleView = () => (useFirstPerson.getState().view === 'first' ? leaveFirstPerson() : enterFirstPerson());
  const toggleNoclip = () => {
    const noclip = !useFirstPerson.getState().noclip;
    useFirstPerson.setState({ noclip });
    const p = playerRef.current;
    if (p) playerRef.current = { ...p, noclip, flying: noclip || p.flying };
  };

  // 鼠标锁定的状态
  useEffect(() => {
    registerPlayerProbe(() => {
      const p = playerRef.current;
      return p ? { pos: [...p.pos], vel: [...p.vel], yaw: p.yaw, pitch: p.pitch, flying: p.flying, onGround: p.onGround, sprinting: p.sprinting } : null;
    });
    const onChange = () => {
      const locked = document.pointerLockElement === canvasRef.current && canvasRef.current !== null;
      if (!locked) unlockedAt.current = performance.now();
      useFirstPerson.setState({ locked, ...(locked ? { lockFailed: false } : {}) });
      if (!locked) keys.current.clear();
    };
    const onError = () => useFirstPerson.setState({ locked: false, lockFailed: true });
    document.addEventListener('pointerlockchange', onChange);
    document.addEventListener('pointerlockerror', onError);
    return () => {
      registerPlayerProbe(null);
      document.removeEventListener('pointerlockchange', onChange);
      document.removeEventListener('pointerlockerror', onError);
      if (document.pointerLockElement) document.exitPointerLock();
      useFirstPerson.setState({ view: 'orbit', locked: false });
    };
  }, []);

  // 第一人称：物理按 20 TPS 的固定步长走（照游戏），每个动画帧按剩下的时间插值渲染；鼠标键的连续操作也按 tick 算
  useEffect(() => {
    if (view !== 'first') return;
    let raf = 0;
    let last = performance.now();
    let acc = 0;
    const runTick = () => {
      const p = playerRef.current;
      const s = useStructureEditor.getState().structure;
      if (!p || !s) return;
      const k = screenOpen() ? new Set<string>() : keys.current;
      const input = {
        forward: k.has('KeyW'),
        back: k.has('KeyS'),
        left: k.has('KeyA'),
        right: k.has('KeyD'),
        jump: k.has('Space'),
        sneak: k.has('ShiftLeft') || k.has('ShiftRight'),
        sprint: k.has('ControlLeft') || k.has('ControlRight'),
      };
      const blocks = s.data.blocks;
      const solid = solidFromGrid(s.data.size, (i) => (blocks[i] === 0 ? null : (s.data.palette[blocks[i]!] ?? null)));
      const next = tickPlayer(p, input, solid, { edgeSneak: useFirstPerson.getState().edgeSneak, mayFly: useInventory.getState().mode === 'creative' });
      playerRef.current = next;
      // 手里的方块：摆动、换东西时放下再举起
      const before = handRef.current.visible;
      handRef.current = tickHand(
        handRef.current,
        heldItem(useInventory.getState()),
        { xRot: (-next.pitch * 180) / Math.PI, yRot: (next.yaw * 180) / Math.PI },
        { speed: Math.hypot(p.vel[0], p.vel[2]), onGround: p.onGround, moved: Math.hypot(next.pos[0] - p.pos[0], next.pos[2] - p.pos[2]) },
      );
      if (handRef.current.visible !== before) showHeld(handRef.current.visible);
      if (next.flying !== useFirstPerson.getState().flying) useFirstPerson.setState({ flying: next.flying });
      // 按住左键每 5 tick 破坏一次、右键每 4 tick 放置一次；中键按下时选取一次
      const b = buttons.current;
      const locked = document.pointerLockElement === canvasRef.current && !screenOpen();
      const destroy = repeatAction(b.destroyTimer, locked && b.held.has(0), b.pressed.has(0), FP.destroyDelayTicks);
      const use = repeatAction(b.useTimer, locked && b.held.has(2), b.pressed.has(2), FP.useDelayTicks);
      b.destroyTimer = destroy.timer;
      b.useTimer = use.timer;
      const pick = locked && b.pressed.has(1);
      b.pressed.clear();
      if (destroy.fire || use.fire || pick) {
        const hit = pickCrosshair();
        if (hit) {
          const look = lookDir(next);
          if (destroy.fire) {
            handRef.current = swing(handRef.current);
            void actOn(hit, 'remove', look);
          } else if (use.fire) {
            if (heldItem(useInventory.getState())) handRef.current = itemUsed(swing(handRef.current));
            void actOn(hit, 'place', look);
          }
          else void actOn(hit, 'pick', look);
          hoverKey.current = '';
        }
      }
    };
    const frameFn = (now: number) => {
      raf = requestAnimationFrame(frameFn);
      acc += Math.min(now - last, 500);
      last = now;
      // 落后太多时（比如切到别的窗口）最多补 10 个 tick，和游戏一样
      let n = 0;
      while (acc >= TICK_MS && n < 10) {
        runTick();
        acc -= TICK_MS;
        n++;
      }
      if (acc >= TICK_MS) acc = 0;
      alphaRef.current = acc / TICK_MS;
      pushCamera();
      showHover(pickCrosshair());
    };
    raf = requestAnimationFrame(frameFn);
    return () => cancelAnimationFrame(raf);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [view]);

  // 第一人称的鼠标：没锁定时点一下锁定；锁定后移动立刻转视角（每物理像素 0.15°），按键记下来交给 tick
  useEffect(() => {
    const c = canvasRef.current;
    if (!c || view !== 'first') return;
    const b = buttons.current;
    const onMove = (e: MouseEvent) => {
      const p = playerRef.current;
      if (!p || document.pointerLockElement !== c) return;
      const dpr = window.devicePixelRatio || 1;
      playerRef.current = turn(p, e.movementX * dpr, e.movementY * dpr);
      pushCamera();
    };
    const onDown = (e: MouseEvent) => {
      if (document.pointerLockElement !== c) {
        void c.requestPointerLock?.();
        return;
      }
      e.preventDefault();
      b.held.add(e.button);
      b.pressed.add(e.button);
    };
    const onUp = (e: MouseEvent) => b.held.delete(e.button);
    const onWheelFp = (e: WheelEvent) => {
      if (document.pointerLockElement !== c) return;
      e.preventDefault();
      updateInventory((inv) => scrollSlot(inv, e.deltaY));
      syncHeldBlock();
    };
    c.addEventListener('mousemove', onMove);
    c.addEventListener('mousedown', onDown);
    c.addEventListener('wheel', onWheelFp, { passive: false });
    window.addEventListener('mouseup', onUp);
    return () => {
      c.removeEventListener('mousemove', onMove);
      c.removeEventListener('mousedown', onDown);
      c.removeEventListener('wheel', onWheelFp);
      window.removeEventListener('mouseup', onUp);
      b.held.clear();
      b.pressed.clear();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [view]);

  // 第一人称的键盘：按住的键记下来（每个 tick 读，和游戏一样）
  useEffect(() => {
    if (view !== 'first') return;
    const held = keys.current;
    const MOVE = new Set(['KeyW', 'KeyA', 'KeyS', 'KeyD', 'Space', 'ShiftLeft', 'ShiftRight', 'ControlLeft', 'ControlRight']);
    const onDown = (e: KeyboardEvent) => {
      if (e.code === 'KeyE' && !screenOpen() && !document.querySelector('[role="dialog"],[data-popup-open]')) {
        e.preventDefault();
        held.clear();
        if (document.pointerLockElement) document.exitPointerLock();
        // 创造模式打开创造模式物品栏，生存模式打开生存背包（游戏的 InventoryScreen 在有无限物品时换成创造模式的）
        if (useInventory.getState().mode === 'creative') openCreative();
        else openSurvival();
        return;
      }
      if (screenOpen()) return;
      if (!MOVE.has(e.code) || document.querySelector('[role="dialog"],[data-popup-open]')) return;
      const el = document.activeElement;
      if (el && (el.tagName === 'INPUT' || el.tagName === 'TEXTAREA')) return;
      held.add(e.code);
      // Ctrl 和别的键一起按是快捷键（Ctrl+Z 等），不拦
      if (!e.code.startsWith('Control')) e.preventDefault();
    };
    const onUp = (e: KeyboardEvent) => held.delete(e.code);
    const onBlur = () => held.clear();
    window.addEventListener('keydown', onDown);
    window.addEventListener('keyup', onUp);
    window.addEventListener('blur', onBlur);
    return () => {
      window.removeEventListener('keydown', onDown);
      window.removeEventListener('keyup', onUp);
      window.removeEventListener('blur', onBlur);
      held.clear();
    };
  }, [view]);
  const onWheel = (e: ReactWheelEvent<HTMLCanvasElement>) => {
    if (useFirstPerson.getState().view === 'first') return;
    const o = orbitRef.current;
    if (!o) return;
    orbitRef.current = zoomOrbit(o, e.deltaY);
    pushCamera();
  };

  // 框选的线框跟着状态走
  const box = useSelection((s) => s.box);
  useEffect(() => {
    if (ready) void hostRef.current?.api.setSelection(box);
  }, [ready, box]);

  // 快捷键（编辑器打开、焦点不在输入框里时）：1 放置、2 选择、Ctrl+C/X/V、Delete、R 旋转、Esc 取消框选
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.altKey || document.querySelector('[role="dialog"],[data-popup-open]')) return;
      // 物品栏开着时按键归它（E、Esc、数字键）
      if (screenOpen()) return;
      const el = document.activeElement;
      if (el && (el.tagName === 'INPUT' || el.tagName === 'TEXTAREA' || (el as HTMLElement).isContentEditable)) return;
      const ctrl = e.ctrlKey || e.metaKey;
      const k = e.key.toLowerCase();
      const fp = useFirstPerson.getState().view === 'first';
      if (fp && !ctrl && /^[1-9]$/.test(e.key)) {
        updateInventory((inv) => selectSlot(inv, Number(e.key) - 1));
        syncHeldBlock();
      } else if (!ctrl && k === '1') setTool('place');
      else if (!ctrl && k === '2') setTool('select');
      else if (ctrl && k === 'z' && !e.shiftKey) void undo();
      else if (ctrl && (k === 'y' || (k === 'z' && e.shiftKey))) void redo();
      else if (ctrl && k === 'c') copySelection();
      else if (ctrl && k === 'x') void cutSelection();
      else if (ctrl && k === 'v' && lastPlace.current) void pasteAt(lastPlace.current);
      else if (!ctrl && (e.key === 'Delete' || e.key === 'Backspace')) void fillSelection(null);
      else if (!ctrl && k === 'r') void transformSelection('rotate');
      else if (!ctrl && e.key === 'Tab') toggleView();
      else if (!ctrl && k === 'n' && useFirstPerson.getState().view === 'first') toggleNoclip();
      else if (e.key === 'Escape' && useFirstPerson.getState().view === 'first') {
        // 第一人称里 Esc：锁定着时浏览器自己解锁（这个按键别再关编辑器）；没锁定时回到上帝视角
        e.stopImmediatePropagation();
        if (!document.pointerLockElement && performance.now() - unlockedAt.current > 300) leaveFirstPerson();
      } else if (e.key === 'Escape' && useSelection.getState().box) {
        // 先取消框选；没有框选时 Esc 交给外层关编辑器
        e.stopImmediatePropagation();
        clearSelection();
      } else return;
      e.preventDefault();
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
    // 切换视角的函数只读 ref 和 store，挂一次就够
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const noclip = useFirstPerson((s) => s.noclip);
  const edgeSneak = useFirstPerson((s) => s.edgeSneak);
  const toggleLabel = t(projection === 'ortho' ? 'structureEditor.toPersp' : 'structureEditor.toOrtho');
  return (
    <div className="relative min-h-0 min-w-0 flex-1 overflow-hidden rounded-xl bg-viewer" data-testid="structure-editor-viewport">
      <canvas
        ref={canvasRef}
        className="block size-full"
        tabIndex={0}
        aria-label={t('structureEditor.viewport')}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerUp}
        onPointerCancel={onPointerUp}
        onPointerLeave={() => useFirstPerson.getState().view === 'orbit' && showHover(null)}
        onWheel={onWheel}
        onContextMenu={(e) => e.preventDefault()}
        onKeyDown={(e) => {
          if ((e.key === 'f' || e.key === 'F') && useFirstPerson.getState().view === 'orbit') frameAll();
        }}
      />
      <div className={cn('pointer-events-none absolute left-3 text-xs text-fg-subtle', view === 'first' ? 'top-12 right-3' : 'bottom-2')} data-testid="structure-editor-hint">
        {t(view === 'first' ? 'structureEditor.firstPerson.hint' : 'structureEditor.cameraHint')}
      </div>
      {view === 'first' && <FirstPersonOverlay />}
      <PlayerContext.Provider value={renderPlayer}>
      <LabelContext.Provider value={renderLabel}>
        {view === 'first' && <HotbarHud size={viewSize} renderLabel={renderLabel} />}
        {view === 'first' && creativeOpen && <CreativeInventory size={viewSize} />}
        {view === 'first' && survivalOpen && <SurvivalInventory size={viewSize} />}
      </LabelContext.Provider>
      </PlayerContext.Provider>
      {view === 'orbit' && <EmptyHint />}
      {fpBlocked && (
        <div className="absolute top-12 right-2 flex max-w-xs flex-col gap-2 rounded-lg bg-surface-1 p-3 text-sm text-fg-muted" role="alert" data-testid="structure-editor-fp-needs-vanilla">
          <p>{t('structureEditor.firstPerson.needsVanillaBody')}</p>
          <div className="flex justify-end gap-1">
            <Button size="xs" variant="ghost" onClick={() => setFpBlocked(false)}>
              {t('structureEditor.firstPerson.dismiss')}
            </Button>
            <Button size="xs" variant="secondary" onClick={() => useUiStore.getState().setResourcesOpen(true)} data-testid="structure-editor-open-resources">
              {t('structureEditor.firstPerson.openResources')}
            </Button>
          </div>
        </div>
      )}
      <SelectionToolbar onPaste={() => void pasteAt(lastPlace.current ?? useSelection.getState().box?.min ?? [0, 0, 0])} />
      <div className="absolute top-2 right-2 flex gap-1">
        <Button
          size="icon-sm"
          variant="ghost"
          aria-label={t(view === 'first' ? 'structureEditor.firstPerson.leave' : 'structureEditor.firstPerson.enter')}
          title={t(view === 'first' ? 'structureEditor.firstPerson.leave' : fpAvailable ? 'structureEditor.firstPerson.enter' : 'structureEditor.firstPerson.needsVanilla')}
          aria-disabled={!fpAvailable && view !== 'first'}
          aria-pressed={view === 'first'}
          className={cn(view === 'first' && 'bg-primary-soft text-primary', !fpAvailable && view !== 'first' && 'opacity-40')}
          onClick={toggleView}
          data-testid="structure-editor-first-person"
        >
          <PersonSimpleWalk />
        </Button>
        {view === 'first' && (
          <Button
            size="icon-sm"
            variant="ghost"
            aria-label={t('structureEditor.firstPerson.noclip')}
            title={t('structureEditor.firstPerson.noclip')}
            aria-pressed={noclip}
            className={cn(noclip && 'bg-primary-soft text-primary')}
            onClick={toggleNoclip}
            data-testid="structure-editor-noclip"
          >
            <Ghost />
          </Button>
        )}
        {view === 'first' && (
          <Button
            size="icon-sm"
            variant="ghost"
            aria-label={t(gameMode === 'creative' ? 'structureEditor.firstPerson.toSurvival' : 'structureEditor.firstPerson.toCreative')}
            title={t(gameMode === 'creative' ? 'structureEditor.firstPerson.toSurvival' : 'structureEditor.firstPerson.toCreative')}
            aria-pressed={gameMode === 'survival'}
            className={cn(gameMode === 'survival' && 'bg-primary-soft text-primary')}
            onClick={() => {
              closeCreative();
              closeSurvival();
              useInventory.setState({ mode: gameMode === 'creative' ? 'survival' : 'creative' });
            }}
            data-testid="structure-editor-game-mode"
          >
            <Sword />
          </Button>
        )}
        {view === 'first' && (
          <Popover>
            <PopoverTrigger
              render={<Button size="icon-sm" variant="ghost" aria-label={t('structureEditor.firstPerson.skin')} title={t('structureEditor.firstPerson.skin')} data-testid="structure-editor-skin" />}
            >
              <TShirt />
            </PopoverTrigger>
            <PopoverContent align="start" className="w-72 p-3" data-testid="structure-editor-skin-panel">
              <p className="mb-2 text-xs text-fg-muted">{t('structureEditor.firstPerson.skinHint')}</p>
              <SkinField value={skin} onChange={(v) => { if (v.source === 'user') keepSkins([v.id]); useInventory.setState({ skin: v }); }} label={t('structureEditor.firstPerson.skin')} testId="structure-editor-skin-field" />
            </PopoverContent>
          </Popover>
        )}
        {view === 'first' && (
          <Button
            size="icon-sm"
            variant="ghost"
            aria-label={t('structureEditor.firstPerson.edgeSneak')}
            title={t('structureEditor.firstPerson.edgeSneak')}
            aria-pressed={edgeSneak}
            className={cn(edgeSneak && 'bg-primary-soft text-primary')}
            onClick={() => useFirstPerson.setState({ edgeSneak: !edgeSneak })}
            data-testid="structure-editor-edge-sneak"
          >
            <Footprints />
          </Button>
        )}
        <Button size="icon-sm" variant="ghost" aria-label={toggleLabel} title={toggleLabel} aria-pressed={projection === 'persp'} onClick={() => setProjection(projection === 'ortho' ? 'persp' : 'ortho')} data-testid="structure-editor-projection">
          {projection === 'ortho' ? <Cube /> : <Perspective />}
        </Button>
        <Button size="icon-sm" variant="ghost" aria-label={t('structureEditor.frame')} title={t('structureEditor.frame')} onClick={frameAll} data-testid="structure-editor-frame">
          <CornersOut />
        </Button>
      </div>
    </div>
  );
}

/** 新建的空结构：视口里写怎么开始（放下第一块就消失） */
function EmptyHint() {
  const { t } = useTranslation();
  const empty = useStructureEditor((s) => (s.structure ? s.structure.data.stats.solid === 0 : false));
  useStructureEditor((s) => s.edits);
  if (!empty) return null;
  return (
    <div className="pointer-events-none absolute inset-x-0 top-14 flex justify-center" data-testid="structure-editor-empty-hint">
      <div className="max-w-md rounded-lg bg-surface-1/90 px-4 py-3 text-sm text-fg-muted">
        <p className="font-semibold text-fg">{t('structureEditor.emptyHint.title')}</p>
        <ol className="mt-1 list-decimal pl-5">
          <li>{t('structureEditor.emptyHint.pick')}</li>
          <li>{t('structureEditor.emptyHint.place')}</li>
          <li>{t('structureEditor.emptyHint.use')}</li>
        </ol>
      </div>
    </div>
  );
}

/** 第一人称：屏幕中间的准星；状态（飞行、穿墙）；没锁定鼠标时提示点一下 */
function FirstPersonOverlay() {
  const { t } = useTranslation();
  const flying = useFirstPerson((s) => s.flying);
  const noclip = useFirstPerson((s) => s.noclip);
  const locked = useFirstPerson((s) => s.locked);
  const lockFailed = useFirstPerson((s) => s.lockFailed);
  // 准星照游戏：9 个界面像素长、1 个粗的十字，反色；界面缩放按游戏的“自动”（窗口按 320 × 240 能放几倍）
  const dpr = window.devicePixelRatio || 1;
  const guiScale = autoGuiScale(window.innerWidth * dpr, window.innerHeight * dpr);
  const px = guiScale / dpr;
  const arm = FP.crosshairPx * px;
  return (
    <>
      <div
        className="pointer-events-none absolute top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 mix-blend-difference"
        style={{ width: arm, height: arm }}
        aria-hidden="true"
        data-testid="structure-editor-crosshair"
      >
        <div className="absolute top-1/2 left-0 w-full -translate-y-1/2 bg-white" style={{ height: px }} />
        <div className="absolute top-0 left-1/2 h-full -translate-x-1/2 bg-white" style={{ width: px }} />
      </div>
      <div className="pointer-events-none absolute right-3 bottom-2 text-xs text-fg-subtle" data-testid="structure-editor-fp-status">
        {t(noclip ? 'structureEditor.firstPerson.modeNoclip' : flying ? 'structureEditor.firstPerson.modeFlying' : 'structureEditor.firstPerson.modeWalking')}
      </div>
      {!locked && (
        <div className="pointer-events-none absolute top-1/2 left-1/2 mt-8 -translate-x-1/2 rounded-md bg-surface-1/90 px-3 py-1.5 text-sm text-fg-muted" data-testid="structure-editor-fp-unlocked">
          {t(lockFailed ? 'structureEditor.firstPerson.lockFailed' : 'structureEditor.firstPerson.clickToLook')}
        </div>
      )}
    </>
  );
}

/** 视口左上角：工具切换（放置 / 选择）和对框选的操作 */
function SelectionToolbar({ onPaste }: { onPaste: () => void }) {
  const { t } = useTranslation();
  const tool = useSelection((s) => s.tool);
  const box = useSelection((s) => s.box);
  const corner = useSelection((s) => s.corner);
  const hasClip = useSelection((s) => s.clipboard !== null);
  const notice = useSelection((s) => s.notice);
  const canUndo = useHistory((h) => h.undo.length > 0);
  const canRedo = useHistory((h) => h.redo.length > 0);
  const size = box ? boxSize(box) : null;
  // key 不带点的是框选的操作（structureEditor.select.*），带点的是完整的子键（如 history.undo）
  const op = (key: string, icon: ReactNode, run: () => void, disabled: boolean) => (
    <Button
      size="icon-sm"
      variant="ghost"
      aria-label={t(`structureEditor.${key.includes('.') ? key : `select.${key}`}`)}
      title={t(`structureEditor.${key.includes('.') ? key : `select.${key}`}`)}
      disabled={disabled}
      onClick={run}
      data-testid={`structure-editor-${key.includes('.') ? key.replace('.', '-') : `sel-${key}`}`}
    >
      {icon}
    </Button>
  );
  const toolButton = (k: 'place' | 'select', icon: ReactNode) => (
    <Button
      size="icon-sm"
      variant="ghost"
      aria-label={t(`structureEditor.tools.${k}`)}
      title={t(`structureEditor.tools.${k}`)}
      aria-pressed={tool === k}
      className={cn(tool === k && 'bg-primary-soft text-primary')}
      onClick={() => setTool(k)}
      data-testid={`structure-editor-tool-${k}`}
    >
      {icon}
    </Button>
  );
  return (
    <div className="absolute top-2 left-2 flex flex-col items-start gap-1">
      <div className="flex gap-1 rounded-lg bg-surface-1/90 p-0.5">
        {op('history.undo', <ArrowCounterClockwise />, () => void undo(), !canUndo)}
        {op('history.redo', <ArrowClockwiseIcon />, () => void redo(), !canRedo)}
        <span className="w-2" aria-hidden="true" />
        {toolButton('place', <PaintBrush />)}
        {toolButton('select', <SelectionPlus />)}
        <span className="w-2" aria-hidden="true" />
        {op('fill', <PaintBucket />, () => void fillSelection(), !box)}
        {op('clear', <Eraser />, () => void fillSelection(null), !box)}
        {op('copy', <Copy />, copySelection, !box)}
        {op('cut', <Scissors />, () => void cutSelection(), !box)}
        {op('paste', <ClipboardText />, onPaste, !hasClip)}
        {op('rotate', <ArrowClockwise />, () => void transformSelection('rotate'), !box)}
        {op('mirrorX', <FlipHorizontal />, () => void transformSelection('mirrorX'), !box)}
        {op('mirrorZ', <FlipVertical />, () => void transformSelection('mirrorZ'), !box)}
      </div>
      {(tool === 'select' || box) && (
        <div className="rounded-md bg-surface-1/90 px-2 py-1 text-xs text-fg-muted" data-testid="structure-editor-sel-info">
          {notice ? t(notice) : size ? t('structureEditor.select.size', { x: size[0], y: size[1], z: size[2] }) + (corner ? ` · ${t('structureEditor.select.secondCorner')}` : '') : t('structureEditor.select.hint')}
        </div>
      )}
    </div>
  );
}

/** 搭了东西还没存时先问一句（关掉编辑器、新建都会丢掉它） */
export async function confirmDropWork(t: TFunction): Promise<boolean> {
  if (!hasUnsavedWork()) return true;
  return askConfirm({ title: t('structureEditor.unsaved.title'), body: t('structureEditor.unsaved.body'), confirm: t('structureEditor.unsaved.discard') });
}
async function leaveEditor(t: TFunction): Promise<void> {
  if (await confirmDropWork(t)) closeStructureEditor();
}
async function startNew(t: TFunction): Promise<void> {
  if (await confirmDropWork(t)) newStructure();
}

/** 顶栏：结构名（可改）和保存（存成用户结构，模板里就能选它；S6） */
function SaveControls() {
  const { t, i18n } = useTranslation();
  const structure = useStructureEditor((s) => s.structure);
  const edits = useStructureEditor((s) => s.edits);
  const savedEdits = useStructureEditor((s) => s.savedEdits);
  const name = useStructureEditor((s) => s.draftName);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const revision = useStructureEditor((s) => s.revision);
  useEffect(() => {
    setError(null);
  }, [revision]);
  if (!structure) return null;
  const saved = savedEdits !== null && savedEdits === edits;
  const empty = structure.data.stats.solid === 0;
  const supports = structureLibrary.supports();
  const replaceable = canReplace();
  const label = name || t('structureEditor.untitled');
  const run = async (fn: () => Promise<string | null>) => {
    setBusy(true);
    setError(null);
    const message = await fn().catch(() => t('structureEditor.save.failed'));
    setBusy(false);
    // 旧操作的提示不能盖到刚打开的结构上。
    const current = useStructureEditor.getState();
    if (current.open && !current.loading && current.revision === revision && current.structure?.data === structure.data) setError(message);
  };
  const save = (mode: SaveMode) =>
    run(async () => {
      const r = await saveStructure(label, mode);
      return !r || !r.ok ? t(r && !r.ok && r.error === 'too-large' ? 'structureEditor.save.tooLarge' : 'structureEditor.save.failed') : null;
    });
  const exportAs = (format: ExportFormat) =>
    run(async () => {
      const r = await exportStructure(label, format);
      if ('canceled' in r) return useStructureEditor.getState().edits === edits ? null : t('structureEditor.save.changed');
      if (r.ok) {
        notify('info', t('structureEditor.export.done'));
        return null;
      }
      return t(r.error === 'unsupported' ? 'structureEditor.export.unsupported' : 'structureEditor.export.failed');
    });
  const sendIt = () => run(async () => {
    if (await sendToAnimation(label, i18n.language)) return null;
    return t(useStructureEditor.getState().edits !== edits ? 'structureEditor.save.changed' : 'structureEditor.save.useFailed');
  });
  // 没有方块时保存、导出、用在动画里都不能点：按钮上说明为什么
  const emptyTitle = empty ? t('structureEditor.save.emptyHint') : undefined;
  return (
    <div className="flex min-w-0 items-center gap-2">
      <Input
        value={name}
        onChange={(e) => setStructureName(e.currentTarget.value)}
        placeholder={t('structureEditor.untitled')}
        aria-label={t('structureEditor.save.name')}
        className="h-7 w-48"
        maxLength={200}
        data-testid="structure-editor-name"
      />
      <div className="flex" title={emptyTitle}>
        <Button
          size="sm"
          variant={saved ? 'ghost' : 'secondary'}
          className="rounded-r-none"
          disabled={busy || empty}
          onClick={() => void save('auto')}
          title={replaceable ? t('structureEditor.save.replaceHint') : t('structureEditor.save.saveHint')}
          data-testid="structure-editor-save"
        >
          <FloppyDisk />
          {t(saved ? 'structureEditor.save.saved' : 'structureEditor.save.save')}
        </Button>
        <DropdownMenu>
          <DropdownMenuTrigger
            render={<Button size="sm" variant={saved ? 'ghost' : 'secondary'} className="rounded-l-none px-1.5" disabled={busy || empty} aria-label={t('structureEditor.save.more')} data-testid="structure-editor-save-menu" />}
          >
            <CaretDown />
          </DropdownMenuTrigger>
          <DropdownMenuContent align="start" className="w-64">
            <DropdownMenuItem disabled={!replaceable} onClick={() => void save('auto')} data-testid="structure-editor-save-replace">
              {t('structureEditor.save.replace')}
            </DropdownMenuItem>
            <DropdownMenuItem onClick={() => void save('saveAs')} data-testid="structure-editor-save-as">
              {t('structureEditor.save.saveAs')}
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
      </div>
      <DropdownMenu>
        <DropdownMenuTrigger render={<Button size="sm" variant="ghost" disabled={busy || empty} title={emptyTitle} data-testid="structure-editor-export" />}>
          <Export />
          {t('structureEditor.export.title')}
        </DropdownMenuTrigger>
        <DropdownMenuContent align="start" className="w-64">
          <DropdownMenuItem disabled={!supports.export} onClick={() => void exportAs('schem')} data-testid="structure-editor-export-schem">
            {t('structureEditor.export.schem')}
          </DropdownMenuItem>
          <DropdownMenuItem disabled={!supports.export} onClick={() => void exportAs('litematic')} data-testid="structure-editor-export-litematic">
            {t('structureEditor.export.litematic')}
          </DropdownMenuItem>
          {!supports.export && <p className="px-2 py-1 text-xs text-fg-subtle">{t('structureEditor.export.unsupported')}</p>}
        </DropdownMenuContent>
      </DropdownMenu>
      <Button size="sm" variant="secondary" disabled={busy || empty} title={emptyTitle ?? t('structureEditor.save.useHint')} onClick={() => void sendIt()} data-testid="structure-editor-use">
        <FilmSlate />
        {t('structureEditor.save.use')}
      </Button>
      {error && <span className="text-xs text-destructive" data-testid="structure-editor-save-error">{error}</span>}
    </div>
  );
}

export function StructureEditor() {
  const { t } = useTranslation();
  const open = useStructureEditor((s) => s.open);
  const loading = useStructureEditor((s) => s.loading);
  const error = useStructureEditor((s) => s.error);
  const structure = useStructureEditor((s) => s.structure);
  const stats = useStructureEditor((s) => s.stats);
  // 方块数跟着每次改动刷新（数据是原地改的）
  useStructureEditor((s) => s.edits);
  const [assembling, setAssembling] = useState(false);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !document.querySelector('[role="dialog"],[data-popup-open]')) void leaveEditor(t);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, t]);

  if (!open) return null;
  const size = structure?.data.size;
  return (
    <div className="fixed inset-0 z-40 flex flex-col gap-1.5 bg-background p-1.5" data-testid="structure-editor" role="region" aria-label={t('structureEditor.title')}>
      <header className="flex h-10 shrink-0 items-center gap-2 rounded-xl bg-surface-1 px-2">
        <Button size="sm" variant="ghost" onClick={() => void leaveEditor(t)} data-testid="structure-editor-close">
          <ArrowLeft />
          {t('structureEditor.back')}
        </Button>
        <span className="text-sm font-semibold">{t('structureEditor.title')}</span>
        <SaveControls />
        <div className="ml-auto flex items-center gap-2">
          <Button size="sm" variant="secondary" onClick={() => setAssembling(true)} data-testid="structure-editor-assemble">
            <PuzzlePiece />
            {t('structureEditor.assemble.button')}
          </Button>
          <AssembleDialog
            open={assembling}
            onOpenChange={setAssembling}
            onOpen={(id) =>
              void confirmDropWork(t).then((ok) => {
                if (!ok) return;
                setAssembling(false);
                void openStructureEditor(id);
              })
            }
          />
          <Button size="sm" variant="secondary" onClick={() => void startNew(t)} data-testid="structure-editor-new">
            <FilePlus />
            {t('structureEditor.new')}
          </Button>
          <div className="w-64">
            <StructureField value={structure?.sourceId ?? ''} onChange={(id) => void confirmDropWork(t).then((ok) => { if (ok) void openStructureEditor(id); })} label={t('structureEditor.open')} testId="structure-editor-open" editorActions={false} />
          </div>
        </div>
      </header>
      <div className="flex min-h-0 flex-1 gap-1.5">
        <BlockPalette />
        <Viewport />
      </div>
      <footer className="flex h-6 shrink-0 items-center gap-4 px-2 text-xs text-fg-muted" data-testid="structure-editor-status">
        {loading && <span>{t('structureEditor.loading')}</span>}
        {error && <span className="text-destructive">{t(error)}</span>}
        {size && <span>{t('structureEditor.size', { x: size[0], y: size[1], z: size[2] })}</span>}
        {structure && <span data-testid="structure-editor-count">{t('structureEditor.blockCount', { count: displayedBlockCount(structure.data) })}</span>}
        {stats && <span>{t('structureEditor.triangles', { count: stats.triangles })}</span>}
        {stats && stats.warnings.length > 0 && <span title={stats.warnings.join('\n')}>{t('structureEditor.warnings', { count: stats.warnings.length })}</span>}
        <DraftStatus slot="structure" />
      </footer>
    </div>
  );
}
