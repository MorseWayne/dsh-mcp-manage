# 开发者设计说明

本插件负责把 Codex 的声明转换为当前 DSH profile 可管理的组件，并记录它们的来源。连接远端 MCP、持有 OAuth 授权、为 Agent 注册工具和加载 Skill 正文，分别由对应的 DSH 宿主服务完成。

## 一次导入会写到哪里

| 对象 | 身份与保存位置 | 生命周期 |
| --- | --- | --- |
| Codex 插件 | 缓存安装用「来源市场 + 插件名」识别，手动目录用规范化后的绝对路径识别。来源、版本和已选组件记录在 profile 的 `dsh-mcp-manage/plugins.sqlite`。 | 同市场新版或同目录内容变更可预览更新。解除关联保留本地组件。 |
| MCP 服务 | 在 profile 的 MCP Manager 中以服务名注册。Codex 批量导入写入 `servers` 字典；官方表单创建独立的 `@deepseek-ai/dsh-mcp-manager/server` 行。 | 批量导入的服务初始停用。启用后由 Manager 连接、探测和重连。 |
| Skill | 以 `SKILL.md` frontmatter 的 `name` 识别，复制到 profile 的 `dsh-mcp-manage/skills/<name>/`。 | 首次导入时把专属根目录追加到 Standard 的 `customSkillDirs`。引用文档和脚本随 Skill 一起安装，导入过程不执行脚本。 |
| 凭据 | 导入的非空静态请求头、环境变量值进入宿主凭据库，服务配置只保存引用。插件声明的 HTTP OAuth 将 `scopes` 映射为原生 `oauth.scope`。 | 宿主按当前服务配置处理授权。插件管理记录只保存用于比对的字段指纹。 |

Codex 插件中的同名 MCP 和 Skill 可以分别勾选。普通 `config.toml` 只有服务声明，导入结果作为独立 MCP 管理。预览只生成候选项，提交时会重新检查配置 revision、名称占用和选中的 Skill 内容。无法等价转换的服务会在预览中给出原因，例如来源限制了允许使用的工具，而目标配置无法保留该限制。[导入与字段转换](../src/imports.js) · [Skill 发现与安装](../src/skills.js)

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

将插件根目录交给导入预览，应出现两个可独立勾选的 `code-query` 条目：MCP 行显示目标 URL 和 `code:read`，Skill 行显示上面的描述。仅勾选 Skill 时，Standard 能发现说明，MCP 连接仍需另外配置。导入读取清单和 Skill 资源，支持范围限于 MCP 与 Skills，不运行插件 hooks。

## 为什么复用官方连接器

官方表单和本插件的导入会走两条写入路径。bundle 给官方连接器提供独立作用域的 ConfigEditor，在新增服务器行的首次写入中补上 `toolLoading: on-demand`，随后仍交给宿主保存。Codex 导入在生成 Manager 条目时写入相同策略。对于存量配置，迁移读取 Loader 原始行，仅在字段缺失时补齐；宿主的解析结果会给缺失字段填入 `eager`，仅看解析结果会误判用户的选择。[bundle 组合](../cordis.patch.yml) · [官方写入适配](../src/connectors.js) · [Manager 迁移](../src/common.js)

按需模式下，bundle 通过隔离作用域拦截 `mcp-manager` 注册的各服务加载器，在真实工具注册表上统一收敛为一个 `mcp_search` 工具和每服务一行的紧凑清单，避免多组大服务将系统提示词撑大；显式设为 `eager` 的服务直接透传。调用 `mcp_search` 加载选中工具后，宿主仅把这些工具的完整定义加入发起调用的 Agent，服务自动重连时也会按原 Agent 作用域恢复。列表里的“33 个工具”表示该服务发现了 33 项；要验证模型实际收到了什么，需要检查父、子 Agent 各自的出站请求。连续加载更多工具时，该 Agent 的定义数量也会增加。[统一搜索网关](../src/tool-gateway.js) · [隔离桥接](../src/tool-bridge.js) · [Standard 父子会话回归](https://github.com/MorseWayne/dsh-mcp-manage/blob/main/test/fixtures/standard-host.js)

## 升级怎样保留本地配置

以一次升级为例：新版只调整服务端 MCP 的 `toolCallTimeoutMs` 并修改对应 Skill。预览会展示超时值的前后差异，并列出要替换的 Skill。如果用户在 DSH 中停用了客户端 MCP，这次升级仍保留停用状态。

实现会比对三份数据：上次导入的来源字段指纹、对应的落盘字段指纹，以及本次读取的来源和本地内容。来源变了且本地字段仍与基线一致时，才生成该字段的修改。若本地改过 URL，而上游这次要修改请求头，检查会阻止更新，避免将新凭据发送到不同的端点。来源移除的组件只解除关联；新组件由用户另行勾选。[记录与身份](../src/plugin-receipts.js) · [候选版本、差异和冲突判定](../src/plugin-updates.js)

点击 **应用更新** 会重新计算预览 revision。Skill 先复制到暂存目录并复核内容，再替换已安装副本；后续配置写入报错时会尝试恢复旧副本，失败的更新不会提交新的 SQLite 管理记录。旧版导入没有来源记录，需先通过 **关联已有导入** 比对原始版本，由用户确认匹配的组件。[升级与回滚测试](https://github.com/MorseWayne/dsh-mcp-manage/blob/main/test/plugin-updates.test.js)

## 如何验证改动

在仓库根目录安装依赖后运行：

```sh
npm test
```

要验证真实宿主接口，将 `DSH_INSTALL_DIR` 设为本机已安装的 `@deepseek-ai/dsh` **包目录**。例如将下方路径替换为实际安装位置：

```sh
DSH_INSTALL_DIR=/path/to/node_modules/@deepseek-ai/dsh npm test
```

| 修改范围 | 对应验收 |
| --- | --- |
| MCP 导入、凭据映射 | 预览不回显静态密钥。配置 revision 过期时拒绝写入，保存失败时清理本次新建的凭据引用。[导入测试](https://github.com/MorseWayne/dsh-mcp-manage/blob/main/test/imports.test.js) |
| Skill 安装与插件升级 | 删除来源目录后仍能读取副本；本地修改、过期预览和配置写入失败均有回归覆盖。[Skill 测试](https://github.com/MorseWayne/dsh-mcp-manage/blob/main/test/skill-import.test.js) · [插件更新测试](https://github.com/MorseWayne/dsh-mcp-manage/blob/main/test/plugin-updates.test.js) |
| 宿主与模型请求 | 临时 Web profile 验证加载器隔离与重连；双端插件用例验证 Standard 读取服务端 Skill、加载并调用所选 MCP 工具，带 scope 的文档插件用例检查实际授权 URL 的 scope。[宿主测试入口](https://github.com/MorseWayne/dsh-mcp-manage/blob/main/test/installed-host.test.js) · [插件集成用例](https://github.com/MorseWayne/dsh-mcp-manage/blob/main/test/fixtures/codex-import.js) |
| OAuth 与远程回调 | 本地凭据库重开后可发现工具并刷新授权。手动回调须匹配当前服务和授权尝试。[OAuth 回归](https://github.com/MorseWayne/dsh-mcp-manage/blob/main/test/oauth.test.js) · [原生回调适配](../src/native-oauth.js) |

宿主回归使用回环 MCP、OAuth 和模型端点。生产授权和真实 provider 请求需要在目标环境单独验收。
