# Phase 3：V4 线性规划（LP）产物计算模块设计文档

## 1. 范围与核心原则

- **目标**：将「产物计算」（`src/pages/index/index.tsx`）重构为基于线性规划（LP）的 V4 产线配平计算器，数据唯一来源为 Phase 2 导出的 `.cache/oni-v4-export/{calculator-data.json, codex-export.json}`。
- **数据铁律**：所有计算器游戏数值必须来源于游戏源码或实机导出数据（`.cache/oni-v4-export/`），严禁凭经验硬编码；可辅以 https://oxygennotincluded.wiki.gg/ 核对机制与计算方法；导出 JSON 缺字段时，必须优先扩展 `tools/oni-exporter-mod/`，从游戏运行时或源码补导。
- **渐进扩展**：Step 1 已跑通「基础建筑 + 标准复制人」完整闭环；后续按 **Step 2（植物 + 小动物）→ Step 3（复杂配方 + 间歇泉 + 仿生/特质）** 逐步扩展。
- **保持克制**：遵循 `AGENTS.md`（避免过度设计，优先简单直接的实现）；`pages/other-tools/*` 与旧 `DataContext` 在 Phase 3 验收前保持不动。
- **V4 路径隔离**：构建产物输出到 `dist-v4/calculator/nodes.json`（线上 `/upload/oni/v4/calculator/nodes.json`），图标复用 `/upload/oni/v4/images/`。

---

## 2. 当前架构（Step 1 已实现）

```
.cache/oni-v4-export/{calculator-data.json, codex-export.json}
        │
        ▼  scripts/calculator-pipeline/build-calc-v4.mjs（pnpm calc:build）
dist-v4/calculator/nodes.json（资源字典 + 分类图标 + 节点定义）
        │
        ▼  src/contexts/CalculatorDataContext.tsx（拉取与版本缓存）
src/contexts/LPPlanContext.tsx（多方案 localStorage 持久化）
        │
        ▼  src/lib/lp-solver/index.ts（yalps 实时求解）+ src/lib/lp-format.ts（单位换算）
src/pages/index/（四段式 Grid UI）+ src/components/lp/{NodePickerPopup, NodeEditPopup}.tsx
```

---

## 3. 数据模型与已定规则

### 3.1 统一内部基准单位（全部按每秒计算）
- `mass`：`g/s`（源数据 `kg/s` × 1000）
- `kcal`：`kcal/s`（1 周期 = 600 秒）
- `power`：`W`
- `heat`：`kDTU/s`
- `count`：`unit/s`（用于蛋、芦苇纤维、单位制食物等，Step 2 启用）

内置汇总资源 ID：`__power__`、`__heat__`、`__calories__`。

### 3.2 `CalcDatasetV4`（`src/types/calculator.ts`）
- `resources: Record<string, CalcResource>`（含 `id`、`name`、`kind`、`phase?`、`icon?`、`caloriesPerUnit?`）
- `categoryIcons: Partial<Record<CalcNodeDef['category'], Record<string, CalcIcon>>>`（大类/子分类的官方百科图标）
- `nodes: CalcNodeDef[]`：
  - `id`：`duplicant:standard`、`building:<id>`，后续扩展 `plant:<id>`、`critter:<id>`、`recipe:<id>`、`geyser:<id>`
  - `category`：`'duplicant' | 'building' | 'plant' | 'critter' | 'recipe' | 'geyser'`
  - `subCategory`：官方百科子分类名（如建筑对应「氧气 / 电力 / 精炼 / 水管 / 故事特质」等）
  - `flows`：默认基准净流（正数=产出，负数=消耗）
  - `variants?`：多模式变体组（替代独立桥接节点，例如燃料/过滤介质/木料等标签直接展开为具体元素选项）

### 3.3 求解与交互约定（已确认）
- **无预设模板、无效率（%）概念**：
  - `fixed` 模式仅接受正整数（`>= 1`，不允许小数）。
  - `solve` 模式为非负连续变量 $x_i \ge 0$（允许小数），目标函数为最小化待求解节点总数。
- **默认初始化与新增行为**：
  - 每次创建新方案（首次进入、点击「新建」、删除最后方案后的兜底方案）默认内置 **3 个固定标准复制人**（`duplicant:standard`, `count: 3`），资源约束默认全部不限；点击「清空」清空为空白方案。
  - 手动添加复制人默认 `fixed`，添加建筑等其他节点默认 `solve`。
- **添加与合并**：在 `NodePickerPopup` 选定节点后，先打开复用 `NodeEditPopup` 的添加配置弹窗，选择固定值 / 待求解、数量及各 variants 模式，再点击「添加节点」。按 `(nodeId, 归一化后的 variantSelections)` 判重，间歇泉等独立 `customRate` 节点除外；双方均为 fixed 时累加数量，涉及 solve 时合并保留 solve，均显示 Toast。编辑时切换 variants 撞车也自动合并并 Toast 提示。
- **复制人排泄模式规划**：四选一：抽水马桶（默认）、户外厕所、墙排马桶、排在地上；待实机重导数据后接入 `build-calc-v4.mjs`。
- **资源三态约束**：点击资源格循环切换 `不限 (free)` → `≥0 (non_negative)` → `=0 (zero)`；无解时输出中文诊断（指出缺产出或消耗节点的受约束资源）。

### 3.4 四段式移动端 UI 与数值显示
1. **方案面板**：加粗标题「方案」+ 右上角 `primary`「新建」；下方为方案列表，每行右侧含单选框（点击行或单选框切换）+ `danger` 描边「删除」。
2. **转换节点面板**：右上角 `danger` 描边「清空」；3 列网格展示节点（含角标数量与变体标签）及「+ 添加转换节点」。
   - `NodePickerPopup`：顶部搜索框（有词直接网格过滤）+ 多级分类 Grid（一级大类隐藏空类，点击「建筑」进入 10 个官方分类图标网格，再进节点网格；单子类大类直接进节点网格，顶部面包屑返回）。
   - `NodeEditPopup`：底部弹窗切换 `固定值 / 待求解`、调整数量和变体；添加模式的主按钮为「添加节点」，编辑模式可移除节点。
3. **资源平衡与约束面板**：3 列物料网格 + 3 列汇总（电力 / 热量 / 食物）。
   - `src/lib/lp-format.ts` 统一格式化：`< 1e-9` 归零、去尾零；`≥ 10` 保留 1 位小数、`< 10` 保留 2 位小数并处理进位升级；质量自动切换 `mg / g / kg / t`，电力 `W / kW`，热量 `DTU / kDTU / MDTU`，食物保持 `kcal`；求解节点数量在卡片角标保留 1 位小数（过小值保底 `0.04` / `<0.01`），编辑弹窗保留 2 位小数。
4. **全局设置与广告**：时间单位切换（`秒 / 周期`），底部保留微信小程序 `AdCustom`。

---

## 4. 下一步扩展规划（Step 2：植物与小动物）

- **数据源**：`.cache/oni-v4-export/calculator-data.json` 已导出 `plants`（57 种，含 `crop`、`growing`、`irrigation`、`fertilization`、`seedProducer`）与 `critters`（170 种，含 `diet`、`creatureCalorieMonitor`、`caloriesConsumedElementProducer`、`butcherable`、`fertility`、`scaleGrowth`、`milkProduction`、`molt`、`elementDropper`）。
- **重点设计项**：
  1. **植物节点 (`plant:*`)**：过滤装饰/无产耗植物；换算灌溉/施肥速率与收获周期产出；提供「人工种植 / 野生种植（25% 速率且免肥水）」变体。
  2. **小动物节点 (`critter:*`)**：按物种整理驯养/野生（或产蛋/产肉/剪毛/产奶）模型；多食谱通过 `variants` 切换，将消耗与排泄（`caloriesConsumedElementProducer` / `diet`）折算为 `g/s`；明确是否区分成体/幼体（避免 170 条目中幼体与变种重复污染选择器，按百科分类合理归组）。
  3. **食物卡路里与计数资源**：处理 `kind: 'count'` 物品展示（如蛋、芦苇纤维、食物），以及食用食物转 `__calories__`（是否直接在食物产出上折算或通过变体/可食用节点配平复制人食物消耗）。
  4. **分类与图标**：在 `build-calc-v4.mjs` 中补充 `plant` / `critter` 的大类与子分类官方百科图标，`NodePickerPopup` 自动解锁「植物」「动物」入口。
  5. **测试与验证**：`pnpm calc:build`、`pnpm calc:test`、`npx tsc --noEmit`、`pnpm lint`、`pnpm build:h5`、`pnpm build:weapp` 全通过。
