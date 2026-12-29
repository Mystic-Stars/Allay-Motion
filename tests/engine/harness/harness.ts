// test:engine 的测试页：用应用里同一份 EngineHost（Worker、Comlink、看门狗）驱动引擎，
// 在页面里算好统计量再交给 Playwright，避免把整帧像素序列化回 Node。
import { glowFixture, glowTemplate, shaderFixture, shaderTemplate } from '../../fixtures/shader-pack';
import builtins from 'virtual:builtin-templates';
import alphaRects from '../../fixtures/templates/alpha-rects.js?raw';
import movingRect from '../../fixtures/templates/moving-rect.js?raw';
import randomInUpdate from '../../fixtures/templates/random-in-update.js?raw';
import hangUpdate from '../../fixtures/templates/hang-update.js?raw';
import usesImport from '../../fixtures/templates/uses-import.js?raw';
import escapeAttempts from '../../fixtures/templates/escape-attempts.js?raw';
import m2Features from '../../fixtures/templates/m2-features.js?raw';
import m6bFeatures from '../../fixtures/templates/m6b-features.js?raw';
import partialCover from '../../fixtures/templates/partial-cover.js?raw';
// 渲染目标稳定性探针：裸 WebGL2，不经过引擎（docs/reference/intel-igpu-rt-corruption/）
import rtProbeSource from '../../../docs/reference/intel-igpu-rt-corruption/rt-probe.js?raw';
import devSyntaxError from '../../fixtures/templates/dev/syntax-error.js?raw';
import devSetupThrows from '../../fixtures/templates/dev/setup-throws.js?raw';
import devUpdateThrows from '../../fixtures/templates/dev/update-throws.js?raw';
import devRandomUpdate from '../../fixtures/templates/dev/random-update.js?raw';
import devOrderDependent from '../../fixtures/templates/dev/order-dependent.js?raw';
import { EngineHost, type WatchdogTimeouts } from '../../../apps/desktop/src/renderer/engine-host/EngineHost';
import { mixOffline } from '../../../apps/desktop/src/renderer/audio/mix';
import { SoundBank } from '../../../apps/desktop/src/renderer/audio/sound-bank';
import { encodeWav } from '../../../apps/desktop/src/renderer/audio/wav';
import { ANIM_COLORS, FAKE_STAMP, fakeColor, fakeResolveResource, setFakeMissingTextures, setFakeModels, setFakeVanillaFont } from './fake-resources';
import { animationManifest, animationTemplateCode } from '../../../apps/desktop/src/shared/animation/compile';
import { AnimationDocSchema, newAnimationDoc } from '../../../apps/desktop/src/shared/animation/schema';
import { frameCount } from '../../../packages/engine/src/frames';
import { compositorHarness } from './compositor-harness';
import { templateLayerFrames } from './template-layers';
import { diagnosticOf, shaderIssueOf, TemplateManifestSchema, type AudioCue, type FrameQuality, type TemplateDiagnostic, type OutputSettings, type ParamValues, type TemplateManifest } from '../../../packages/template-sdk/src/index';

const fixture = (params: unknown[] = []) =>
  TemplateManifestSchema.parse({ formatVersion: 1, id: 'test.engine.fixture', version: '0.0.0', name: 'fixture', category: 'transition', params });

const T1_ID = 'allay.builtin.block-wipe';

/** 测试模板（源码 + manifest）。blockWipe 是内置的 T1，代码来自 pnpm templates:build 同一份打包函数 */
const SOURCES = {
  blockWipe: { code: builtins[T1_ID]!.code, manifest: TemplateManifestSchema.parse(builtins[T1_ID]!.manifest) },
  alphaRects: { code: alphaRects, manifest: fixture() },
  movingRect: { code: movingRect, manifest: fixture() },
  blurRect: {
    code: movingRect,
    manifest: fixture([
      { key: 'exposure', type: 'boolean', label: '曝光', default: true, controlsMotionBlur: true },
      { key: 'motionBlur', type: 'boolean', label: '未绑定', default: false },
    ]),
  },
  randomInUpdate: { code: randomInUpdate, manifest: fixture() },
  hangUpdate: { code: hangUpdate, manifest: fixture() },
  usesImport: { code: usesImport, manifest: fixture() },
  escapeAttempts: { code: escapeAttempts, manifest: fixture() },
  devSyntaxError: { code: devSyntaxError, manifest: fixture() },
  devSetupThrows: { code: devSetupThrows, manifest: fixture() },
  devUpdateThrows: { code: devUpdateThrows, manifest: fixture() },
  devRandomUpdate: { code: devRandomUpdate, manifest: fixture() },
  devOrderDependent: { code: devOrderDependent, manifest: fixture() },
  partialCover: { code: partialCover, manifest: fixture() },
  m2Features: {
    code: m2Features,
    manifest: fixture([
      { key: 'scenario', type: 'text', label: 'scenario', default: '' },
      { key: 'text', type: 'text', label: 'text', default: 'AB' },
      { key: 'font', type: 'font', label: 'font', default: { family: 'minecraft:default' } },
    ]),
  },
  m6bFeatures: {
    code: m6bFeatures,
    manifest: fixture([
      { key: 'scenario', type: 'text', label: 'scenario', default: '' },
      { key: 'block', type: 'text', label: 'block', default: 'minecraft:stone' },
      { key: 'face', type: 'text', label: 'face', default: 'south' },
      { key: 'seed', type: 'seed', label: 'seed', default: 1 },
    ]),
  },
} satisfies Record<string, { code: string; manifest: TemplateManifest }>;
export type TemplateName = keyof typeof SOURCES;

/** 测试模板的名字，或内置模板的 id */
export type TemplateKey = TemplateName | (string & {});

function sourceOf(key: TemplateKey): { code: string; manifest: TemplateManifest } {
  if (Object.hasOwn(SOURCES, key)) return SOURCES[key as TemplateName];
  const b = builtins[key];
  if (!b) throw new Error(`unknown template ${key}`);
  return { code: b.code, manifest: TemplateManifestSchema.parse(b.manifest) };
}

async function exportEngine(name: TemplateKey, output: OutputSettings, params: ParamValues = {}, timeouts?: Partial<WatchdogTimeouts>) {
  const { code, manifest } = sourceOf(name);
  const host = await EngineHost.create({ mode: 'export', resolveResource: fakeResolveResource, strictDeterminism: true, timeouts });
  const loaded = await host.load({ manifest, code, params, output, resourceStamp: FAKE_STAMP });
  return { host, loaded };
}

function alphaOf(buf: Uint8Array): { min: number; max: number } {
  let min = 255;
  let max = 0;
  for (let k = 3; k < buf.length; k += 4) {
    if (buf[k]! < min) min = buf[k]!;
    if (buf[k]! > max) max = buf[k]!;
  }
  return { min, max };
}

/**
 * 剪辑点那一帧里没盖满（alpha < 255）的像素：数量和前 24 个的位置（docs/decisions.md M8：软件渲染下剪辑点 alpha 254 的诊断，
 * 看它们是方块接缝上的边缘像素还是方块内部）
 */
function belowOpaque(buf: Uint8Array, width: number): { below: number; samples: [number, number, number][] } {
  let below = 0;
  const samples: [number, number, number][] = [];
  for (let k = 3; k < buf.length; k += 4) {
    if (buf[k]! >= 255) continue;
    below++;
    if (samples.length < 24) {
      const p = (k - 3) / 4;
      samples.push([p % width, Math.floor(p / width), buf[k]!]);
    }
  }
  return { below, samples };
}

function toBase64(bytes: Uint8Array): string {
  let s = '';
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(s);
}

async function sha256(bytes: Uint8Array<ArrayBuffer>): Promise<string> {
  const d = new Uint8Array(await crypto.subtle.digest('SHA-256', bytes));
  return Array.from(d, (b) => b.toString(16).padStart(2, '0')).join('');
}

function px(buf: Uint8Array, width: number, x: number, y: number): number[] {
  const o = (y * width + x) * 4;
  return [buf[o]!, buf[o + 1]!, buf[o + 2]!, buf[o + 3]!];
}

/** 确定性的洗牌（不用 Math.random，测试本身也要可复现） */
function shuffled(n: number): number[] {
  const order = Array.from({ length: n }, (_, i) => i);
  let s = 12345;
  for (let i = n - 1; i > 0; i--) {
    s = (Math.imul(s, 1103515245) + 12345) >>> 0;
    const j = s % (i + 1);
    [order[i], order[j]] = [order[j]!, order[i]!];
  }
  return order;
}

/** 抽样选取用于跨 Worker 确定性比对的代表帧索引（覆盖首帧、出入段、剪辑点/中点、末帧） */
function pickSampleIndices(total: number, cutIndex: number | null, count: number): number[] {
  if (total <= 0) return [];
  if (count <= 0 || count >= total) return Array.from({ length: total }, (_, i) => i);
  const last = total - 1;
  const set = new Set<number>([0, last]);
  if (cutIndex !== null) set.add(Math.min(last, Math.max(0, cutIndex)));
  else set.add(Math.round(last / 2));
  for (const frac of [0.05, 0.25, 0.75, 0.95]) {
    if (set.size >= count) break;
    set.add(Math.min(last, Math.max(0, Math.round(last * frac))));
  }
  for (let i = 1; set.size < count && i < count; i++) {
    set.add(Math.min(last, Math.max(0, Math.round((last * i) / (count - 1)))));
  }
  return [...set].sort((a, b) => a - b);
}

/** rt-probe.js 的结果 */
interface RtProbeResult {
  renderer: string;
  frames: number;
  bad: number;
  distinct: number;
  ms: number;
  events: { frame: number; count: number; pixels: number; sample: { x: number; y: number; expected: number[]; got: number[] } | null }[];
  glError: number;
  errors: string[];
  calls: number;
}

const harness = {
  /** 光影自己的天空：只有几何程序的小光影，天空、地平线、太阳各写一种颜色 */
  async shaderSky() {
    const host = await EngineHost.create({ mode: 'export', resolveResource: fakeResolveResource, strictDeterminism: true });
    const vertex = '#version 120\nvarying vec4 c;\nvoid main(){c=gl_Color;gl_Position=ftransform();}';
    const shader = (sky: boolean | undefined, start: number) => ({
      settings: { enabled: true, packId: 'c'.repeat(64), name: 'Sky', options: {}, worldTime: { start, speed: 0 }, ...(sky === undefined ? {} : { sky }) },
      data: {
        mcVersion: 12101, textures: {}, files: {
          'gbuffers_skybasic.vsh': vertex,
          'gbuffers_skybasic.fsh': '#version 120\nuniform int renderStage;\nvarying vec4 c;\nvoid main(){gl_FragData[0]=vec4(renderStage==MC_RENDER_STAGE_SKY?c.rgb:vec3(0.),1.);}',
          'gbuffers_skytextured.vsh': vertex,
          'gbuffers_skytextured.fsh': '#version 120\nuniform int renderStage;\nvoid main(){gl_FragData[0]=renderStage==MC_RENDER_STAGE_SUN?vec4(1.,-1.,-1.,1.):vec4(0.,0.,0.,1.);}',
          'gbuffers_terrain.vsh': vertex,
          'gbuffers_terrain.fsh': '#version 120\nvarying vec4 c;\nvoid main(){gl_FragData[0]=vec4(0.,1.,0.,c.a);}',
        },
      },
    });
    // 前半段没有方块；后半段中间有一块。镜头平视，画面上半是天空，下半是地平线以下
    const code = `export default { setup(ctx) {
      const T=ctx.THREE; const cam=new T.PerspectiveCamera(60,1,1,10000); cam.position.set(0,0,600);
      const box=new T.Mesh(new T.BoxGeometry(100,100,100),new T.MeshBasicMaterial({color:0xffffff}));
      ctx.setShaderLayer(box,'terrain','minecraft:stone'); ctx.scene.add(box); ctx.setCamera(cam);
      return {duration:1,update(t){box.visible=t>=.5; cam.rotation.x=t>=.9?Math.PI/2:0;}};
    }}`;
    const request = { code, manifest: fixture(), params: {}, output: { width: 108, height: 108, fps: 20 }, resourceStamp: FAKE_STAMP };
    const frame = (i: number) => host.renderFrame(i, { subframes: 1, shutterAngle: 180 });
    const pixel = (f: Uint8Array, x: number, y: number) => Array.from(f.slice((y * 108 + x) * 4, (y * 108 + x + 1) * 4));
    try {
      await host.load({ ...request, shader: shader(undefined, 6000) });
      const off = await frame(12);
      const { shaderIssue } = await host.load({ ...request, shader: shader(true, 6000) });
      const on = await frame(12);
      const hash = await sha256(on);
      const empty = await frame(4), zenith = await frame(19);
      const repeated = await sha256(await frame(12));
      await host.load({ ...request, shader: shader(true, 18000) });
      const night = await frame(12);
      return {
        shaderIssue, same: hash === repeated, off: [pixel(off, 54, 54), pixel(off, 54, 8)],
        on: [pixel(on, 54, 54), pixel(on, 54, 8), pixel(on, 54, 100)], empty: [pixel(empty, 54, 54), pixel(empty, 54, 8)],
        sun: pixel(zenith, 54, 54), night: pixel(night, 54, 8), opaque: on.every((v, i) => i % 4 !== 3 || v === 255),
      };
    } finally { host.dispose(); }
  },
  async shaderPasses(benchmark: boolean) {
    const canvas = document.createElement('canvas');
    const preview = await EngineHost.create({ mode: 'preview', canvas, resolveResource: fakeResolveResource });
    const logs: string[] = [];
    const host = await EngineHost.create({ mode: 'export', resolveResource: fakeResolveResource, strictDeterminism: true, log: (_level, text) => logs.push(text) });
    const output = { width: 108, height: 108, fps: 20 };
    const shader = shaderFixture();
    const request = { code: shaderTemplate, manifest: fixture(), params: {}, output, resourceStamp: FAKE_STAMP };
    const pixel = (frame: Uint8Array, x = 54, y = 54) => Array.from(frame.slice((y * 108 + x) * 4, (y * 108 + x + 1) * 4));
    const frame = (i: number, subframes = 1) => host.renderFrame(i, { subframes, shutterAngle: 180 });
    const thumbnail = async () => {
      const bitmap = await host.renderThumbnail({ kind: 'block', id: 'minecraft:stone', size: 64, resourceStamp: FAKE_STAMP });
      const ctx = new OffscreenCanvas(64, 64).getContext('2d')!;
      ctx.drawImage(bitmap, 0, 0);
      bitmap.close();
      return sha256(new Uint8Array(ctx.getImageData(0, 0, 64, 64).data.buffer));
    };
    try {
      const plainThumb = await thumbnail();
      const always = shaderFixture();
      delete always.settings.interval;
      await host.load({ ...request, shader: always });
      const sameThumb = plainThumb === await thumbnail();
      const { warnings } = await host.load({ ...request, shader });
      const center = await frame(10);
      const hashes = await Promise.all([sha256(center), sha256(await frame(10, 8))]);
      for (const i of [18, 15, 9, 7, 3, 14, 5, 0]) await frame(i, 4);
      const repeated = [await sha256(await frame(10)), await sha256(await frame(10, 8))];
      await preview.resize(108, 108);
      await preview.load({ ...request, shader });
      const p = await preview.readPreview(.5);
      const { settings } = shader;
      await preview.setShader({ ...settings, worldTime: { start: 6000, speed: 0 } });
      const fixed = pixel(await preview.readPreview(.5));
      await preview.setShader({ ...settings, interval: { from: 0, to: .4 } });
      const excluded = pixel(await preview.readPreview(.5));
      await preview.setShader({ ...settings, enabled: false });
      const disabled = pixel(await preview.readPreview(.5));
      await preview.setShader(settings);
      await preview.setParams({});
      const resumed = await sha256(await preview.readPreview(.5)) === await sha256(p);
      let fps: number | undefined;
      if (benchmark) {
        await preview.resize(960, 540);
        await preview.readPreview(.5);
        const start = performance.now();
        for (let i = 0; i < 29; i++) await preview.render(.3 + i / 100);
        // 最后一帧回读，计入 GPU 执行时间。
        await preview.readPreview(.6);
        fps = 30000 / (performance.now() - start);
      }
      const edges = [pixel(await frame(4)), pixel(await frame(5)), pixel(await frame(15)), pixel(await frame(16))];
      const lamp = shaderFixture();
      lamp.settings.packId = 'b'.repeat(64);
      lamp.data.files = {
        'gbuffers_terrain.vsh': `#version 120
varying vec2 lm;
void main(){lm=(gl_TextureMatrix[1]*gl_MultiTexCoord1).xy;gl_Position=ftransform();}`,
        'gbuffers_terrain.fsh': `#version 120
varying vec2 lm;
void main(){gl_FragColor=vec4(lm,0.,1.);}`,
      };
      const lightRequest = { ...request, code: request.code.replace('720,720', '2,2').replace('t*800-400', '0').replace('ctx.scene.add(plane,label);', 'ctx.camera.zoom=360;ctx.camera.updateProjectionMatrix();ctx.scene.add(plane);'), shader: lamp };
      warnings.push(...(await host.load(lightRequest)).warnings);
      const light = [pixel(await frame(5)), pixel(await frame(15))];
      lamp.settings.packId = '9'.repeat(64);
      lamp.data.files['gbuffers_terrain.vsh'] = lamp.data.files['gbuffers_terrain.vsh']!.replace('ftransform()', 'vec4(gl_Vertex.xy*.5,0.,1.)');
      await host.load(lightRequest);
      const vertexLight = [pixel(await frame(5)), pixel(await frame(15))];
      const batch = shaderFixture();
      batch.settings.packId = 'c'.repeat(64);
      batch.data.files = {
        'gbuffers_terrain.vsh': `#version 120
varying vec2 coord; varying vec4 tint;
void main(){coord=gl_MultiTexCoord0.xy; tint=gl_Color; gl_Position=ftransform();}`,
        'gbuffers_terrain.fsh': `#version 120
uniform sampler2D texture; varying vec2 coord; varying vec4 tint;
void main(){gl_FragColor=vec4(texture2D(texture,coord).rg*tint.rg,tint.a,1.);}`,
      };
      const batchCode = `export default { setup(ctx) {
        const T=ctx.THREE;
        const map=new T.DataTexture(new Uint8Array([255,0,0,255,0,255,0,255]),2,1);
        map.needsUpdate=true; map.repeat.x=.5;
        const plane=new T.InstancedMesh(new T.PlaneGeometry(720,720),new T.MeshBasicMaterial({map}),1);
        plane.setColorAt(0,new T.Color(.5,.25,1));
        plane.geometry.setAttribute('instanceOpacity',new T.InstancedBufferAttribute(new Float32Array([.5]),1));
        ctx.setShaderLayer(plane,'terrain');ctx.scene.add(plane);
        return {duration:1,update(t){map.offset.x=t>.5?.5:0;}};
      }}`;
      warnings.push(...(await host.load({ ...request, shader: batch, code: batchCode })).warnings);
      const instance = [pixel(await frame(5)), pixel(await frame(15)), pixel(await frame(5))];
      const bad = shaderFixture();
      bad.settings.packId = 'd'.repeat(64);
      bad.data.files['final.fsh'] = `#version 120
void main(){invalid code;}`;
      const failed = await host.load({ ...request, shader: bad });
      const rejectFrame = async (i: number) => {
        try { await frame(i, 4); return undefined; } catch (error) { return shaderIssueOf(error)?.code; }
      };
      const invalidExport = await rejectFrame(10);
      await preview.resize(108, 108);
      await preview.load({ ...request, shader: bad });
      const fallback = pixel(await preview.readPreview(.5));
      bad.data.files['setup.csh'] = 'void main(){}';
      const unsupported = await host.load({ ...request, shader: bad });
      await host.load(request);
      const off = pixel(await frame(10));
      // 装载时的试画不包括手持物品，错误留到真正画到的那一刻
      const transient = shaderFixture();
      transient.settings.packId = 'e'.repeat(64);
      const files = transient.data.files;
      files['shaders.properties'] += '\nblend.gbuffers_hand=INVALID ONE';
      for (const ext of ['fsh', 'vsh']) files[`gbuffers_hand.${ext}`] = files[`gbuffers_basic.${ext}`]!;
      const dynamic = request.code.replace('update(t){', `update(t){ctx.setShaderLayer(plane,t>.55?'hand':'terrain','minecraft:example');`);
      const initialLogs = [...logs];
      await host.load({ ...request, code: dynamic, shader: transient });
      const transientExport = await rejectFrame(12);
      await preview.load({ ...request, code: dynamic, shader: transient });
      const transientIssue = (await preview.render(.6)).shaderIssue?.code;
      const transientFallback = pixel(await preview.readPreview(.6));
      const recovered = await sha256(await preview.readPreview(.5)) === await sha256(p);
      const missing = { settings, data: null };
      const missingIssue = (await host.load({ ...request, shader: missing })).shaderIssue?.code;
      const missingExport = await rejectFrame(10);
      const readSettings = request.code.replace('plane.position.y=t*800-400;', `
        const s=ctx.getShaderScene();
        if(s.packId||s.options||s.name||s.files||s.data)throw Error('unexpected shader fields');
        s.light.position[0]=123;
        const cur=ctx.getShaderScene();
        plane.material.color.setRGB(cur.light.position[0],cur.worldTime.start/6000,cur.interval.to);
      `);
      const noPack = { settings: { ...settings, enabled: false, light: { position: [0,0,-3] as [number,number,number], level: 15 }, interval: {from:0,to:1} }, data: null };
      await host.load({ ...request, code: readSettings, shader: noPack });
      const publicSettings = pixel(await frame(10));
      // 无包时用实际受光材质验证点光源、颜色和闭区间，不依赖模板自行读取设定。
      const lit = lightRequest.code.replace('MeshBasicMaterial', 'MeshLambertMaterial');
      const lampOnly = { settings: { packId: '', name: '', enabled: false, options: {}, interval: { from: .5, to: .75 },
        light: { position: [0, 0, -4317] as [number, number, number], color: '#ff0000', level: 15 } }, data: null };
      await host.load({ ...request, code: lit, shader: lampOnly });
      const ordinaryLight = [pixel(await frame(10)), pixel(await frame(9)), pixel(await frame(10))];
      const back = request.code.replace('240,0,1', '240,0,-1');
      await host.load({ ...request, code: back, shader });
      const behind = pixel(await frame(10), 78);
      const glass = shaderFixture();
      glass.settings.packId = 'f'.repeat(64);
      glass.data.files = {
        'gbuffers_terrain.vsh': `#version 120
void main(){gl_FrontColor=gl_Color;gl_Position=ftransform();}`,
        'gbuffers_terrain.fsh': `#version 120
const vec4 colortex0ClearColor=vec4(0.,0.,1.,1.);
void main(){gl_FragColor=vec4(1.,.25,0.,gl_Color.a);}`,
      };
      await host.load({ ...request, shader: glass });
      const foreground = pixel(await frame(10));
      glass.settings.packId = '7'.repeat(64);
      glass.data.files['final.vsh'] = shader.data.files['final.vsh']!;
      glass.data.files['final.fsh'] = `#version 120
uniform sampler2D colortex0;
varying vec2 coord;
void main(){gl_FragColor=vec4(texture2D(colortex0,coord).rgb,1.);}`;
      await host.load({ ...request, shader: glass });
      const forcedAlpha = pixel(await frame(10));
      glass.settings.packId = '8'.repeat(64);
      glass.data.files['deferred.vsh'] = shader.data.files['deferred.vsh']!;
      glass.data.files['deferred.fsh'] = `#version 120
void main(){gl_FragColor=vec4(0.,0.,1.,1.);}`;
      await host.load({ ...request, code: request.code.replace("'terrain'", "'water'"), shader: glass });
      const water = pixel(await frame(10));
      return { fps, ordinaryLight, foreground, forcedAlpha, water, vertexLight, instance, sameThumb, fixed, excluded, disabled, resumed, transientFallback, transientIssue, recovered, invalidExport, transientExport, missingIssue, missingExport, publicSettings, behind, light, warnings, logs: initialLogs, hashes, repeated, pixel: pixel(center), overlay: pixel(center, 78), outside: pixel(center, 0, 0), preview: pixel(p), edges, failed: failed.shaderIssue, unsupported: unsupported.shaderIssue, fallback, off };
    } finally { preview.dispose(); host.dispose(); }
  },
  /** 透明导出时越出轮廓的光、高质量渲染（T-ENG-SHADER-11） */
  async shaderExport() {
    const canvas = document.createElement('canvas');
    const preview = await EngineHost.create({ mode: 'preview', canvas, resolveResource: fakeResolveResource });
    const host = await EngineHost.create({ mode: 'export', resolveResource: fakeResolveResource, strictDeterminism: true });
    const size = 96, shader = glowFixture();
    const request = { code: glowTemplate, manifest: fixture(), params: {}, output: { width: size, height: size, fps: 20 }, resourceStamp: FAKE_STAMP, shader };
    const pixel = (frame: Uint8Array, x: number, y: number) => Array.from(frame.slice((y * size + x) * 4, (y * size + x + 1) * 4));
    // 方块内部的噪点：红色的标准差
    const spread = (frame: Uint8Array) => {
      const values: number[] = [];
      for (let y = 36; y < 60; y++) for (let x = 36; x < 60; x++) values.push(frame[(y * size + x) * 4]!);
      const mean = values.reduce((a, b) => a + b) / values.length;
      return Math.sqrt(values.reduce((a, b) => a + (b - mean) ** 2, 0) / values.length);
    };
    const render = (i: number, mode: 'realtime' | 'high', subframes = 1) => host.renderFrame(i, { subframes, shutterAngle: 180, render: mode });
    try {
      await host.load(request);
      const realtime = await render(10, 'realtime'), high = await render(10, 'high');
      const first = [await sha256(realtime), await sha256(high), await sha256(await render(10, 'high', 4)), await sha256(await render(3, 'high'))];
      const again = [await sha256(await render(3, 'high')), await sha256(await render(10, 'high', 4)), await sha256(await render(10, 'high')), await sha256(await render(10, 'realtime'))].reverse();
      await preview.resize(size, size);
      await preview.load(request);
      const shown = await preview.readPreview(.5);
      const at = (frame: Uint8Array) => ({ glow: pixel(frame, 80, 48), empty: pixel(frame, 2, 2), solid: pixel(frame, 48, 48) });
      return { realtime: at(realtime), high: at(high), preview: at(shown), noise: [spread(realtime), spread(high)], first, again };
    } finally { preview.dispose(); host.dispose(); }
  },
  frameCount,
  // 离屏合成（compositor.spec.ts）
  ...compositorHarness,
  templateLayerFrames,
  /** 内置模板的 id 与 manifest */
  builtins: () => Object.fromEntries(Object.entries(builtins).map(([id, b]) => [id, b.manifest])),

  /**
   * 渲染目标稳定性探针（docs/decisions.md“Intel 核显上渲染目标偶发被写坏”）：几个 Worker 同时跑裸 WebGL2 的最小复现，
   * 同一个静止场景反复渲染，看读回的整帧是不是每次都一样。任何一个 Worker 的 distinct > 1 说明这块显卡（驱动）会写坏渲染目标。
   * 默认两个 Worker 并行：实测核显上单个 Worker 偶尔整整 1.5 秒一帧都不坏（另一个同时跑的 89 ms 就看到了）。
   */
  async rtProbe(options: { budgetMs?: number; stopAfter?: number; workers?: number } = {}) {
    const url = URL.createObjectURL(
      new Blob(
        [`${rtProbeSource}\nself.onmessage = (e) => { try { self.postMessage({ ok: true, r: self.allayRtProbe(e.data) }); } catch (err) { self.postMessage({ ok: false, error: String((err && err.stack) || err) }); } };`],
        { type: 'text/javascript' },
      ),
    );
    const one = () =>
      new Promise<RtProbeResult>((resolve, reject) => {
        const worker = new Worker(url);
        const done = (res: { ok: boolean; r?: RtProbeResult; error?: string }) => {
          worker.terminate();
          if (res.ok && res.r) resolve(res.r);
          else reject(new Error(`rt probe failed: ${res.error ?? 'no result'}`));
        };
        worker.onmessage = (e: MessageEvent<{ ok: boolean; r?: RtProbeResult; error?: string }>) => done(e.data);
        worker.onerror = (e) => done({ ok: false, error: e.message });
        worker.postMessage({ budgetMs: options.budgetMs, stopAfter: options.stopAfter });
      });
    try {
      const results = await Promise.all(Array.from({ length: Math.max(1, options.workers ?? 2) }, one));
      const unstable = results.find((r) => r.distinct > 1);
      return {
        ...(unstable ?? results[0]!),
        frames: results.reduce((n, r) => n + r.frames, 0),
        bad: results.reduce((n, r) => n + r.bad, 0),
        distinct: Math.max(...results.map((r) => r.distinct)),
        ms: Math.max(...results.map((r) => r.ms)),
        errors: results.flatMap((r) => r.errors),
        workers: results.map((r) => ({ frames: r.frames, bad: r.bad, distinct: r.distinct, ms: r.ms })),
      };
    } finally {
      URL.revokeObjectURL(url);
    }
  },

  /** 渲染器的名字（判断是不是软件渲染，T-TPL-5 的放宽，4.11） */
  gpu() {
    const gl = new OffscreenCanvas(1, 1).getContext('webgl2');
    if (!gl) return 'none';
    const ext = gl.getExtension('WEBGL_debug_renderer_info');
    return String(ext ? gl.getParameter(ext.UNMASKED_RENDERER_WEBGL) : gl.getParameter(gl.RENDERER));
  },

  /**
   * T-TPL-3/4：装载一个模板，返回 warnings、时长、剪辑点，首帧、剪辑点那一帧（round(cutTime × fps)）、末帧的 alpha 极值。
   * hashes 为真时另做 T-ENG-1：顺序渲染一遍、在另一个 Worker 里乱序渲染一遍，逐帧比较 SHA-256。
   * 传了 sample 时只抽样比较代表帧（并可降尺度），不把整段所有帧反复双 Worker 全量渲染（全量压力模式才不传 sample）。
   */
  async tplCheck(
    name: TemplateKey,
    output: OutputSettings,
    quality: FrameQuality,
    params: ParamValues,
    hashes: boolean,
    sample?: { frames: number; output?: OutputSettings; quality?: FrameQuality },
  ) {
    let primary: Awaited<ReturnType<typeof exportEngine>> | null = await exportEngine(name, output, params);
    let seqEngine: Awaited<ReturnType<typeof exportEngine>> | null = null;
    try {
      const { host, loaded } = primary;
      const total = frameCount(loaded.duration, output.fps);
      const cutIndex = loaded.cutTime === null ? null : Math.round(loaded.cutTime * output.fps);
      const first = alphaOf(await host.renderFrame(0, quality));
      const last = alphaOf(await host.renderFrame(total - 1, quality));
      const cutPixels = cutIndex === null ? null : await host.renderFrame(cutIndex, quality);
      const cut = cutPixels === null ? null : { ...alphaOf(cutPixels), ...belowOpaque(cutPixels, output.width) };
      let deterministic: boolean | null = null;
      let distinct = 0;
      let checkedFrames = 0;
      let mismatched: number[] = [];
      // 不一致时的诊断：两个 Worker 各重渲染一次，看是哪一边、差多少（docs/decisions.md M3“引擎里两处确定性问题”）
      const debug: unknown[] = [];
      if (hashes) {
        const detOutput = sample?.output ?? output;
        const detQuality = sample?.quality ?? quality;
        const sameSpec = detOutput.width === output.width && detOutput.height === output.height && detOutput.fps === output.fps;
        if (!sameSpec) {
          primary.host.dispose();
          primary = null;
          seqEngine = await exportEngine(name, detOutput, params);
        }
        const seqTarget = sameSpec ? primary! : seqEngine!;
        const detTotal = frameCount(seqTarget.loaded.duration, detOutput.fps);
        const detCut = seqTarget.loaded.cutTime === null ? null : Math.round(seqTarget.loaded.cutTime * detOutput.fps);
        const indices = sample ? pickSampleIndices(detTotal, detCut, sample.frames) : Array.from({ length: detTotal }, (_, i) => i);
        checkedFrames = indices.length;
        const seq: string[] = [];
        for (const frameIdx of indices) seq.push(await sha256(await seqTarget.host.renderFrame(frameIdx, detQuality)));
        const other = await exportEngine(name, detOutput, params);
        try {
          const shuf: string[] = new Array<string>(indices.length);
          for (const pos of shuffled(indices.length)) shuf[pos] = await sha256(await other.host.renderFrame(indices[pos]!, detQuality));
          mismatched = seq.flatMap((h, pos) => (h === shuf[pos] ? [] : [indices[pos]!]));
          for (let pos = 0; pos < indices.length; pos++) {
            if (seq[pos] === shuf[pos]) continue;
            const frameIdx = indices[pos]!;
            const a = await seqTarget.host.renderFrame(frameIdx, detQuality);
            const b = await other.host.renderFrame(frameIdx, detQuality);
            let diff = 0;
            let maxd = 0;
            let firstDiff = -1;
            // 两边再各渲染一次之后仍不同的像素：(x, y, 顺序那一边的 RGBA, 乱序那一边的 RGBA)，最多 4 个
            const pixels: [number, number, number[], number[]][] = [];
            for (let k = 0; k < a.length; k++) {
              const d = Math.abs(a[k]! - b[k]!);
              if (d) {
                diff++;
                if (firstDiff < 0) firstDiff = k;
                const p = k >> 2;
                if (pixels.length < 4 && (pixels.length === 0 || pixels[pixels.length - 1]![0] + pixels[pixels.length - 1]![1] * detOutput.width !== p)) {
                  pixels.push([p % detOutput.width, Math.floor(p / detOutput.width), Array.from(a.subarray(p * 4, p * 4 + 4)), Array.from(b.subarray(p * 4, p * 4 + 4))]);
                }
              }
              if (d > maxd) maxd = d;
            }
            debug.push({ i: frameIdx, seq: seq[pos]!.slice(0, 8), shuf: shuf[pos]!.slice(0, 8), again1: (await sha256(a)).slice(0, 8), again2: (await sha256(b)).slice(0, 8), diff, maxd, firstPixel: firstDiff >> 2, pixels });
          }
          deterministic = mismatched.length === 0;
        } finally {
          other.host.dispose();
        }
        distinct = new Set(seq).size;
      }
      return { warnings: loaded.warnings, duration: loaded.duration, cutTime: loaded.cutTime, cues: loaded.audioCues.length, total, checkedFrames, cutIndex, first, last, cut, deterministic, mismatched, distinct, debug };
    } finally {
      primary?.host.dispose();
      seqEngine?.host.dispose();
    }
  },

  /** T-TPL-5：0%、25%、cutTime、75%、100% 五帧（直通 alpha 的 RGBA8，base64） */
  async tplKeyFrames(name: TemplateKey, output: OutputSettings, quality: FrameQuality) {
    const { host, loaded } = await exportEngine(name, output);
    try {
      const last = frameCount(loaded.duration, output.fps) - 1;
      const cut = loaded.cutTime === null ? Math.round(last / 2) : Math.round(loaded.cutTime * output.fps);
      const indices = { p0: 0, p25: Math.round(last * 0.25), cut, p75: Math.round(last * 0.75), p100: last };
      const frames: Record<string, string> = {};
      for (const [k, i] of Object.entries(indices)) frames[k] = toBase64(await host.renderFrame(i, quality));
      return { indices, frames, warnings: loaded.warnings };
    } finally {
      host.dispose();
    }
  },
  /**
   * 候选片（tests/engine/candidate.spec.ts）：按帧号渲染连续的一段帧，返回原始 RGBA（直通 alpha）的 base64。
   * 一次只取一段，免得整片像素一次序列化回 Node。
   */
  async tplFrames(name: TemplateKey, output: OutputSettings, quality: FrameQuality, params: ParamValues, from: number, count: number) {
    const { host, loaded } = await exportEngine(name, output, params);
    try {
      const total = frameCount(loaded.duration, output.fps);
      const frames: string[] = [];
      for (let i = from; i < Math.min(total, from + count); i++) frames.push(toBase64(await host.renderFrame(i, quality)));
      return { total, frames, warnings: loaded.warnings };
    } finally {
      host.dispose();
    }
  },
  /** 同一 Worker、同一资源栈，先绘制带材质效果的模板，再换到共用物品的模板。 */
  async tplAfter(first: TemplateKey, next: TemplateKey, output: OutputSettings, quality: FrameQuality,
    params: ParamValues, before: number, after: number) {
    const { host, loaded } = await exportEngine(first, output, params);
    try {
      const firstFrame = toBase64(await host.renderFrame(before, quality));
      const second = await host.load({ ...sourceOf(next), params: {}, output, resourceStamp: FAKE_STAMP });
      const secondFrame = toBase64(await host.renderFrame(after, quality));
      return { firstFrame, secondFrame, warnings: [...loaded.warnings, ...second.warnings] };
    } finally {
      host.dispose();
    }
  },
  fakeColor,
  animColors: () => ANIM_COLORS,
  setFakeVanillaFont,
  setFakeModels,
  setFakeMissingTextures,

  /** M2 的场景（方块、物品、文字、精灵、动画贴图、缺失资源）：取若干帧的若干像素，以及 warnings */
  async scenario(scenario: string, extra: ParamValues, output: OutputSettings, indices: number[], points: [number, number][]) {
    const { host, loaded } = await exportEngine('m2Features', output, { scenario, ...extra });
    try {
      const frames: number[][][] = [];
      for (const i of indices) {
        const buf = await host.renderFrame(i, { subframes: 1, shutterAngle: 180 });
        frames.push(points.map(([x, y]) => px(buf, output.width, x, y)));
      }
      return { warnings: loaded.warnings, frames };
    } finally {
      host.dispose();
    }
  },

  /**
   * 文字缓存（docs/animation-editor.md 第 8 节）：同一个 Worker 里装载文字场景、渲染，再用同样的参数 setParams（命中缓存）、
   * 换一段文字再换回来，各渲染一帧。返回每次的整帧哈希和 warnings
   */
  async textCache(text: string, other: string, output: OutputSettings) {
    const { host, loaded } = await exportEngine('m2Features', output, { scenario: 'text', text });
    const hash = async () => {
      const buf = new Uint8Array(await host.renderFrame(0, { subframes: 1, shutterAngle: 180 }));
      let h = 2166136261;
      for (let i = 0; i < buf.length; i++) h = Math.imul(h ^ buf[i]!, 16777619);
      return (h >>> 0).toString(16);
    };
    try {
      const first = { hash: await hash(), warnings: loaded.warnings };
      const again = await host.setParams({ scenario: 'text', text });
      const second = { hash: await hash(), warnings: again.warnings };
      const changed = await host.setParams({ scenario: 'text', text: other });
      const third = { hash: await hash(), warnings: changed.warnings };
      const back = await host.setParams({ scenario: 'text', text });
      const fourth = { hash: await hash(), warnings: back.warnings };
      return { first, second, third, fourth };
    } finally {
      host.dispose();
    }
  },

  /**
   * 逐字动画的排版（docs/animation-editor.md 3.8，第三轮补）：同一段文字整段画一次、逐字（不错开、没有动画）画一次，
   * 比较两帧：不一样的像素数、有墨迹的像素数。用测试字体（位图字体，和 unihex 的中文字形）
   */
  async charsLayout(text: string, align: 'left' | 'center' | 'right', output: OutputSettings) {
    const frame = async (chars: boolean) => {
      const doc = AnimationDocSchema.parse({
        ...newAnimationDoc('Chars', 'B'),
        layers: [{ id: 't', name: 'T', type: 'text', text, size: 10, shadow: false, align, props: { x: -200 }, ...(chars ? { chars: { stagger: 0 } } : {}) }],
      });
      const host = await EngineHost.create({ mode: 'export', resolveResource: fakeResolveResource, strictDeterminism: true });
      try {
        const loaded = await host.load({ manifest: animationManifest(doc, { id: 'user.abcdef.chars', version: '1.0.0' }), code: animationTemplateCode(doc), params: {}, output, resourceStamp: FAKE_STAMP });
        return { buf: new Uint8Array(await host.renderFrame(0, { subframes: 1, shutterAngle: 180 })), warnings: loaded.warnings };
      } finally {
        host.dispose();
      }
    };
    const whole = await frame(false);
    const split = await frame(true);
    let diff = 0;
    let ink = 0;
    for (let i = 0; i < whole.buf.length; i += 4) {
      if (whole.buf[i + 3]! > 0) ink++;
      if (Math.abs(whole.buf[i + 3]! - split.buf[i + 3]!) > 8) diff++;
    }
    return { diff, ink, warnings: [...whole.warnings, ...split.warnings] };
  },

  /** 缩略图（3.10）：尺寸、不透明像素比例、中心像素 */
  async thumbnail(kind: 'block' | 'item', id: string, size: 64 | 128) {
    const host = await EngineHost.create({ mode: 'utility', resolveResource: fakeResolveResource, strictDeterminism: true });
    try {
      const bitmap = await host.renderThumbnail({ kind, id, size, resourceStamp: FAKE_STAMP });
      const canvas = new OffscreenCanvas(bitmap.width, bitmap.height);
      const g = canvas.getContext('2d')!;
      g.drawImage(bitmap, 0, 0);
      const d = g.getImageData(0, 0, bitmap.width, bitmap.height).data;
      let opaque = 0;
      for (let k = 3; k < d.length; k += 4) if (d[k]! > 200) opaque++;
      const c = ((bitmap.height >> 1) * bitmap.width + (bitmap.width >> 1)) * 4;
      return { width: bitmap.width, height: bitmap.height, opaqueFraction: opaque / (bitmap.width * bitmap.height), center: [d[c]!, d[c + 1]!, d[c + 2]!, d[c + 3]!], corner: d[3]! };
    } finally {
      host.dispose();
    }
  },

  /** T-ENG-1：每帧的 SHA-256；order 是渲染顺序，结果按帧号排列 */
  async frameHashes(name: TemplateKey, output: OutputSettings, quality: FrameQuality, shuffle: boolean, params: ParamValues = {}) {
    const { host, loaded } = await exportEngine(name, output, params);
    try {
      const total = frameCount(loaded.duration, output.fps);
      const order = shuffle ? shuffled(total) : Array.from({ length: total }, (_, i) => i);
      const hashes: string[] = new Array<string>(total);
      for (const i of order) hashes[i] = await sha256(await host.renderFrame(i, quality));
      return { duration: loaded.duration, cutTime: loaded.cutTime, order, hashes };
    } finally {
      host.dispose();
    }
  },

  /** 取一帧里若干像素 */
  async samplePixels(name: TemplateKey, output: OutputSettings, index: number, quality: FrameQuality, points: [number, number][]) {
    const { host } = await exportEngine(name, output);
    try {
      const buf = await host.renderFrame(index, quality);
      return { length: buf.length, pixels: points.map(([x, y]) => px(buf, output.width, x, y)) };
    } finally {
      host.dispose();
    }
  },

  /** 同一实例按开、关、开切换，另取不同快门和单次采样作对照。 */
  async blurSwitch(output: OutputSettings, index: number) {
    const { host } = await exportEngine('blurRect', output);
    const take = async (subframes: number, shutterAngle: number) => {
      const pixels = await host.renderFrame(index, { subframes, shutterAngle });
      const start = Math.floor(output.height / 2) * output.width * 4;
      return [...pixels.subarray(start, start + output.width * 4)].filter((_, i) => i % 4 === 3);
    };
    try {
      const on = await take(8, 180);
      const single = await take(1, 180);
      const zero = await take(8, 0);
      const wide = await take(8, 360);
      await host.setParams({ exposure: false, motionBlur: true });
      const off = await take(8, 180);
      await host.setParams({ exposure: true });
      return { on, single, zero, wide, off, restored: await take(8, 180) };
    } finally {
      host.dispose();
    }
  },

  /** 一行的 alpha（T-ENG-3） */
  async rowAlpha(name: TemplateKey, output: OutputSettings, index: number, quality: FrameQuality, y: number) {
    const { host } = await exportEngine(name, output);
    try {
      const buf = await host.renderFrame(index, quality);
      return Array.from({ length: output.width }, (_, x) => buf[(y * output.width + x) * 4 + 3]!);
    } finally {
      host.dispose();
    }
  },

  /** 帧的 alpha 极值（首末帧透明、剪辑点不透明） */
  async alphaRange(name: TemplateKey, output: OutputSettings, indices: number[], quality: FrameQuality) {
    const { host, loaded } = await exportEngine(name, output);
    try {
      const out: { index: number; min: number; max: number }[] = [];
      for (const i of indices) {
        const idx = i < 0 ? frameCount(loaded.duration, output.fps) + i : i;
        const buf = await host.renderFrame(idx, quality);
        let min = 255;
        let max = 0;
        for (let k = 3; k < buf.length; k += 4) {
          if (buf[k]! < min) min = buf[k]!;
          if (buf[k]! > max) max = buf[k]!;
        }
        out.push({ index: idx, min, max });
      }
      return { duration: loaded.duration, cutTime: loaded.cutTime, frames: out };
    } finally {
      host.dispose();
    }
  },

  /**
   * T-ENG-4：同一 t、同一分辨率、N = 1，预览画布读回（预乘 alpha）换算成直通 alpha，与 renderFrame 比较。
   * 返回 alpha 的最大差、按 alpha 分档的颜色最大差，以及预乘域里的最大差。
   */
  async previewVsExport(name: TemplateKey, output: OutputSettings, indices: number[], subframes = 1, params: ParamValues = {}) {
    const canvas = document.createElement('canvas');
    document.body.append(canvas);
    const preview = await EngineHost.create({ mode: 'preview', canvas, resolveResource: fakeResolveResource, strictDeterminism: true });
    const { host } = await exportEngine(name, output, params);
    try {
      await preview.resize(output.width, output.height);
      const src = sourceOf(name);
      await preview.load({ manifest: src.manifest, code: src.code, params, output, resourceStamp: FAKE_STAMP });
      const results = [];
      for (const index of indices) {
        const t = index / output.fps;
        const p = await preview.readPreview(t);
        const e = await host.renderFrame(index, { subframes, shutterAngle: 180 });
        let alpha = 0;
        let colorOpaque = 0; // alpha = 255
        let colorHigh = 0; // alpha ≥ 128
        let colorAny = 0; // alpha > 0
        let premul = 0;
        let partial = 0;
        let nonEmpty = 0;
        // alpha ≥ 128 里差得最多的那个像素：导出的 alpha 与颜色、预览的 alpha 与（预乘的）颜色（docs/decisions.md M8 的诊断）
        let worstHigh: { a: number; pa: number; e: number; p: number; straight: number } | null = null;
        for (let k = 0; k < e.length; k += 4) {
          const a = e[k + 3]!;
          const pa = p[k + 3]!;
          alpha = Math.max(alpha, Math.abs(a - pa));
          if (a > 0) nonEmpty++;
          if (a > 0 && a < 255) partial++;
          for (let c = 0; c < 3; c++) {
            premul = Math.max(premul, Math.abs(Math.round((e[k + c]! * a) / 255) - p[k + c]!));
            if (pa === 0) continue;
            const straight = Math.min(255, Math.round((p[k + c]! * 255) / pa));
            const d = Math.abs(straight - e[k + c]!);
            colorAny = Math.max(colorAny, d);
            if (a >= 128 && d > colorHigh) worstHigh = { a, pa, e: e[k + c]!, p: p[k + c]!, straight };
            if (a >= 128) colorHigh = Math.max(colorHigh, d);
            if (a === 255) colorOpaque = Math.max(colorOpaque, d);
          }
        }
        results.push({ index, alpha, colorOpaque, colorHigh, worstHigh, colorAny, premul, partial, nonEmpty, length: p.length === e.length });
      }
      return results;
    } finally {
      preview.dispose();
      host.dispose();
      canvas.remove();
    }
  },

  /** T-ENG-5：同一帧按 1× 和 2× 分辨率渲染，后者 2×2 平均缩小一半（预乘域），比较平均绝对误差 */
  async resolutionIndependence(name: TemplateKey, base: OutputSettings, index: number, quality: FrameQuality) {
    const big: OutputSettings = { ...base, width: base.width * 2, height: base.height * 2 };
    const a = await exportEngine(name, base);
    const b = await exportEngine(name, big);
    try {
      const small = await a.host.renderFrame(index, quality);
      const large = await b.host.renderFrame(index, quality);
      const W = base.width;
      const premulAt = (buf: Uint8Array, w: number, x: number, y: number, c: number) => {
        const o = (y * w + x) * 4;
        return c === 3 ? buf[o + 3]! : (buf[o + c]! * buf[o + 3]!) / 255;
      };
      let sum = 0;
      let opaque = 0;
      for (let y = 0; y < base.height; y++) {
        for (let x = 0; x < W; x++) {
          if (small[(y * W + x) * 4 + 3] === 255) opaque++;
          for (let c = 0; c < 4; c++) {
            const s = premulAt(small, W, x, y, c);
            let l = 0;
            for (let dy = 0; dy < 2; dy++) for (let dx = 0; dx < 2; dx++) l += premulAt(large, big.width, 2 * x + dx, 2 * y + dy, c);
            sum += Math.abs(s - l / 4);
          }
        }
      }
      return { mae: sum / (W * base.height * 4), opaqueFraction: opaque / (W * base.height) };
    } finally {
      a.host.dispose();
      b.host.dispose();
    }
  },

  /** 装载或渲染应当失败的模板：返回错误信息 */
  async expectFailure(name: TemplateKey, output: OutputSettings, timeouts?: Partial<WatchdogTimeouts>) {
    const started = performance.now();
    try {
      const { host } = await exportEngine(name, output, {}, timeouts);
      try {
        await host.renderFrame(0, { subframes: 1, shutterAngle: 180 });
        return { failed: false, name: '', message: '', ms: performance.now() - started, dead: host.dead };
      } catch (error) {
        return { failed: true, name: (error as Error).name, message: (error as Error).message, ms: performance.now() - started, dead: host.dead };
      } finally {
        host.dispose();
      }
    } catch (error) {
      return { failed: true, name: (error as Error).name, message: (error as Error).message, ms: performance.now() - started, dead: true };
    }
  },

  /**
   * T-DEV-2（引擎层）：装载并渲染一帧（check 给了时改做确定性自检），返回结构化诊断。
   * phase 说明诊断出在哪一步；rules 是装载结果里附带的静态规则提示。
   */
  async diagnose(name: TemplateKey, output: OutputSettings, opts: { timeouts?: Partial<WatchdogTimeouts>; check?: { probe: number; others: number[] } } = {}) {
    const { code, manifest } = sourceOf(name);
    const host = await EngineHost.create({ mode: 'export', resolveResource: fakeResolveResource, strictDeterminism: true, timeouts: opts.timeouts });
    const q = { subframes: 1, shutterAngle: 180 };
    const failed = (phase: 'load' | 'render', error: unknown, rules: TemplateDiagnostic[]) => ({
      phase,
      diagnostic: diagnosticOf(error),
      rules,
      name: (error as Error).name,
      message: (error as Error).message,
      dead: host.dead,
    });
    try {
      let rules: TemplateDiagnostic[];
      try {
        rules = (await host.load({ manifest, code, params: {}, output, resourceStamp: FAKE_STAMP })).diagnostics ?? [];
      } catch (error) {
        return failed('load', error, []);
      }
      if (opts.check) {
        const diagnostic = await host.checkDeterminism(opts.check.probe, opts.check.others, q);
        return { phase: 'check' as const, diagnostic, rules, name: '', message: '', dead: host.dead };
      }
      try {
        await host.renderFrame(Math.round(output.fps / 2), q);
      } catch (error) {
        return failed('render', error, rules);
      }
      return { phase: 'ok' as const, diagnostic: null, rules, name: '', message: '', dead: host.dead };
    } finally {
      host.dispose();
    }
  },

  /** T-GAL-11：滚过不再取帧的模板不能污染下一张封面。错误着色器在实际使用时仍有诊断。 */
  async galleryCompile(output: OutputSettings, mode: 'utility' | 'export') {
    const host = await EngineHost.create({ mode, compileOnFirstFrame: true, resolveResource: fakeResolveResource, strictDeterminism: true });
    const request = { ...sourceOf('m6bFeatures'), output, resourceStamp: FAKE_STAMP };
    const render = () => host.renderFrame(0, { subframes: 1, shutterAngle: 180 });
    try {
      const skipped = await host.load({ ...request, params: { scenario: 'badShader' } });
      const valid = await host.load({ ...request, params: { scenario: 'faceTexture', block: 'minecraft:stone', face: 'up' } });
      const first = await render();
      const pixel = px(first, output.width, output.width / 2, output.height / 2);
      const hash = await sha256(first);
      const repeated = await sha256(await render());
      const validWarnings = [...valid.warnings, ...await host.warnings()];
      const changed = await host.setParams({ scenario: 'badShader' });
      const beforeFrame = [...changed.warnings, ...await host.warnings()];
      await render();
      const afterFrame = await host.warnings();
      await render();
      return { skipped: skipped.warnings, pixel, hash, repeated, validWarnings, beforeFrame, afterFrame, later: await host.warnings() };
    } finally {
      host.dispose();
    }
  },

  /** M6b：装载 m6b-features 的某个场景，返回 warnings、audioCues 和若干像素（第 0 帧） */
  async m6b(extra: ParamValues, output: OutputSettings, points: [number, number][] = []) {
    const { host, loaded } = await exportEngine('m6bFeatures', output, extra);
    try {
      const buf = points.length > 0 ? await host.renderFrame(0, { subframes: 1, shutterAngle: 180 }) : null;
      return { warnings: loaded.warnings, audioCues: loaded.audioCues, pixels: buf ? points.map(([x, y]) => px(buf, output.width, x, y)) : [] };
    } finally {
      host.dispose();
    }
  },

  /** M6b：同一个导出 Worker 里先装载再改参数（setParams）回到原参数，两次的 audioCues */
  async m6bReparam(params: ParamValues, other: ParamValues, output: OutputSettings) {
    const { host, loaded } = await exportEngine('m6bFeatures', output, params);
    try {
      const changed = await host.setParams({ ...params, ...other });
      const back = await host.setParams(params);
      return { first: loaded.audioCues, changed: changed.audioCues, back: back.audioCues };
    } finally {
      host.dispose();
    }
  },

  /**
   * M6b 离线混音（与导出同一个函数，真实的 OfflineAudioContext）。音效是脚本生成的正弦波 WAV（测试数据）：
   * 文件名 test:sine/<频率>/<毫秒>。每次用新的音效库（重新解码），返回 WAV 的哈希、长度、峰值和第一个非零样本的位置。
   */
  async audioMix(cues: AudioCue[], length: number, from = 0) {
    const loads: string[] = [];
    const bank = new SoundBank(async (file) => {
      loads.push(file);
      if (file === 'test:broken') return new Uint8Array([0, 1, 2, 3]);
      const m = /^test:sine\/(\d+)\/(\d+)$/.exec(file);
      if (!m) return null;
      const n = Math.round((Number(m[2]) / 1000) * 44_100);
      const data = new Float32Array(n);
      for (let i = 0; i < n; i++) data[i] = 0.9 * Math.sin((2 * Math.PI * Number(m[1]) * i) / 44_100);
      // 44.1 kHz 的源：解码时重采样到 48 kHz，确认重采样也是确定的
      return encodeWav([data, data], 44_100);
    });
    const r = await mixOffline(cues, length, bank, { from });
    let firstNonZero = -1;
    let peak = 0;
    if (r.wav) {
      const view = new DataView(r.wav.buffer, r.wav.byteOffset + 44);
      for (let i = 0; i < view.byteLength / 2; i++) {
        const v = Math.abs(view.getInt16(i * 2, true));
        if (v > 0 && firstNonZero < 0) firstNonZero = Math.floor(i / 2);
        peak = Math.max(peak, v);
      }
    }
    const lastFrame = r.wav ? [new DataView(r.wav.buffer, r.wav.byteLength - 4).getInt16(0, true), new DataView(r.wav.buffer, r.wav.byteLength - 2).getInt16(0, true)] : null;
    return {
      hash: r.wav ? await sha256(new Uint8Array(r.wav)) : null,
      bytes: r.wav?.byteLength ?? null,
      peak,
      firstNonZero,
      lastFrame,
      peakNormalized: r.peakNormalized,
      missing: r.missing,
      undecodable: r.undecodable,
      loads,
    };
  },

  /** 全片和逐镜头输出的 WAV 去掉包头后逐字节比较，覆盖非整数播放速度和跨镜头峰值控制。 */
  async audioJoin() {
    const data = Float32Array.from({ length: 48000 }, (_, i) => 0.8 * Math.sin((2 * Math.PI * 317 * i) / 48000));
    const bank = new SoundBank(async () => encodeWav([data, data], 48_000));
    const base: AudioCue = { sound: 'test:signal', at: 0.125, offset: 0.007, rate: 1.03, pan: 0, gain: 1, variant: { file: 'test:tone', volume: 1, pitch: 1 } };
    const cues = [base, { ...base, duration: 0.17 }, { ...base, duration: 0.17 }];
    const full = await mixOffline(cues, 48000, bank);
    const batch = {};
    const joined = new Uint8Array(48000 * 4);
    const lengths: number[] = [];
    let first = 0;
    for (const n of [4800, 16000, 27200]) {
      const part = await mixOffline(cues, n, bank, { fullLength: 48000, from: first / 48000, batch });
      if (part.wav) joined.set(part.wav.subarray(44), first * 4);
      lengths.push(part.wav?.length ?? 0);
      first += n;
    }
    return { lengths, same: !!full.wav && joined.every((v, i) => v === full.wav![44 + i]), normalized: full.peakNormalized };
  },

  /** 装载模板，返回 warnings（escape-attempts 用它报告结果） */
  async loadWarnings(name: TemplateKey, output: OutputSettings) {
    const { host, loaded } = await exportEngine(name, output);
    host.dispose();
    return loaded.warnings;
  },

  /**
   * T-ENG-1（反复渲染）：同一个 Worker 里把同一帧渲染 times 次，按 SHA-256 分组。
   * 和第一次不同的渲染（最多 4 次）报出不同的像素数和前几个像素（x, y, 第一次的 RGBA, 这一次的 RGBA）。
   */
  async repeatFrame(name: TemplateKey, output: OutputSettings, quality: FrameQuality, index: number, times: number) {
    const { host } = await exportEngine(name, output);
    try {
      let first: Uint8Array | null = null;
      let firstHash = '';
      const counts: Record<string, number> = {};
      const differing: { n: number; pixels: number; samples: [number, number, number[], number[]][] }[] = [];
      for (let n = 0; n < times; n++) {
        const buf = await host.renderFrame(index, quality);
        const h = await sha256(buf);
        counts[h] = (counts[h] ?? 0) + 1;
        if (!first) {
          first = buf;
          firstHash = h;
          continue;
        }
        if (h === firstHash || differing.length >= 4) continue;
        let pixels = 0;
        const samples: [number, number, number[], number[]][] = [];
        for (let p = 0; p < buf.length / 4; p++) {
          const o = p * 4;
          if (buf[o] === first[o] && buf[o + 1] === first[o + 1] && buf[o + 2] === first[o + 2] && buf[o + 3] === first[o + 3]) continue;
          pixels++;
          if (samples.length < 6) samples.push([p % output.width, Math.floor(p / output.width), Array.from(first.subarray(o, o + 4)), Array.from(buf.subarray(o, o + 4))]);
        }
        differing.push({ n, pixels, samples });
      }
      return { distinct: Object.keys(counts).length, counts: Object.values(counts), differing };
    } finally {
      host.dispose();
    }
  },

  /** 一个 Worker 实例重复用：渲染两次同一帧，中间穿插别的帧（2.4 的确定性自检） */
  async selfCheck(name: TemplateKey, output: OutputSettings, index: number, other: number[]) {
    const { host } = await exportEngine(name, output);
    try {
      const q = { subframes: 8, shutterAngle: 180 };
      const first = await sha256(await host.renderFrame(index, q));
      for (const o of other) await host.renderFrame(o, q);
      const second = await sha256(await host.renderFrame(index, q));
      return { first, second };
    } finally {
      host.dispose();
    }
  },
};

export type Harness = typeof harness;
declare global {
  interface Window {
    harness: Harness;
    harnessReady: boolean;
  }
}
window.harness = harness;
window.harnessReady = true;
