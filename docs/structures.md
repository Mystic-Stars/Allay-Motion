# 结构：导入 `.litematic` / `.schem`、选用原版结构、通用方块模型网格器（设计稿）

状态：**已确认，按第 13 节的路线图实现**（2026-11-30）。范围选 B（9.1）；用户要求把结构功能一直做到“合格”，范围扩大到应用内搭建和搭建动画（第 13 节）。

来由：复刻参考影片 C101 pocket-find 时，画面里弹出的是一整间试炼密室（凝灰岩砖墙、氧化切制铜地板、铜灯、试炼刷怪笼、蜘蛛网、箱子）。用户因此要求：支持导入 `.litematic`、`.schem` 结构；默认可以选任意原版结构；细节交给实现者定。

本文里“核对过”的事实，是在本机 Java 版 26.1.2 的客户端 jar 上只读列清单、读数据文件得到的（没有反编译任何类文件，读出的文件没有进仓库）；“凭记忆”的是第三方格式（Litematica、Sponge）里没能对着真实文件核对的细节，实现时按第 8 节的做法兜住。

---

## 1. 范围

**做**

1. 新资源类型“结构”：一块方块网格 + 调色板（方块状态）。来源两种：
   - **原版结构**：用户游戏版本 jar 里的 `data/minecraft/structure/**/*.nbt`，运行时只读，不复制、不打包。
   - **用户导入**：`.litematic`（Litematica）、`.schem`（Sponge Schematic v1–v3）、`.nbt`（游戏结构方块存的文件），复制进 `userData/structures/`。
2. 新参数类型 `structure`（属性面板里的结构选择器，可导入）。
3. 新模板接口 `ctx.resources.structure(id)`：返回能直接加进场景的网格，以及逐方块的变换（做“一层层搭起来”“方块飞入”这类动画）。
4. **通用方块模型网格器**：运行时读 `blockstates/*.json` + `models/**/*.json`，处理变体、multipart、整体旋转、uvlock、元素旋转、面剔除、着色、按贴图合批。读不到模型时按第 5.7 节的退路画。
5. 一个示例内置模板（第二阶段做，只用公开接口）。
6. 可另外按种子和模板池拼装原版零件，存入用户结构库（K4 后端，见第 14 节）。

**不做**（这一轮）

| 不做 | 原因 |
|---|---|
| 实体（`entities`：盔甲架、画、物品展示框、生物） | 实体模型写在游戏代码里，不在 JSON 里 |
| 方块实体的物品栏、战利品表、刷怪笼配置和玩家皮肤纹理 | 第 3.2 节列出保留的展示字段，现有画法见第 5.7 节 |
| MCEdit / 旧 WorldEdit 的 `.schematic`（1.12 及更早的数字 ID） | 格式和方块 ID 体系都不同，和 1.2 不做旧版资源包同一理由 |
| 数据包里的结构（`datapacks/`、模组 jar） | 需要再开一类来源；以后要做时按“本机资源包文件夹”（3.12）那样只读引用 |
| 平滑光照、环境光遮蔽、方块光照 | 先用游戏的面明暗系数（引擎现有的 `FACE_SHADE`）；见 10.3 的后续项 |
| 让现有的 `ctx.resources.block()` 也走模型网格器 | 会改变已有模板的画面；以后可以加一个选项 |

### 1.1 关于 C101 的“一整间试炼密室”（核对过）

26.1.2 jar 里有 1202 个结构文件，其中 `trial_chambers/` 下 191 个。**这 191 个里 189 个带 jigsaw 方块，都是零件**：

- `trial_chambers/chamber/chamber_1.nbt` 是 24 × 19 × 29 的房间外壳：6116 个实心方块，只有凝灰岩砖、磨制凝灰岩、雕纹凝灰岩砖、各种涂蜡铜块和铜灯、29 个 jigsaw。
- 试炼刷怪笼在 14 个零件里，箱子在 7 个，蜘蛛网只在 2 个，都是拼装时才挂到房间上的。

所以“默认可选任意原版结构”能直接拿到的是**零件**（房间外壳、走廊、楼梯段），不是 C101 画面里那间带家具的房间。要那间房间有两条路：

1. 用户在游戏里找一间试炼密室，用 Litematica 或结构方块存下来再导入（本设计直接支持）。
2. 用第 14 节的后端按模板池拼装，通过种子复现布局。

示例模板的默认值用 `minecraft:trial_chambers/chamber/chamber_1`（外壳）或村庄的一间小房子（`village/plains/houses/plains_small_house_1`：7 × 7 × 7、151 个实心方块，自成一体），见 7.3。

---

## 2. 和硬性规则的对照

| 规则 | 这个设计怎么守 |
|---|---|
| 1 不放 Mojang 文件 | 原版结构、方块状态、模型 JSON 都在运行时从用户本机的 jar（或已获批的下载缓存，M2a）读，只读、不复制、不缓存到磁盘。测试夹具由测试脚本现拼：NBT 写出器 + 手写的、内容是虚构的模型 JSON（例如 `test:block/half_slab`），不从 jar 抄任何文件。新增的方块着色表（5.6）、方块实体的放法（5.7，变换的几个数）、结构分组名（6.4）都是自己写的数据（ID、尺寸、颜色常量、两种语言的名字），和现有方块目录同一性质 |
| 2 画面是时间的纯函数 | 网格只在 `setup` 里按（结构、资源栈、选项）建一次，和时间无关；变体的随机挑选用方块坐标的哈希（5.3）；遍历顺序固定；半透明面按相机距离排序时用方块序号打破平局。逐方块变换由模板在 `update(t)` 里按 t 设 |
| 3 模板只在 Worker 里跑 | 模板只拿到网格和只读的方块信息；读文件、解析在主进程和宿主，Worker 只收数据 |
| 4 不放宽 1.6 | 不加任何权限；新 IPC 全部 zod 校验、确认来自主窗口主框架；路径只来自主进程自己的对话框、拖放（`webUtils.getPathForFile`）、`userData/structures/` 下按哈希命名的文件；原版结构 ID 经正则和 `isSafeRelativePath` 后才拼成 jar 里的条目名，且只能落在 `data/minecraft/structure/` 下 |
| 5 内置模板只用公开接口 | 示例模板只用 `structure` 参数和 `ctx.resources.structure()`，和用户模板同一条装载路径 |
| 6 来源登记、许可 | 不新增二进制素材、不新增依赖：NBT 读取自己写（几百行），gzip 在主进程用 Node 自带的 `zlib` |
| 7 不用 GSAP、Theatre.js | 不涉及 |
| 9 品牌 | 新文案不写产品名和吉祥物名 |
| 10 不联网 | 不联网。原版结构来自已有的原版层来源（本机 jar 或已获批的下载缓存，下载缓存本来就整份保留 `client.jar`） |

---

## 3. 三种格式的解析

### 3.1 通用：NBT 读取器

位置：`packages/assets/src/nbt.ts`（纯逻辑，不依赖 Node；`assets` 包的依赖方向不变）。

- 输入是**已经解压**的字节。gzip 由调用方解：主进程用 `zlib.gunzip`，带 `maxOutputLength`（见 3.5 的上限）。文件开头是 `1f 8b` 才解压，否则当未压缩的 NBT（结构方块存的 `.nbt` 都是 gzip；少数工具会存未压缩的）。
- 大端序，标签 0–12 全部支持。`TAG_Long_Array` 读成 `BigInt64Array` 的同时提供按 32 位高低两半读的视图（解位打包时不用 BigInt，快一个数量级）；`TAG_Byte_Array`、`TAG_Int_Array` 读成类型化数组的视图，不逐个装箱。
- 防御：嵌套深度 ≤ 64；单个列表、数组的长度先和剩余字节数比，放不下就报错（防止“声明 20 亿个元素”）；节点总数 ≤ 8 000 000；字符串按修订版 UTF-8（Java 的 modified UTF-8）解码，长度 ≤ 65535（格式本身的上限）；读到末尾还有多余字节记一条警告不报错。
- 出错时抛带位置的 `NbtError`，由调用方变成“文件损坏”的结果，不让主进程崩。
- 分块让出：每读 50 000 个节点调用一次调用方给的 `yieldEvery()`（主进程里是 `setImmediate`），和内嵌 Unifont 的分块解析一个做法，大文件解析期间主进程照常响应 IPC。

### 3.2 统一的中间结果 `StructureData`

三种格式都转成同一个形状（`packages/assets/src/structure.ts`，详细校验用 `@allay/assets` 的 `StructureDataSchema`，模板协议的 `StructurePayload.data` 承载这份结构）：

```ts
interface StructureData {
  formatVersion: 1;
  id: string;                         // minecraft:<路径> 或 user:<sha256 前 32 位>
  format: 'nbt' | 'litematic' | 'schem';
  name: string;                       // 原版：路径的最后一段；导入：文件名或 Litematica 元数据里的 Name
  size: [number, number, number];     // X、Y、Z，各 1–1024
  palette: string[];                  // 规范化的方块状态：minecraft:oak_stairs[facing=east,half=bottom,shape=straight,waterlogged=false]
                                      //   属性按键名排序；palette[0] 固定是 minecraft:air
  blocks: Uint16Array | Uint32Array;  // 长度 X·Y·Z，下标 (y·Z + z)·X + x，值是调色板下标；调色板 ≤ 65535 项时用 Uint16
  blockEntities?: { index: number; data: BlockEntityData }[]; // 与 blocks 共用下标，严格递增
  dataVersion: number | null;         // 文件记的 DataVersion（游戏的数据版本号），没有时 null
  stats: { solid: number; distinctStates: number };
  warnings: string[];                 // 例如“跳过了 3 个 jigsaw 方块”“2 个区域重叠”，界面汇总显示
}
```

- 一律展开成**稠密**数组：最大的原版结构（`bastion/treasure/big_air_full`，38 × 48 × 38）只有 69 312 格；导入的上限见 3.5。稠密数组让面剔除和逐方块变换都是 O(1) 查邻居。
- “隐藏”的方块在转换时就换成空气：`structure_void`、`air`、`cave_air`、`void_air`、`structure_block`（数据标记）、`jigsaw`（换成它方块实体里的 `final_state`，解析不了或是 `minecraft:structure_void` 时就是空气，和游戏放置结构时一致）、`barrier`、`light`（游戏里也看不见）。被换掉的种类和数量记进 `warnings`。
- `blockEntities` 是非空气格子的稀疏列表。读到支持的内容才返回该字段。`BlockEntityData`、`DyeColor`、`StructureData` 及对应的校验由 `@allay/assets` 导出。`structures.read(id)` 对原版零件、用户导入及拼装的结构都返回同一字段。保存时可将编辑后的列表放进 `structures.save(request)`。引擎校验结构载荷的 `data` 后，按 `index` 与方块状态对应。

| `kind` | 保留的字段 |
|---|---|
| `banner` | `patterns` 按叠放顺序，每层含图案资源 ID `pattern` 和染料名 `color`，最多 16 层；可有 `customName`。旧 `Patterns` 的标准短码和 `Color` 数字转成新版 ID 和颜色名 |
| `sign` | `front`、`back` 各含四行 `messages`、染料名 `color` 和布尔值 `glowing`，整块另有 `waxed`。每行最多 90 个 Unicode 码点。原生 NBT 或 JSON 文字组件按顺序拼接 `text`、`extra` 和数组里的字面文字，样式和交互字段跳过。旧 `Text1`–`Text4` 放在正面，缺省行为空，缺省颜色为黑、发光和上蜡为否 |
| `decorated_pot` | `sherds` 固定四个物品 ID，依次为 back、left、right、front，缺少的面填 `minecraft:brick` |
| `skull` | 可选 `profileName`、`noteBlockSound`。玩家资料只取名字，忽略纹理、签名和 UUID，不发起皮肤请求 |
| `bed`、`chest`、`shulker_box` | 可选纯文本 `customName`。箱子和潜影盒的物品、战利品表都跳过 |
| `spawner` | 可选生物 ID `entity`，读取 `SpawnData.entity.id`，兼容旧 `SpawnData.id` 和 `EntityId`。写出时方块实体 ID 为 `minecraft:mob_spawner` |
| `trial_spawner` | 可选 `entity` 优先取 `spawn_data.entity.id`。内联 `normal_config` 按文件顺序取 `spawn_potentials[].data.entity.id` 中第一个有效值。字符串 `normal_config` 保留为可选的配置 ID `config`，缺少 `entity` 时查原版注册表。可选布尔值 `ominous` 只取方块实体 NBT 中显式的 `ominous` 或 `is_ominous`，保留 `false`，缺省时省略 |
| `vault` | 可选 `displayItem` 取 `shared_data.display_item` 里的物品 `id`、`count`。游戏在运行时才从战利品表选择展示物品，原版结构通常没有这个字段，读取和拼装时都留空。可选 `ominous` 的读取规则同试炼刷怪笼 |
| `campfire` | 普通营火和灵魂营火共用 `items`。四个元素依次对应 `Items` 中的 `Slot` 0–3，空位是 `null`，有物品的位置保留 `id`、`count`。同槽重复时保留最后一个有效物品，将被覆盖的条目计入跳过数 |

主进程按当前已授权且启用的原版基底缓存 `data/minecraft/trial_spawner/**/*.json`。每份配置取 `spawn_potentials` 中权重最高的生物用于展示，省略 `weight` 时按 1 处理，同权重取列表中先出现的候选。单文件上限 128 KiB、候选最多 256 项，坏配置跳过。整表最多 1024 个 JSON、累计 8 MiB，超限视为空表。`structures.read` 和 jigsaw 拼装只补有 `config` 且缺少 `entity` 的笼子。查不到时保留 `config`，省略 `entity`，按笼子数汇总到读取结果的 `warnings` 或拼装结果的 `stats.unresolvedTrialSpawnerConfigs`（非零时返回）。拼装入库时保存已解析的生物和配置引用。

上述生物、配置和物品 ID 均校验并补全命名空间，最长 256 个字符。物品数量读取现代 `count` 或旧 `Count`，缺省为 1，有效范围为整数 1–99。三种格式均写出嵌套的生物 ID、现代 `count` 和非空营火槽位。试炼刷怪笼有 `entity` 时写 `spawn_data.entity.id`，有 `config` 时写字符串 `normal_config`。

普通实体、无法识别的方块实体、白名单外的方块实体字段分别计数，汇总进 `warnings`。一个未采用的复合字段整体计一次。jigsaw 的 `final_state` 仍由连接器逻辑单独处理。

三种写出器使用现代 `patterns`、`front_text` / `back_text`、`sherds` 等字段。文字写成只含 `text` 的原生 NBT 组件，以保留恰好长得像 JSON 的字面量。带方块实体的输出版本至少为 4790（26.1.2），保留来源和当前原版基底中较高的数据版本，旧输入无需携带旧字段。

### 3.3 原版结构 `.nbt`（核对过）

根复合标签（核对 26.1.2 的 `chamber_1.nbt`、`plains_small_house_1.nbt`、`big_air_full.nbt`）：

| 字段 | 内容 |
|---|---|
| `DataVersion` | 整数（26.1.2 的文件是 4790） |
| `size` | 3 个整数的列表 X、Y、Z |
| `palette` | 复合标签列表：`Name`（字符串）、可选的 `Properties`（键值都是字符串）。26.4 起的键是 `id`、`properties`；两种都认，看内容不看版本。认不出的项当空气，格数记进 `stats.unknown` 和 `warnings`，选择器里标出来 |
| `palettes` | 有的结构（沉船）没有 `palette`，而是若干套调色板的列表；放置时游戏随机挑一套。**我们固定取第 0 套**，并在 `warnings` 里写“有 N 套调色板，用了第 1 套”。以后可以加一个选项让模板挑 |
| `blocks` | 复合标签列表：`pos`（3 个整数）、`state`（调色板下标）、可选的 `nbt`（方块实体） |
| `entities` | 丢掉 |

- `blocks` 是**稀疏的**：没列出的位置就是结构空位（`big_air_full` 有 69 312 格，`blocks` 只有 27 650 条）。转换时先填空气，再按 `blocks` 写。
- `pos` 越界、`state` 越界的条目丢掉并计数。

### 3.4 Litematica `.litematic`

gzip 的 NBT，根复合标签：

| 字段 | 内容 |
|---|---|
| `Version` | 整数，已知 4–7。1–7 都接受；大于 7 照常尝试解析，加一条警告 |
| `SubVersion`、`MinecraftDataVersion` | 导出写 `SubVersion = 1` 和本次导出的游戏数据版本。导入允许缺省，后者用作 `dataVersion` |
| `Metadata` | 导出写 `Name`、`Author`、`Description`、`RegionCount`、`TotalVolume`、`TotalBlocks`、`TimeCreated`、`TimeModified`、`EnclosingSize{x,y,z}`。作者和描述留空，方块数只计非空气，两个时间均为生成此文件时的 Unix 毫秒数（`TAG_Long`） |
| `Regions` | 复合标签：区域名 → 区域 |

每个区域：

| 字段 | 内容 |
|---|---|
| `Position{x,y,z}` | 区域原点相对于整个结构原点的位置 |
| `Size{x,y,z}` | **可以是负数**：表示区域从原点往负方向延伸 |
| `BlockStatePalette` | 和原版一样的 `Name` + `Properties` 列表；第 0 项是空气 |
| `BlockStates` | `TAG_Long_Array`，位打包的调色板下标 |
| `TileEntities` | `x/y/z` 相对于区域最小角，按 3.2 读写；合并区域时和所属方块一起覆盖 |
| `Entities`、`PendingBlockTicks`、`PendingFluidTicks` | 不保存；实体计数进 `warnings` |

位打包：

- 每项位数 `bits = max(2, ceil(log2(调色板长度)))`。
- 区域里第 `i` 项的下标 `i = (y·|Z| + z)·|X| + x`（x 变化最快），坐标是区域内从最小角起算的。
- **导出**按模组的 `LitematicaBitArray` 紧密打包。第 `i` 项始于第 `i * bits` 位，从 long 的最低位往高位写。遇到边界时，剩余高位接在下一个 long 的最低位，数组长度为 `ceil(体积 * bits / 64)`。例如 3 位下标的第 21 项（从 0 起算）占第 63–65 位。1.16 起原版区块段把一个 long 尾部不足一项的位留空，套用这条规则会让模组在边界处读错方块。
- **导入**也兼容旧的 padded 布局，其长度为 `ceil(体积 / floor(64 / bits))`。旧文件带有 `Metadata.BlockStatePacking = "padded"` 且长度吻合时按 padded 读。其余按数组长度判定，两种长度都不符就拒绝。长度相同且 `64 % bits != 0` 时优先按紧密打包读并提示歧义（T-STR-LIT-2）。

桌面端写出 v6 的单个正尺寸区域 `main`，原点为 `(0, 0, 0)`，方块实体写入 `main.TileEntities`，实体和两类待执行刻写空列表。新文件省略旧版的私有打包标记。真实模组互操作性待人工验证。

区域合并：

- 区域的最小角 = `Position + (Size < 0 ? Size + 1 : 0)`（逐轴）。所有区域的最小角、最大角取并集，就是整个结构的包围盒，平移到从 (0,0,0) 起。
- 区域重叠时**按 `Regions` 里的先后，后面的非空气方块覆盖前面的**，重叠记一条警告。NBT 复合标签的键顺序按文件里的顺序保留（读取器用有序的 Map）。

### 3.5 Sponge `.schem`（v1–v3；v3 的布局凭记忆）

v1、v2：根复合标签（名字是 `Schematic`）直接有下列字段。v3：根下面再套一层 `Schematic` 复合标签，方块数据挪进 `Blocks` 里。**读取时：根里有 `Schematic` 复合标签就进去，再按 `Version` 分支**，两种嵌套都认。

| 字段 | v1、v2 | v3 |
|---|---|---|
| `Version` | 1 或 2 | 3 |
| `DataVersion` | v2 起有 | 有 |
| `Width`、`Height`、`Length` | `TAG_Short`，**按无符号读**（`& 0xFFFF`） | 同左 |
| `Offset` | 3 个整数，丢掉（只影响粘贴位置） | 同左 |
| 调色板 | `Palette`：复合标签，**键**是方块状态字符串 `minecraft:oak_stairs[facing=north,half=bottom]`，**值**是下标 | `Blocks.Palette`，同左 |
| 方块数据 | `BlockData`：`TAG_Byte_Array`，每格一个**无符号 LEB128 变长整数** | `Blocks.Data`，同左 |
| 方块实体 | `TileEntities`（v1）/ `BlockEntities`（v2） | `Blocks.BlockEntities`，每条含 `Id`、区域内三整数数组 `Pos` 和内容复合标签 `Data` |

- 下标 `i = x + z·Width + y·Width·Length`（和 3.2 的约定相同：x 最快、z 次之、y 最慢），不用换算。
- 变长整数：每字节低 7 位是数据、最高位表示后面还有；一个值最多 5 字节；读出的项数必须正好是 `Width·Height·Length`，多了少了都拒绝。
- 调色板的值可以不连续、不从 0 开始：先把它重排成 3.2 的形状（空气放第 0 项），建一张旧下标 → 新下标的表。值越界的格子当空气并计数。
- 方块状态字符串解析成名字 + 属性后再规范化（属性按键名排序），没写命名空间的补 `minecraft:`。

导出用 v3：无名复合根包含 `Schematic`，写入版本、数据版本、三轴尺寸、零偏移和 `Blocks.{Palette,Data,BlockEntities}`。交换格式都使用 gzip，省略搭建顺序。

### 3.6 方块名的版本差异

游戏读旧结构时会经数据修复（DataFixerUpper）改名，我们不跑它。做一张**小的改名表**（`packages/assets/data/block-renames.json`，自己写的 ID 对照，例如 `minecraft:grass` → `minecraft:short_grass`、`minecraft:chain` → `minecraft:iron_chain`，按 `dataVersion` 区间生效），只收常见的、由实现者对着公开的更新日志（Minecraft Wiki）核对过的条目。查不到模型的方块走 5.7 的退路，不报错。

### 3.7 上限

| 项 | 上限 | 超出时 |
|---|---|---|
| 导入文件大小（压缩后） | 64 MB | 拒绝：“文件太大” |
| 解压后 | 256 MB（`zlib` 的 `maxOutputLength`） | 拒绝 |
| 每轴尺寸 | 1024 | 拒绝 |
| 体积 X·Y·Z | 16 777 216（256³） | 拒绝：“结构太大（最多 256 × 256 × 256 格）” |
| 调色板 | 65 535 项 | 拒绝 |
| 方块实体 | 条数 ≤ 体积且 ≤ 65 536；每条规范化 `data` 的 UTF-8 JSON ≤ 4096 字节 | 超过数量、字节、旗帜层数或行长度时拒绝 |
| Litematica 区域数 | 256 | 拒绝 |
| 网格三角形（第 5.8 节） | 2 000 000 | 网格器拒绝，模板拿到错误（可选模式下是 `null` 并警告） |

体积上限 256³ 的 Uint16 网格是 32 MB，经 IPC 和 `postMessage` 用结构化克隆（转移缓冲）传，一次。

### 3.8 解析放在哪里

- **主进程**：读文件（对话框、拖放、jar 条目）→ gzip 解压 → NBT → `StructureData`。结果按（来源、文件哈希或 jar 的 `revision`）在内存里缓存最近 4 个。
- 渲染进程拿到后再过一遍 zod（`StructureDataSchema`：尺寸、数组长度 = 体积、下标都在调色板内），交给 Worker 前 Worker 一侧的资源回调再校验一次（和贴图、字体一样，Worker 不信任宿主之外的任何东西，宿主也不信任主进程之外的任何东西）。

---

## 4. 来源、存储与 IPC

### 4.1 原版结构

- **原版层要多收录一个前缀。** 现在 `openVanillaLayer` 只收 jar 里的 `assets/` 和根目录 `version.json`（3.4、3.12、decisions.md M2a 都这样写）。改成**再收 `data/minecraft/structure/` 下的 `.nbt`**，但这些路径**不进资源栈的 `has/read/list`**（资源栈仍只认 `assets/`，资源包也碰不到它们），而是挂在原版层对象上一个单独的只读接口 `structures: { list(): string[]; read(path): Promise<Uint8Array | null> }`。这样现有的 `resources.read(path)` IPC 读不到 `data/` 下的任何文件，原版层其余行为不变。
- 结构 ID：`minecraft:<路径>`，路径是 `data/minecraft/structure/` 之后、去掉 `.nbt` 的部分（`minecraft:trial_chambers/chamber/chamber_1`），和游戏 `/place template` 命令的写法相同。ID 正则 `^minecraft:[a-z0-9_\-]+(/[a-z0-9_\-.]+)*$`，再过 `isSafeRelativePath`。
- **哪一层**：生效的原版基底（3.12：最上面启用的原版层）优先，下面的原版层补它没有的（和资源栈同一规则）。没有原版层时原版结构列表为空，选择器里说明“需要原版素材”。
- 原版层的 `revision` 已经包含 jar 的大小和修改时间，结构缓存用它做键。
- 下载缓存（M2a）本来就整份保留 `client.jar`，同样能列出结构，不需要多下载任何东西。

编辑器的配方和物品标签共用原版层授权，只取当前基底 jar 的 `data/minecraft/recipe/**/*.json` 和 `data/minecraft/tags/item/**/*.json`。旧版的 `recipes/`、`tags/items/` 同样支持，同一 ID 优先单数目录。整张表使用同一个游戏版本，缓存随基底切换、关闭或重新打开失效。这些 JSON 只能通过 `recipes:list` 取得解析结果。

### 4.2 用户导入：`UserStructureStore`

照 `UserFontStore`（`apps/desktop/src/main/resources/fonts.ts`）：

- 目录 `userData/structures/`；文件名 `<sha256 前 32 位>.<litematic|schem|nbt>`；ID `user:<sha256 前 32 位>`（正则 `^user:[0-9a-f]{32}$`，拼不出目录外的路径）。
- `index.json`：`[{ id, name, format, size: [x,y,z], solid, importedAt, inventory? }]`，zod 校验，坏条目只丢那一条；先写临时文件再改名。`inventory` 是编辑器的物品栏快照，只保存在索引中。库内 `.nbt` 仍用 `build_order` 记搭建顺序，物品栏不参与内容哈希，也不进入 `.nbt`、`.schem`、`.litematic`。
- 导入：扩展名挑候选 → 复制成临时文件 → 对副本解压、解析（失败就删副本，返回 `unsupported` / `too-large` / `corrupt`）→ 算哈希 → 改名。和字体、资源包一样，校验的是最终保存的那份。
- 库内的写操作串行执行。覆盖先确认旧 ID 仍登记在用户索引中，写入新哈希文件，再原子替换索引，最后回收不同 ID 的旧文件。索引提交失败会回收本次新增文件。断电或文件被占用时可能留下未登记的文件，列表以已提交的索引为准。
- 重命名只写索引；列表、详情、读取用索引里的显示名。名字去除首尾空白后为 1–200 个 UTF-16 码元。
- 同一文件导入两次是同一条（哈希相同）。删除只删这一条和它的文件。
- `1.9` 的数据目录表加一行 `structures/  用户导入的结构（按内容哈希命名）`。

### 4.3 IPC：新命名空间 `structures`

| 方法 | 入参（zod） | 返回 |
|---|---|---|
| `list()` | 无 | `{ vanilla: { available: boolean; gameVersion: string \| null; ids: string[] }; user: UserStructureInfo[] }`。原版只列 ID（1202 个，不打开文件） |
| `info(id)` | 结构 ID | `{ size, solid, distinctStates, format, name, warnings } \| null`（原版结构第一次查时解析一遍，之后进缓存）；选择器显示尺寸用 |
| `read(id)` | 结构 ID | 找到时返回带 `inventory` 的结构，原版或旧结构没有快照时 `inventory` 为 `null`。找不到或无法读取时整个返回值为 `null` |
| `import()` | 无（主进程自己弹对话框） | `ImportStructureResult` |
| `importDropped(file)` | `File`（preload 里 `webUtils.getPathForFile`） | 同上 |
| `remove(id)` | `user:` ID | 新的 `user` 列表 |
| `save(request)` | `{name, size, palette, blocks, order, dataVersion, replaces?, inventory?}`；可选的 `replaces` 只接受用户 ID | 成功 `{ok:true, structure}`；失败 `{ok:false, error}`（too-large、corrupt、not-found）。编辑器用返回的 ID 更新当前条目 |
| `rename(id, name)` | 用户 ID、显示名 | 更新后的 `UserStructureInfo`；条目已删除时为 null |
| `export(id, format)` | 用户 ID、schem 或 litematic；主进程弹保存对话框取得目标 | 成功 `{ok:true}`；取消 `{canceled:true}`；失败 `{ok:false, error}`（not-found、too-large、write-failed） |
| `onChanged(cb)` | `cb(ids: string[])` | 返回取消订阅函数。保存、覆盖、改名、删除、导入提交后，所有窗口收到 `structures:changed` 并可重新 list()；覆盖更换 ID 时为 [旧 ID, 新 ID]，其余为单个 ID。原版层变动走 resources.onChanged |

保存的轴长、体积和调色板数量沿用 3.7。blocks 和可选内容 order（无顺序时传 null）的长度等于体积。步号与显式 DataVersion 都在 0–2147483647 内。dataVersion 为 null 时，主进程等待资源层打开，取当前原版基底 jar 根 version.json 的 world_version。没有原版基底或元数据不可用时，采用 4790（3.3 已核对的 Java 版 26.1.2）。

`inventory` 包含定长数组 `hotbar[9]`、`main[27]`、`armor[4]`，各格和 `offhand` 均为 `null` 或 `{ id, count }`。物品 ID 必须带命名空间，数量为 1–64 的整数。`selected` 为 0–8 的整数，`mode` 为 `creative` 或 `survival`。可选的 `skin` 与模板皮肤参数同形：默认皮肤为 `{ source: 'default', model }`，用户皮肤为 `{ source: 'user', id, model }`。`model` 为 `wide` 或 `slim`，`id` 为原始 PNG 的 SHA-256（64 位小写十六进制），两种形状均拒绝额外字段。旧快照没有 `skin` 键时，读回的快照也省略该键。传入快照时整份替换；覆盖时省略快照会保留原条目的快照，新条目缺省时读回 `null`。

`window.allay.recipes.list()` 无参数。正常返回 `{ version, recipes, skipped }`，`skipped` 计入未知类型、损坏、超大或原料无法解析的配方。没有已授权且启用的基底时返回 `{ version: null, recipes: [], skipped: 0, reason: 'no-vanilla' }`。配方和标签合计最多 8192 个 JSON，每个最多 128 KiB，总读取上限 16 MiB，整张配方表最多 250000 个展开后的候选物品。超过整表上限时返回空表和 `reason: 'limit-exceeded'`。两种原因均可由前端本地化。

`Recipe.id` 带命名空间，`type` 为 `crafting_shaped` 等短名。有序配方提供去掉外围空白的 `pattern` 和按符号索引的 `key`，无序和其他类型提供 `inputs`，每个原料都是展开并去重的候选物品 ID 数组。转化的输入顺序为原料、材料，现代锻造为模板、基底、附加物，旧式锻造省略模板。`result` 为 `{ id, count }`，`smithing_trim` 的产出取决于输入装备，表中记为 `null`。标签支持嵌套，必需引用缺失或成环时该标签不可用。

模型网格器还要读很多个小 JSON（一间房 50–200 个），给 `resources` 加一个批量方法：

| 方法 | 入参 | 返回 |
|---|---|---|
| `resources.readMany(paths)` | 1–512 个安全相对路径，每条最长 512 字符。`assets/<命名空间>/` 下接受 `blockstates/**/*.json`、`models/**/*.json`（含直接子文件和任意子目录）及 `items/*.json`（仅直接子文件） | 按入参顺序返回 `(Uint8Array \| null)[]`，缺失或超过 1 MiB 的条目为 `null` |

`readMany` 只是 `read` 的批量版，权限不比 `read` 大（`read` 本来就能读资源栈里任意 `assets/` 路径）。

---

## 5. 通用方块模型网格器

### 5.1 分工

| 步骤 | 在哪里 | 包 |
|---|---|---|
| 方块状态 → 模型列表（变体、multipart） | 宿主（渲染进程主线程的 `resource-client`），按 `resourceStamp` 缓存 | `@allay/assets` 的 `resolveBlockState`（纯逻辑） |
| 模型 → 烘焙好的面（parent 链、贴图变量、元素旋转、整体旋转、uvlock） | 同上 | `@allay/assets` 的 `bakeModel`（纯逻辑） |
| 贴图 | 引擎现有的贴图通道（`ctx.resources.texture` 同一条路，含动画贴图） | 不变 |
| 面剔除、合批、建几何体 | 引擎 Worker | `@allay/engine` 的 `structure-mesh.ts`（要 `three`） |

宿主交给 Worker 的是新资源种类 `structure`（`ResourceKindSchema` 加一项）：`StructureData` + 每个调色板项的**烘焙模型**：

```ts
interface BakedQuad {
  pos: Float32Array;          // 4 个角 × xyz，方块内坐标 0–1（已应用元素旋转和整体旋转）
  uv: Float32Array;           // 4 个角 × uv，0–1（已应用面的 uv、rotation 和 uvlock）
  texture: string;            // 资源 ID：minecraft:block/tuff_bricks
  cull: Face | null;          // 旋转后的 cullface
  tint: number;               // tintindex，没有是 -1
  shade: boolean;             // 元素的 shade
  dir: Face;                  // 旋转后的面方向（面明暗按它取系数）
}
interface BakedBlock {
  quads: BakedQuad[];         // 多个 multipart 部件和带权重的变体选定后合在一起
  fullFaces: number;          // 6 位：这个方块在哪些方向上是“完整不透明的面”（5.4 剔除邻居用）
  render: 'opaque' | 'cutout' | 'translucent';
  fallback: null | 'catalog' | 'entity' | 'fluid' | 'particle' | 'placeholder' | 'hidden';   // 5.7
}
```

为什么放宿主不放主进程：主进程只管“给文件”，解析成几何的纯逻辑和 PNG 解码一样放在宿主，缓存跟着 `resourceStamp` 走（现有 `resource-client` 已经这么做）；为什么不放 Worker：Worker 不能读文件，按方块状态逐个回调要来回上百次，不如宿主一次烘焙好整张调色板。

### 5.2 方块状态

- `variants`：键是逗号分隔的 `属性=值`（空串匹配所有状态）。**匹配规则：键里写的每个属性都要和方块状态相同**（键可以只写一部分属性）。多个键都匹配时取 JSON 里先出现的（和游戏一致：游戏要求不重叠，出现重叠时我们给出确定的结果）。
- 值是一个模型，或带 `weight` 的模型数组：游戏按方块位置的随机数挑。**我们用 `hash32(x, y, z, 调色板下标)`**（固定的整数哈希，和 `ctx.random` 无关、和模板种子无关）按权重挑，结果是确定的；挑出来的和游戏同一位置的**不一定相同**（游戏的位置随机数算法在类文件里，按规定不看），文档和测试只要求确定性。
- `multipart`：每项 `{ when?, apply }`，`apply` 同上（可以是带权重的数组）。`when` 支持：属性条件（值可以是 `a|b|c`，可以用 `!` 取反——这一点凭记忆，较新版本才有）、`OR: [...]`、`AND: [...]`，可嵌套。没写 `when` 的总是生效。所有生效的部件的面合在一起。
- 每个模型引用上的 `x`、`y`（0/90/180/270）、`uvlock`（26.1.2 的方块状态里 x 有 90/180/270，y 有 90/180/270，核对过）。
- 方块状态文件不存在、属性不认识、一个都匹配不上：走 5.7。

### 5.3 模型

- `parent` 链：最深 32 层，检测环；`builtin/generated`、`builtin/entity` 这类内置父模型没有元素（26.1.2 的方块模型里一个都没有，核对过；资源包可能有），当“没有元素”处理。
- `textures`：`#变量` 逐层解析，最多 32 次跳转；解析到底还是 `#...` 或缺失 → 这张面用占位图并警告一次。贴图 ID 没写命名空间的补 `minecraft:`。
- `elements`：子模型有 `elements` 就整个替换父模型的（游戏的规则）。每个元素：
  - `from`、`to`：−16 到 32（游戏允许的范围），除以 16 变成方块内坐标。
  - `rotation`：`{ origin, axis, angle, rescale }`。26.1.2 里的角度只有 0、±22.5、±45（核对过），实现时接受任意有限值。`rescale` 按 `1 / cos(angle)` 在另两轴上放大（游戏的做法；45° 时是 √2，交叉植物靠它铺满格子）。较新版本可能允许多轴旋转：认不出的写法按没有旋转处理并警告一次。
  - `shade`：默认 true；false 的面不乘面明暗。
  - `faces`：每个方向可选；`uv` 默认按元素在这一面上的投影自动算（游戏的规则）；`rotation`（0/90/180/270）旋转 UV；`cullface`；`tintindex`。
- 整体旋转：先绕 X 再绕 Y，绕方块中心（游戏的顺序）；位置、面方向、`cullface` 一起转。
- **uvlock**：整体旋转后，把面的 UV 按“世界方向”重新对齐，让贴图不跟着转（楼梯侧面的砖缝保持水平）。做法是对每个面，按整体旋转把 UV 的两个轴映射回世界轴、再按面方向取投影；具体公式在实现时写进代码注释，并用 T-STR-MDL-4 对一组手算的期望值核对。
- `ambientocclusion`、`display`、`gui_light`、`light_emission`（26.1.2 里有 4 处）：读到但不用（10.3 的后续项）。

### 5.4 面剔除

- 一个面有 `cull` 方向时，看那个方向的邻居：邻居的 `fullFaces` 在**相对的方向**上有位，就不画。
- `fullFaces` 的算法（每个调色板项算一次）：在某个方向上，这个方块所有朝那个方向、`cull` 等于那个方向、贴在方块边界（坐标 = 0 或 1）、贴图完全不透明（5.5 认的 `opaque`）的面，合起来**覆盖整个 1 × 1 的面**，就记一位。覆盖用 16 × 16 的格子判断（模型坐标是 1/16 的整数倍时精确；不是整数倍时保守地当作不覆盖）。
- 同一种半透明方块之间（相邻的玻璃、水）：游戏会把它们中间的面剔掉。我们对 `render` 不是 `opaque`、且邻居是**同一个方块名**的情况，同样剔掉相对的、`cull` 方向上的面。
- 结构边界外当空气（边界上的面都画）。
- 没有 `cull` 的面（交叉植物、楼梯内部的台阶面）总是画。

### 5.5 渲染类型

游戏在类文件里写死哪些方块是镂空（cutout）、半透明（translucent），JSON 里没有（26.1.2 的模型里没有 `render_type`，核对过）。我们按**贴图的透明度**判断，再用一张小的覆盖表修正：

- 一个烘焙方块用到的所有贴图都没有 alpha < 255 的像素 → `opaque`。
- 有 alpha 只取 0 或 255 → `cutout`（片元着色器里 alpha < 0.5 丢弃，不排序）。
- 有中间值 → `translucent`（混合、按距离排序，见 5.8）。
- 覆盖表 `packages/assets/data/render-types.json`（自己写）：方块目录里已有的 `render` 字段沿用；另外例如树叶在“快速”画质下也是 cutout、冰是 translucent。

判断依赖贴图像素，所以在 Worker 里贴图到手后做（贴图在引擎缓存里有 CPU 侧的像素，`TextureInfo.pixels`）；`fullFaces` 也因此在 Worker 里最终确定（宿主先按几何算出候选位，Worker 再去掉贴图不全不透明的面）。

### 5.6 着色

`tintindex` ≥ 0 的面乘一个颜色。游戏按方块写死在代码里，我们写一张表 `packages/assets/data/block-tints.json`（自己写的 ID → 着色种类）：

| 着色 | 方块（举例） | 值 |
|---|---|---|
| `grass` | `grass_block`、`short_grass`、`tall_grass`、`fern`、`large_fern`、`sugar_cane`、`potted_fern` | 现有 `tints.json` 的常量 |
| `foliage` | 橡木、丛林、金合欢、深色橡木、红树树叶，`vine` | 同上 |
| `foliage_spruce`、`foliage_birch` | 云杉、白桦树叶 | 同上 |
| `water` | `water`、`water_cauldron`、`bubble_column` | 同上 |
| `redstone` | `redstone_wire` | 按 `power` 0–15 的 16 个常量（实现时按公开资料填，标“凭记忆”或附出处） |
| `stem` | `melon_stem`、`pumpkin_stem` | 按 `age` 0–7 插值 |
| `lily_pad` | `lily_pad` | 一个常量 |

没在表里但有 `tintindex` 的面不着色并警告一次（会偏灰，比报错好）。

### 5.7 找不到模型时的退路（按顺序）

1. **方块目录**（`packages/assets/data/blocks.json`，现有 278 个整方块）：方块名在目录里 → 按目录画立方体（和 `ctx.resources.block()` 同一套）。
2. **方块实体按实体模型画**：游戏用代码画的方块（模型 JSON 里只有 `particle`，26.1.2 的 `block/chest.json` 正是这样，核对过）。宿主不知道实体模型，只给空的部件和 `fallback: 'entity'`（`BLOCK_ENTITY_RE`，只认原版命名空间）。引擎收到载荷、校验完以后，按方块状态把 F5 的实体模型照游戏的放法（ChestRenderer、ShulkerBoxRenderer、BedRenderer、BannerRenderer、SkullBlockRenderer、ConduitRenderer、DecoratedPotRenderer、BellRenderer、CopperGolemStatueBlockRenderer 的变换）摊成普通的方块面（`withBlockEntities`），这些面和别的方块一起合批，逐方块变换照常生效：
   - 箱子、陷阱箱、末影箱、铜箱子（四种氧化程度，涂蜡的同贴图）：单个和左右两半（各宽 15 像素，不画相接的面，`_left` / `_right` 的贴图），按 `facing` 转
   - 潜影盒（17 种）：按 `facing` 六个方向
   - 床（16 种颜色 × 头、脚）：按 `facing`
   - 旗帜（16 种颜色，插地 16 个转角、挂墙 4 个朝向）：底色是图案 `base` 按染料的贴图颜色染；载荷带方块实体数据（`blockEntities`）时按 `patterns` 叠图案层
   - 头颅（骷髅、凋灵骷髅、僵尸、苦力怕、末影龙、猪灵、玩家；插地 16 个转角、挂墙 4 个朝向）：玩家头用默认皮肤
   - 潮涌核心：没激活的壳，在格子正中
   - 饰纹陶罐：按 `facing` 转；载荷带方块实体数据时四面按 `sherds`（back、left、right、front）换图案，没有时是素面
   - 带数据的格子各自一份烘焙结果（`blockEntityCells`，同样的状态和数据共用），网格规划时代替调色板那一项（`PlanOptions.cells`）；调色板不变，所以编辑器和宿主的调色板仍一一对应
   - 钟：架子照常按方块模型烘焙，钟身由引擎加在后面（宿主也给 `fallback: 'entity'`）
   - 铜傀儡雕像（四种氧化程度，涂蜡的同贴图）：按 `copper_golem_pose` 四种姿势、`facing` 转
   - 附魔台的书：合着、不转不浮（附近没有玩家时的样子）；讲台上的书：`has_book=true` 时，按 `facing` 摆、翻开的样子固定（游戏也是固定的）。两种的方块模型都照常烘焙，书加在后面
   - 静止的样子：箱子、潜影盒合着，旗面不摆，头颅不动。面明暗按每个面转完以后最接近的方向取（游戏按法线算实体光，转了 22.5° 的头颅会差一点）
   - 告示牌（原版的十二种木头）：立着、挂墙、悬挂（吊顶、吊在中间、挂墙）的板按模型画；方块实体数据里的文字（正反两面各四行）用游戏字体画在板上，发光字全亮、带描边，按染料换颜色。模组的告示牌没有模型，按第 4、5 项画。刷怪笼、试炼刷怪笼里的生物按方块实体数据画（有模型的生物，见下）；营火上烤的东西、宝库里展示的物品按方块实体数据画（物品模型同 `item()`）；别的方块实体内容（箱子里的东西等）不画
3. **流体**：`water`、`lava`（方块状态只指向一个只有 `particle` 的模型）。画成高度按 `level` 的方块：`level` 0 是 14/16 高（顶面），侧面贴 `block/water_flow` / `block/lava_flow`、顶面贴 `block/water_still` / `block/lava_still`（动画贴图，引擎已经会播），水按 `water` 着色。和相邻的同种流体之间不画面。`waterlogged=true` 的方块另外叠一份水。
4. **`particle` 立方体**：模型有 `particle` 贴图但没有元素 → 用它画一个整方块。
5. **占位立方体**：品红黑棋盘格（3.2 的占位图）。

每种退路按方块名各警告一次，汇总进 `LoadResult.warnings`（“12 种方块按实体模型画（方块实体）：chest、red_bed…”），不刷屏。

### 5.7.1 模组方块，和“哪些方块画不全”（2026-12-24）

模组方块和原版走同一条路：方块状态（`variants`、`multipart`、带权重的）、旋转、`uvlock`、别的命名空间里的父模型、按贴图判断的镂空和半透明，都支持。不同的地方：

- **染色**：颜色写在模组代码里，读不到，`tintindex` 的面按原贴图画，单独提示。
- **发光**：只认模型里的 `light_emission`（带灯光的合成里那个面至少这么亮，只对模组方块生效）。写在代码里的发光等级读不到，模组的灯在带灯光的合成里不会自己发亮。
- **自定义加载器**（模型里有 `loader`）：几何由模组代码生成。模型自己有 `elements` 就画它；没有时从它自己的字段（`model`、`frame`、`support` 等，液体除外）里找第一个有元素的普通模型来画，标为“只画出一部分”。
- **只有代码渲染的**（模型没有元素）：用粒子贴图画整方块，没有粒子贴图时画占位方块，不变成空气。门、告示牌属于这类。
- **世界里看不见的**：模型没有元素、粒子贴图取的是物品图标（`item/` 下的），和原版的光源、屏障一样，不画，列表里标“不画”。
- 一个面转得离方块超过 8 格时不画这个面。

**查询**：`buildBlockReport`（`packages/assets/src/block-report.ts`）给出总格数、画不全的方块（ID、格数、原因、画成了什么、缺的模型或贴图）和没染色的方块。原因有四种：

| 原因 | 意思 |
|---|---|
| `no-blockstate` | 没有方块状态文件，或文件里没有这种状态。多半是没加这个模组 |
| `missing-model` | 模型或它的某一级父模型读不到 |
| `missing-texture` | 模型在，贴图不在 |
| `code-rendered` | 形状由代码生成 |

渲染进程用 `reportBlocks(palette, counts)`（没存成结构的选区也能查）和 `reportStructure(id)`（`engine-host/structure-client.ts`）。界面上在结构控件下面显示一行，点开是列表；导入结构后选中的就是它，所以导入完马上能看到。

### 5.8 合批、绘制调用与预算

几何体（Worker 里，`structure-mesh.ts`）：

- 按 `(贴图, 渲染类型)` 分组，每组一个 `BufferGeometry`，**所有组放进一个 `Group`** 交给模板。
- 顶点格式（交错）：位置 3 × float32（结构坐标，原点在结构的最小角）、UV 2 × float32、颜色 4 × uint8（面明暗 × 着色，归一化）、方块序号 1 × uint32（逐方块变换用，见 6.2）。28 字节 / 顶点，每个面 4 个顶点、6 个索引（uint32）。
- 动画贴图（`.mcmeta`）单独成组，用引擎现有的动画材质，按 t 播放。
- **组太多时用图集**：不同贴图超过 64 种时，把静态贴图拼进一张 2048 × 2048 的图集（16 像素的贴图能放 16 384 张；高清资源包的大贴图放不下的单独成组），图集里每张贴图四周留 1 像素的边防止 mipmap 串色。第一阶段的估算里一间房的贴图只有 8–20 种，所以图集是大结构才走的路。
- 半透明组：每帧（每个子帧）按相机到**面中心**的距离从远到近排索引，距离相等按面序号（确定的平局规则）。只有半透明面参与排序，数量一般很少；超过 50 000 个半透明面时改成按方块排序并警告。
- 预算：
  - 一个结构的网格 **≤ 2 000 000 个三角形**（3.7），超了拒绝；**≤ 256 个绘制调用**（有图集时远低于此）。
  - 几何体的 CPU 内存约 `三角形数 × 2 × 28 + 三角形数 × 12` 字节：1 百万个三角形约 68 MB，2 百万约 136 MB。Worker 建完后把 CPU 侧的数组交给 GPU 就释放（`BufferAttribute.onUpload`），只留逐方块变换用的小表。

### 5.9 网格器之外：缓存

- 宿主按 `(resourceStamp, 方块状态字符串)` 缓存烘焙结果，按 `(resourceStamp, 模型 ID)` 缓存解析过 parent 的模型。资源栈一变整个清空（现有规则）。
- Worker 按 `(结构 ID, 结构的 revision, resourceStamp, 选项)` 缓存几何体，模板 `dispose` 或换模板时释放（和贴图缓存同一套分代）。

---

## 6. 模板接口与参数

### 6.1 参数类型 `structure`

| `type` | 值 | 专有字段 | 界面控件 |
|---|---|---|---|
| `structure` | 结构 ID 字符串 | `default`（结构 ID）`allowImport?`（默认 true） | 结构选择器（6.4） |

- 值的正则：`^(minecraft:[a-z0-9_\-]+(/[a-z0-9_\-.]+)*|user:[0-9a-f]{32})$`，长度 ≤ 256。格式不对的回到默认值（4.4 的规则）。格式对、但这台机器上没有这个结构的，**值保留**（换一台装了游戏的机器就有了），运行时按 6.2 的可选模式处理。
- 工程文件：`user:` 结构按哈希存在 `userData/structures/`，和导入的字体一样**不进** `.allay` 的 `files`；打开工程时找不到就提示一次（“工程用到的结构 xxx 不在这台电脑上”）并让参数回到默认值，和 1.9 对 `files` 的处理一致。
- 预设里可以存 `minecraft:` 结构；存 `user:` 结构的预设在别的机器上同样回到默认值。

### 6.2 运行时接口

模板可在 `setup` 中直接用稠密网格搭建结构。以下两格的 x 坐标分别为 0 和 1，原点在结构最小角。返回的 `StructureHandle` 和导入结构一样支持 `block(i)`、`mesh()`、`setBlock` 和 `commit`。

```ts
const handle = await ctx.resources.buildStructure({
  size: [2, 1, 1],
  palette: ['air', 'oak_stairs[facing=east,half=bottom,shape=straight]', 'stone_slab[type=top]'],
  blocks: [1, 2],
}, { cutaway: true });
const mesh = handle.mesh();
ctx.scene.add(mesh.object);
```

`size` 依次为 X、Y、Z，每轴最多 1024，体积最多 256³。`palette` 最多 65,535 项，第一项为空气。`blocks` 接受数组或类型化数组等 `ArrayLike<number>`，长度必须等于体积，按 `(y * Z + z) * X + x` 存放非负安全整数。可选的 `blockEntities` 使用第 3 节的 `{ index, data }` 白名单，每个非空气格至多一条。重复、越界、无效数据、非法尺寸或数组长度均在请求模型前拒绝。越界调色板下标、无法解析的状态或缺失模型以黑紫方块显示，并通过 `warnings` 报告。超过 200 万个三角形或 256 次绘制调用时装载失败。`update` 中发起构造会同步抛错。

```ts
// SetupContext.resources 里加：
structure(id: string, opts: StructureOptions & { optional: true }): Promise<StructureHandle | null>;
structure(id: string, opts?: StructureOptions): Promise<StructureHandle>;
// 可选的重载写在前面（同 block/item，decisions.md“模板接口补能力”第 1 项：ReturnType 取最后一个重载）

interface StructureOptions {
  shading?: boolean;         // 面明暗，默认 true
  hide?: readonly string[];  // 再隐藏这些方块名（例如 'minecraft:water'）
}

interface StructureHandle {
  readonly id: string;
  readonly size: readonly [number, number, number];
  readonly blockCount: number;                  // 画出来的方块数（不含空气和隐藏的）
  readonly warnings: readonly string[];
  /** 整个结构的网格：一个 Group，原点在结构最小角，1 格 = 1 单位。每次调用给一个新的 Group，几何体和材质共享 */
  mesh(): StructureMesh;
  /** 第 i 个方块的位置（格坐标）和方块名；i 按 y、z、x 递增排（和 StructureData 的下标顺序一致），只读、同步 */
  block(i: number): { x: number; y: number; z: number; name: string };
}

interface StructureMesh {
  object: THREE.Object3D;
  /** 逐方块变换：相对方块原位的平移（格）、绕方块中心的等比缩放、不透明度。和 BlockInstances 同一个用法 */
  setBlock(i: number, offset: readonly [number, number, number], scale: number, opacity?: number): void;
  setOpacity(a: number): void;                  // 整体
  commit(): void;                               // 一帧里改完后调用一次
  copies(count: number): ObjectCopies;          // 画很多份，网格只有一份（animation-editor.md 3.6）
}
```

- `id` 可以直接是 `structure` 参数的值。
- 失败（结构不存在、没有原版素材、超预算）：非可选的抛 `TemplateResourceError`（加载失败，界面给出原因）；可选的给 `null`、不记警告，模板自己换画法。
- **逐方块变换的实现**：一张 RGBA32F 的数据贴图（`ceil(sqrt(方块数))` 见方，100 万个方块是 1000 × 1000 = 16 MB），每格存 (dx, dy, dz, scale)，另一张 R8 存不透明度；顶点着色器按 `方块序号` 取样（`onBeforeCompile`，和现有 `BlockInstances` 的逐实例属性同一处实现）。`commit` 只上传改过的行范围。没调过 `setBlock` 的网格不建这两张贴图（零开销）。
- 不透明度 < 1 的方块：不透明组和镂空组按“抖动丢弃”（有序抖动，按屏幕像素和方块序号定阈值，确定的）实现，不改成半透明混合，避免整个结构都要排序。和 `BlockInstances.setOpacity` 现在的做法对齐（实现时核对现有做法，不一致时以现有的为准并记录）。
- 模板只用公开接口拿到这些，`THREE` 对象照旧由 `ctx.THREE` 给。

### 6.3 确定性

- `mesh()` 的内容只取决于（结构数据、资源栈、选项），不取决于调用时机和次数。
- 遍历顺序：调色板按 3.2 的规范化排序；方块按下标；面按 `(组, 方块下标, 模型里的面顺序)`。
- 变体挑选用 5.2 的坐标哈希。
- 半透明排序的平局规则见 5.8；抖动阈值只取决于屏幕像素坐标和方块序号。
- 引擎测试 T-STR-ENG-2 对同一帧渲染两次逐字节比较，再乱序取帧比较（和现有确定性测试同一套）。

### 6.4 属性面板的结构选择器（第二阶段做，文案双语）

- 弹层：顶部搜索框（按 ID 路径、分组名的两种语言搜索，空格分词，同 3.12 的搜索规则）；左侧分组树，右侧列表。
- 分组：**原版**按路径第一段分组（`trial_chambers`、`village`、`ancient_city`、`bastion`、`end_city`、`woodland_mansion`、`shipwreck`、`underwater_ruin`、`trail_ruins`、`ruined_portal`、`pillager_outpost`、`igloo`、`fossil`、`nether_fossils`，26.1.2 里一共 14 组 + `empty.nbt`，核对过），二级按第二段（村庄的 `plains/houses`）。分组名的中英文写在 `packages/assets/data/structure-groups.json`（自己写，例如 `trial_chambers` → “试炼密室 / Trial Chambers”）；文件名本身不翻译，原样显示。**我导入的**单列一组，每条有删除按钮。
- 每一条显示尺寸和方块数（`structures.info`，懒加载，看得见的才查）。第一轮不做缩略图（每条要渲染一次，1202 条）；缩略图作为后续项，做时走杂务 Worker、按 `(结构, resourceStamp)` 缓存到 `cache/thumbs/`。
- 选择器底部“导入结构…”（`.litematic`、`.schem`、`.nbt`），拖放到弹层上同样导入。导入失败的提示分“格式不支持”“文件太大”“文件损坏”三种。
- 没有原版素材时，原版分组位置显示一句说明和“打开资源设置”按钮。
- 新增文案（第二阶段写进 i18n，两种语言都有），草案：

| 键 | zh-CN | en |
|---|---|---|
| `params.structure.search` | 搜索结构 | Search structures |
| `params.structure.groupVanilla` | 原版结构 | Vanilla structures |
| `params.structure.groupUser` | 我导入的 | Imported |
| `params.structure.import` | 导入结构… | Import structure… |
| `params.structure.size` | {{x}} × {{y}} × {{z}}，{{count}} 个方块 | {{x}} × {{y}} × {{z}}, {{count}} blocks |
| `params.structure.needsVanilla` | 原版结构来自游戏文件。添加原版素材后可以在这里选。 | Vanilla structures come from the game files. Add vanilla assets to pick from them here. |
| `params.structure.error.unsupported` | 不支持这种文件。可以导入 .litematic、.schem 或 .nbt。 | This file type isn't supported. You can import .litematic, .schem or .nbt. |
| `params.structure.error.tooLarge` | 结构太大（最多 256 × 256 × 256 格）。 | The structure is too large (up to 256 × 256 × 256 blocks). |
| `params.structure.error.corrupt` | 文件读不出来，可能已损坏。 | The file couldn't be read. It may be damaged. |
| `params.structure.missing` | 这个结构不在这台电脑上，已换回默认。 | This structure isn't on this computer. Switched back to the default. |
| `params.structure.approx` | {{count}} 种方块用了近似画法 | {{count}} block types are drawn approximately |

---

### 6.6 能单独动的格子

`StructureOptions.movable` 列出要单独动的格子（最多 256 个，每个最多再列 64 种方块状态），`StructureMesh.cells` 按同样的次序给出控制它们的对象 `StructureCell`：改 `object` 的位置、旋转、缩放，用 `set({ state, open, opacity })` 换样子。动画编辑器的方块格图层就用它（`docs/animation-editor.md` 12.12）。

- 这些格子不进整个结构的网格，各建一小份；邻居露出来的面照空气补上，含水的格子水留在原地。没列出的格子仍是原来那几次绘制，不写 `movable` 的结构走原来的路径。
- 开合（`packages/engine/src/block-opening.ts`）认方块状态，不认名字：有 `hinge` 的是门，`half` 加 `facing` 加 `open` 是活板门，`in_wall` 是栅栏门，`face` 加 `powered` 是拉杆和按钮，其余有 `open` 的过半时换成打开的模型。中间的样子是把合着的模型刚体转过去，两头正好是资源栈里的两个模型，资源包和模组方块一样能用。箱子和潜影盒的盖按实体模型转。
- 缺素材、画成占位的方块不开合。
- 不能和 `copies()` 一起用。和 `cutaway` 一起用时，格子也留在整个网格里，由模板决定画哪一份。

## 7. 示例模板与使用

### 7.1 示例内置模板（第二阶段）

暂名 `structure-reveal`（转场，编号接目录之后）：结构从画面中心“弹出”，逐层（按 y）或按到中心的距离逐块飞入落位，镜头绕一圈，再整体缩回。参数：`structure`、`order`（enum：逐层 / 由内向外 / 随机，带 `ui: 'pattern'`）、`spin`（angle）、`duration`、`easing`、`seed`、`sound`。没有原版素材也没有导入结构时，用可选模式拿到 `null`，改画一个由方块目录里的方块拼的小房子（引擎现有的 `block()` 句柄），保证 T-AST-2 的前提下照样能预览。

### 7.2 C101

C101 pocket-find 的任务卡由做模板的会话按 7.1 的接口实现；那间带家具的试炼密室按 1.1 的说明由用户导入。

### 7.3 默认值

`plains_small_house_1` 自成一体、体积小、方块种类多（24 项调色板），比试炼密室外壳更适合当默认值和测试场景；示例模板默认用它，预设里放一个 `trial_chambers/chamber/chamber_1`。

---

## 8. 风险与兜底

### 8.1 版本漂移

- 原版结构和模型随游戏版本变化。我们只解析格式，不依赖具体内容；单元测试只用夹具。对本机真实 jar 的检查做成手动冒烟脚本 `scripts/smoke-structures.ts`（列出全部结构、逐个解析、统计退路），不进 `pnpm check`，和 `scripts/smoke-vanilla.ts` 同一个做法。

### 8.2 第三方格式的记忆偏差

- Litematica 的打包方式按数组长度自动认（3.4）。
- Sponge v3 的嵌套两种都认（3.5）。
- **H-STR-1（人工确认）**：请人用真实的 Litematica（尽量包括 `Version` 6 和 7 各一个）和 WorldEdit 存的 `.schem`（v2、v3 各一个）在应用里导入，看尺寸、朝向（不要镜像）、楼梯和台阶的方向对不对。真实文件不进仓库。

### 8.3 画法和游戏不完全一样的地方（如实写进 decisions.md）

- 没有平滑光照和环境光遮蔽：整体会比游戏里“平”。
- 变体随机挑选和游戏同一位置的不一定相同。
- 方块实体（箱子、潜影盒、床、旗帜、头颅）按实体模型画，但不动、旗帜只有底色；告示牌不画；其他方块实体是 `particle` 立方体。
- 渲染类型按贴图透明度推断，个别方块可能和游戏不同（覆盖表修正）。

---

## 9. 范围变更（要确认）

### 9.1 和 `01-product-architecture.md` 1.2 的冲突

1.2“v1 不做”表里这一行：

| 不做 | 原因 |
|---|---|
| 读取资源包自带的模型 JSON | v1 用应用自带的方块目录 |

结构里大部分方块不是整方块（楼梯、台阶、活板门、铜灯、锁链、蜘蛛网、刷怪笼），方块目录画不了，所以这个功能**必须**在运行时读模型 JSON。有两种范围：

| | 范围 A：只读原版模型 | 范围 B：也读用户资源包的模型 |
|---|---|---|
| 读哪里 | `blockstates/`、`models/` 只从原版层读（多个原版层时按 3.12 的基底规则）；**贴图仍然走整个资源栈**，资源包换贴图照样生效 | `blockstates/`、`models/` 和贴图一样走整个资源栈，最上面的层胜出（游戏的规则） |
| 和游戏的一致性 | 资源包只改贴图时一致；改了模型的资源包（3D 资源包、“更好的草”、自定义模型）在我们这里显示原版的形状，贴图却是资源包的，个别情况下 UV 对不上（资源包把贴图按自己的模型重新排了） | 一致 |
| 安全面 | 输入只来自原版 jar（可信度高的数据，但仍按不可信处理、照样 zod + 上限） | 多出资源包作者写的 JSON：同样的上限就够（parent 32 层、环检测、每个模型 ≤ 4096 个元素、文件 ≤ 1 MB、`#变量` 32 跳）。不执行任何东西，最坏是画错或超预算被拒 |
| 实现量 | 网格器一样；多一处“只问原版层”的读取函数（`readVanillaOnly(path)`，主进程里按层过滤） | 网格器一样；读取就是现有的 `resources.read` / `readMany` |
| 测试量 | T-STR-MDL-* 一套 | 再加 T-STR-MDL-8（资源包覆盖模型、坏模型退回下一层或退路） |
| 性能 | 一样 | 一样；资源包模型可能更细（元素多），受 2 M 三角形预算约束 |
| 1.2 改法 | 改这一行（见 9.2） | 删掉这一行（见 9.2） |

**建议范围 B**：多出的代码量很小（读取本来就走资源栈，限制成只读原版反而要多写一个函数），和游戏、和 1.1 第 4 条“加了资源包，画面跟着变”一致；安全面上多出的只是“格式化数据”，已有上限兜住。范围 A 的好处只在“资源包作者的模型不可能把画面弄坏”，代价是 3D 资源包的用户看到原版形状配资源包贴图，可能错位。

### 9.2 文档要改的地方（第二阶段提交时一起改）

- `01` 1.2 “v1 做”加一条：
  > - 结构：导入 `.litematic`、`.schem`、`.nbt`，选用用户游戏文件里的原版结构；方块按运行时读到的方块状态和模型 JSON 画（用户于 2026-11-30 经主控要求加入，`docs/structures.md`、`docs/decisions.md`“结构与方块模型”）。
- `01` 1.2 “v1 不做”：
  - 范围 B：删掉“读取资源包自带的模型 JSON”这一行，在“结构”那条里写明“原来‘v1 不做’里有‘读取资源包自带的模型 JSON’”（和自动更新那一行的写法一样）。
  - 范围 A：改成 `| 读取资源包自带的模型 JSON | 结构里的方块按原版的模型画，资源包只替换贴图（docs/structures.md 9.1）；方块目录照旧用于方块参数 |`。
  - 两种范围都加一行：`| 结构里的实体和方块实体内容 | 见 docs/structures.md 1 |`。
- `01` 1.8 IPC 表加 `structures` 一行、`resources` 加 `readMany`；1.9 数据目录加 `structures/`。
- `03` 3.4 / 3.12：“jar 里只读 `assets/` 和根目录的 `version.json`”改成“……和 `data/minecraft/structure/` 下的结构文件（不进资源栈，只经 `structures` 读，`docs/structures.md` 4.1）”。
- `03` 3.7 末句“读取资源包自带的模型 JSON 留给以后的版本”改成“结构里的方块按运行时读到的模型 JSON 画（`docs/structures.md` 5），方块参数和 `ctx.resources.block()` 仍用这份目录”。
- `04` 4.4 参数表加 `structure` 一行；4.5 `resources` 加 `structure()` 和三个接口；4.11 加 T-STR 的引用。
- `docs/template-authoring.md` 加一节用法。

### 9.3 `decisions.md` 条目草稿

> ## 结构与方块模型（2026-11-30 起）
>
> **来由**：复刻参考影片 C101 时发现画面里是一整间试炼密室。用户（经 ccleaf 会话、主控转达）要求支持导入 `.litematic`、`.schem`，并默认可以选任意原版结构，细节交给实现者。设计见 `docs/structures.md`。
>
> **范围变更（用户于 2026-11-__ 确认，经主控转达）**：v1 加入“结构”；为画出结构里的非整方块，运行时读取方块状态和模型 JSON。范围选 [A：只读原版层的模型 / B：和贴图一样走整个资源栈]。`01` 1.2 “v1 不做”里的“读取资源包自带的模型 JSON”一行 [改为…… / 删除]。
>
> **硬性规则**：原版结构、方块状态、模型都只在运行时从用户本机 jar 或已获批的下载缓存读，不复制、不打包（规则 1、10）；测试夹具由脚本现拼，内容是虚构的。原版层多收录 `data/minecraft/structure/`，但不进资源栈，`resources.read` 读不到 `data/`。
>
> **偏离游戏的地方**：没有平滑光照和环境光遮蔽；带权重的变体按我们自己的坐标哈希挑；方块实体（箱子、潜影盒、床、旗帜、头颅）按实体模型画但不动、旗帜只有底色、面明暗按最接近的方向取；渲染类型按贴图透明度推断；默认的原版结构选择器展示单个零件。单独的拼装入口见第 14 节。
>
> **格式的记忆偏差**：Litematica 的位打包按数组长度自动认紧密打包或不跨 long；Sponge v3 的两种嵌套都认。H-STR-1、H-STR-2 待人确认。

### 9.4 人工确认项

H-STR-0（范围 A 还是 B）已由主控于 2026-11-30 定为 **B**（13 节）。其余人工确认项按里程碑列在 13.6。

---

## 10. 性能估算（估算，未实测）

### 10.1 依据

- 原版结构的大小来自 26.1.2 jar（核对过，读文件统计，不是性能测量）：`chamber_1` 24 × 19 × 29、6116 个实心方块；`assembly` 34 × 19 × 29、12 988 个；最大的 `big_air_full` 38 × 48 × 38 但只有 2 个实心方块；村庄小房子 7 × 7 × 7、151 个。
- 把实心方块当整立方体、只数“邻居是空气或出界”的面：`chamber_1` 6200 个面（12 400 个三角形），`assembly` 7880 个面（15 760 个三角形），小房子 322 个面。这是用一个一次性的 Node 脚本在仓库外对这几个文件算的。
- 用了一次性脚本顺手记下的解析时间作量级参考：`chamber_1` 解压 + NBT 约 9 ms，`assembly` 约 18 ms（单次运行，Node 24，i5-12400，非基准）。

### 10.2 估算

| 场景 | 方块数 | 三角形 | 绘制调用 | 解析 | 烘焙 + 建网格 | GPU 内存 |
|---|---|---|---|---|---|---|
| 村庄小房子（7³） | 151 | ≈ 1 000 | ≈ 10 | < 2 ms | ≈ 5 ms（24 种状态，模型 JSON 约 40 个） | < 1 MB |
| 试炼密室外壳 `chamber_1`（24 × 19 × 29） | 6 116 | ≈ 14 000（整方块 12 400 + 铜灯、活板门等非整方块约 +10%） | 8–12 | ≈ 10 ms | ≈ 15 ms | ≈ 1 MB |
| 任务说明里的典型房间（18 × 18 × 10，带家具：刷怪笼、蜘蛛网、箱子、楼梯） | ≈ 2 000 实心 | 10 000–20 000（刷怪笼这类镂空方块内外两层面、交叉植物每格 4 个三角形） | 15–25 | < 5 ms | ≈ 20 ms（约 40 种状态、100 个 JSON，`readMany` 一两次往返） | ≈ 2 MB |
| 大结构：导入的 128 × 64 × 128 城堡，30 % 实心 | ≈ 315 000 | ≈ 400 000–700 000 | 64 组以上时走图集，≈ 10–30 | ≈ 150 ms（体积 1 M 格的解包） | ≈ 300–600 ms（邻居查询约 6 × 315 k 次 + 填顶点） | ≈ 20–40 MB |
| 上限：256³、2 M 三角形 | ≤ 16.7 M 格 | 2 000 000 | ≤ 256 | ≈ 1 s（Uint16 稠密网格 32 MB） | ≈ 2–3 s | ≈ 136 MB（CPU，上传后释放）/ ≈ 80 MB（GPU） |

估算方法：

- 三角形：实心方块数 × 每方块露出的面（房间外壳这类薄墙约 1.0 面 / 方块，实心的大块约 0.3–0.6）× 2，非整方块按模型的面数另加。
- 建网格：每个方块 6 次邻居查询（稠密数组下标运算）+ 每个画出的面写 4 个顶点（28 字节），按 V8 里这类紧凑循环约 50–100 M 次简单运算每秒估。
- 每帧渲染：GTX 1050 Ti 的顶点吞吐按“几百万三角形每帧仍能 60 fps”的量级，一间房（< 20 k 三角形、< 25 次绘制调用）相对现有模板（`block-wipe` 一屏几千个实例化方块）不是负担；导出时每个子帧都画一遍，8 个子帧的导出时间按比例增加，和现有模板同一量级。2 M 三角形的上限结构在 1050 Ti 上预览可能掉到 30 fps 以下，按 AGENTS.md“先量出瓶颈再优化”，第二阶段只记录，不预先做 LOD。
- 半透明排序：一间房的半透明面通常是 0（铜格栅、玻璃是镂空）到几百个，每子帧排序可以忽略；50 000 个时约 5 ms / 子帧（`Float32Array` 排序）。

### 10.3 后续可以做的（不在这一轮）

- 环境光遮蔽（按 26.x 的 `ambientocclusion` 标志，顶点级）。
- 选择器缩略图。
- 让 `ctx.resources.block()` 也能用模型网格器（加选项，不改默认）。

---

## 11. 验收测试（草案）

单元测试（Vitest，`tests/unit/T-STR-*.test.ts`）：

| 编号 | 内容 | 判定 |
|---|---|---|
| T-STR-NBT-1 | 测试里的 NBT 写出器写出全部 13 种标签（含空列表、嵌套复合、修订版 UTF-8 的中文和 U+0000）后读回 | 逐值相同 |
| T-STR-NBT-2 | 截断的文件、声明长度超过剩余字节的列表和数组、嵌套 65 层、未知标签号 | 抛 `NbtError`，不卡死、不分配超大内存 |
| T-STR-NBT-3 | gzip 炸弹（压缩 1 MB → 解压超过 256 MB） | 主进程按 `maxOutputLength` 拒绝 |
| T-STR-VAN-1 | 夹具 `.nbt`：稀疏 `blocks`、带属性的调色板、`palettes` 多套、jigsaw（`final_state` 为空气和为石头各一个）、`structure_void`、`structure_block` | 稠密数组和预期表一致；隐藏方块换成空气、jigsaw 换成 `final_state`；`warnings` 列出各自的数量 |
| T-STR-VAN-2 | 同一个夹具分别用旧键（`Name`、`Properties`）和 26.4 的新键（`id`、`properties`）写 | 解析结果相同；拼装处理器的三种写法结果也相同 |
| T-STR-VAN-3 | 调色板里有认不出的项 | 当空气，`stats.unknown` 是格数，第一条警告写明 |
| T-STR-LIT-1 | 夹具 `.litematic`：两个区域，一个 `Size` 为负、一个与它重叠 | 合并后的尺寸、每格方块与预期一致；重叠处后者胜出并有警告 |
| T-STR-LIT-2 | 同一份方块数据，按“紧密打包”和“不跨 long”各写一份，位数取 2、3、5、7、16 | 都读对；数组长度两种都不对时拒绝 |
| T-STR-SCH-1 | 夹具 `.schem` v2（根直接是字段）和 v3（根下套 `Schematic`、方块在 `Blocks` 里），调色板值不连续、变长整数跨 2–3 字节、`Width` 大于 32767 的无符号短整数 | 都读对；项数不等于体积时拒绝 |
| T-STR-SCH-2 | 方块状态字符串的解析和规范化（缺命名空间、属性乱序、带空格） | 规范化结果一致 |
| T-STR-LIM-1 | 每轴、体积、调色板、区域数逐个超限 | 拒绝，错误种类正确 |
| T-STR-STORE-1 | `UserStructureStore`：导入、同文件再导入、删除、`index.json` 坏一条、文件丢了、ID 拼目录外路径 | 同 T-FNT 对字体的判定 |
| T-STR-IPC-1 | `structures.*`、`resources.readMany` 收畸形参数；`readMany` 请求 `data/`、`textures/`、`../`；`read` 请求不在列表里的原版 ID | 全部拒绝，主进程不崩（T-ARC-6 的结构版） |
| T-STR-VL-1 | 夹具 jar 带 `data/minecraft/structure/a/b.nbt` 和 `data/minecraft/recipe/x.json` | 原版层的 `structures.list()` 只有 `minecraft:a/b`；资源栈的 `has/list/read` 看不到任何 `data/` 路径 |
| T-STR-MDL-1 | 方块状态：部分属性匹配、空键、多个匹配取第一个、带权重的数组按坐标哈希挑 | 结果与预期一致；同一坐标多次结果相同 |
| T-STR-MDL-2 | multipart：无 `when`、`a|b`、`OR`、`AND`、嵌套 | 生效部件与预期一致 |
| T-STR-MDL-3 | 模型：parent 链、`#变量` 多跳、子模型替换 `elements`、parent 成环、33 层、变量解析不到 | 烘焙结果一致；环和超深报警告退到 5.7，不抛 |
| T-STR-MDL-4 | 整体旋转 x/y 的 16 种组合 × uvlock 开关，对一个六面贴不同图、UV 不对称的夹具模型 | 每个面的方向、四角位置、UV 与手算的期望表一致 |
| T-STR-MDL-5 | 元素旋转 ±22.5、±45，`rescale` 开关；面 `rotation`；自动 UV | 顶点与期望一致（容差 1e-6） |
| T-STR-MDL-6 | 面剔除：整方块之间、台阶上下拼成整面、半透明同种方块之间、异种半透明之间、结构边界 | 剔掉的面与预期一致 |
| T-STR-MDL-7 | 退路：目录方块、箱子（实体表）、水（`level` 0 和 7、`waterlogged`）、只有 `particle`、什么都没有 | `fallback` 种类和几何与预期一致；每种方块只警告一次 |
| T-STR-MDL-8（范围 B） | 资源包覆盖一个模型；资源包里的模型坏了 | 用资源包的；坏的退到下一层，再不行走退路 |
| T-STR-TINT-1 | `tintindex` 的面按着色表取色；不在表里的不着色并警告 | 一致 |
| T-STR-PRM-1 | `structure` 参数：合法 ID、非法字符、`../`、超长、找不到的合法 ID | 前两类按规则清洗；找不到的值保留 |

引擎测试（真实 Chromium，`tests/engine/structures.spec.ts`，**本机要先向主控申请显卡**）：

| 编号 | 内容 | 判定 |
|---|---|---|
| T-STR-ENG-1 | 测试模板用夹具结构（几种整方块 + 楼梯 + 交叉植物 + 半透明块 + 动画贴图）画一帧 | 与基准图一致（4.11 的容差） |
| T-STR-ENG-2 | 同一帧画两次；乱序取帧 | 逐字节相同 |
| T-STR-ENG-3 | `setBlock` 逐方块位移、缩放、不透明度 | 画面与基准图一致；没调用 `setBlock` 时不建数据贴图 |
| T-STR-ENG-4 | 可选模式下结构不存在、超预算 | `null`、不记警告；非可选时加载失败并给出原因 |
| T-STR-ENG-5 | 贴图种类超过 64 种的夹具结构 | 走图集，绘制调用数 ≤ 预期；画面与逐组画法一致（容差内） |
| T-STR-TPL-1 | 示例模板走 T-TPL 的通用验收（三画幅、首末帧透明、确定性） | 通过 |

端到端（`tests/e2e`，CI 上跑）：

| 编号 | 内容 | 判定 |
|---|---|---|
| T-STR-E2E-1 | 在属性面板的结构选择器里导入一个夹具 `.litematic`，选中，预览更新；删除后参数回到默认 | 通过；界面两种语言的文案都在 |

### 11.1 夹具的做法

- `tests/unit/helpers/nbt-writer.ts`：测试专用的 NBT 写出器（只在测试里用，产品里不写 NBT）。
- `tests/unit/helpers/structure-fixtures.ts`：用写出器现拼 `.nbt`、`.litematic`（两种位打包）、`.schem`（v2、v3），gzip 用 Node 的 `zlib`；方块名用真实的 ID 字符串（只是标识符，和现有测试一样），模型和方块状态用**虚构的命名空间 `test:`** 手写最小 JSON（例如 `test:block/half`：一个 0–8 高的元素），不抄原版的任何 JSON。
- 夹具 jar 沿用 `resource-fixtures.ts` 的手写 zip 生成器，多放 `data/` 下的条目。
- 不提交任何二进制文件。

---

## 12. 第二阶段的提交顺序（批准后）

每步单独能过类型检查，只跑针对性的单元测试和整仓 `pnpm typecheck` 一次：

1. `feat(assets)`：NBT 读取器 + 三种格式 → `StructureData`（T-STR-NBT、VAN、LIT、SCH、LIM）。
2. `feat(desktop)`：原版层收录结构、`UserStructureStore`、`structures` IPC、`resources.readMany`（T-STR-VL、STORE、IPC）。
3. `feat(assets)`：方块状态和模型的解析与烘焙、着色表、实体退路表（T-STR-MDL、TINT）。
4. `feat(engine)`：网格器、逐方块变换、`ctx.resources.structure()`、`structure` 参数类型（T-STR-PRM；引擎测试写好，显卡跑前先问主控）。
5. `feat(desktop)`：属性面板的结构选择器，中英文案（T-STR-E2E 写好，交 CI）。
6. `feat(templates)`：示例模板。
7. `docs`：9.2 列的规格改动、`decisions.md` 条目、`template-authoring.md`。

---

## 13. 路线图（2026-11-30 起，用户要求做到“合格”）

用户原话（经主控转达）：“那個導入建築的功能你要一直完善，直至合格，可以加上玩家自己進入后建建築，或者類似那種上帝視角建建築，直至合格，能作爲用戶自建動畫完全可以依賴這個軟件不打開其他動畫軟件折騰”。

主控据此定的（`docs/decisions.md`“结构与方块模型”）：

- 9.1 选**范围 B**：方块状态和模型 JSON 与贴图一样走整个资源栈。
- `01` 1.2：删掉“读取资源包自带的模型 JSON”；“v1 做”加“结构：导入、原版结构、应用内搭建、搭建动画”；“关键帧时间轴、可视化模板编辑器”一行改写为结构编辑器和搭建动画由用户要求加入，通用关键帧时间轴仍不做。**路线图里任何一步要是证明非做通用时间轴不可，先停下来问。**

### 13.1 “合格”的标准

1. 一个没用过别的动画软件的用户能独立完成：在应用里搭（或导入）一座建筑 → 选搭建动画和镜头 → 预览 → 导出带透明通道的视频。
2. 试炼密室这类原版结构的观感和游戏“看不出差别”。允许的偏差（没有平滑光照和环境光遮蔽、变体挑选、方块实体近似等，8.3）写进文档，并在 H-STR 清单里请人抽看。
3. 每个里程碑交一份人工确认清单（H-STR-*）。

### 13.2 里程碑

每个里程碑单独汇报、由主控审核并入 `integrate/next` 之后再做下一个。进度记在主控工作区的 `notes/structures-progress.md`。

| 里程碑 | 内容 | 验收 |
|---|---|---|
| **S1** 解析与来源 | NBT 读取器；`.nbt`、`.litematic`、`.schem` → `StructureData`（3）；原版层收录 `data/minecraft/structure/`（4.1）；`UserStructureStore`（4.2）；`structures` IPC、`resources.readMany`（4.3）；结构选择器组件（6.4，原版分组、搜索、导入、删除，中英文案） | T-STR-NBT-1–3、VAN-1、LIT-1–2、SCH-1–2、LIM-1、STORE-1、IPC-1、VL-1、PICK-1 |
| **S2** 方块模型网格器 | 5 的全部：方块状态、模型烘焙、旋转、uvlock、面剔除、渲染类型、着色、退路（目录、方块实体近似、流体、`particle`、占位）、合批与图集、预算 | T-STR-MDL-1–8、TINT-1、ENG-1、ENG-2、ENG-5；H-STR-2、H-STR-3 |
| **S3** 模板接口 | `structure` 参数类型（6.1）、`ctx.resources.structure()` 与 `StructureMesh.setBlock`（6.2）、属性面板接上 S1 的选择器 | T-STR-PRM-1、ENG-3、ENG-4、E2E-1 |
| **S4** 示例模板 | 结构弹出（C101 用）、绕结构转一圈的镜头、逐块搭建（按层、按到中心的距离、按方块序号、随机等排法；全是 t 的纯函数） | T-STR-TPL-1–3；H-STR-4（观感） |
| **S5** 应用内结构编辑器 | 见 13.3 | T-STR-ED-1–10；H-STR-5 |
| **S6** 自建动画 | 见 13.4 | T-STR-ANIM-1–6；H-STR-6（13.1 第 1 条的走查） |

### 13.3 S5 结构编辑器（设计要点）

- **在哪里**：渲染进程的一个全屏视图（`features/structure-editor/`），自己的 Three.js 场景和 `WebGLRenderer`，**不进模板 Worker、不经模板接口**，所以模板沙箱的边界（硬性规则 3、1.6 第 7 条）不变。网格用 S2 的同一个网格器（`@allay/engine` 的 `structure-mesh`；渲染进程可以依赖 `engine`，1.4 的依赖表），编辑时按 16 × 16 × 16 的分块增量重建，改一个方块只重建它所在和相邻的分块。
- **数据**：编辑中的结构就是 `StructureData` 加一张“搭建顺序”表（每个非空气格子第几步放下的，S6 用）。存在一个独立的 Zustand store，撤销重做用 zundo（同 1.7：一次拖拽框选、一次填充算一步）。
- **上帝视角**：轨道相机（左键放、右键删、中键/Alt 拖动旋转、滚轮缩放）；方块面板 = 运行时从资源栈列出的 `blockstates/*.json`（带搜索，名字来自语言文件，同 3.8 的显示名做法），没有原版素材时退到方块目录；方块状态编辑器按方块状态 JSON 里出现过的属性值生成下拉（朝向、半砖上下、楼梯形状……），放置时按点到的面和相机方向推朝向；框选、填充、替换、复制粘贴、镜像（X/Z）、旋转（90° 步进，属性跟着转：`facing`、`axis`、`rotation`、楼梯的 `shape`……）。
- **第一人称**：指针锁定；WASD 移动、空格/Shift 升降（飞行）；准星射线放置和删除；和上帝视角随时切换（Tab）。指针锁定是页面 API，不需要 1.6 放宽任何权限请求（`setPermissionRequestHandler` 只拦权限请求，`pointerLock` 在 Electron 里属于权限请求的一种——实现时核对；要放行时**只放行主窗口主框架的 `pointerLock` 一项**，这算不算放宽 1.6 第 4 条，先问主控）。
- **保存**：存成用户结构（`.nbt` 带 `build_order`，新建省略 `replaces`，编辑用户条目时传当前 ID，详见 4.3）；导出 `.schem`（Sponge v3）和 `.litematic`（Version 6，一个区域，位打包见 3.4），对话框由主进程弹。导出后再用 S1 的解析器读回作为测试（T-STR-ED 的往返）。
- **规模上限**：编辑器里同 3.7（256³）；方块面板、属性下拉按需加载。

- **第一人称的物品栏（用户 2026-12-08）**：快捷栏、创造模式物品栏的外观和 Java 版 26.1.2 一模一样（逐像素对照游戏截图）；界面贴图只从资源栈取、不打包、没有纯色退路，资源栈里没有启用的原版层时第一人称（含快捷栏、背包）不可用，上帝视角不受影响（docs/decisions.md 同名一节）。

桌面端物品栏可调用 `window.allay.resources.gameLang()` 获取方块、物品、附魔、药水效果、画作标题等翻译。`zh` 和 `en` 分别取资源栈中优先级最高的 `assets/minecraft/lang/zh_cn.json` 和 `en_us.json`，以原始翻译键查字符串。每个文件最多 8 MiB，筛选后每种语言最多 32,768 项，UTF-8 JSON 最多 8 MiB。缺失、格式无效或超限时该语言为 `null`，有效文件筛选后没有条目则为 `{}`。收到 `resources.onChanged` 且 `stamp` 变化时重新调用。方块面板的 `resources.blockNames()` 共用这份缓存，只取 `block.minecraft.` 开头且译文长度不超过 200 的条目。

编辑器保存时将现有 `slots` 的前 9 格作为 `hotbar`，后 27 格作为 `main`，连同装备、副手、选格和模式交给 `structures.save`。打开结构时从 `structures.read(id)` 的 `inventory` 恢复。合成计算直接导入 `apps/desktop/src/shared/recipes.ts` 的 `matchCrafting(grid, recipes)`。`grid` 为逐行排列的 4 或 9 格，每格是带命名空间的物品 ID、物品堆或 `null`。有序配方允许平移和左右镜像，无序配方每项原料各占一格；命中返回 `{ id, count }`，否则 `null`。转化、锻造和烧炼类配方仅供查询。

### 13.4 S6 自建动画（设计要点）

- 编辑器里搭的结构直接成为 S3 `structure` 参数的值（`user:` ID），“用在动画里”按钮把当前工程切到 S4 的搭建模板并选中它。
- **搭建顺序**：S4 的排法之外加一种“按搭建时的顺序”：`StructureData` 增加可选的 `order: Uint32Array`（每个非空气格子的步号），导入的结构没有就退到按方块序号。存进用户结构的 `.nbt` 时写在自有的扩展字段里（游戏读这个文件会忽略），导出 `.schem`、`.litematic` 不带。
- **镜头**：镜头预设（环绕、推近、俯冲、平移）+ 少量相机路径点（位置、看向点、时间；Catmull-Rom 插值、时间按缓动）。路径点存成模板参数（一个新参数类型 `cameraPath`，值是 ≤ 16 个点的数组，校验同 4.4 的规则），属性面板里在编辑器视口里“从当前视角添加路径点”。**这不是通用时间轴**：只有镜头一条轨、点数有上限、只描述相机。
- 预览、导出走现有流程，不改导出。

### 13.5 新增的验收测试编号（S4–S6，S1–S3 见第 11 节）

| 编号 | 内容 | 判定 |
|---|---|---|
| T-STR-PICK-1 | 结构选择器：原版分组和搜索、没有原版素材时的说明、导入、删除；两种语言 | 列表与过滤结果正确；文案两种语言都有 |
| T-STR-TPL-2 | 搭建模板的每种排法：每个方块出现的时刻只取决于（结构、排法、种子、t）；乱序取帧 | 逐字节相同 |
| T-STR-TPL-3 | 环绕镜头一圈首末帧 | 相机位姿相同 |
| T-STR-ED-1 | 放置、删除、撤销、重做；一次框选填充算一步 | 结构与预期一致 |
| T-STR-ED-2 | 旋转、镜像一个含楼梯、原木、台阶的选区 | 位置和方块状态属性与预期表一致 |
| T-STR-ED-3 | 保存成用户结构，再用 S1 解析器读回 | 逐格相同，`order` 保留 |
| T-STR-ED-4 | 导出 `.schem` v3、`.litematic` v6 再导入；直接检查 `.litematic` 中跨 long 的调色板下标 | 逐格相同，`BlockStates` 的长度和位值符合紧密打包 |
| T-STR-ED-5 | 改一个方块只重建相关分块 | 重建的分块数 ≤ 7 |
| T-STR-ED-6 | 放置时按点到的面和相机方向推朝向（楼梯、原木、台阶上下半） | 属性与预期一致 |
| T-STR-ED-7 | 第一人称：移动、飞行、准星射线命中格 | 命中格与预期一致 |
| T-STR-ED-8 | 方块面板：按 ID 和两种语言的名字搜索；没有原版素材时退到方块目录 | 结果正确 |
| T-STR-ED-9 | 编辑器的 IPC（保存、导出）收畸形参数 | 全部拒绝 |
| T-STR-ED-10 | 编辑器界面文案两种语言都有 | i18n 检查通过 |
| T-STR-ED-11 | 视口相机一次跳到很远的位置（透视、正交） | 朝向当场就对着目标 |
| T-STR-ANIM-1 | `order` 回放：步号相同的方块同时出现、整体时长按步数和速度算 | 一致 |
| T-STR-ANIM-2 | `cameraPath` 参数的校验（点数上限、坏点、时间乱序） | 按 4.4 规则清洗 |
| T-STR-ANIM-3 | 路径点插值是 t 的纯函数；首末点处位姿等于路径点 | 一致 |
| T-STR-ANIM-4 | “用在动画里”切换模板并选中结构 | 工程参数正确，可撤销 |
| T-STR-ANIM-5 | 自建结构 → 搭建模板 → 导出（导出测试的夹具版，CI 上跑） | 文件可回读、首末帧透明 |
| T-STR-ANIM-6 | 工程在另一台机器打开（结构不在） | 提示一次、回到默认 |
| T-STR-MOD-1 | 模组 jar（没有 `pack.mcmeta`）能当资源包加，只露 `assets/` | 能读到资源，读不到 class |
| T-STR-MOD-2、T-STR-MOD-3、T-STR-MOD-4 | 现拼的假模组：方块按模型画、画不全的列表、物品清单和物品模型 | 画法、原因、格数和预期一致 |
| T-STR-MOD-5 | 端到端：加 jar → 结构按模型画 → 列出画不全的 → 选到模组物品 | 见左 |

### 13.6 人工确认清单（每个里程碑交一份）

| 编号 | 里程碑 | 要人看什么 |
|---|---|---|
| H-STR-1 | S1 | 真实 `.litematic`（v6、v7）和 `.schem`（v2、v3）导入后尺寸、方块数对不对；选择器好不好用 |
| H-STR-2 | S2 | 箱子、潜影盒、床、旗帜、头颅在结构里的放法（实体模型） |
| H-STR-3 | S2 | 试炼密室外壳和村庄小房子与游戏截图对比（13.1 第 2 条） |
| H-STR-4 | S4 | 三种搭建动画和环绕镜头的观感 |
| H-STR-5 | S5 | 两种视角的手感（放置、删除、飞行），方块面板和属性；第一人称和游戏并排对比（数值依据游戏 26.1.2 代码，清单见 `docs/review/structures/s5-human-check.md`）；隐藏窗口锁不上鼠标，锁定鼠标要在应用里确认 |
| H-STR-6 | S6 | 13.1 第 1 条的完整走查：搭一座小房子、选动画和镜头、导出、拖进剪辑软件 |

## 14. 按模板池拼装原版结构（K4 后端，2026-12-08）

编辑器可以单独提供“拼装原版结构”。默认的原版选择器继续选择一个 `.nbt` 零件；在游戏里保存过的整间房也可以直接导入。拼装得到的新条目可以用已有的编辑、预览和搭建动画入口打开。

### 14.1 入口与来源

- `window.allay.structures.vanillaPools()` 返回 `{ version, structures: [{ id, startPool, depth, distance }] }`。只列当前已授权、已启用的最高优先级原版层中有起始池文件的 jigsaw 定义，按 ID 排序。`version: null` 表示没有可用原版层，版本有值而列表为空表示这版没有可列出的定义。`distance` 是格数，也可以是 `{ horizontal, vertical }`。
- `assemble({ structure, seed, depth?, maxSize? })` 接受上面列出的结构 ID，省略深度时采用文件的 `size`。也可改传 `startPool` 指定池 ID，例如从房间池开始，此时默认深度 7、中心距离 128 格，没有结构级池别名。两个来源字段互斥。种子可给安全整数或 1–64 个字符的文本，文本去首尾空白并拒绝控制字符，长整型建议原样传字符串。`depth` 为 0–32 的整数，`maxSize` 为 1–256 的整数，限定合成包围盒每一边。
- 成功返回 `{ ok: true, structure, stats: { pieces, skippedElements, skippedProcessors } }`。若零件含未采用的方块实体或字段，`stats` 还分别返回非零的 `skippedBlockEntities`、`skippedBlockEntityFields`。`structure.id` 是用户库的内容哈希 ID，名称带来源和种子。库内 `.nbt` 的 `build_order` 给每个可见方块保存最后写入它的零件序号（从 1 起）；`structures.read(id).order` 可直接驱动分零件出场。保存复用已有的串行登记、原子索引和 `structures:changed` 通知，重复内容按现有规则去重。
- 失败返回 `{ ok: false, error }`。`no-vanilla` 表示基底缺失或在提交前已切换，`busy` 表示上一次拼装正在执行，`not-found` 表示来源缺失，`unsupported` 表示起点没有可放置结果，`too-large` 表示超过预算，`corrupt` 表示文件数据、读取或保存失败。非法 IPC 入参照 1.6 拒绝 Promise。失败时不发布半成品。
- 文件来自同一版 jar 的 `data/minecraft/worldgen/{structure,template_pool,processor_list}/`、`data/minecraft/structure/`，以及过滤和保护处理器引用的 `data/minecraft/tags/block/`。结构定义只读直接子文件，池、标签和零件允许子目录。按资源 ID 只读，`resources.read` 无法访问这些目录。只将拼装后的用户结构落盘。

### 14.2 连接、空间和放置

1. 对种子文本作 32 位 FNV-1a 散列，用 SplitMix32 序列决定整个作业的池选择、顺序、转角和处理器抽样。每个候选记录依权重抽出，尝试失败后试剩余记录。`empty_pool_element` 当场封口，候选耗尽才沿 `fallback` 继续，遇到已访问的池即停。`feature_pool_element` 和未知元素跳过并计数。结构定义里的 `direct`、`random`、`random_group` 池别名每次作业只解析一次，同组刷怪笼零件能共享同一选择。
2. 识别 `single_pool_element`、`legacy_single_pool_element` 和嵌套 `list_pool_element`。列表内零件共用原点和转角，按声明顺序叠放，第一个有效零件提供连接点，整体包围盒包含所有层。普通元素的显式空气可清空旧块，legacy 的显式空气和所有元素的结构空位留空。
3. 两个接口相邻，父 `target` 等于子 `name`，前向相对。新版从 `orientation` 取前向和顶向，旧版从 `facing` 推导。`aligned` 还要求顶向相同，`rollable` 允许不同顶向；旋转均是绕 Y 轴的整 90°。同一零件按 `selection_priority` 从高到低尝试接口，并用种子打破同分；新零件的待扩展接口继承父接口的 `placement_priority`，高优先级先扩展，同分按加入顺序。已配对的子接口不再向回扩展。
4. 根深度是 0，达到上限就停止，包括备用池。候选的整个旋转包围盒必须位于以根包围盒中点（向下取整）为中心的距离范围内。同一空间内，包含两端的整数包围盒不能相交。父接口指向父盒内部时开启父盒的独立子空间，家具和后续分支必须完全在该盒内，子件之间仍须避碰。允许子件按放置顺序覆盖父件方块，以便填充专门留给家具的区域。
5. 几何拼好后，jigsaw 写入其 `final_state`，支持带属性的状态，并按所属零件转动朝向、轴、侧面连接、16 向旋转和常用轨道形状。格式非法的替代状态按空气处理。世界初始为空气，依次放置已接受的零件。普通方块实体按 3.2 保留展示内容，随格子一起旋转、平移和覆盖。旗帜与告示牌的朝向由旋转后的方块状态决定，图案层和两面的文字保持原顺序。`pieces` 按实际放置的 NBT 零件计（列表的每层分别计）；跳过数按尝试的元素和已放置零件的处理器计，重复遇到可能重复计数。

### 14.3 处理器、差异和预算

| 处理器 | 行为 |
|---|---|
| `rule` | 依声明顺序取首个匹配项；`input_predicate` 匹配待放块，`location_predicate` 匹配已放块。支持 `always_true`、`block_match`、`random_block_match`，输出 `output_state`。位置谓词只支持 `always_true`。未知规则跳过并计入 `skippedProcessors`。 |
| `block_ignore` / `block_rot` | 按方块名过滤，或按 `integrity` 概率保留。`rottable_blocks` 支持单块、块列表和本版 jar 的方块标签。 |
| `gravity` | 整体使用归一化包围盒底面作平地，地面以上的块最多下移到“零件本地 Y + 非负 offset”，不向上推。碰撞仍按平移前零件盒计算。 |
| `capped` | 每次放置零件时用种子打乱格子，委托处理器只允许实际改变限定数量的格。支持整数、常量和均匀整数上限。 |
| `protected_blocks` | 目标格上已放的方块属于 `value` 指定的方块标签时保留目标。读取同版标签及其嵌套引用。缺少处理器列表、所需标签或未知处理器时跳过并计数。 |

离线拼装没有世界种子算法、区块、地形高度图、生物群系、地下深度、液体更新和游戏注册表。不模拟 terrain-matching 投影、生成特征、位置扩展、`start_jigsaw_name` 锚点、实体以及战利品、刷怪笼配置等方块实体内容。多调色板只取第一套。仅同一数据版本、拼装算法版本、种子和选项的结果可复现。实际刷怪笼、箱子、蜘蛛网的种类和数量取决于池、深度和种子。

每边默认最多 256 格，整个包围盒最多 4,000,000 格（含空气），容纳最多 4096 个零件。每次作业最多读取 4096 个条目、累计 256 MiB（含零件解压）、缓存 150 万个零件方块。单 JSON 最多 512 KiB，单零件解压最多 16 MiB，还限制嵌套、节点、连接点、搜索和处理器工作量。用户库既有的 NBT 写入与读回预算同样适用，稠密实心结构可能先触发节点数上限。超限终止整次拼装。Node 用例 `T-STR-JIG` 全部使用脚本现造的虚构数据；真实原版试炼密室的拼装与视觉效果待本机验收。

### 14.4 真 jar 上的验收（26.1.2，2026-12-09）

- 试炼密室默认深度 20，种子 1：261 个零件，115 × 41 × 93 格，72005 个方块；主进程用时约 0.55–0.8 秒，所有进程合计内存峰值约 1.0–1.15 GB。同一种子三次结果逐格相同；保存后重开逐格相同，家具的位置和状态不变；宝库和箱子正面都没有被实心方块挡住；没有残留的拼图方块和结构方块。
- **普通刷怪笼和蜘蛛网**：jar 里 `trial_chambers` 的 191 个零件、所有模板池用到的处理器列表（只有 `trial_chambers_copper_bulb_degradation`）都不产生 `minecraft:spawner`，所以试炼密室里本来就没有普通刷怪笼。蜘蛛网只在两个刷怪零件里：`spawner/melee/spider`（5 个）和 `spawner/small_melee/cave_spider`（3 个），拼到蜘蛛、洞穴蜘蛛的刷怪房间才有。用本机 jar 拼种子 1–30，有 15 个种子出现蜘蛛网（每次 5–50 个），种子 1 碰巧没有。

## 15. 从 Java 版存档导入一块区域（2026-12-24）

结构选择器里“导入结构”旁边的“从存档导入”。选存档文件夹或 zip，选存档和维度，在俯视图上框出范围或直接填两个角，看过方块清单后存成普通用户结构。存档全程只读。

### 15.1 找存档和维度

文件夹往下找 8 层、最多 5000 个目录，不跟符号链接；zip 看中央目录。凡是名叫 `region`、里面有 `r.<x>.<z>.mca` 的目录都算，按它的位置认维度：

| 位置（相对存档） | 维度 |
|---|---|
| `region/` | `minecraft:overworld` |
| `DIM-1/region/`、`DIM1/region/` | 下界、末地 |
| `dimensions/<命名空间>/<名字>/region/` | `<命名空间>:<名字>`，名字可以有多层。原版维度写在这里时同样认得 |

存档名、游戏版本和出生点读 `level.dat`，读不到不影响取方块。

### 15.2 区块格式

- 支持 1.13（DataVersion 1451）到现在：1.18 起的 `sections[].block_states`，之前的 `Level.Sections[].Palette`、`BlockStates`；下标跨不跨 long 按数据长度分辨。更早的是数字 ID，这个区块报“版本不支持”。
- 压缩方式 1 gzip、2 zlib、3 不压缩、4 LZ4（lz4-java 的分块格式，自己写的解码，核对 xxHash32 校验和）；带 0x80 的读旁边的 `c.<x>.<z>.mcc`。
- 只读选中范围碰到的区块、碰到的高度。zip 里的区域文件解到内存，不写磁盘。
- 坏的区块留空，逐个写出坐标和原因，别的照常导入。没生成的区块写出有几个。
- 方块实体按 3.2 保留；实体和容器里的物品不导入。屏障、光源方块这些看不见的单独列出数量。

### 15.3 俯视图

每列取 Y 上下限之间最高的看得见的方块，颜色是资源栈里顶面贴图的平均色乘着色，北边更高就暗一点。没有贴图的方块按名字定一个暗色。只读看得到的部分，8 × 8 个区块一块，从画面中间往外，挪走以后不再读看不见的。缩到每方块不足四分之一像素时只画哪里有地形。

### 15.4 上限

| 项 | 上限 |
|---|---|
| 选中的范围 | 同 3.7：每边 1024 格，共 16,777,216 格。超出时写明超了多少，不截断 |
| 一个区块解压后、一个 `.mcc` | 64 MB |
| zip 里一个区域文件解压后 | 512 MB；内存里最多留 8 个、共 256 MB（正在读的那个除外） |
| `level.dat` 解压后 | 16 MB |
| 区域文件数 | 文件夹 100,000 个；zip 按条目数，共 200,000 个 |
| NBT 嵌套 | 512 层，和游戏一样 |

### 15.5 IPC：`worlds`

`open(kind)` 由主进程弹对话框，返回存档编号、名字、维度和区域坐标；`tile`、`inspect`、`import`、`close` 只收编号和坐标。渲染进程拿不到路径，出错信息和日志里也不带路径。同一时间只开一个存档，关掉对话框就关文件。没有给 MCP 开放。

存库写成 `.litematic`（时间记 0，同一块导入两次是同一条）：`.nbt` 一格一个节点，约 133 万个方块就到节点数上限。

### 15.6 测试

| 编号 | 内容 |
|---|---|
| T-STR-WORLD-1 | 三代区块格式、4 到 12 位的调色板、只解要的高度、坏数据各有原因 |
| T-STR-WORLD-2 | 四种压缩、`.mcc`、解压上限、xxHash32 对照值、LZ4 重叠引用 |
| T-STR-WORLD-3 | 跨区块、跨区域、负坐标逐格核对；坏区块不影响别的；看不见和认不出的计数；超限拒绝；存档没有被改动 |
| T-STR-WORLD-4 | 文件夹和 zip 里找存档、自定义维度；不是存档和坏 zip 的原因；不跟符号链接 |
| T-STR-WORLD-5 | 俯视图取哪一格、缩放和取块顺序、坐标输入 |
| T-STR-E2E-2 | 界面走一遍：拖框、改坐标、超限、方块清单、导入后参数换上 |

存档由测试脚本现拼（`tests/unit/helpers/world-fixtures.ts`），仓库里没有真实存档。
