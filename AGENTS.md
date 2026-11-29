# Agent instructions

避免过度设计，优先选择简单、直接的实现。

所有计算器游戏数值必须来源于游戏源码或实机导出数据（`.cache/oni-v4-export/`），严禁凭经验硬编码数值；可辅以 https://oxygennotincluded.wiki.gg/ 核对机制与计算方法；若导出 JSON 缺少字段，必须优先扩展 `tools/oni-exporter-mod/`，从游戏运行时或源码补导。

自动重导游戏数据（macOS + Steam 已登录）：运行 `bash tools/oni-exporter-mod/build-and-install.sh --export`，脚本会编译安装 Mod、重置 `mod_load_in_progress`、写入一次性 `auto_export.flag` 并通过 `open "steam://rungameid/457140"` 拉起《缺氧》，自动加载最近存档完成导出后自动退出（`App.Quit()`）。

文档保持精简。
