const kTracker = Symbol.for("cordis.tracker");
const kFilter = Symbol.for("cordis.filter");
const kIsolate = Symbol.for("cordis.isolate");

export const name = "dsh-mcp-manage-tool-bridge";
export const inject = ["mcpDeskToolHub"];

export function apply(ctx) {
  const hub = ctx.mcpDeskToolHub;
  const service = {
    ctx,
    name: "tools",
    [kTracker]: { associate: "tools", property: "ctx" },
    [kFilter](caller) {
      return caller[kIsolate].tools === ctx[kIsolate].tools;
    },
    register(definition) {
      return hub.registerFromIsolated(this.ctx, definition);
    },
  };
  ctx.provide("tools", service);
}
