// C207 物件挂牌。塔楼独立投影，文字始终正对镜头。两者绕画面中心一起缩放。
import type { SetupContext, StructureMesh, TemplateModule, TextObject } from '@allay/template-sdk';
import { fontOf, num, str } from '../../_lib/src/gui-kit';
import { overlayWindows } from '../../_lib/src/timing';
import { appearAt, dropAt, OVERSHOOT, scaleAt, TAG_FONT_PX, TAG_TOP, TAG_X, TOWER_HEIGHT, TOWER_WIDTH, TOWER_Y } from './layout';
import { RUIN, shadeTower, towerGrid } from './tower';

type Group = InstanceType<SetupContext['THREE']['Group']>;

// 量模型的实际顶点，空层、台阶、半砖和导入文件的空边都不参与定标。
function projection(ctx: SetupContext, view: Group) {
  const { THREE } = ctx;
  view.updateMatrixWorld(true);
  const p = new THREE.Vector3();
  let left = Infinity;
  let right = -Infinity;
  let top = -Infinity;
  let bottom = Infinity;
  let near = -Infinity;
  let far = Infinity;
  view.traverse((child) => {
    if (!(child instanceof THREE.Mesh)) return;
    const pos = child.geometry.getAttribute('position');
    if (!pos) return;
    for (let i = 0; i < pos.count; i++) {
      p.set(pos.getX(i), pos.getY(i), pos.getZ(i));
      child.localToWorld(p);
      left = Math.min(left, p.x);
      right = Math.max(right, p.x);
      bottom = Math.min(bottom, p.y);
      top = Math.max(top, p.y);
      far = Math.min(far, p.z);
      near = Math.max(near, p.z);
    }
  });
  if (right <= left || top <= bottom) return null;
  view.position.set(-(left + right) / 2, -(bottom + top) / 2, -(far + near) / 2);
  return { width: right - left, height: top - bottom, depth: near - far };
}

async function buildDisplay(ctx: SetupContext) {
  const { params, resources, THREE } = ctx;
  const id = str(params.structure, RUIN);
  const restore = id === RUIN && params.restoreTower !== false;
  const grid = restore && await resources.texture('minecraft:block/deepslate_bricks', { optional: true }) ? towerGrid() : null;
  const structure = grid ? await resources.buildStructure(grid, { shading: true }) : await resources.structure(id, { optional: true });
  const view = new THREE.Group();
  const azimuth = num(params.azimuth, 45);
  const elevation = num(params.elevation, 30);
  view.rotation.set(elevation * Math.PI / 180, -azimuth * Math.PI / 180, 0);
  let mesh: StructureMesh | null = null;
  if (structure && structure.blockCount > 0) {
    mesh = structure.mesh();
    if (grid) shadeTower(ctx, mesh, grid);
    mesh.commit();
    view.add(mesh.object);
  }
  let size = projection(ctx, view);
  if (!size) {
    view.clear();
    const item = await resources.item(str(params.item, 'minecraft:lodestone'));
    const model = item.single({ view: 'model' });
    if (item.kind === 'item') view.rotation.set(0, 0, 0);
    view.add(model);
    size = projection(ctx, view) ?? { width: 1, height: 1, depth: 1 };
  }

  const unit = Math.min(TOWER_HEIGHT / size.height, 820 / size.width);
  const width = grid && azimuth === 45 && elevation === 30 ? TOWER_WIDTH : size.width * unit;
  const height = size.height * unit;
  const layer = ctx.compositions.create({ width: Math.ceil(width + 160), height: Math.ceil(height + 160) });
  const fit = new THREE.Group();
  fit.scale.set(width / size.width, unit, Math.min(unit, 800 / Math.max(size.depth, 1)));
  fit.add(view);
  layer.scene.add(fit);
  layer.setEffects({ shadow: num(params.shadow, 0.68), shadowX: 0, shadowY: -3, shadowRadius: 38 });
  layer.object.position.y = TOWER_Y;
  return {
    object: layer.object, width,
    dispose() {
      mesh?.dispose();
      layer.dispose();
    },
  };
}

function makeTag(ctx: SetupContext) {
  const { THREE, params } = ctx;
  const label = str(params.label, 'Custom Text');
  const font = fontOf(params.font);
  const tag = new THREE.Group();
  const size = TAG_FONT_PX;
  const lines = label.split(/\r?\n/);
  let width = 0;
  let height = 0;
  for (const line of lines) {
    const words: TextObject[] = [];
    let lineWidth = 0;
    let lineHeight = 8 * size;
    // 字面之间隔三格，其中一格已经包含在上个字的前进宽度中。
    for (const word of line.split(' ')) {
      if (word) {
        const text = ctx.text.create({ text: word, size, color: '#ffffff', align: 'left', font: { ...font, shadow: false } });
        text.object.position.x = lineWidth;
        words.push(text);
        lineWidth += text.width;
        lineHeight = Math.max(lineHeight, text.height);
      }
      lineWidth += 2 * size;
    }
    lineWidth -= 2 * size;
    for (const text of words) {
      text.object.position.x -= lineWidth / 2;
      text.object.position.y = -height - lineHeight / 2;
      tag.add(text.object);
    }
    width = Math.max(width, lineWidth);
    height += lineHeight + size;
  }
  height -= size;
  const boardWidth = width + 2.2 * size;
  const boardHeight = height + 1.4 * size;
  // 先把长行和多行缩入目标尺寸，再分配合成缓冲。
  const fit = Math.min(1, 840 / boardWidth, 160 / boardHeight);
  const type = ctx.compositions.create({ width: Math.ceil(boardWidth * fit + 48), height: Math.ceil(boardHeight * fit + 48) });
  tag.scale.setScalar(fit);
  tag.position.y = (height / 2 - 0.3 * size) * fit;
  type.scene.add(tag);
  if (font.shadow) type.setEffects({ shadow: 0.68, shadowX: 4 * fit, shadowY: -8 * fit, shadowRadius: 0 });
  const backing = new THREE.MeshBasicMaterial({ color: 0, transparent: true, opacity: num(params.tagOpacity, 0.46), depthWrite: false });
  const board = new THREE.Mesh(new THREE.PlaneGeometry(boardWidth * fit, boardHeight * fit), backing);
  const group = new THREE.Group();
  group.visible = label.trim().length > 0;
  group.add(board, type.object);
  type.object.position.z = 1;
  // 多行向上加高，固定挂牌和塔尖的间距。长文字等比缩小。
  group.position.set(TAG_X, TAG_TOP - 9.4 * size + fit * boardHeight / 2, 5);
  return {
    object: group,
    top: group.visible ? group.position.y + fit * boardHeight / 2 : 0,
    width: group.visible ? boardWidth * fit : 0,
    dispose() {
      type.dispose();
      board.geometry.dispose();
      backing.dispose();
    },
  };
}

const template: TemplateModule = {
  async setup(ctx) {
    const { THREE, stage, params } = ctx;
    const win = overlayWindows(stage.fps, num(params.inDuration, 20 / 60), num(params.hold, 74 / 60), num(params.outDuration, 28 / 60));
    const overshoot = num(params.overshoot, OVERSHOOT);
    const display = await buildDisplay(ctx);
    const tag = makeTag(ctx);
    const root = new THREE.Group();
    root.add(display.object, tag.object);
    ctx.scene.add(root);
    const peak = 1 + overshoot;
    const k = Math.min(
      num(params.scale, 1),
      (stage.width - 64) / (peak * Math.max(display.width, tag.width, 1)),
      (stage.height / 2 - 24) / (peak * Math.max(tag.top, TOWER_HEIGHT / 2 - TOWER_Y)),
    );
    if (typeof params.sound === 'string') ctx.audio.cue(params.sound, appearAt(win), { gain: num(params.volume, 0.4) });
    return {
      duration: win.duration,
      cutTime: null,
      update(t: number) {
        const s = scaleAt(t, win, overshoot);
        root.visible = s > 0;
        root.scale.setScalar(k * s);
        root.position.y = -3 * k * dropAt(t, win);
      },
      dispose() {
        tag.dispose();
        display.dispose();
      },
    };
  },
};

export default template;
