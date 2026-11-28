# ONI 产物计算器重构与升级路线图

> 协作方式：架构拆解与验收由主控负责，独立开发/调研任务通过 `run-shell` MCP 转包给 **Codex CLI** 执行。

## 已确认技术决策

1. **前端技术栈**：保留现有 **Taro + React** 方案，升级 Taro 与京东组件库（NutUI React Taro）至最新版。
2. **版本与线上共存**：开发分支为 **`v4`**，版本号 **`4.0.0`**。由于线上运行中的 2.2.x 已占用 `/upload/oni/v3/...` 与 `/api/v1/yml/{entry,calculator}/*`，V4 的新数据与新静态资源统一隔离在 **`/upload/oni/v4/...`**（及独立数据路径）下与老版本共存；待 V4 正式上线并稳定运行一段时间后，再移除 2.2.x 的旧资源与后端老接口。
3. **游戏数据与静态资源**：先搭建 **Wiki 数据提取管线**；静态图片**继续托管在自有服务器（暂不迁移 OSS/COS）**，统一做图片压缩优化。
4. **线性规划计算器**：延后至后续独立 Session 推进，当前仅在路线图中保留规划。
5. **目标平台**：以微信小程序为核心发布平台。H5 仅用于本地开发预览与自动化验证，不再部署到线上，也不做 PC 端宽屏适配。

---

## Phase 1：升级 Taro 与 NutUI 至最新版（已完成）

- [x] 将所有 `@tarojs/*`、`babel-preset-taro`、`eslint-config-taro` 统一升级并对齐至 `4.3.3`（原 `4.1.9` / `4.1.11`）
- [x] 将 `@nutui/nutui-react-taro` 升级至 `4.0.0`（原 `^3.0.18`）、`@nutui/icons-react-taro` 升级至 `4.1.1`（原 `^3.0.1`），并移除源码未使用的 `@nutui/nutui-react`
- [x] 验证 NutUI v4 按需加载路径（`dist/es/packages/<name>/style`）、主题变量 `--nutui-color-primary` 及全部 12 个已用组件类型兼容
- [x] 验收 `pnpm run lint`（0 error）、`pnpm exec tsc --noEmit`（无升级引入报错）、`taro build --type weapp`（成功，产物 `dist/weapp` 共 `1.0M`）、`taro build --type h5`（成功）
- [x] 移除 GitHub Actions / Crane 线上部署，H5 改用根路径进行本地预览，保留本地 `/api` 代理与 H5 构建命令

---

## Phase 2：Wiki 整体改造与静态图片压缩（已实现并部署，待人工验收）

### Part A：全 DLC 单一数据源与 V4 Wiki 管线
- [x] 开发并安装本地 C# 导出 Mod（`tools/oni-exporter-mod/`，`pnpm wiki:mod:install`），基于本地 macOS《缺氧》（`U60-764961`，简体中文 `zh_klei`）实机全量导出本体 + 全部 5 个 DLC（眼冒金星 `EXPANSION1_ID`、寒霜行星包 `DLC2_ID`、仿生 `DLC3_ID`、史前 `DLC4_ID`、水生 `DLC5_ID`）至 `.cache/oni-v4-export/`（0 导出报错）
- [x] 定义版本化 V4 Wiki 静态 JSON Schema（`docs/wiki-v4-schema.md`、`src/types/wiki.ts`、`src/types/wiki-url.mjs`），与线上 2.2.x 完全隔离于 `/upload/oni/v4/`
- [x] 改造 `scripts/wiki-pipeline/` 彻底切换至 `.cache/oni-v4-export/` 唯一数据源，移除构建与图片流程对 `.cache/oni-v3/` 的依赖并过滤 `isDisabled` 废弃元素：`wiki:build`（1,327 页 + 1,327 条搜索索引 + 192 元素 + 9 张染色底图）→ `wiki:images` → `wiki:validate --require-images`（0 schema error / 0 missing image）→ `wiki:diff`（对比 V3 混合基线：+187 / -26 / ~1,140）→ `deploy-v4.sh --apply` 已部署至 `https://wycode.cn/upload/oni/v4/`
- [x] 重构小程序 Wiki 前端（`WikiContext.tsx`、`wiki.tsx`、`WikiBreadcrumb.tsx`、`WikiSearch.tsx`、`WikiElementMeta.tsx` 及全部 widgets）切至 V4 静态 JSON 与图片路径，完成 H5 无头浏览器自动化冒烟（首页/分类/搜索/建筑/液气元素染色底图/生物/植物/DLC2/DLC5，0 断图 / 0 页面异常）及双端构建（`dist/weapp` 共 `1.1M`，`dist/h5` 共 `1.9M`，lint 0 error，`tsc --noEmit` 0 error）
- [x] 同步导出 Phase 3 线性规划计算器所需的原始结构化数据 `.cache/oni-v4-export/calculator-data.json`（435 建筑、413 复杂配方、57 植物、170 小动物、31 间歇泉及复制人参数，已就绪）

### Part B：静态图片压缩优化
- [x] 批量压缩 Mod 导出的全部 1,360 张 UI 贴图至 `dist-v4/images/`：23,605,240 字节 → 5,860,048 字节（**节省 75.17%**；1,351 张 WebP + 9 张保留 PNG 染色底图，已上线至 `/upload/oni/v4/images/`，不改动线上 2.2.x 的 `/upload/oni/v3/` 目录）

---

## Phase 3：线性规划（LP）核心计算器（后续 Session）

- [ ] 基于 Phase 2 Mod 导出的 `.cache/oni-v4-export/calculator-data.json` 构建统一的物质/能源转换节点表（建筑、小动物、植物、复制人等）
- [ ] 引入轻量纯 TS 线性规划求解器（如 `yalps`），实现小程序本地实时求解：
  - 节点双模式：**固定值** / **待求解（允许小数）**
  - 资源三约束：**自由不限** / **自给自足（≥ 0）** / **完全消耗（= 0）**
- [ ] 重构计算器交互页面并清理可替代的旧汇总计算模块

---

## Handoff（Phase 2 → Phase 3 交接）

- **本地仓库**：`/Users/wayne/code/oni`（开发分支 `v4`，版本 `4.0.0`）
- **线上 V4 静态资源**：已部署并验证 `https://wycode.cn/upload/oni/v4/wiki/manifest.json`、`search-index.json`、1,327 个全 DLC 页面 JSON 与 1,360 张压缩图片（1,351 WebP + 9 染色 PNG，`v3/` 与后端 `yml/` 保持未动）。
- **Phase 3 数据就绪**：`.cache/oni-v4-export/calculator-data.json`（`U60-764961` 全 DLC 实机导出：435 建筑 / 413 配方 / 57 植物 / 170 小动物 / 31 间歇泉 / 复制人参数）可直接供 Phase 3 管线消费。
- **人工确认项**：
  1. 用微信开发者工具打开 `/Users/wayne/code/oni`（或 `dist/weapp`）真机/模拟器目视抽查 Wiki 搜索、WebP 图片加载、9 张染色底图（`FilteredImage`）及 DLC 词条展示。
  2. 数据校验存在 123 条 Wiki 内部链接警告，需后续核查目标词条是否应当存在及链接行为。
- **当前推进入口**：Phase 3（线性规划核心计算器）；Phase 2 的小程序人工验收与链接警告仍待处理。
