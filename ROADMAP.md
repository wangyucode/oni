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

## Phase 3：线性规划计算器（进行中）

- 已接入基础建筑、标准复制人、植物与特殊植物、生长加速、小动物基础产出，以及真实食材流转、食用卡路里桥接和 7 个核心烹饪建筑（生蛋按游戏源码 `RawEggConfig` / `Edible` 保持可直食，可在 UI 一键禁食）。

### 剩余 TODO & Handoff

- 小动物精养与补充机制：产蛋、孵化补充及驯养/野生精算。
- 接入剩余工业/精炼 `complexRecipes`、间歇泉和仿生复制人。
- [x] 将产物计算与四个工具的数据部署至 `/upload/oni/v4/calculator/`，并通过 HTTPS 回读校验。
- [ ] 完成微信真机验收与平台提审。
