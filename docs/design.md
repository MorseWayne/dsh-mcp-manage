# 开发者设计说明

本插件面向 DSH `0.3.0-rc.4` 及以上版本，采用「**官方单源存储 + 最小增值增强**」架构：所有自定义、Codex 导入与旧版迁移的 MCP 服务统一落盘为官方 `@deepseek-ai/dsh-mcp-manager/server` 独立配置行，并由宿主官方连接器承担增删改表单与原生 OAuth 账号管理；本插件聚焦统一的 `mcp_search` 按需网关、远程原生 OAuth 回调粘贴接力、实时 512 工具诊断、Codex 富导入与三方插件升级，以及 v1.x 旧版字典的一键迁移。

## 架构边界与写入位置

| 对象 | 身份与保存位置 | 生命周期 |
| --- | --- | --- |
| MCP 服务（单源存储） | 统一写入官方 `@deepseek-ai/dsh-mcp-manager/server` 独立配置行（`id: "mcp-server-" + name`，`toolLoading: "on-demand"`，不含 `enabled` 字段；停用状态由 `pluginManager.setPluginEnabled(entry.id, false)` 管理）。 | 官方连接器表单、Codex 导入、旧版一键迁移共享同一存储格式；卸载本插件后官方连接器无缝接管。 |
| 凭据与原生 OAuth | 非空静态请求头与环境变量写入宿主凭据库，命名与官方一致（`MCP_<SERVER>_TOKEN` / `MCP_<SERVER>_HEADER_*` / `MCP_<SERVER>_ENV_*`）；OAuth 使用官方 `oauth: { credentialKey, scope? }` 交由宿主原生 OAuth 管理。 | 宿主持有令牌与刷新流程；远程环境通过 `src/native-oauth.js` 粘贴回调 URL 接力完成，退出登录直接调用 `ctx.mcpManager.signOut(name)`。 |
| Codex 插件记录 | 缓存安装用「来源市场 + 插件名」识别，手动目录用规范化后的绝对路径识别。来源、版本和已选组件指纹记录在 profile 的 `dsh-mcp-manage/plugins.sqlite`。 | 同市场新版或同目录内容变更可预览三方更新；解除关联保留本地组件。 |
| Skill | 以 `SKILL.md` frontmatter 的 `name` 识别，复制到 profile 的 `dsh-mcp-manage/skills/<name>/`。 | 首次导入时把专属根目录追加到 Standard 的 `customSkillDirs`。DSH `0.3.0-rc.4` 通过文件系统监听自动热加载，无需重启或新建会话；导入过程不执行 Skill 内脚本。 |

Codex 插件中的同名 MCP 和 Skill 可以分别勾选。普通 `config.toml` 只有服务声明，导入结果作为独立配置行管理。预览只生成候选项，提交时会重新校验配置行 revision、名称占用和选中的 Skill 内容，若多服务批量写入中途失败会尽力回滚已插入的配置行与新建凭据。无法等价转换的服务会在预览中给出阻塞原因，例如来源限制了允许使用的工具，而目标配置无法保留该限制。[独立配置行基础层](../src/server-rows.js) · [导入与字段转换](../src/imports.js) · [Skill 发现与安装](../src/skills.js)

## 为自己的 Codex 插件准备一个最小示例

假设你的插件提供代码查询。可以将 MCP 内联在 `.codex-plugin/plugin.json`，把使用说明放进同包的 Skill。下面的 URL 是示例，实际使用时换成自己的 Streamable HTTP 端点。

```json
{
  "name": "code-tools",
  "version": "1.0.0",
  "mcpServers": {
    "code-query": {
      "type": "http",
      "url": "https://mcp.example.com/query",
      "auth": "oauth",
      "scopes": ["code:read"]
    }
  },
  "skills": "./skills/"
}
```

在 `skills/code-query/SKILL.md` 写入：

```markdown
---
name: code-query
description: 查询代码库中的实现和调用关系时使用。
---

使用 code-query 服务。先在工具目录中确认可用操作，再按问题加载对应的查询工具。
```

将插件根目录交给导入预览，应出现两个可独立勾选的 `code-query` 条目：MCP 行显示目标 URL 和 `code:read`，Skill 行显示上面的描述。仅勾选 Skill 时，Standard 会通过文件系统监听自动发现说明，MCP 连接仍需另外配置。导入支持范围限于 MCP 与 Skills，不运行插件 hooks。

## 为什么复用官方连接器与统一 `mcp_search` 网关

- **官方连接器复用**：bundle 给官方连接器提供独立作用域的 ConfigEditor，在新增服务器行的首次写入中补上 `toolLoading: "on-demand"`，随后仍交给宿主保存。Codex 导入和旧版迁移同样写入 `toolLoading: "on-demand"`。启动时对缺少 `toolLoading` 的存量条目补齐字段，显式指定的策略（如 `eager`）原样保留。[bundle 组合](../cordis.patch.yml) · [官方写入适配](../src/connectors.js) · [公共工具与迁移](../src/common.js)
- **统一按需搜索网关**：按需模式下，bundle 通过隔离作用域拦截 `mcp-manager` 注册的各服务加载器，在真实工具注册表上统一收敛为一个 `mcp_search` 工具和每服务一行的紧凑清单，避免多组大服务将系统提示词撑大；显式设为 `eager` 的服务直接透传。调用 `mcp_search` 加载选中工具后，宿主仅把这些工具的完整定义加入发起调用的 Agent，服务自动重连时也会按原 Agent 作用域恢复；未加载会话的工具定义列表不受后台服务抖动影响。[统一搜索网关](../src/tool-gateway.js) · [隔离桥接](../src/tool-bridge.js) · [Standard 父子会话回归](https://github.com/MorseWayne/dsh-mcp-manage/blob/main/test/fixtures/standard-host.js)

## 旧版 v1.x 字典一键迁移与远程原生 OAuth

- **一键迁移（`src/migration.js`）**：v1.x 版本曾将导入服务写入 `mcp-manager` 的 `servers` 字典，并为非原生 HTTP 服务维护独立 OAuth 栈（v2.0 已彻底移除）。诊断面板检测到 `legacyCount > 0` 时展示一键迁移卡片：
  - `previewMigration` 识别全部用户自有旧版字典项，区分 `direct`（无感迁移）与 `convert-oauth`（旧自建 OAuth 转为官方原生 `oauth`，迁后需重登一次），并对存在名称或字段冲突的条目给出阻塞原因。
  - `applyMigration` 校验 revision 后顺序迁移：先移除旧字典项再调用 `insertServerRow` 写入官方配置行（保持启停状态），若插入失败立即按最新 revision 写回旧字典项以防丢失；`convert-oauth` 成功后尽力清理旧凭据与旧 OAuth 记录。
- **实时诊断与远程 OAuth（`index.js` + `src/native-oauth.js`）**：
  - `list` 聚合运行中服务、已停用的独立配置行与静态行，返回统一 `source`（`serverRow` / `connector` / `legacyDict` / `static`）、细粒度 `waiting-authorization` 中文诊断原因及 `canSignOut` 标记。
  - `probe` 支持单次返回最多 **512** 个工具名。
  - 任意 `nativeOAuth` 服务均可通过 `login` / `finishLogin` / `cancel` / `signOut` 完成远程粘贴回调接力授权与退出登录。

## 升级怎样保留本地配置

以一次升级为例：新版只调整服务端 MCP 的 `toolCallTimeoutMs` 并修改对应 Skill。预览会展示超时值的前后差异，并列出要替换的 Skill。如果用户在 DSH 中停用了客户端 MCP，这次升级仍保留停用状态。

实现会比对三份数据：上次导入的来源字段指纹、对应的落盘字段指纹，以及本次读取的来源和本地官方独立配置行内容。来源变了且本地字段仍与基线一致时，才生成该字段的修改。若本地改过 URL，而上游这次要修改请求头，检查会阻止更新，避免将新凭据发送到不同的端点；若受管服务仍留在旧版字典中，会标记冲突并提示先完成一键迁移。来源移除的组件只解除关联；新组件由用户另行勾选。[记录与身份](../src/plugin-receipts.js) · [候选版本、差异和冲突判定](../src/plugin-updates.js)

点击 **应用更新** 会重新计算预览 revision。Skill 先复制到暂存目录并复核内容，再替换已安装副本（由宿主热加载生效）；后续配置写入报错时会尝试恢复旧副本，失败的更新不会提交新的 SQLite 管理记录。旧版导入没有来源记录，需先通过 **关联已有导入** 比对原始版本（同时兼容旧 `DSH_MCP_IMPORT_*` 与新 `MCP_*` 凭据引用），由用户确认匹配的组件。[升级与回滚测试](https://github.com/MorseWayne/dsh-mcp-manage/blob/main/test/plugin-updates.test.js)

## 如何验证改动

在仓库根目录安装依赖后运行：

```sh
npm test
```

要验证真实宿主接口（DSH `0.3.0-rc.4`），将 `DSH_INSTALL_DIR` 设为本机已安装的 `@deepseek-ai/dsh` **包目录**。例如将下方路径替换为实际安装位置：

```sh
DSH_INSTALL_DIR=/path/to/node_modules/@deepseek-ai/dsh npm test
```

| 修改范围 | 对应验收 |
| --- | --- |
| 独立配置行与 Codex 导入 | 写入 `@deepseek-ai/dsh-mcp-manager/server` 行、官方凭据命名、预览不回显静态密钥、revision 过期拒绝与失败回滚。[配置行测试](https://github.com/MorseWayne/dsh-mcp-manage/blob/main/test/server-rows.test.js) · [导入测试](https://github.com/MorseWayne/dsh-mcp-manage/blob/main/test/imports.test.js) |
| Skill 安装与插件三方升级 | 删除来源目录后仍能读取副本；本地修改、旧版配置冲突、过期预览和配置写入失败均有回归覆盖。[Skill 测试](https://github.com/MorseWayne/dsh-mcp-manage/blob/main/test/skill-import.test.js) · [插件更新测试](https://github.com/MorseWayne/dsh-mcp-manage/blob/main/test/plugin-updates.test.js) |
| 前端槽位、诊断面板与迁移交互 | 验证全部 UI 槽位、中英文词典完整性、无重复 CRUD 表单、512 工具探测、原生 OAuth 回调/退出登录及一键迁移流程。[前端槽位测试](https://github.com/MorseWayne/dsh-mcp-manage/blob/main/test/client-slots.test.js) |
| 宿主与模型请求 | 临时 Web profile 验证 `mcp_search` 加载器隔离与重连、Skill 热加载及 OAuth scope 传递。[宿主测试入口](https://github.com/MorseWayne/dsh-mcp-manage/blob/main/test/installed-host.test.js) · [插件集成用例](https://github.com/MorseWayne/dsh-mcp-manage/blob/main/test/fixtures/codex-import.js) |

宿主回归使用回环 MCP、OAuth 和模型端点。生产授权和真实 provider 请求需要在目标环境单独验收。
