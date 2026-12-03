# MCP 管理（连接器增强）

DSH Web 官方「连接器」的**无损增强替代品**：复用官方连接器目录、表单与原生 OAuth，将多 MCP 收敛为统一的 `mcp_search` 按需网关，补齐远程手动 OAuth 回调与 Codex 插件（MCP + Skills）无损升级。

> **启用前**：与官方实验性插件「连接器」（`@deepseek-ai/dsh-client-ui-connectors`）冲突，请先在 **插件 → 实验性插件** 中停用官方「连接器」，再启用本插件。

![统一 mcp_search 按需网关对比](https://raw.githubusercontent.com/MorseWayne/dsh-mcp-manage/main/docs/images/mcp-search-comparison.png)

## 为什么用它

| 痛点 | 官方连接器 / 原生 MCP | `@morsewayne/dsh-mcp-manage` |
| --- | --- | --- |
| **多 MCP 撑爆上下文** | 默认全量下发；开按需也每服务挂一个 `load_tools` + 长目录 | 默认 `on-demand`，收敛为 **1 个 `mcp_search` + 每服务一行摘要**（目录体积压缩 >90%） |
| **父子隔离与缓存稳定** | 后台服务抖动易改动工具列表 | 加载结果**按 Agent 隔离**、重连自动恢复；未加载服务波动**不改当前会话工具表** |
| **远程 / SSH OAuth** | 依赖浏览器直连 `127.0.0.1` 回调 | 复用原生 OAuth，支持**手动粘贴回调 URL 接力授权** + 静态密钥入库不落明文 |
| **Codex 插件接入与升级** | 手动搬配置、重导易覆盖本地改写 | 自动发现 `$CODEX_HOME`，分别勾选 MCP/Skills，**三方比对更新 + 冲突拦截回滚** |
| **迁移与回退** | — | **直接复用官方目录、表单与凭据库**；卸载后保留 `on-demand`，平滑退回原生能力 |

## 安装

已验证环境：DSH Web `0.2.3-alpha.3`（Node `^24.22.3 || >=26.13.1`）。

- **npm 安装（推荐）**：在 DSH Web **插件 → 添加插件** 输入 `@morsewayne/dsh-mcp-manage`（或执行 `dsh plugin add @morsewayne/dsh-mcp-manage`），停用官方「连接器」后启用。
- **本地目录安装**：克隆后运行 `npm ci --ignore-scripts`，在 **添加插件** 选择本地目录启用。

## 界面预览

**受管服务面板**：集中查看连接状态与工具数、开关启停、在线编辑 HTTP/stdio 与凭据、远程手动完成 OAuth，以及一键从 Codex 导入。

![受管服务管理面板](https://raw.githubusercontent.com/MorseWayne/dsh-mcp-manage/main/docs/images/managed-servers.png)

**Codex 插件三方比对更新**：展示上游 MCP 字段差异与待更新 Skill，保留本地启停状态和未变凭据，存在冲突时拦截提示。

![Codex 插件更新预览](https://raw.githubusercontent.com/MorseWayne/dsh-mcp-manage/main/docs/images/codex-update-preview.png)

## 更多文档

- [使用指南](docs/usage.md)：入口说明、远程 OAuth 回调、凭据映射边界与排障
- [开发者设计说明](docs/design.md)：统一 `mcp_search` 隔离桥接、官方连接器复用与真实宿主回归测试
