import { bool, fontOf, str } from '../../_lib/src/gui-kit';
import { portrait, rise } from '../../_lib/src/p20-player-card';
import { lerpKeys } from '../../_lib/src/ref-track';
import { forest, kit, veil } from './canopy';

// 上排绿框、其中的物品和下排白框依次弹出。最后一格的间隔比中间两格长。
const slots = [[11,0], [13,.08], [14,.32], [15,.66], [16,.8], [18,.94],
  [21,1.03], [27,1.1], [34,1.06], [41,1]] as const;
const iconKeys = [[14,0], [15,.035], [17,.12], [18,.23], [19,.39], [20,.6], [21,.77],
  [22,.93], [24,1.04], [29,1.14], [33,1.1], [37,1]] as const;
const emptyKeys = [[21,0], [23,.11], [24,.32], [25,.62], [26,.78], [27,.88], [30,1],
  [37,1.085], [43,1.05], [49,1]] as const;
const components = ['x', 'y', 'z', 'w'] as const;
const columns = [
  { x: 350, delay: 0, itemDelay: 0, lowerDelay: 0, size: 70 },
  { x: 415.66, delay: 2, itemDelay: 2.5, lowerDelay: 2, size: 64 },
  { x: 481.32, delay: 4, itemDelay: 5, lowerDelay: 4, size: 65 },
  { x: 546.98, delay: 8, itemDelay: 8, lowerDelay: 5, size: 63 },
];
const flecks = {
  // 绿色立方碎片。坐标锚定第 36 帧，正负速度控制不同景深。
  paths: [[4,82,-.51,-.29,12], [24,128,-.39,-.21,16], [51,218,-.68,.27,13],
    [29,311,-.46,.11,18], [118,57,-.23,-.12,15], [348,49,-1.24,-.04,11],
    [393,36,-.35,.18,12], [489,76,-.65,.17,14], [557,8,.28,-.16,16],
    [219,91,1.08,.32,16], [275,257,.37,-.1,14], [426,315,.38,.03,13],
    [387,290,.48,.16,14], [584,274,.55,.45,17], [234,235,1.13,-.2,11],
    [73,25,-.84,-.04,13], [36,260,.23,1.53,16], [520,337,.88,.44,17]],
  colors: ['#55FC2B','#1B9716','#8AFF3B','#1D841A','#32D924','#2DAD1C'],
  alpha: .57, spin: .027,
} as const;

export default portrait(32, 151, 179, async s => {
  const { THREE, params, stage } = s.ctx;
  const extent = { value: new THREE.Vector2(stage.width/s.fit, stage.height/s.fit) };
  const accent = { value: new THREE.Color(s.accent) };
  const solid = { value: bool(params.solid, false) };
  const topSize = { value: new THREE.Vector4() };
  const bottomSize = { value: new THREE.Vector4() };
  const border = { value: 0 };
  const reach = { value: 0 };
  const leaving = { value: false };
  s.backdrop(forest, { extent, frame: s.frame, accent, solid }).renderOrder = -200;
  const panel = s.plane(s.root, extent.value.x, extent.value.y, 204, kit, {
    extent, frame: s.frame, accent, topSize, bottomSize, border,
  });
  panel.renderOrder = -50;
  const wipe = s.ctx.post(veil, { extent, reach, leaving, solid, frame: s.frame });
  // 竖屏和方屏的设计宽度为 640。入场从下沿、退场从右侧量到最远角，
  // 再为噪声和羽化内沿留量。退场还取下沿距离的较小值，只会更早扫到。
  const halfHeight = extent.value.y / 2;
  const fullIn = Math.ceil(Math.hypot(344 * .91, (halfHeight + 195) * .84) + 56.5 + 38);
  const fullOut = Math.ceil(Math.hypot(638 * .86, (halfHeight + 54) * .91) + 56.5 + 38);
  const cube = s.keep(new THREE.BoxGeometry(1, 1, 1));
  const faces = flecks.colors.map(color => s.keep(new THREE.MeshBasicMaterial({
    color, transparent: true, opacity: flecks.alpha, depthWrite: false,
  })));
  const debris = flecks.paths.map((path, i) => {
    const mesh = new THREE.Mesh(cube, faces);
    mesh.scale.setScalar(path[4]);
    mesh.renderOrder = -100;
    s.group(0,0,-300-i).add(mesh);
    return mesh;
  });
  const { player, holder } = await s.actor(172, 490, 460);
  const paper = str(params.titleColor,'#F6FEF4');
  const caption = str(params.title,'').trim();
  const font = fontOf(params.font);
  const standard = caption === 'INVENTORY';
  const graphemes = Array.from(new Intl.Segmenter('en', { granularity: 'grapheme' }).segment(caption));
  const title = graphemes.map(({ segment }, i) => {
    const glyph = s.ctx.text.create({ text: segment, size: 5.77, align: 'center', color: paper,
      font: { ...font, bold: true } });
    const width = standard ? [7,20,20,15,18,16,18,17,22][i]! : 158 / graphemes.length;
    const x = standard ? [322.5,338,359,379.5,400,417,436,455,476][i]! : 319 + (i+.5)*168/graphemes.length;
    const group = s.group(x,133,540);
    glyph.object.position.y = 17.5;
    glyph.object.scale.x = width / Math.max(glyph.width,1);
    group.add(glyph.object);
    if (standard) {
      for (const shift of [-1, 1]) {
        const copy = glyph.object.clone();
        copy.position.x += shift;
        group.add(copy);
      }
    }
    return group;
  });
  const subtitle = s.label('subtitle',318,82.3,1.55,51,paper,'left');
  const prev = s.label('prev',350,287.5,1.81,30);
  const next = s.label('next',545,287.5,1.81,30);
  const corner = s.ink(15,0,0,350);
  for (const [x,y] of [[15.6,12.3],[574,335.4],[603,335.4]] as const) {
    corner.rect(x,y,25,17,'#090D09',.57);
    corner.box(x,y,25,17,'#D8FCCD',.38);
  }
  corner.layer.commit();
  const shortcuts = [s.label('tag',28,21.5,1.22,19), s.label('prev',586.5,345,1.14,19),
    s.label('next',615.5,345,1.14,19)];
  const items: Awaited<ReturnType<typeof s.item>>[] = [];
  const tags = columns.map(({ x }) => s.label('mark',x+23,199.5,1.12,10,'#137B13'));
  for (const [i,col] of columns.entries()) {
    items.push(await s.item(i ? `item${i+1}` : 'item',col.x,176.4,col.size,'gui'));
  }
  s.cue(23);
  const first = s.sample(.5 / stage.fps).f;
  const last = s.sample(s.duration - .5 / stage.fps).f;
  return f => {
    if (stage.width > stage.height) s.root.visible = f > first && f < last;
    wipe.enabled = s.root.visible && (f<19 || f>157);
    leaving.value = f>157;
    reach.value = leaving.value
      ? lerpKeys([[157,-45],[160,2],[163,52],[166,99],[169,137],[171,169],[173,210],[175,259],[178,332]],f)
      : lerpKeys([[0,43],[2,91],[4,132],[6,177],[8,232],[10,287],[12,340],[14,382],[18,481]],f);
    if (stage.width <= stage.height) {
      const full = leaving.value ? fullOut : fullIn;
      reach.value += (full - reach.value) * (leaving.value ? rise(f, 160, 177) : rise(f, 6, 18));
    }
    if (stage.width > stage.height) {
      reach.value += leaving.value
        ? lerpKeys([[157,0],[160,9],[163,24],[165,30],[168,32],[170,22],[172,6],[174,0],[175,0],[177,3],[178,16]], f)
        : lerpKeys([[0,15],[2,11],[4,6],[6,0],[8,-3],[10,-10],[12,-12],[14,0]], f);
    }
    border.value = lerpKeys([[8,0],[10,73],[13,189],[15,300],[18,432],[24,449],[32,509],[42,533]],f);
    const angle = lerpKeys([[1,-.24],[6,-.201],[10,-.131],[15,-.073],[21,-.035],[28,-.012],[40,0]],f);
    holder.rotation.z = angle;
    holder.position.set(172 - 320 + 256*Math.sin(angle),180 - 234 - 256*Math.cos(angle),0);
    holder.scale.x = .93;
    const turn = lerpKeys([[3,-27],[10,-19],[15,-10],[21,0],[27,8],[36,14],[54,16],[80,16],
      [96,12],[108,5],[121,0],[137,-2],[158,-2],[176,1]],f);
    const arm = lerpKeys([[4,9],[15,6],[27,4],[52,2],[80,.6],[110,2.7],[137,4.8],[172,1.8]],f);
    holder.position.x -= .23 * turn;
    player?.setPose({ bodyYaw: 3, headYaw: turn-3, headPitch: 3+2*Math.cos(.04*f),
      parts: { head: { z: -turn*.21 }, rightArm: { z: arm }, leftArm: { z: -arm } } });
    title.forEach((group,i) => {
      const amount = rise(f, 4 + (i*5)%8, 10 + (i*5)%8);
      group.scale.y = amount;
      group.visible = amount>0;
    });
    subtitle.line.setOpacity(rise(f,6,15));
    prev.holder.position.x = 30 + 17 * (1-rise(f,8,29));
    next.holder.position.x = 225 - 17 * (1-rise(f,8,29));
    shortcuts.forEach(l => l.line.setOpacity(rise(f,19,32)));
    columns.forEach((col,i) => {
      const green = lerpKeys(slots,f-col.delay);
      const lower = lerpKeys(emptyKeys,f-col.lowerDelay);
      const icon = lerpKeys(iconKeys,f-col.itemDelay);
      const component = components[i]!;
      topSize.value[component] = green;
      bottomSize.value[component] = lower;
      const mark = tags[i]!.holder;
      mark.visible = green > .01;
      mark.position.set(col.x-320+23*green, 180-176.36-23*green,540);
      mark.scale.setScalar(green);
      items[i]!.visible = icon > 1e-6;
      items[i]!.scale.setScalar(icon);
    });
    debris.forEach((mesh, i) => {
      const [x,y,dx,dy] = flecks.paths[i]!;
      const t = f - 36;
      mesh.position.set((x+dx*t+736)%704-32, -(y+dy*t+456)%424+32, 0);
      mesh.rotation.set(i*.51 + t*flecks.spin, i*1.1 - t*.019, .33+i*.71+t*.012);
    });
  };
});
