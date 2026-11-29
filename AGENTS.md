# Agent instructions

避免过度设计，优先选择简单、直接的实现。

所有计算器游戏数值必须来源于游戏源码或实机导出数据（`.cache/oni-v4-export/`），严禁凭经验硬编码数值；可辅以 https://oxygennotincluded.wiki.gg/ 核对机制与计算方法；若导出 JSON 缺少字段，必须优先扩展 `tools/oni-exporter-mod/`，从游戏运行时或源码补导。

文档保持精简。
