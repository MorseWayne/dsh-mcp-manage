import { createHash } from "node:crypto";
import { check, serverName } from "./common.js";
// Static profile rows created by older Codex import bundles are not manager registrations.
// Keep the original row, tool namespace, raw loader expressions and reload semantics intact.
const revision = (row, c) =>
  createHash("sha256")
    .update(
      JSON.stringify([
        row.id,
        row.options.id,
        row.options.disabled ?? false,
        c,
      ]),
    )
    .digest("hex");
export function statics(ctx) {
  return ctx.configEditor
    .entries()
    .filter(
      (e) =>
        e.options.name === "@deepseek-ai/dsh-mcp-client" &&
        serverName(e.options.config?.serverName),
    )
    .map((row) => {
      const raw = row.options.config,
        config = row.fiber?.effectiveConfig ?? raw;
      const disabled = row.disabled ?? !!row.options.disabled;
      // alpha.3 only publishes connection status to the mount owner.
      const status = { state: disabled ? "disabled" : "unknown" };
      return {
        row,
        raw,
        config,
        status,
        disabled,
        name: raw.serverName,
        revision: revision(row, raw),
      };
    });
}
export function staticEntry(ctx, name) {
  const matches = statics(ctx).filter((r) => r.name === name);
  check(matches.length <= 1, "静态服务重名，无法定位唯一条目。");
  return matches[0];
}
// Give the probe the static row's credential scope and a short-lived host.
// Probing never mounts the server or claims its tool namespace.
export async function probeStatic(s, signal) {
  const scope = s.row.fiber.ctx.isolate("mcpClientHost");
  const fiber = scope.plugin(s.row.moduleNamespace.McpClientHost);
  try {
    await fiber;
    const lifetime = new AbortController();
    const pending = scope.get("mcpClientHost").probe(s.config, {
      maxToolNames: 512,
      signal: AbortSignal.any([signal, lifetime.signal]),
    });
    // Restarting/disabling the static row also unloads this probe host.
    fiber.ctx.effect(() => async () => {
      lifetime.abort();
      await pending.catch(() => {});
    });
    return await pending;
  } finally {
    await fiber.dispose();
  }
}
