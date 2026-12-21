import { plain, own } from "./common.js";
import { serverRow } from "./server-rows.js";
export { serverRow };
// The upstream Connectors service gets this ConfigEditor in its own Cordis
// scope. All writes still go through the host's locked profile transactions.
export const officialConnectors = "@deepseek-ai/dsh-client-ui-connectors";
export const conflictMessage =
  "MCP 管理与官方「连接器」不能同时启用。请在「插件 → 实验性插件」关闭官方「连接器」，再启用 MCP 管理。";

export function connectorEditor(ctx) {
  const editor = ctx.configEditor;
  return {
    configuration: () => editor.configuration(),
    insert(row) {
      if (row.name !== serverRow)
        throw new Error("Unexpected connector row type");
      const name = row.config.serverName;
      if (
        ctx.mcpManager.list().some((r) => r.name === name) ||
        editor
          .entries()
          .some(
            (r) =>
              r.options.name === "@deepseek-ai/dsh-mcp-client" &&
              r.options.config?.serverName === name,
          )
      ) {
        throw new Error("同名 MCP 服务已存在。");
      }
      return editor.insert({
        ...row,
        config: { toolLoading: "on-demand", ...row.config },
      });
    },
    editRow: (row, change) => editor.editRow(row, change),
    remove: (row) => editor.remove(row),
  };
}

// Both this bridge and the upstream service have the same *named* isolation
// for configEditor. Other plugins continue to resolve the native editor.
export const inject = ["mcpDeskConnectorEditor"];
export function apply(ctx) {
  ctx.provide("configEditor", ctx.mcpDeskConnectorEditor);
}

export async function migrateConnectorRows(editor) {
  const missing = (raw) =>
    plain(raw) &&
    typeof raw.serverName === "string" &&
    !own(raw, "toolLoading");
  const skipped = Symbol("already configured");
  for (const { entry, inserted } of editor.configuration()) {
    if (
      !inserted ||
      entry.options.name !== serverRow ||
      !missing(entry.options.config)
    )
      continue;
    try {
      await editor.editRow(entry, (current) => {
        if (!missing(current)) throw skipped;
        return { ...current, toolLoading: "on-demand" };
      });
    } catch (error) {
      if (error !== skipped) throw error;
    }
  }
}
