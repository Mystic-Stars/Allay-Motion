// @ts-check
// test:engine 用的测试模板：按 params.scenario 摆出方块、物品、文字、精灵、动画贴图、缺失资源的场景。
// 只用公开的模板接口（ctx），不含 import。1920×1080 时 1 设计单位 = 1 像素。

/** @type {import('@allay/template-sdk').TemplateModule} */
const template = {
  async setup(ctx) {
    const { THREE, scene, params } = ctx;
    const scenario = String(params.scenario);
    /** @type {(t: number) => void} */
    let update = () => undefined;

    if (scenario === 'block') {
      // 正交相机看南面（+z）：面明暗 0.8
      const stone = (await ctx.resources.block('minecraft:stone')).single();
      stone.scale.setScalar(200);
      stone.position.set(-600, 0, 0);
      scene.add(stone);
      // shading: false：南面不变暗
      const flat = (await ctx.resources.block('minecraft:stone', { shading: false })).single();
      flat.scale.setScalar(200);
      flat.position.set(-300, 0, 0);
      scene.add(flat);
      // 草方块顶面带着色：转过来看顶面
      const grass = (await ctx.resources.block('minecraft:grass_block')).single();
      grass.scale.setScalar(200);
      grass.rotation.x = Math.PI / 2;
      grass.position.set(0, 0, 0);
      scene.add(grass);
      // 实例化：第 0 个半透明，第 1 个染成红色
      const inst = (await ctx.resources.block('minecraft:white_wool')).instanced(2);
      const m = new THREE.Matrix4();
      inst.setMatrix(0, m.makeScale(200, 200, 200).setPosition(300, 0, 0));
      inst.setMatrix(1, m.makeScale(200, 200, 200).setPosition(600, 0, 0));
      inst.setOpacity(0, 0.5);
      inst.setTint(1, '#ff0000');
      inst.commit();
      scene.add(inst.object);
    } else if (scenario === 'item') {
      const item = (await ctx.resources.item('minecraft:diamond')).single();
      item.scale.setScalar(320);
      scene.add(item);
    } else if (scenario === 'text') {
      // 只取 font 参数的字体族（样式仍用这里写的阴影），让同一个场景能换字体测
      const a = ctx.text.create({ text: String(params.text ?? 'AB'), size: 10, color: '#ffffff', shadow: true, align: 'left', font: params.font?.family ?? 'minecraft:default' });
      a.object.position.set(-900, 300, 0);
      scene.add(a.object);
      ctx.warn(`text-size:${a.width}x${a.height}`);
    } else if (scenario === 'rich-text') {
      // 分段文字（04-templates.md 4.5 TextSpan）：A 红、B 蓝且粗体、后面的 AB 是乱码字（§k）
      const spans = [{ text: 'A', color: '#ff0000' }, { text: 'B', color: '#0000ff', bold: true }, { text: 'AB', obfuscated: true }];
      const a = ctx.text.create({ text: spans, size: 10, color: '#ffffff', shadow: true, align: 'left' });
      a.object.position.set(-900, 300, 0);
      scene.add(a.object);
      ctx.warn(`text-size:${a.width}x${a.height}`);
    } else if (scenario === 'text-outline') {
      // 描边方向（04-templates.md 4.5 outlineDirections）：上面一行四方向、下面一行八方向，都是黑色描边
      const four = ctx.text.create({ text: 'A', size: 10, color: '#ffffff', align: 'left', outline: '#000000', outlineDirections: 4 });
      four.object.position.set(-900, 300, 0);
      scene.add(four.object);
      const eight = ctx.text.create({ text: 'A', size: 10, color: '#ffffff', align: 'left', outline: '#000000' });
      eight.object.position.set(-900, 0, 0);
      scene.add(eight.object);
    } else if (scenario === 'text-outline-thick') {
      // 粗描边（outlineWidth，docs/cover-maker.md 4）：2 个字体像素宽的黑色描边，左上角同 text-outline 的上面一行
      const thick = ctx.text.create({ text: 'A', size: 10, color: '#ffffff', align: 'left', outline: '#000000', outlineWidth: 2 });
      thick.object.position.set(-900, 300, 0);
      scene.add(thick.object);
    } else if (scenario === 'text-crisp') {
      // 按输出像素取样（04-templates.md 4.5 crisp）：两段 A 都放在半个像素上（左边在 x = 60.5），上面一段默认、下面一段 crisp
      for (const [y, crisp] of [[300, false], [0, true]]) {
        const a = ctx.text.create({ text: 'A', size: 10, color: '#ffffff', align: 'left', crisp });
        a.object.position.set(-899.5, y, 0);
        scene.add(a.object);
      }
    } else if (scenario === 'text-ink') {
      // 取字形的像素（04-templates.md 4.5 ctx.text.rasterize）：结果写成警告给测试核对
      const ink = ctx.text.rasterize({ text: 'AB', size: 10 });
      const rows = [];
      for (let y = 0; y < ink.height; y++) rows.push(Array.from(ink.data.subarray(y * ink.width, (y + 1) * ink.width)).join(''));
      ctx.warn(`ink:${ink.width}x${ink.height}:${rows.join('/')}`);
      const fine = ctx.text.rasterize({ text: 'AB', size: 10, cells: 2 });
      ctx.warn(`fine:${fine.width}x${fine.height}`);
      try {
        ctx.text.rasterize({ text: 'AB', size: 10, cells: 3 });
      } catch (e) {
        ctx.warn(`cells:${e instanceof RangeError ? 'RangeError' : 'other'}`);
      }
    } else if (scenario === 'sprite') {
      const tex = await ctx.resources.texture('test:panel');
      const s = ctx.sprite.create(tex, { nineSlice: [4, 4, 4, 4], pixelSize: 10 });
      s.setSize(800, 400);
      scene.add(s.object);
    } else if (scenario === 'sprite-tile') {
      // 九宫格平铺四边（04-templates.md 4.5 nineSliceFill）：边框取 .mcmeta，28 × 28 个贴图像素（中间 20 = 8 + 8 + 4）
      const tex = await ctx.resources.texture('test:panel_tile');
      const s = ctx.sprite.create(tex, { pixelSize: 10, nineSliceFill: 'tile' });
      s.setSize(280, 280);
      scene.add(s.object);
    } else if (scenario === 'anim') {
      const tex = await ctx.resources.texture('test:anim');
      const s = ctx.sprite.create(tex, { pixelSize: 10 });
      scene.add(s.object);
    } else if (scenario === 'anim-interp') {
      // interpolate 的动画贴图：引擎的精灵按 t 混合两帧；ctx.resources.animation 给出同样的帧（写成警告给测试核对）
      const tex = await ctx.resources.texture('test:anim_interp');
      const s = ctx.sprite.create(tex, { pixelSize: 10 });
      scene.add(s.object);
      const anim = ctx.resources.animation(tex);
      const still = ctx.resources.animation(await ctx.resources.texture('minecraft:block/stone'));
      const f = anim === null ? null : anim.frameAt(0.15);
      ctx.warn(`anim:${anim === null ? 'null' : `${anim.frameCount},${anim.interpolate},${f.index},${f.next},${f.mix}`};still:${still === null ? 'null' : 'anim'}`);
    } else if (scenario === 'missing') {
      const tex = await ctx.resources.texture('minecraft:block/does_not_exist');
      const s = ctx.sprite.create(tex, { pixelSize: 10 });
      scene.add(s.object);
      await ctx.resources.block('minecraft:not_a_block');
      await ctx.resources.item('minecraft:not_an_item');
    } else if (scenario === 'optional') {
      // 可选贴图：没有时是 null、不记警告，模板退回另一个路径
      const first = await ctx.resources.texture('minecraft:gui/does_not_exist', { optional: true });
      if (first !== null) ctx.warn('optional texture should be null when missing');
      const tex = first ?? (await ctx.resources.texture('minecraft:block/stone', { optional: true }));
      if (tex === null) ctx.warn('optional texture should resolve when present');
      else scene.add(ctx.sprite.create(tex, { pixelSize: 10 }).object);
    } else if (scenario === 'optional-handles') {
      // 可选方块、物品：目录里没有、或者要的贴图不全时是 null、不记警告。结果写成一条警告给测试核对
      const handles = [
        await ctx.resources.block('minecraft:not_a_block', { optional: true }),
        await ctx.resources.block('minecraft:grass_block', { optional: true }),
        await ctx.resources.item('minecraft:not_an_item', { optional: true }),
        await ctx.resources.item('minecraft:emerald', { optional: true }),
        await ctx.resources.item('minecraft:grass_block', { optional: true }),
      ];
      ctx.warn(`optional:${handles.map((h) => (h === null ? 'null' : 'handle')).join(',')}`);
      // 非可选的调用照旧：缺的贴图用占位图并记警告
      await ctx.resources.block('minecraft:grass_block');
      // 贴图齐全时和普通句柄一样（shading 照样生效）
      const stone = await ctx.resources.block('minecraft:stone', { shading: false, optional: true });
      const diamond = await ctx.resources.item('minecraft:diamond', { optional: true });
      if (stone === null || diamond === null) ctx.warn('optional handles should resolve when textures are present');
      else {
        const s = stone.single();
        s.scale.setScalar(200);
        s.position.set(-300, 0, 0);
        scene.add(s);
        const d = diamond.single();
        d.scale.setScalar(320);
        d.position.set(300, 0, 0);
        scene.add(d);
      }
    } else if (scenario === 'structure' || scenario === 'structure-setblock') {
      // 结构（docs/structures.md 6.2，T-STR-ENG）：假资源栈里的 minecraft:test/row，4 格沿 x 排开，每格 200 像素，正对南面
      const missing = await ctx.resources.structure('user:ffffffffffffffffffffffffffffffff', { optional: true });
      if (missing !== null) ctx.warn('optional structure should be null when missing');
      const s = await ctx.resources.structure('minecraft:test/row');
      ctx.warn(`structure:${s.size.join('x')}:${s.blockCount}:${s.block(2).name}`);
      const mesh = s.mesh();
      mesh.object.scale.setScalar(200);
      mesh.object.position.set(-400, -100, -100);
      scene.add(mesh.object);
      if (scenario === 'structure-setblock') {
        // 第 1 格往上挪一格，第 3 格看不见，第 0 格半透明（抖动）
        mesh.setBlock(1, [0, 1, 0], 1);
        mesh.setBlock(3, [0, 0, 0], 1, 0);
        mesh.setBlock(0, [0, 0, 0], 1, 0.5);
        mesh.commit();
      }
    } else if (scenario === 'gui-item') {
      // 物品栏视角（04-templates.md 4.5 ItemHandle）：左边石头（方块）的 gui 视角，右边钻石（平面物品）的 gui 视角；
      // 格子边长 400 设计单位。kind 写成一条警告给测试核对
      const stone = await ctx.resources.item('minecraft:stone');
      const diamond = await ctx.resources.item('minecraft:diamond');
      ctx.warn(`kind:${stone.kind},${diamond.kind}`);
      const s = stone.single({ view: 'gui' });
      s.scale.setScalar(400);
      s.position.set(-300, 0, 0);
      scene.add(s);
      const d = diamond.single({ view: 'gui' });
      d.scale.setScalar(400);
      d.position.set(300, 0, 0);
      scene.add(d);
    } else if (scenario === 'item-model') {
      // 物品模型（F4，T-ITM-MDL-ENG）：目录里没有的物品按假资源栈里的物品定义画。
      // 左边两层的平面物品（边长 400），中间带元素的物品拿在手里（借物品栏的模型，边长 200，正对南面），右边它的物品栏视角（格子 300）
      const layered = await ctx.resources.item('test:layered');
      const gizmo = await ctx.resources.item('test:gizmo');
      const none = await ctx.resources.item('test:only_special', { optional: true });
      ctx.warn(`item-model:${layered.kind},${gizmo.kind},${none === null}`);
      const l = layered.single();
      l.scale.setScalar(400);
      l.position.set(-300, 0, 0);
      scene.add(l);
      const g = gizmo.single();
      g.scale.setScalar(200);
      g.position.set(300, 0, 0);
      scene.add(g);
      const gg = gizmo.single({ view: 'gui' });
      gg.scale.setScalar(300);
      gg.position.set(700, 0, 0);
      scene.add(gg);
    }
    return { duration: 1, cutTime: 0.5, update };
  },
};

export default template;
