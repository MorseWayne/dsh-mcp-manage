# MCP 管理（连接器增强）

DSH Web 官方「连接器」的**无损增强替代品**：与官方「连接器」清晰分工——官方页面负责独立 `@deepseek-ai/dsh-mcp-manager/server` 配置行、自定义服务增删改表单与原生 OAuth 账号卡片；本插件专注提供统一的 `mcp_search` 按需网关、远程 OAuth 回调粘贴接力、实时 512 工具诊断、Codex（`config.toml` + 插件 MCP/Skills）富导入与三方比对升级，以及旧版 v1.x 字典配置的一键迁移。

> **启用前**：与官方实验性插件「连接器」（`@deepseek-ai/dsh-client-ui-connectors`）冲突，请先在 **插件 → 实验性插件** 中停用官方「连接器」，再启用本插件。

![统一 mcp_search 按需网关对比](https://raw.githubusercontent.com/MorseWayne/dsh-mcp-manage/main/docs/images/mcp-search-comparison.png)

## 职责边界与核心价值

| 能力 | 官方连接器 / 原生 MCP（DSH `0.3.0-rc.4`） | `@morsewayne/dsh-mcp-manage` v2.0 |
| --- | --- | --- |
| **自定义服务增删改与账号卡片** | **官方连接器全权负责**（独立 `@deepseek-ai/dsh-mcp-manager/server` 行、原生编辑/删除与 OAuth 凭据） | 不再重复造轮子；所有 Codex 导入与迁移服务直接落盘为官方独立配置行 |
| **多 MCP 撑爆上下文** | 默认全量下发；开按需也每服务挂一个 `load_tools` + 长目录 | 默认 `on-demand`，收敛为 **1 个 `mcp_search` + 每服务一行摘要**（目录体积压缩 >90%） |
| **父子隔离与缓存稳定** | 后台服务抖动易改动工具列表 | 加载结果**按 Agent 隔离**、重连自动恢复；未加载服务波动**不改当前会话工具表** |
| **远程 / SSH OAuth** | 依赖浏览器直连 `127.0.0.1` 回调 | 复用宿主原生 OAuth，支持**发起授权、手动粘贴回调 URL 接力完成登录、取消与退出登录** |
| **实时诊断与旧版迁移** | 侧重配置管理 | **运行诊断 / 远程授权**面板展示来源标签、细粒度 OAuth 异常原因、单次探测最多 **512** 个工具，并提供 **v1.x 旧版字典一键迁移** |
| **Codex 接入与三方升级** | 需手动搬配置与凭据 | 自动发现 `$CODEX_HOME`，完整导入 `config.toml` 与 Codex 插件（含密钥入库、OAuth scope、Skills 自动热加载），支持**三方比对更新 + 冲突拦截回滚** |

## 安装

已验证环境：DSH Web `0.3.0-rc.4`（Node `^24.22.3 || >=26.13.1`）。

- **npm 安装（推荐）**：在 DSH Web **插件 → 添加插件** 输入 `@morsewayne/dsh-mcp-manage`（或执行 `dsh plugin add @morsewayne/dsh-mcp-manage`），停用官方「连接器」后启用。
- **本地目录安装**：克隆后运行 `npm ci --ignore-scripts`，在 **添加插件** 选择本地目录启用。

## 界面预览

**运行诊断 / 远程授权面板**：集中查看服务来源（独立配置行 / 内置连接器 / 旧版配置 / 静态配置）、连接状态、工具数与细粒度 OAuth 诊断，支持探测最多 512 个工具、重启、远程粘贴回调完成原生 OAuth 及退出登录，并在检测到旧版 v1.x 配置时提供一键迁移。

![运行诊断与远程授权面板](https://raw.githubusercontent.com/MorseWayne/dsh-mcp-manage/main/docs/images/managed-servers.png)

**Codex 插件三方比对更新**：展示上游 MCP 字段差异与待更新 Skill，保留本地启停状态和未变凭据，存在冲突时拦截提示。

![Codex 插件更新预览](https://raw.githubusercontent.com/MorseWayne/dsh-mcp-manage/main/docs/images/codex-update-preview.png)

## 更多文档

- [使用指南](docs/usage.md)：入口分工、一键迁移旧版配置、远程 OAuth 回调与 Codex 导入排障
- [开发者设计说明](docs/design.md)：官方独立配置行统一存储、`mcp_search` 隔离桥接与宿主回归测试
