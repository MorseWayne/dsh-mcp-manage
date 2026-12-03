import test from "node:test";
import assert from "node:assert/strict";
import {
  createToolGateway,
  isOnDemandLoaderTool,
  MCP_SEARCH_TOOL_NAME,
  parseLoaderCatalog,
  summarizeServerTools,
} from "../src/tool-gateway.js";

function makeRegistry() {
  const registered = new Map();
  const events = [];
  return {
    registered,
    events,
    register(def) {
      if (registered.has(def.name)) {
        throw new Error(`duplicate tool: ${def.name}`);
      }
      registered.set(def.name, def);
      events.push(["add", def.name]);
      let disposed = false;
      return () => {
        if (disposed) return;
        disposed = true;
        if (registered.get(def.name) === def) registered.delete(def.name);
        events.push(["remove", def.name]);
      };
    },
  };
}

function makeAgent(id) {
  const tools = makeRegistry();
  return { id, ctx: { tools } };
}

function makeFakeOnDemandServer(gateway, serverName, initialTools) {
  let offered = new Map();
  const loads = new Map();
  const serverCtx = { serverName };
  const loaderName = `mcp__${serverName}__load_tools`;

  const loaderTool = {
    name: loaderName,
    description: `Add tools from MCP server ${serverName}.`,
    guidance: {
      section: `mcp:${serverName}:tools`,
      order: "MCP_SERVERS",
      text() {
        if (offered.size === 0) return "";
        const lines = [...offered]
          .sort(([a], [b]) => (a < b ? -1 : 1))
          .map(([raw, def]) =>
            def.description ? `- ${raw}: ${def.description}` : `- ${raw}`,
          );
        return [
          `### On-demand tools from MCP server ${serverName}`,
          `These tools are not in your tool list. Before calling one, load it with ${loaderName}.`,
          lines.join("\n"),
        ].join("\n\n");
      },
    },
    output: {
      schema: { type: "string" },
      render: (_a, v) => [{ type: "text", text: v }],
    },
    execute(args, exec) {
      return new Promise((resolve) => {
        const agent = exec.agent;
        let state = loads.get(agent);
        if (!state) {
          state = {
            scopeCtx: { agentId: agent.id, serverName },
            names: new Set(),
            registered: new Map(),
          };
          loads.set(agent, state);
        }
        const loaded = [];
        const present = [];
        for (const raw of new Set(args.tools)) {
          const def = offered.get(raw);
          if (!def) throw new Error(`unknown tool ${raw}`);
          if (state.registered.has(raw)) {
            present.push(def.name);
            continue;
          }
          const dispose = gateway.registerFromIsolated(state.scopeCtx, def);
          state.registered.set(raw, dispose);
          state.names.add(raw);
          loaded.push(def.name);
        }
        resolve(
          [
            ...(loaded.length ? [`Loaded: ${loaded.join(", ")}.`] : []),
            ...(present.length
              ? [`Already loaded: ${present.join(", ")}.`]
              : []),
          ].join("\n"),
        );
      });
    },
  };

  let withdraw = () => {};
  function publish(tools) {
    withdraw();
    const map = new Map(
      tools.map((t) => [
        t.name,
        {
          name: `mcp__${serverName}__${t.name}`,
          description: t.description ?? "",
          output: {
            schema: { type: "string" },
            render: (_a, v) => [{ type: "text", text: v }],
          },
          execute: async () => `${serverName}:${t.name}`,
        },
      ]),
    );
    // Mirror real McpToolLoader: register loader BEFORE assigning offered.
    const unregisterLoader = gateway.registerFromIsolated(
      serverCtx,
      loaderTool,
    );
    offered = map;
    for (const state of loads.values()) {
      for (const raw of state.names) {
        const def = offered.get(raw);
        if (!def) state.names.delete(raw);
        else
          state.registered.set(
            raw,
            gateway.registerFromIsolated(state.scopeCtx, def),
          );
      }
    }
    withdraw = () => {
      unregisterLoader();
      offered = new Map();
      for (const state of loads.values()) {
        for (const dispose of state.registered.values()) dispose();
        state.registered.clear();
      }
      withdraw = () => {};
    };
  }

  publish(initialTools);
  return { publish, disconnect: () => withdraw(), loaderTool };
}

test("catalog parser and compact server summary compress heavy multi-MCP setups by >90%", () => {
  const logTools = Array.from({ length: 33 }, (_, i) => ({
    name:
      i === 0
        ? "logs_execute_sql"
        : i === 1
          ? "metrics_execute_promql"
          : i === 2
            ? "traces_get_logs"
            : `logs_tool_${i}`,
    description: "Execute observability query over logs and metrics",
  }));
  const metricsTools = [
    { name: "query_prometheus", description: "Query Prometheus using PromQL" },
    { name: "query_loki_logs", description: "Query Loki logs using LogQL" },
    { name: "get_dashboard_by_uid", description: "Get dashboard by UID" },
    { name: "list_alert_rules", description: "List alert rules" },
    ...Array.from({ length: 52 }, (_, i) => ({
      name: `metrics_panel_query_${i}`,
      description:
        "Observability operation with a long descriptive summary line",
    })),
  ];

  const realTools = makeRegistry();
  const gateway = createToolGateway(realTools);

  let nativeChars = 0;
  for (const region of [
    "region-alpha-logs",
    "region-beta-logs",
    "region-gamma-logs",
    "region-delta-logs",
    "region-epsilon-logs",
  ]) {
    const srv = makeFakeOnDemandServer(gateway, region, logTools);
    nativeChars += srv.loaderTool.guidance.text().length;
  }
  const metrics = makeFakeOnDemandServer(gateway, "metrics-hub", metricsTools);
  nativeChars += metrics.loaderTool.guidance.text().length;
  const codeTools = makeFakeOnDemandServer(gateway, "demo-server-tools", [
    {
      name: "query_code",
      description:
        "Query the target codebase using the **remote analysis agent**.",
    },
  ]);
  nativeChars += codeTools.loaderTool.guidance.text().length;

  const compact = gateway.serverCatalogText();
  assert.ok(compact.includes("### On-demand MCP servers"));
  assert.ok(compact.includes("`metrics-hub` (56 tools)"));
  assert.ok(compact.includes("`demo-server-tools` (1 tool: `query_code`)"));
  assert.ok(!compact.includes("**remote analysis"));
  assert.ok(
    compact.length < nativeChars * 0.1,
    `expected >90% reduction: compact=${compact.length} native=${nativeChars}`,
  );
  // Zero per-server loader tools leaked into the real tool registry.
  assert.equal(realTools.registered.size, 0);
});

test("mcp_search searches, loads per agent, isolates agents, survives reconnect and ignores background flaps", async () => {
  const realTools = makeRegistry();
  const gateway = createToolGateway(realTools);

  const metrics = makeFakeOnDemandServer(gateway, "metrics-hub", [
    {
      name: "query_prometheus",
      description: "Run PromQL query against Prometheus",
    },
    { name: "query_loki_logs", description: "Run LogQL query against Loki" },
    { name: "list_dashboards", description: "List dashboards" },
  ]);
  const chat = makeFakeOnDemandServer(gateway, "team-chat", [
    { name: "post_channel_message", description: "Send team chat message" },
    { name: "search_wiki_pages", description: "Search team wiki pages" },
  ]);

  // Background disconnect + reconnect does NOT touch realTools at all.
  chat.disconnect();
  assert.equal(realTools.events.length, 0);
  assert.ok(!gateway.serverCatalogText().includes("team-chat"));
  chat.publish([
    { name: "post_channel_message", description: "Send team chat message" },
    { name: "search_wiki_pages", description: "Search team wiki pages" },
  ]);
  assert.equal(realTools.events.length, 0);
  assert.ok(gateway.serverCatalogText().includes("team-chat"));

  const parent = makeAgent("parent");
  const child = makeAgent("child");

  // Empty query lists connected servers.
  const listed = await gateway.searchTool.execute({}, { agent: parent });
  assert.match(listed, /Connected on-demand MCP servers \(2\)/);
  assert.match(listed, /metrics-hub/);
  assert.match(listed, /team-chat/);

  // Global keyword search ranks Prometheus match first.
  const searchRes = await gateway.searchTool.execute(
    { query: "prometheus" },
    { agent: parent },
  );
  assert.match(searchRes, /metrics-hub:query_prometheus/);
  assert.ok(!searchRes.includes("team-chat"));
  assert.equal(parent.ctx.tools.registered.size, 0);

  // Load with "<server>:<tool>" + public name across two servers in one call.
  const loadRes = await gateway.searchTool.execute(
    {
      load: [
        "metrics-hub:query_prometheus",
        "mcp__team-chat__search_wiki_pages",
      ],
    },
    { agent: parent },
  );
  assert.match(loadRes, /Loaded: mcp__metrics-hub__query_prometheus/);
  assert.match(loadRes, /Loaded: mcp__team-chat__search_wiki_pages/);
  assert.deepEqual([...parent.ctx.tools.registered.keys()].sort(), [
    "mcp__metrics-hub__query_prometheus",
    "mcp__team-chat__search_wiki_pages",
  ]);
  assert.equal(child.ctx.tools.registered.size, 0);

  // Child loads its own tool using server + bare name.
  await gateway.searchTool.execute(
    { server: "metrics-hub", load: ["query_loki_logs"] },
    { agent: child },
  );
  assert.deepEqual(
    [...child.ctx.tools.registered.keys()],
    ["mcp__metrics-hub__query_loki_logs"],
  );
  assert.ok(
    !parent.ctx.tools.registered.has("mcp__metrics-hub__query_loki_logs"),
  );

  // Reconnect of metrics-hub restores each agent's own loaded tools automatically.
  metrics.publish([
    { name: "query_prometheus", description: "Run PromQL query v2" },
    { name: "query_loki_logs", description: "Run LogQL query v2" },
  ]);
  assert.equal(
    parent.ctx.tools.registered.get("mcp__metrics-hub__query_prometheus")
      ?.description,
    "Run PromQL query v2",
  );
  assert.equal(
    child.ctx.tools.registered.get("mcp__metrics-hub__query_loki_logs")
      ?.description,
    "Run LogQL query v2",
  );
  assert.ok(
    !parent.ctx.tools.registered.has("mcp__metrics-hub__query_loki_logs"),
  );

  // Unknown tool rejects before loading anything (all-or-nothing).
  await assert.rejects(
    gateway.searchTool.execute(
      {
        load: ["team-chat:post_channel_message", "team-chat:does_not_exist"],
      },
      { agent: child },
    ),
    /does not offer tool "does_not_exist"/,
  );
  assert.ok(
    !child.ctx.tools.registered.has("mcp__team-chat__post_channel_message"),
  );
});

test("eager MCP tools pass through directly and conflict passthrough preserves native loaders", async () => {
  const realTools = makeRegistry();
  const gateway = createToolGateway(realTools);

  const eagerTool = {
    name: "mcp__fast-svc__ping",
    description: "Ping",
    output: {
      schema: { type: "string" },
      render: (_a, v) => [{ type: "text", text: v }],
    },
    execute: async () => "pong",
  };
  const dispose = gateway.registerFromIsolated({}, eagerTool);
  assert.ok(realTools.registered.has("mcp__fast-svc__ping"));
  dispose();
  assert.ok(!realTools.registered.has("mcp__fast-svc__ping"));

  // Passthrough mode (when official Connectors conflict is active) exposes native loader on realTools.
  const ptReal = makeRegistry();
  const ptGateway = createToolGateway(ptReal, { passthrough: true });
  makeFakeOnDemandServer(ptGateway, "native-svc", [
    { name: "hello", description: "Say hello" },
  ]);
  const nativeLoader = ptReal.registered.get("mcp__native-svc__load_tools");
  assert.ok(nativeLoader);
  const agent = makeAgent("a1");
  await nativeLoader.execute({ tools: ["hello"] }, { agent });
  assert.ok(agent.ctx.tools.registered.has("mcp__native-svc__hello"));
});

test("parseLoaderCatalog and isOnDemandLoaderTool handle edge inputs", () => {
  assert.deepEqual(parseLoaderCatalog(""), []);
  assert.deepEqual(
    parseLoaderCatalog("### Header\n\n- a: one: two\n- b\nnot a tool"),
    [
      { name: "a", summary: "one: two" },
      { name: "b", summary: "" },
    ],
  );
  assert.equal(isOnDemandLoaderTool({ name: MCP_SEARCH_TOOL_NAME }), null);
  assert.equal(summarizeServerTools("empty", []), "");
});
