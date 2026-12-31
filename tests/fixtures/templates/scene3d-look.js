// 三维场景的画面处理（Composition.setLook，docs/02-engine.md 2.12.2）的测试场景，tests/engine/scene3d-look.spec.ts 用。
// 方块、贴图都是 tests/engine/harness/fake-resources.ts 里拼出来的。
export default {
  async setup(ctx) {
    const { scene } = ctx;
    const [name, ...flags] = String(ctx.params.scenario || '').split(' ');
    const has = (f) => flags.includes(f);
    const at = (object, x, y, z, s) => {
      object.position.set(x, y, z);
      object.scale.setScalar(s);
      return object;
    };
    const lens = (fov, x, y, z, tx, ty, tz) => {
      const c = ctx.createStageCamera({ fov });
      c.position.set(x, y, z);
      c.lookAt(tx, ty, tz);
      c.updateMatrixWorld();
      return c;
    };
    const c = ctx.compositions.create({ lighting: true });
    scene.add(c.object);
    const still = (update = () => undefined) => ({ duration: 1, cutTime: null, update });

    // 一块正对镜头的方块（离镜头 1000），后面是空的
    const plain = async (z = 0) => {
      const block = await ctx.resources.block('test:cube_a', { shading: false });
      const box = at(block.single(), 0, 0, z - 100, 200);
      c.scene.add(box);
      c.setCamera(lens(40, 0, 0, 1000, 0, 0, 0));
      c.setLighting({ ambient: [{ intensity: 1 }] }); // 南面的面明暗是 0.8（sRGB），测试按同一个数算
      return block;
    };

    // 关掉 / 什么都不开：和没有调过 setLook 时一样
    if (name === 'none') {
      await plain();
      if (has('null')) c.setLook(null);
      if (has('empty')) c.setLook({ tone: 'clip' });
      return still();
    }
    if (name === 'sky') {
      await plain();
      c.setLook({ tone: 'clip', sky: { top: 0x2040a0, horizon: 0xe08040, ground: 0x203010, opacity: has('half') ? 0.5 : 1 } });
      return still();
    }
    if (name === 'fog') {
      await plain(has('far') ? -3000 : 0);
      c.setLook({ tone: 'clip', fog: { amount: 1, color: 0x8060c0, near: 1000, far: has('near') ? 1e6 : 2500, ...(has('low') ? { height: 50, base: -5000 } : {}) } });
      return still();
    }
    // 三层雾：far 时方块远得只剩雾，mid 时正好在中间那一层
    if (name === 'foglayers') {
      await plain(has('far') ? -9000 : has('mid') ? -1000 : 0);
      const layers = { near: { color: 0xff0000, distance: 500, amount: 0.2 }, mid: { color: 0x00ff00, distance: 1000, amount: has('solid') ? 1 : 0.5 }, far: { color: 0x0000ff, amount: 1 } };
      c.setLook({ tone: 'clip', ...(has('sky') ? { sky: { top: 0, horizon: 0 } } : {}), fog: { amount: 1, near: 1000, far: 4000, layers } });
      return still();
    }
    if (name === 'exposure') {
      await plain();
      return still((t) => c.setLook({ tone: 'clip', exposure: -2 * t }));
    }
    // 三块前后错开的方块，对焦在中间那块
    if (name === 'focus') {
      const block = await ctx.resources.block('test:cube_a', { shading: false });
      const other = await ctx.resources.block('test:cube_b', { shading: false });
      c.scene.add(at(block.single(), -300, 0, 300, 200), at(other.single(), 0, 0, 0, 200), at(block.single(), 700, 0, -1200, 400));
      c.setCamera(lens(40, 0, 0, 1000, 0, 0, 0));
      c.setLighting({ ambient: [{ intensity: 1 }] });
      return still((t) => c.setLook({ focus: { distance: has('back') ? 2000 : 900, aperture: has('off') ? 0 : 40 * (1 - t) } }));
    }
    if (name === 'bloom') {
      const s = await ctx.resources.buildStructure({ size: [1, 1, 1], palette: ['air', 'minecraft:glowstone'], blocks: [1] }, { shading: false, luminance: true });
      const mesh = s.mesh();
      at(mesh.object, -100, -100, -100, 200);
      c.scene.add(mesh.object);
      c.setLighting({});
      c.setSurface(mesh.object, { emission: 4 });
      c.setLook({ bloom: { strength: has('off') ? 0 : 1, threshold: 1, radius: 0.8 } });
      return still();
    }
    if (name === 'motes') {
      // 形状：只有微粒，没有方块。count：量耗时用的数量
      const count = flags.map((f) => /^count(\d+)$/.exec(f)).find(Boolean);
      if (has('form') || count) {
        c.setCamera(lens(40, 0, 0, 1000, 0, 0, 0));
        const motes = { brightness: 1, count: count ? Number(count[1]) : 40, size: count ? 5 : 40, spread: 2400, color: 0xffffff, drift: count ? [-1800, -900, 300] : [600, 0, 0], shape: has('square') ? 'square' : 'round', stretch: has('streak') ? (count ? 0.03 : 0.3) : 0, near: has('near') ? (count ? 300 : 1200) : 0 };
        return still((t) => c.setLook({ time: t, motes, ...(has('blur') ? { focus: { distance: 1000, aperture: 20 } } : {}) }));
      }
      await plain();
      return still((t) => c.setLook({ time: t, motes: { brightness: 2, count: 300, size: 6, spread: 2000, drift: [60, 20, 0] }, ...(has('blur') ? { focus: { distance: 1000, aperture: 20 } } : {}) }));
    }
    // 点光源的影子：灯在中间，一边有墙挡着
    if (name === 'lamp') {
      const block = await ctx.resources.block('test:cube_a', { shading: false });
      const floor = at(block.single(), 0, -50, 0, 1);
      floor.scale.set(4000, 100, 4000);
      const wall = at(block.single(), 200, 100, 0, 1);
      wall.scale.set(40, 200, 400);
      c.scene.add(floor, wall);
      c.setCamera(lens(40, 0, 1500, 0.01, 0, 0, 0));
      // 从上方照下来的聚光灯：圈里亮、圈外黑，墙后面有影子
      if (has('spot')) {
        c.setLighting({ spot: [{ position: [0, 500, 0], direction: [0.6, -1, 0], range: 3000, angle: 30, softness: 0.1, intensity: 1, castShadow: !has('through') }] });
        return still();
      }
      // 墙左上方的面光；small 时面小得多，影子的边就硬
      if (has('area')) {
        const wide = has('small') ? 20 : 400;
        c.setLighting({ area: [{ position: [-300, 500, 0], direction: [0.5, -1, 0], right: [0, 0, 1], width: wide, height: wide, intensity: has('small') ? 64 : 1, castShadow: !has('through') }] });
        return still();
      }
      c.setLighting({ point: [{ position: [0, 100, 0], range: 900, intensity: 1, castShadow: !has('through') }, { position: [-600, 100, 0], range: 200, intensity: 1 }] });
      return still();
    }
    // 光柱：侧面看一盏朝下的聚光灯，灯下右半边挡着一块板；sun 时是顶上开了一道口的盖子
    if (name === 'shafts') {
      const block = await ctx.resources.block('test:cube_a', { shading: false });
      const slab = (x, y, w) => {
        const b = at(block.single(), x, y, 0, 1);
        b.scale.set(w, 20, has('sun') && !has('front') ? 4000 : 1200);
        c.scene.add(b);
      };
      if (has('open')) {
        // 没有东西挡
      } else if (has('sun')) {
        slab(-1100, 300, 2000);
        slab(1100, 300, 2000);
      } else slab(150, 100, 300);
      c.setCamera(lens(40, 0, 0, 1583.6, 0, 0, 0));
      const through = has('through');
      c.setLighting(has('sun') ? { directional: [{ direction: [0, -1, 0], intensity: 1, castShadow: !through, shadowDistance: 4000 }] } : { spot: [{ position: [0, 500, 0], direction: [0, -1, 0], range: 2000, angle: 40, softness: 0.1, intensity: 4, castShadow: !through }] });
      return still(() => c.setLook({ tone: 'clip', ...(has('sky') ? { sky: { top: 0x101010, horizon: 0x101010 } } : {}), ...(has('blur') ? { focus: { distance: 1500, aperture: 10 } } : {}), ...(has('none') ? {} : { shafts: { strength: has('off') ? 0 : has('double') ? 2 : 1, distance: 1000 } }) }));
    }
    // 平铺的草方块（侧面有叠加层），镜头低、带倾斜。side：灯水平照过去，顶面全黑、朝镜头的侧面才亮
    if (name === 'seam') {
      const [w, d] = [44, 42];
      const grass = (await ctx.resources.block('minecraft:grass_block', { shading: false })).instanced(w * d);
      const m = grass.object.matrix.clone();
      for (let i = 0; i < w * d; i++) {
        m.makeScale(100, 100, 100);
        m.setPosition(((i % w) - (w - 1) / 2) * 100, -50, (Math.floor(i / w) - (d - 1) / 2) * 100 - 400);
        grass.setMatrix(i, m);
      }
      grass.commit();
      c.scene.add(grass.object);
      const eye = lens(40, -171, 135, 596, -30, 95, 103);
      eye.rotateZ(-0.12);
      eye.updateMatrixWorld();
      c.setCamera(eye);
      if (has('side')) c.setLighting({ directional: [{ direction: [1, 0, -1], intensity: 3 }] });
      else c.setLighting({ ambient: [{ intensity: 0.3 }], directional: [{ direction: [0.6, -0.5, -0.6], intensity: 0.6, castShadow: true, shadowDistance: 5200 }] });
      return still(() => c.setLook({ tone: 'clip', ...(has('edge') ? { edge: { strength: 4, width: 3 } } : {}), ...(has('bevel') ? { bevel: { strength: 4, width: 3 } } : {}) }));
    }
    // 平视一块立着的方块：地面反光（water 时没有地面，铺水）
    if (name === 'mirror') {
      const floor = (await ctx.resources.block('test:cube_a', { shading: false })).single();
      floor.scale.set(6000, 100, 6000);
      floor.position.set(0, -50, 0);
      if (!has('water')) c.scene.add(floor);
      c.scene.add(at((await ctx.resources.block('test:cube_b', { shading: false })).single(), 0, 50, -50, 100));
      c.setCamera(lens(40, 0, 100, 1483.6, 0, 100, 0));
      c.setLighting({ ambient: [{ intensity: 0.5 }] });
      const sky = { top: 0xff0000, horizon: 0xff0000 };
      return still((t) => c.setLook({ tone: 'clip', time: t, sky, ...(has('none') ? {} : { reflection: has('water') ? { kind: 'water', ripple: has('still') ? 0 : 0.3 } : { kind: 'ground', amount: has('off') ? 0 : 2, roughness: has('rough') ? 0.5 : 0 } }) }));
    }
    // 描边：两块贴图不同的方块并排（一个平面），旁边一块转了 45°，竖棱正对镜头。正面都在 z = 100，1 单位 = 1 设计单位
    if (name === 'lines') {
      const [a, b] = [await ctx.resources.block('test:cube_a', { shading: false }), await ctx.resources.block('test:cube_b', { shading: false })];
      const turned = at(a.single(), 500, 0, 100 - 100 * Math.SQRT2, 200);
      turned.rotation.y = Math.PI / 4;
      c.scene.add(at(a.single(), -100, 0, 0, 200), at(b.single(), 100, 0, 0, 200), turned);
      if (has('card')) {
        const card = new ctx.THREE.Mesh(new ctx.THREE.PlaneGeometry(80, 80), new ctx.THREE.MeshBasicMaterial({ color: 0x0000ff }));
        card.position.set(0, 0, 100.5);
        c.scene.add(card);
      }
      c.setCamera(lens(40, 0, 0, 1583.6, 0, 0, 0));
      c.setLighting({ ambient: [{ intensity: 0.5 }] });
      return still(() => c.setLook({ tone: 'clip', ...(has('none') ? {} : { lines: { width: 40, color: 0x00ff00, amount: has('off') ? 0 : 1, silhouette: !has('nooutline'), crease: !has('nocrease'), material: !has('nomaterial') } }) }));
    }
    // 倒角：两块一样的方块并排（中间是接缝），旁边一块转了 45°，竖棱正对镜头。正面都在 z = 100，1 单位 = 1 设计单位
    if (name === 'bevel') {
      const block = await ctx.resources.block('test:cube_a', { shading: false });
      const turned = at(block.single(), 500, 0, 100 - 100 * Math.SQRT2, 200);
      turned.rotation.y = Math.PI / 4;
      c.scene.add(at(block.single(), -100, 0, 0, 200), at(block.single(), 100, 0, 0, 200), turned);
      // 挡在太阳前面的墙，在镜头后面
      if (has('blocked')) c.scene.add(at(block.single(), 0, 2600, 2600, 1800));
      c.setCamera(lens(40, 0, 0, 1583.6, 0, 0, 0));
      c.setLighting({ ambient: [{ intensity: 0.1 }], ...(has('dim') ? {} : { directional: [{ direction: [0, -1, -1], intensity: 1, castShadow: true, shadowDistance: 6000 }] }) });
      return still(() => c.setLook({ tone: 'clip', ...(has('none') ? {} : { bevel: { width: 20, strength: has('off') ? 0 : 1 } }) }));
    }
    // 人物的倒角：两腿张开、前后错开，腿和上身之间有一条很窄的缝。脚在 y = −200，一格 300
    if (name === 'bevelfigure') {
      const hero = await ctx.resources.player(null);
      hero.setPose({ parts: { rightLeg: { x: 8, z: 6 }, leftLeg: { z: -6 } } });
      const body = at(hero.object, 0, -200, 0, 300);
      body.rotation.y = 0.3;
      c.scene.add(body);
      c.setCamera(lens(40, 0, 0, 1583.6, 0, 0, 0));
      c.setLighting({ ambient: [{ intensity: 0.3 }], directional: [{ direction: [0.5, -0.5, -1], intensity: 0.5 }] });
      return still(() => c.setLook({ tone: 'clip', ...(has('none') ? {} : { bevel: { width: 6, strength: 1 } }) }));
    }
    // 描边：两种方块拼的一面墙前面站一只悦灵；leaf 是一块树叶（inst 用实例化的画）
    if (name === 'linelayers') {
      if (has('leaf')) {
        const leaf = await ctx.resources.block('test:leaf', { shading: false });
        if (has('inst')) {
          const batch = leaf.instanced(1);
          batch.setMatrix(0, new ctx.THREE.Matrix4());
          batch.commit();
          c.scene.add(at(batch.object, 0, 0, 0, 600));
        } else c.scene.add(at(leaf.single(), 0, 0, 0, 600));
      } else {
        const [a, b] = [await ctx.resources.block('test:cube_a', { shading: false }), await ctx.resources.block('test:cube_b', { shading: false })];
        c.scene.add(at(a.single(), -400, 0, -500, 800), at(b.single(), 400, 0, -500, 800));
        if (!has('empty')) c.scene.add(at((await ctx.resources.entity('minecraft:allay')).object, 0, -150, 200, 500));
      }
      c.setCamera(lens(40, 0, 0, 1583.6, 0, 0, 0));
      c.setLighting({ ambient: [{ intensity: 0.5 }] });
      return still(() => c.setLook({ tone: 'clip', lines: { width: 20, color: 0x00ff00, silhouette: !has('nooutline'), crease: false, material: !has('nomaterial') } }));
    }
    // 地板上立着一块方块，只有环境光
    if (name === 'corner') {
      const block = await ctx.resources.block('test:cube_a', { shading: false });
      const floor = at(block.single(), 0, -50, 0, 1);
      floor.scale.set(4000, 100, 4000);
      c.scene.add(floor, at(block.single(), 0, 100, 0, 200));
      c.setCamera(lens(40, 0, 700, 1000, 0, 50, 0));
      c.setLighting({ ambient: [{ intensity: 1 }] });
      c.setLook({ tone: 'clip', ...(has('off') ? {} : { occlusion: { strength: 1, radius: 60 } }) });
      return still();
    }
    // 太阳在方块背后；blocked 时太阳和方块之间有一堵墙
    if (name === 'edge') {
      const block = await plain();
      if (has('blocked')) c.scene.add(at(block.single(), 0, 0, -1500, 1600));
      c.setLighting({ ambient: [{ intensity: 0.2 }], directional: [{ direction: [0, -0.2, 1], intensity: 3, castShadow: true, shadowDistance: 3000 }] });
      c.setLook({ tone: 'clip', ...(has('off') ? {} : { edge: { strength: 1, width: 20 } }) });
      return still();
    }
    // 一颗钻石和一块方块，光从镜头这边照过去
    if (name === 'shine') {
      if (has('block')) await plain();
      else c.scene.add(at((await ctx.resources.item('minecraft:diamond')).single({ shading: false, glint: false }), 0, 0, 0, 400));
      c.setCamera(lens(40, 0, 0, 1000, 0, 0, 0));
      c.setLighting({ ambient: [{ intensity: 0.2 }], directional: [{ direction: [0, 0, -1], intensity: 0.4 }] });
      c.setLook({ tone: 'clip', ...(has('off') ? {} : { shine: 1 }) });
      return still();
    }
    // 太阳在左边的画面外：左边的天空换成 glowColor
    if (name === 'sunside') {
      c.setCamera(lens(90, 0, 0, 1000, 0, 0, 0));
      c.setLighting({ directional: [{ direction: [1, 0, -0.4], intensity: 1 }] });
      c.setLook({ tone: 'clip', sky: { top: 0x4050a0, horizon: 0x4050a0, sunGlow: 1, ...(has('off') ? {} : { glowColor: 0xffc060, glowSize: 0.5 }) } });
      return still();
    }
    // 交给光影画：近处一块方块（half 时半透明），后面一面墙只占左边大半，右边是空的；open 时没有墙
    if (name === 'pack') {
      const cube = await ctx.resources.block('test:cube_b', { shading: false });
      const batch = has('fade') ? cube.instanced(1) : null;
      batch?.setMatrix(0, new ctx.THREE.Matrix4());
      batch?.setOpacity(0, 0.5);
      const near = batch ? batch.object : cube.single();
      const wall = (await ctx.resources.block('test:cube_a', { shading: false })).single();
      at(near, 0, 0, 0, 400);
      at(wall, -900, 0, -3000, 1);
      wall.scale.set(5000, 6000, 100);
      c.scene.add(near);
      if (!has('open')) c.scene.add(wall);
      if (has('half')) c.setSurface(near, { opacity: 0.5 });
      c.setCamera(lens(40, 0, 0, 1500, 0, 0, 0));
      c.setLighting({ ambient: [{ intensity: 0.3 }], directional: [{ direction: [0.3, -0.5, -1], intensity: 1, castShadow: true, shadowDistance: 6000 }], point: [{ position: [0, 300, 300], range: 900, intensity: 1, castShadow: true }] });
      const sky = { top: 0x2040a0, horizon: 0xe08040, ground: 0x203010, ...(has('sun') ? { sunSize: 20, sunGlow: 2, glowColor: 0xff0000 } : {}) };
      return still((t) =>
        c.setLook({
          ...(has('sky') ? { sky } : {}),
          ...(has('own') ? { fog: { amount: 1, color: 0x8060c0, near: 100, far: 2000 }, occlusion: { strength: 4, radius: 300 }, edge: { strength: 8, width: 20 }, shine: 4 } : {}),
          ...(has('focus') ? { focus: { distance: 1300, aperture: 96 } } : {}),
          ...(has('bloom') ? { bloom: { strength: 2, threshold: 0.1, radius: 0.8 } } : {}),
          ...(has('motes') ? { time: t, motes: { brightness: 2, count: 300, size: 6, spread: 2000, drift: [60, 20, 0] } } : {}),
          ...(has('warm') ? { warmth: 1 } : {}),
          ...(has('vignette') ? { vignette: 1 } : {}),
          exposure: has('dark') ? -1 : 0,
        }),
      );
    }
    // 附魔光效：亮处和暗处各一件
    if (name === 'glint') {
      const item = async (enchanted, x) => {
        const o = at((await ctx.resources.item('minecraft:diamond')).single({ shading: false, glint: enchanted }), x, 0, 0, 400);
        c.scene.add(o);
      };
      await item(!has('plain'), 0);
      c.setLighting({ ambient: [{ intensity: has('dark') ? 0.02 : 1 }] });
      return still();
    }

    // 模仿参考图的逆光黄昏：近处一个角色站在方块上，右边一座塔，远处树和屋顶，太阳在塔的左边
    if (name === 'dusk') {
      const S = 80;
      const W = 64;
      const D = 80;
      const H = 34;
      const palette = ['air', 'test:grass', 'test:brick', 'test:plank', 'minecraft:glowstone', 'test:leaf', 'test:half'];
      const blocks = new Uint8Array(W * D * H);
      const put = (x, y, z, v) => {
        if (x >= 0 && y >= 0 && z >= 0 && x < W && y < H && z < D) blocks[(y * D + z) * W + x] = v;
      };
      const rng = ctx.random('dusk');
      for (let z = 0; z < D; z++) for (let x = 0; x < W; x++) for (let y = 0; y < 2 + Math.round(1 + Math.sin(x * 0.21) + Math.cos(z * 0.16)); y++) put(x, y, z, 1);
      // 塔
      for (let y = 2; y < 30; y++) for (let z = 0; z < 7; z++) for (let x = 0; x < 7; x++) {
        const rim = y > 13 && y < 17;
        const edge = x === 0 || z === 0 || x === 6 || z === 6;
        if (edge && !(x === 3 && z === 6 && (y === 8 || y === 9 || y === 21 || y === 22))) put(43 + x, y, 44 + z, 2);
        if (rim) for (const [dx, dz] of [[-1, 0], [1, 0], [0, -1], [0, 1]]) put(43 + x + dx, y - 1, 44 + z + dz, 3);
      }
      // 屋顶和树
      for (const [hx, hz, r] of [[8, 40, 6], [20, 26, 5], [32, 20, 6], [6, 20, 5], [52, 24, 5]])
        for (let k = 0; k < r; k++) for (let z = k; z < 2 * r - k; z++) for (let x = k; x < 2 * r - k; x++) put(hx + x, 3 + k, hz + z, 3);
      for (let i = 0; i < 16; i++) {
        const tx = 3 + Math.floor(rng.next() * (W - 6));
        const tz = 6 + Math.floor(rng.next() * 30);
        const h = 5 + Math.floor(rng.next() * 6);
        for (let y = 3; y < h; y++) put(tx, y, tz, 3);
        for (let y = 0; y < 5; y++) for (let z = -2; z <= 2; z++) for (let x = -2; x <= 2; x++) if (Math.abs(x) + Math.abs(z) + y < 6) put(tx + x, h + y, tz + z, 5);
      }
      for (let z = 60; z < 70; z++) for (let x = 14; x < 44; x++) put(x, 5, z, 3);
      for (let z = 63; z < 66; z++) for (let x = 27; x < 30; x++) put(x, 6, z, 2);
      const town = (await ctx.resources.buildStructure({ size: [W, H, D], palette, blocks }, { shading: false, luminance: true })).mesh();
      at(town.object, -28.5 * S, -7 * S, -64.5 * S, S);
      const hero = await ctx.resources.player(null);
      at(hero.object, 0, 0, 0, S * 1.05);
      hero.object.rotation.y = -0.25;
      const sword = at((await ctx.resources.item('minecraft:diamond')).single({ shading: false, glint: true }), 1.35 * S, 0.5 * S, 0.3 * S, S * 1.5);
      sword.rotation.set(0.3, -0.5, -2.2);
      c.scene.add(town.object, hero.object, sword);
      const camera = lens(42, -0.5 * S, 0.6 * S, 4.6 * S, 0.9 * S, 1.75 * S, 0);
      c.setCamera(camera);
      const sun = [0.36, 0.2, -1];
      const n = Math.hypot(...sun);
      c.setLighting({
        ambient: [{ color: 0x8a78c8, intensity: 0.55 }],
        directional: [
          { direction: sun.map((v) => -v / n), color: 0xffb070, intensity: 2.6, castShadow: true, shadowDistance: 5000 },
          { direction: [-0.3, 0.55, -0.8], color: 0xd08a70, intensity: 0.35 },
          { direction: [0.8, -0.5, -0.1], color: 0x9a80ff, intensity: 0.35 },
        ],
        // 一排路灯：lamps 不投影子，lampshadows 投
        point: has('lamps') || has('lampshadows') ? [0, 1, 2, 3, 4, 5].map((i) => ({ position: [(i - 2) * 3 * S, 1.5 * S, (1 - i) * 2 * S], range: 9 * S, color: 0xffc080, intensity: 2, castShadow: has('lampshadows') })) : [],
      });
      const look = {
        time: 0,
        sky: { top: 0x7a6ea8, horizon: 0xf0b088, ground: 0x9a6a58, sunSize: 1.3, sunGlow: 0.9, clouds: 0.5, cloudColor: 0xf0c0b0, cloudStyle: has('blocky') ? 'blocky' : 'soft', cloudShift: [0.4, 0.2] },
        fog: { amount: 0.92, near: 300, far: 6500, scatter: 0.5, height: 1800, base: -200 },
        focus: { distance: 5 * S, aperture: 7 },
        bloom: { strength: 0.5, threshold: 0.95, radius: 0.75 },
        motes: { brightness: 5, count: 260, size: 2.4, spread: 1700, color: 0xffd9a0, drift: [16, 10, 6] },
        exposure: 0.1,
        warmth: 0.05,
        vignette: 0.35,
      };
      for (const k of ['sky', 'fog', 'focus', 'bloom', 'motes']) if (has(`no${k}`)) delete look[k];
      if (has('surf')) Object.assign(look, { occlusion: { strength: 1.2, radius: 60 }, edge: { strength: 1, width: 3 }, shine: 1 });
      if (has('fade')) c.setSurface(hero.object, { opacity: 0.5 });
      if (has('fades')) for (const [i, o] of [hero.object, sword, town.object].entries()) c.setSurface(o, { opacity: 0.4 + i * 0.2 });
      if (!has('raw')) c.setLook(look);
      return still((t) => {
        look.time = t;
        camera.position.x = (-0.5 + t * 0.6) * S;
        camera.lookAt(0.9 * S, 1.75 * S, 0);
        camera.updateMatrixWorld();
        if (!has('raw')) c.setLook(look);
      });
    }
    throw new Error(`unknown scenario ${name}`);
  },
};
