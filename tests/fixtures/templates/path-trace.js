// 高质量渲染（docs/path-tracing.md）的测试场景，tests/engine/path-trace.spec.ts 用。方块、贴图都是 tests/engine/harness/fake-resources.ts 里拼出来的。
export default {
  async setup(ctx) {
    const { scene, THREE } = ctx;
    const [name, ...flags] = String(ctx.params.scenario || '').split(' ');
    const c = ctx.compositions.create({ lighting: true });
    scene.add(c.object);
    const camera = ctx.createStageCamera({ fov: 40 });
    camera.position.set(0, 500, 1400);
    camera.lookAt(0, 60, 0);
    camera.updateMatrixWorld();
    c.setCamera(camera);

    // 地上一个方块，太阳从左前上方来，影子落在右边；前面浮着一张没有登记灯光的卡片
    const block = await ctx.resources.block('test:cube_a', { shading: false });
    const floor = block.single();
    floor.scale.set(900, 40, 900);
    floor.position.set(0, -20, 0);
    const box = block.single();
    box.scale.setScalar(200);
    box.position.set(-100, 100, 0);
    c.scene.add(floor, box);
    if (name === 'box') {
      const card = new THREE.Mesh(new THREE.PlaneGeometry(160, 100), new THREE.MeshBasicMaterial({ color: 0x20c040 }));
      card.position.set(-250, 90, 420);
      c.scene.add(card);
    }
    // 身上叠着发光层的生物，正对镜头
    if (name === 'warden') {
      const warden = await ctx.resources.entity('minecraft:warden');
      warden.object.scale.setScalar(200);
      warden.object.position.set(180, 0, 300);
      c.scene.add(warden.object);
    }
    // 没有追踪的一片绿，竖在反光面上方
    if (flags.includes('sign')) {
      const sign = new THREE.Mesh(new THREE.PlaneGeometry(160, 120), new THREE.MeshBasicMaterial({ color: 0x00ff00 }));
      sign.position.set(250, 160, -200);
      c.scene.add(sign);
    }
    // 没有追踪的一片暗紫，挡住天空，下半截在水面以下
    if (flags.includes('dip')) {
      const dip = new THREE.Mesh(new THREE.PlaneGeometry(200, 160), new THREE.MeshBasicMaterial({ color: 0x600060 }));
      dip.position.set(250, 70, -200);
      c.scene.add(dip);
    }
    if (flags.includes('dusk')) c.setLook({ sky: { top: 0x80b0ff, horizon: 0xa0c0ff, ground: 0x6080a0 } });
    // 特效那样的半透明片，都写深度：三片前后叠在天上，一片绿的躲在方块后面
    if (name === 'smoke') {
      const pane = (size, color, opacity, at) => {
        const m = new THREE.Mesh(new THREE.PlaneGeometry(size, size), new THREE.MeshBasicMaterial({ color, opacity, transparent: true, depthWrite: true }));
        m.quaternion.copy(camera.quaternion);
        m.position.copy(at);
        c.scene.add(m);
      };
      for (let i = 0; i < 3; i++) pane(120, 0xffffff, 0.5, new THREE.Vector3(0, 300, -1000 - i * 20).applyMatrix4(camera.matrixWorld));
      pane(40, 0x00ff00, 1, new THREE.Vector3(-120, 20, -280));
    }
    if (name !== 'flat') c.setLighting({ ambient: [{ color: 0x8090c0, intensity: 0.5 }], directional: [{ direction: [0.7, -0.8, -0.2], color: 0xffe0b0, intensity: 2.2, castShadow: true, shadowDistance: 3000 }] });
    // 换成聚光灯、面光：和实时画的比亮度
    if (name === 'spot') c.setLighting({ spot: [{ position: [100, 700, 300], direction: [-0.2, -1, -0.3], range: 2400, angle: 50, softness: 0.4, color: 0xffe0b0, intensity: 1, castShadow: true }] });
    if (name === 'area') c.setLighting({ area: [{ position: [300, 500, 100], direction: [-0.4, -1, 0], right: [0, 0, 1], width: 500, height: 400, color: 0xffe0b0, intensity: 2, castShadow: true }] });
    // 地面当镜子；水漫过方块的下半截
    if (name === 'gloss') c.setLook({ reflection: { kind: 'ground', amount: 1.4, roughness: 0.1 } });
    if (name === 'water') c.setLook({ reflection: { kind: 'water', height: 60, ripple: 0, clarity: 100 } });
    if (name === 'lines') c.setLook({ lines: { width: 12, color: 0x000000 } });
    // 三层雾，方块在中间那一层
    if (name === 'foglayers') c.setLook({ sky: { top: 0x3060c0, horizon: 0x80b0d0 }, fog: { amount: 1, near: 600, far: 4000, layers: { near: { color: 0x7fb8b0, distance: 400, amount: 0.3 }, mid: { color: 0x40d0b0, distance: 900, amount: 0.9 }, far: { color: 0xc4eae4 } } }, ...(flags.includes('blur') ? { focus: { distance: 1400, aperture: 8 } } : {}) });
    // 侧面来的聚光灯，穿过方块上方的空中
    if (name === 'shafts') {
      c.setLighting({ ambient: [{ intensity: 0.3 }], spot: [{ position: [-500, 500, 0], direction: [1, -0.45, 0], range: 2000, angle: 25, softness: 0.2, intensity: 4, castShadow: true }] });
      c.setLook({ ...(flags.includes('clear') ? {} : { sky: { top: 0x203040, horizon: 0x203040, ground: 0x203040 } }), shafts: { strength: flags.includes('off') ? 0 : 1.5, distance: 1000 }, ...(flags.includes('blur') ? { focus: { distance: 1400, aperture: 8 } } : {}) });
    }
    if (name === 'bevel') c.setLook({ bevel: { width: 12, strength: flags.includes('off') ? 0 : 2 } });
    if (flags.includes('sky')) c.setLook({ sky: { top: 0x3060c0, horizon: 0xf0a060, ground: 0x304020 }, fog: { amount: 0.5, near: 800, far: 6000 }, focus: { aperture: 3, distance: 1400 } });
    return { duration: 1, cutTime: null, update: (t) => { box.rotation.y = t; } };
  },
};
