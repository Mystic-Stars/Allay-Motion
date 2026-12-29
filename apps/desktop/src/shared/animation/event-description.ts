// 只识别两套预设中的明确动作及顺序。文本留在弹窗里，不调用脚本、网络或模型。
import { defaultDuel, defaultMining, EventPlanSchema, HOTBAR, type EventPlan } from './event-plan';

const ores = {
  diamond: [/钻石|\bdiamonds?\b/, 'diamond_ore', 'diamond'],
  emerald: [/绿宝石|\bemeralds?\b/, 'emerald_ore', 'emerald'],
  gold: [/金矿|黄金|\bgold\b/, 'gold_ore', 'raw_gold'],
  iron: [/铁矿|\biron ore\b/, 'iron_ore', 'raw_iron'],
  coal: [/煤炭|煤矿|\bcoal\b/, 'coal_ore', 'coal'],
} as const;
export type OreKind = keyof typeof ores;
const miningSteps = [
  /挖掘|挖矿|挖到|挖出|挖(?=钻石|绿宝石|金矿|铁矿|煤)|开采|采矿|\b(?:mine|mines|mining|dig|digs|digging)\b/,
  /碎裂|破碎|碎开|敲碎|碎掉|\b(?:break|breaks|shatter|shatters)\b/,
  /掉落物生成|生成掉落物|掉落(?!物)|爆出|\b(?:drops?|loot spawns?)\b/,
  /拾取|捡起|捡到|收集|\b(?:pick(?:s)? up|pickup|collects?)\b/,
  /成就|进度弹窗|\b(?:achievement|advancement)\b/,
  /物品栏|快捷栏|背包|\b(?:hotbar|inventory)\b/,
];
const battleSteps = [
  /冲刺|突进|冲锋|\b(?:dash|sprint|charge)\b/,
  /拔剑|拔刀|抽剑|\b(?:draw|unsheathe)\b/,
  /横斩|横扫|劈砍|下劈|直刺|突刺|挥剑|挥刀|\b(?:slash|sweep|thrust|stab|chop|strike)\b/,
  /格挡|架盾|举盾|招架|武器碰撞|\b(?:parry|block|guard)\b/,
  /击退|击飞|\b(?:knock[ -]?back|recoil)\b/,
  /翻滚|滚翻|\b(?:roll|tumble)\b/,
  /反击|反攻|\b(?:counter(?:[ -]?attack)?|riposte)\b/,
];
const camera = /镜头|拉近|推近|环绕|固定机位|\b(?:camera|orbit|zoom)\b/;
const actionList = /(?:→|=>|->|➡)/;
const slotNumber = /(?:第\s*(\d+|[一二三四五六七八九])\s*格|(?:快捷栏|物品栏|slot)\s*#?\s*(\d+))/;
const chinese = '零一二三四五六七八九';
const count = (v: string) => chinese.includes(v) ? chinese.indexOf(v) : Number(v);
export type DescriptionError = 'unknown' | 'mixed' | 'order' | 'unsupported' | 'range';
export type DescriptionResult = { ok: true; plan: EventPlan; matched: string[] } | { ok: false; error: DescriptionError };

function matchedSteps(text: string, patterns: RegExp[]) {
  return patterns.flatMap((pattern, rank) => {
    const hit = pattern.exec(text);
    return hit ? [{ at: hit.index, rank, word: hit[0] }] : [];
  }).sort((a, b) => a.at - b.at);
}

/** 调用者提供当前语言的成就名称，词序有冲突时不修改用户草稿。 */
export function describeEvent(raw: string, at: number, title: (ore: OreKind) => string): DescriptionResult {
  if (!raw.trim() || raw.length > 240) return { ok: false, error: 'unknown' };
  const text = raw.normalize('NFKC').trim().toLowerCase();
  const muted = /(?:无|关闭|不要)音效|静音|\bno sounds?\b/g;
  const noFx = /(?:无|关闭|不要)粒子|\bno particles?\b/g;
  const noBar = /(?:无|关闭|不要)(?:物品栏|快捷栏)|不入栏|\bno hotbar\b/g;
  const noShield = /无盾|不持盾|不要盾牌|\b(?:no shield|without (?:a )?shield)\b/g;
  const stripped = text.replace(muted, '').replace(noFx, '').replace(noBar, '').replace(noShield, '');
  const digging = matchedSteps(stripped, miningSteps);
  const battle = matchedSteps(stripped, battleSteps);
  const mine = digging.some((s) => s.rank === 0);
  // 英文 block 也可指方块，挖矿语境里不能把这个单词单独当成格挡。
  const fight = /战斗|对决|决斗|\b(?:duel|battle|fight)\b/.test(stripped) ||
    battle.some((s) => s.word !== 'block') && (battle.length >= 2 || battle.some((s) => s.rank === 2));
  if (mine && fight) return { ok: false, error: 'mixed' };
  if (mine && digging.length === 1 && digging[0]?.word === 'mine' && !Object.values(ores).some(([ore]) => ore.test(text)) && text !== 'mine') return { ok: false, error: 'unknown' };
  if (!mine && !fight) return { ok: false, error: 'unknown' };
  const steps = mine ? digging : battle;
  if (steps.some((s, i) => i > 0 && s.rank <= steps[i - 1]!.rank)) return { ok: false, error: 'order' };
  if (/不要|禁止|不需要|取消|跳过|不(?:挖|攻击|冲刺|翻滚|反击|格挡)|\b(?:not|without|skip|no)\b/.test(stripped)) return { ok: false, error: 'unsupported' };
  if (actionList.test(stripped)) {
    const seen = new Set<number>();
    for (const part of stripped.split(actionList)) {
      const matches = matchedSteps(part, mine ? miningSteps : battleSteps);
      if (!matches.length && !camera.test(part)) return { ok: false, error: 'unsupported' };
      for (const match of matches) {
        if (seen.has(match.rank)) return { ok: false, error: 'order' };
        seen.add(match.rank);
      }
    }
  }
  const matched = steps.map((step) => step.word);
  let plan: EventPlan;
  if (mine) {
    const kinds = (Object.keys(ores) as OreKind[]).filter((k) => ores[k][0].test(text));
    if (kinds.length > 1) return { ok: false, error: 'mixed' };
    if (!kinds.length && /红石|下界|青金|铜矿|石英|木头|\b(?:redstone|netherite|quartz|lapis|copper|wood)\b/.test(text)) return { ok: false, error: 'unsupported' };
    const kind = kinds[0] ?? 'diamond';
    const [, block, loot] = ores[kind];
    const strikes = /(?:敲击?|挥镐|挖)\s*(\d+|[一二三四五六七八九])\s*次|(\d+)\s*(?:hits?|swings?)/.exec(text);
    const slot = slotNumber.exec(text);
    const base = defaultMining(at, title(kind));
    plan = { ...base, block: 'minecraft:' + block, loot: 'minecraft:' + loot,
      swings: strikes ? count(strikes[1] ?? strikes[2]!) : base.swings,
      hotbar: noBar.test(text) ? undefined : { ...HOTBAR, slot: slot ? count(slot[1] ?? slot[2]!) : HOTBAR.slot },
    };
  } else {
    const base = defaultDuel(at);
    const gap = /(?:相距|间距|距离|隔开?)\s*(\d+(?:\.\d+)?)\s*格?|(\d+(?:\.\d+)?)\s*blocks?\s*apart/.exec(text);
    const impact = /(\d+(?:\.\d+)?)\s*(?:秒|s(?:ec(?:onds?)?)?)\s*(?:时)?(?:命中|碰撞|格挡|contact|impact)|(?:contact|impact|命中|接触)\s*(?:at|时间)?\s*(\d+(?:\.\d+)?)/.exec(text);
    const roll = battle.some((s) => s.rank === 5);
    const counter = battle.some((s) => s.rank === 6);
    const attack = /直刺|突刺|\b(?:thrust|stab)\b/.test(text) ? 'thrust' : /下劈|劈砍|\bchop\b/.test(text) ? 'chop' : 'sweep';
    const weapon = /三叉戟|\btrident\b/.test(text) ? 'minecraft:trident' : /铁斧|\biron axe\b/.test(text) ? 'minecraft:iron_axe' : base.weapon;
    plan = { ...base, weapon, pairing: { attack },
      distance: gap ? Number(gap[1] ?? gap[2]) : base.distance,
      impact: impact ? Number(impact[1] ?? impact[2]) : base.impact,
      shield: !noShield.test(text) && !/招架|武器碰撞|\bparry\b/.test(text),
      ending: roll && !counter ? 'roll' : counter && !roll ? 'counter' : 'rollCounter',
      target: /头部|头顶|\bhead\b/.test(text) ? 'high' : /腿部|下盘|\blegs?\b/.test(text) ? 'low' : 'middle',
    };
  }
  const speed = /(\d+(?:\.\d+)?)\s*(?:倍速|倍速度|×|x\b)/.exec(text);
  if (speed) plan.speed = Number(speed[1]);
  if (/固定镜头|固定机位|\b(?:static|fixed) camera\b/.test(text)) plan.camera = 'steady';
  else if (/环绕|\borbit\b/.test(text)) plan.camera = 'arc';
  else if (/拉近|推近|\bzoom\b/.test(text)) plan.camera = 'push';
  if (muted.test(text)) plan.sound = false;
  if (noFx.test(text)) plan.particles = false;
  const result = EventPlanSchema.safeParse(plan);
  return result.success ? { ok: true, plan: result.data, matched } : { ok: false, error: 'range' };
}
