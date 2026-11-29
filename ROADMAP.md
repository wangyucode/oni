# ONI 产物计算器重构与升级路线图

> 协作方式：架构拆解与验收由主控负责，独立开发/调研任务通过 `run-shell` MCP 转包给 **Codex CLI**（按难度选型：`gpt-6.2-sol` / `gpt-6.1-terra` / `gpt-6-luna`）执行。

## 已确认技术决策

1. **前端技术栈**：保留 **Taro 4.3.3 + React 18 + NutUI React Taro 4.0.0**。
2. **版本与线上共存**：开发分支 `v4`，版本号 `4.0.0`。V4 数据与图片统一隔离在 `/upload/oni/v4/{wiki,images,calculator}/`，与线上 2.2.x（`/upload/oni/v3/` 与后端 `yml/`）互不干扰；待 V4 上线稳定后再清理旧资源。
3. **单一数据源**：本地 C# 导出 Mod（`tools/oni-exporter-mod/`）实机导出全 DLC 数据至 `.cache/oni-v4-export/`；静态图片继续托管在自有服务器并做 WebP 压缩优化。
4. **目标平台**：微信小程序为唯一生产发布平台；H5 仅用于本地开发预览与自动化验证。

---

## Phase 1：升级 Taro 与 NutUI 至最新版（已完成）

- [x] `@tarojs/*`、`babel-preset-taro`、`eslint-config-taro` 对齐至 `4.3.3`；`@nutui/nutui-react-taro` 升级至 `4.0.0`、`@nutui/icons-react-taro` 升级至 `4.1.1`
- [x] 移除线上 H5 部署，仅保留本地 H5 预览与双端构建验证

---

## Phase 2：Wiki 整体改造与静态图片压缩（已部署，待小程序人工抽查）

- [x] 本地 C# 导出 Mod 导出 `U60-764961` 本体 + 全部 5 个 DLC 至 `.cache/oni-v4-export/`（含 `codex-export.json` 与 `calculator-data.json`）
- [x] 构建并部署 V4 Wiki 静态 JSON（1,327 页 + 1,327 搜索索引）及 1,360 张压缩图片（1,351 WebP + 9 染色 PNG，共 5.86 MB，节省 75.17%）至 `https://wycode.cn/upload/oni/v4/`
- [x] 重构小程序 Wiki 前端并完成 H5 冒烟与双端构建
- [ ] 人工确认项：微信开发者工具真机/模拟器抽查 Wiki 展示与染色底图；后续核查 123 条内部链接警告

---

## Phase 3：线性规划（LP）核心计算器（进行中）

详细架构与已定规则见 `docs/phase3-lp-calculator-plan.md`。采用渐进式扩展策略，先验证 LP 主链路再逐步扩充节点类型：

### Step 1：LP 主链路 + 基础建筑与标准复制人（已完成本地验证）
- [x] 离线数据管线 `scripts/calculator-pipeline/build-calc-v4.mjs`：导出 43 个基础建筑（35 单模式 + 8 多模式变体）+ 1 个标准复制人 + 47 种资源 + 10 个官方建筑分类图标至 `dist-v4/calculator/nodes.json`
- [x] 纯 TS 线性规划求解器 `src/lib/lp-solver/`（基于 `yalps`）：支持固定正整数 / 连续小数求解、资源三态约束（`不限` / `≥0` / `=0`）与中文无解诊断；14 项单元测试全通过
- [x] 四段式移动端 Grid UI（`src/pages/index/`）：方案列表（新建/单选切换/删除，默认含 3 个固定复制人）→ 转换节点 3 列网格与多级分类 Grid 选择弹窗（含搜索）→ 资源平衡与约束（3 列物料网格 + 电力/热量/食物汇总 + `src/lib/lp-format.ts` 智能单位换算与紧凑小数）→ 全局设置（秒/周期）+ 微信广告
- [x] 本地验证全部 0 error：`pnpm calc:build`、`pnpm calc:test`（14/14）、`npx tsc --noEmit`、`pnpm lint`、`pnpm build:h5`、`pnpm build:weapp`

### Step 2：扩充植物与小动物节点（下一步）
- [ ] 消费 `.cache/oni-v4-export/calculator-data.json` 中的 `plants`（57 种）与 `critters`（170 种），设计清晰的种植/驯养模型与必要变体（如植物人工/野生、小动物食谱/产出）
- [ ] 打通食物卡路里（`kcal`）与计数物品（`count`，如蛋、芦苇纤维、食物单位）的资源展示与配平链路
- [ ] 在 `NodePickerPopup` 中启用「植物」「动物」一级分类及对应百科图标，补充单测并完成本地双端构建验证

### Step 3：复杂配方、间歇泉、复制人扩展与上线收尾
- [ ] 按需接入 `complexRecipes`（413 个配方）、`geysers`（31 种间歇泉自定义产量）、仿生复制人/特质选项与全局难度设置
- [ ] 下次重导游戏数据时，尝试自动启动《缺氧》导出并退出；验证成功后沉淀到 `AGENTS.md`
- [ ] 将 `dist-v4/calculator/nodes.json` 部署至 `https://wycode.cn/upload/oni/v4/calculator/`
- [ ] 微信开发者工具全量验收后，评估清理 `pages/other-tools/*` 与旧 `DataContext`

---

## Handoff（Phase 3 Step 1 → Step 2）

- **本地仓库**：`/Users/wayne/code/oni`（`v4` 分支，当前 Phase 3 Step 1 改动在工作区尚未 commit，也未部署远端）
- **已就绪原始数据**：`.cache/oni-v4-export/calculator-data.json`（含 `plants: 57`、`critters: 170`、`complexRecipes: 413`、`geysers: 31`）与 `codex-export.json`
- **下一步入口**：开展 **Phase 3 Step 2（接入植物与小动物）**，先确认植物/小动物的建模边界（含 `kcal` / `count` 资源与变体规则），再扩展 `build-calc-v4.mjs`、求解器、UI 与单测。
