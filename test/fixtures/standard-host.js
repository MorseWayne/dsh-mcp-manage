// Executed in a fresh process and home by installed-host.test.js.
import assert from "node:assert/strict";
import { createServer } from "node:http";
import { mkdir, readdir, readFile, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { createRequire } from "node:module";
import { basename, dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { setTimeout as delay } from "node:timers/promises";
import { management } from "../../index.js";

import {
  exercisePluginImport,
  client as codeClient,
  server as codeServer,
  docs as docsPlugin,
} from "./codex-import.js";

const dir = process.cwd();
assert.equal(process.env.DSH_HOME, dir);
assert.equal(process.env.HOME, dir);
assert.equal(dirname(dir), tmpdir());
assert.match(basename(dir), /^dsh-standard-/);
assert.deepEqual(await readdir(dir), []);
const install = process.env.DSH_INSTALL_DIR;
const require = createRequire(join(install, "package.json"));
const { runProfile, prepareProfile } = await import(
  require.resolve("@deepseek-ai/dsh/profile-boot")
);
const { createLaunchEnvironmentSnapshot } = await import(
  require.resolve("@deepseek-ai/dsh-launch-environment")
);
const alpha = "region-alpha-logs";
const beta = "region-beta-logs";
const regions = [
  alpha,
  beta,
  "region-gamma-logs",
  "region-delta-logs",
  "region-epsilon-logs",
];
const catalog = Array.from({ length: 33 }, (_, i) => ({
  name: "query_" + i,
  description: "Read regional fixture data",
  inputSchema: {
    type: "object",
    properties: {
      filter: {
        type: "string",
        description: "Synthetic query field. ".repeat(82),
      },
    },
  },
}));
const seen = { parent: [], child: [], restarted: [], resumedChild: [] };
const calls = [];
let holdLegacyProbe;
let failure,
  restarted = false;
let codeSteps = 0;
function replyToModel(body, res) {
  if (
    body.messages.some(
      (m) =>
        m.role === "user" &&
        JSON.stringify(m.content).includes("SERVER_DOMAIN_QUESTION"),
    )
  ) {
    const names = body.tools.map((t) => t.function.name);
    const mcp = (n) => `mcp__${n}__`;
    const tool = mcp(codeServer) + "query_code";
    assert.ok(names.includes("mcp_search"));
    assert.ok(
      !names.includes(mcp(codeClient) + "load_tools") &&
        !names.includes(mcp(codeServer) + "load_tools"),
    );
    assert.ok(!names.includes(mcp(codeClient) + "query_code"));
    assert.equal(names.includes(tool), codeSteps >= 2);
    if (codeSteps === 0)
      assert.ok(JSON.stringify(body.messages).includes(codeServer));
    if (codeSteps === 1)
      assert.ok(
        body.messages.some((m) =>
          JSON.stringify(m.content).includes("# " + codeServer),
        ),
      );
    if (codeSteps === 3)
      assert.ok(
        body.messages.some(
          (m) =>
            m.role === "tool" &&
            JSON.stringify(m.content).includes(codeServer + "-result"),
        ),
      );
    const action = [
      ["skill", { name: codeServer }],
      ["mcp_search", { server: codeServer, load: ["query_code"] }],
      [tool, { question: "server config loading flow" }],
    ][codeSteps++];
    if (action) assert.ok(names.includes(action[0]));
    return reply(res, action, "codetools" + codeSteps);
  }
  const child = body.messages.some(
    (m) =>
      m.role === "user" && JSON.stringify(m.content).includes("CHILD_LOOKUP"),
  );
  const stage = child
    ? restarted
      ? "resumedChild"
      : "child"
    : restarted
      ? "restarted"
      : "parent";
  const region = child ? beta : alpha;
  const chosen = `mcp__${region}__query_${child ? 1 : 0}`;
  const steps = seen[stage];
  const names = body.tools.map((t) => t.function.name);
  assert.ok(names.includes("mcp_search"), stage + " should expose mcp_search");
  const exposed = names.filter((name) =>
    regions.some((r) => name.startsWith(`mcp__${r}__`)),
  );
  const expected = [];
  if (!restarted && !child && steps.length >= 2) expected.push(chosen);
  if (!restarted && !child && steps.length >= 5)
    expected.push(`mcp__${alpha}__query_2`);
  if (child && steps.length >= 1) expected.push(chosen);
  assert.deepEqual(
    exposed.sort(),
    expected.sort(),
    stage + " step " + steps.length,
  );
  const sysText = body.messages
    .filter((m) => m.role === "system")
    .map((m) =>
      typeof m.content === "string" ? m.content : JSON.stringify(m.content),
    )
    .join("\n");
  if (steps.length === 0 && !restarted) {
    assert.ok(sysText.includes("### On-demand MCP servers"));
    assert.ok(
      !sysText.includes(`### On-demand tools from MCP server ${alpha}`),
    );
  }
  if (!restarted && !child && steps.length === 1) {
    assert.ok(
      body.messages.some(
        (m) =>
          m.role === "tool" &&
          JSON.stringify(m.content).includes(`${alpha}:query_0`),
      ),
    );
  }
  if (
    ((!child && steps.length === 3) || (child && steps.length === 2)) &&
    !restarted
  ) {
    assert.ok(
      body.messages.some(
        (m) =>
          m.role === "tool" &&
          JSON.stringify(m.content).includes(region + "-result"),
      ),
    );
  }
  const bytes = Buffer.byteLength(JSON.stringify(body.tools));
  assert.ok(bytes < 262144);
  let action;
  if (!restarted) {
    if (!child && steps.length === 0)
      action = ["mcp_search", { server: alpha, query: "query_0" }];
    if (!child && steps.length === 1)
      action = ["mcp_search", { server: alpha, load: ["query_0"] }];
    if (!child && steps.length === 2) action = [chosen, {}];
    if (!child && steps.length === 3)
      action = [
        "subagent",
        {
          description: "Read beta region fixture data",
          prompt: "CHILD_LOOKUP",
          name: "beta-reader",
        },
      ];
    if (!child && steps.length === 4)
      action = ["mcp_search", { server: alpha, load: ["query_2"] }];
    if (child && steps.length === 0)
      action = ["mcp_search", { load: [`${beta}:query_1`] }];
    if (child && steps.length === 1) action = [chosen, {}];
  }
  if (restarted && steps.length === 0) {
    action = child
      ? ["mcp_search", { server: beta, load: ["query_1"] }]
      : [
          "send_message",
          { agent: "beta-reader", message: "Repeat your regional lookup" },
        ];
  }
  if (restarted && child && steps.length === 1) action = [chosen, {}];
  steps.push({
    tools: names.length,
    mcp: exposed.length,
    bytes,
    sysChars: sysText.length,
  });
  if (action) assert.ok(names.includes(action[0]), action[0]);
  return reply(res, action, stage + steps.length);
}
function reply(res, action, id) {
  const delta = action
    ? {
        tool_calls: [
          {
            index: 0,
            id,
            type: "function",
            function: { name: action[0], arguments: JSON.stringify(action[1]) },
          },
        ],
      }
    : { content: "complete" };
  res.writeHead(200, { "content-type": "text/event-stream" });
  for (const [d, finish_reason] of [
    [{ role: "assistant", ...delta }, null],
    [{}, action ? "tool_calls" : "stop"],
  ]) {
    res.write(
      "data: " +
        JSON.stringify({
          id: "fixture",
          object: "chat.completion.chunk",
          created: 1,
          model: "fixture",
          choices: [{ index: 0, delta: d, finish_reason }],
        }) +
        "\n\n",
    );
  }
  res.end("data: [DONE]\n\n");
}
const http = createServer(async (req, res) => {
  try {
    const send = (value, status = 200, headers = {}) => {
      res.writeHead(status, { "content-type": "application/json", ...headers });
      res.end(JSON.stringify(value));
    };
    if (
      [
        "/protected",
        "/" + codeClient,
        "/" + codeServer,
        "/" + docsPlugin,
      ].includes(req.url) &&
      req.headers.authorization !== "Bearer fixture-access"
    )
      return send({}, 401, {
        "www-authenticate": `Bearer resource_metadata="${base}/resource${req.url}"`,
      });
    if (req.url.startsWith("/resource/"))
      return send({
        resource: base + req.url.slice("/resource".length),
        authorization_servers: [base],
      });
    if (req.url.startsWith("/.well-known/oauth-authorization-server"))
      return send({
        issuer: base,
        authorization_endpoint: base + "/authorize",
        token_endpoint: base + "/token",
        registration_endpoint: base + "/register",
        code_challenge_methods_supported: ["S256"],
        response_types_supported: ["code"],
      });
    if (req.url === "/register") {
      let body = "";
      for await (const chunk of req) body += chunk;
      return send({ ...JSON.parse(body), client_id: "fixture-client" }, 201);
    }
    if (req.url === "/token") {
      let text = "";
      for await (const chunk of req) text += chunk;
      assert.equal(new URLSearchParams(text).get("code"), "fixture-code");
      return send({
        access_token: "fixture-access",
        token_type: "Bearer",
        expires_in: 3600,
      });
    }
    if (req.method !== "POST") {
      res.writeHead(405);
      return res.end();
    }
    let text = "";
    for await (const chunk of req) text += chunk;
    const body = JSON.parse(text);
    if (req.url === "/v1/chat/completions") return replyToModel(body, res);
    const region = req.url.slice(1);
    if (region === "offline") {
      res.writeHead(503);
      return res.end();
    }
    assert.ok(
      [
        ...regions,
        "legacy",
        "protected",
        codeClient,
        codeServer,
        docsPlugin,
      ].includes(region),
    );
    if (region === alpha)
      assert.equal(req.headers["x-region-key"], "local-test-only");
    if (body.id === undefined) {
      res.writeHead(202);
      return res.end();
    }
    const rpc = { jsonrpc: "2.0", id: body.id };
    switch (body.method) {
      case "initialize":
        rpc.result = {
          protocolVersion: "2025-03-26",
          capabilities: { tools: {} },
          serverInfo: { name: region, version: "1" },
        };
        break;
      case "tools/list":
        if (region === "legacy" && holdLegacyProbe) {
          holdLegacyProbe.resolve();
          holdLegacyProbe = undefined;
          return; // Only cancellation can finish this probe.
        }
        rpc.result = {
          tools: [codeServer, codeClient].includes(region)
            ? [
                {
                  name: "query_code",
                  description: "Query fixture code",
                  inputSchema: {
                    type: "object",
                    properties: { question: { type: "string" } },
                  },
                },
              ]
            : region === "legacy"
              ? catalog.slice(0, 1)
              : catalog,
        };
        break;
      case "tools/call":
        calls.push([region, body.params.name]);
        rpc.result = { content: [{ type: "text", text: region + "-result" }] };
        break;
      default:
        rpc.error = { code: -32601, message: "method not found" };
    }
    res.writeHead(200, { "content-type": "application/json" });
    res.end(JSON.stringify(rpc));
  } catch (e) {
    failure ??= e;
    res.writeHead(400);
    res.end(String(e));
  }
});
await new Promise((resolve, reject) =>
  http.once("error", reject).listen(0, "127.0.0.1", resolve),
);
const base = `http://127.0.0.1:${http.address().port}`;
const own = "@morsewayne/dsh-mcp-manage";
const profile = prepareProfile("web");
const modules = join(profile.dir, "node_modules");
await mkdir(join(modules, "@morsewayne"), { recursive: true });
await symlink(
  fileURLToPath(new URL("../../", import.meta.url)),
  join(modules, own),
);
const manifestPath = join(profile.dir, "package.json");
const manifest = JSON.parse(await readFile(manifestPath, "utf8"));
manifest.dsh.profile.bundles.push(own);
await writeFile(manifestPath, JSON.stringify(manifest));
const entry = (region) => ({
  transport: "streamable-http",
  url: base + "/" + region,
});
const servers = Object.fromEntries(regions.map((r) => [r, entry(r)]));
servers[alpha].headers = { "X-Region-Key": "${credential:FIXTURE_MODEL_KEY}" };
servers[alpha].expandTemplates = true;
servers.offline = { ...entry("offline"), enabled: false, toolLoading: "eager" };
const patch = [
  { id: "session-title-llm", disabled: true },
  {
    id: "agent-default-model",
    config: { provider: "fixture", model: "fixture" },
  },
  {
    id: "llm-pi-ai",
    config: {
      providers: {
        fixture: {
          apiKeyEnv: "FIXTURE_MODEL_KEY",
          api: "openai-completions",
          baseURL: base + "/v1",
          models: [{ id: "fixture", contextWindow: 262144 }],
        },
      },
    },
  },
  {
    id: "mcp-manager",
    config: { servers },
  },
  {
    insert: [
      {
        id: "native-existing",
        name: "@deepseek-ai/dsh-mcp-manager/server",
        disabled: true,
        config: {
          ...entry("legacy"),
          serverName: "native-existing",
          headers: { "X-Key": "${credential:FIXTURE_MODEL_KEY}" },
        },
      },
      {
        id: "native-eager",
        name: "@deepseek-ai/dsh-mcp-manager/server",
        disabled: true,
        config: {
          ...entry("legacy"),
          serverName: "native-eager",
          toolLoading: "eager",
        },
      },

      {
        id: "legacy",
        name: "@deepseek-ai/dsh-mcp-client",
        config: { ...entry("legacy"), serverName: "legacy" },
      },
    ],
  },
];
await writeFile(profile.patchPath, JSON.stringify(patch));
const { ctx, shutdown } = await runProfile({
  profile: "web",
  args: ["--port", "0", "--no-open"],
  environment: createLaunchEnvironmentSnapshot([
    { source: "process", values: process.env },
  ]),
  patchFiles: [],
});
try {
  const m = management(ctx, () => base);
  try {
    const deadline = Date.now() + 12000;
    for (;;) {
      const rows = ctx.mcpManager
        .list()
        .filter((r) => regions.includes(r.name));
      const raw = require("yaml").parse(
        await readFile(profile.patchPath, "utf8"),
      );
      const saved = raw.find((r) => r.id === "mcp-manager")?.config?.servers;
      if (
        regions.every((r) => saved?.[r]?.toolLoading === "on-demand") &&
        rows.length === 5 &&
        rows.every(
          (r) => r.status.state === "connected" && r.status.toolCount === 33,
        )
      ) {
        assert.deepEqual(saved, {
          ...servers,
          ...Object.fromEntries(
            regions.map((r) => [
              r,
              { ...servers[r], toolLoading: "on-demand" },
            ]),
          ),
        });
        break;
      }
      assert.ok(
        Date.now() < deadline,
        "migration and five connections: " + JSON.stringify(rows),
      );
      await delay(50);
    }
    const connectors = ctx.get("connectors");
    assert.ok(connectors, "upstream Connectors service mounted by our bundle");
    async function connectorList() {
      const stream = connectors.watchServers(AbortSignal.timeout(5000));
      try {
        return (await stream.next()).value;
      } finally {
        await stream.return();
      }
    }
    for (;;) {
      const rows = (await connectorList()).servers;
      const old = rows.find((r) => r.id === "native-existing");
      assert.equal(old.state, "off");
      assert.equal(old.raw.headers["X-Key"], "${credential:FIXTURE_MODEL_KEY}");
      assert.equal(
        rows.find((r) => r.id === "native-eager").raw.toolLoading,
        "eager",
      );
      if (old.raw.toolLoading === "on-demand") break;
      assert.ok(
        Date.now() < deadline,
        "existing native row should be migrated",
      );
      await delay(30);
    }
    const draft = {
      name: "native-test",
      transport: "streamable-http",
      url: base + "/legacy",
      headers: [],
      env: [],
      args: [],
      command: "",
      cwd: "",
      auth: "none",
      token: "",
      clientId: "",
      scope: "",
    };
    await connectors.saveServer(draft, (await connectorList()).revision);
    let list = await connectorList();
    const native = list.servers.find((r) => r.name === draft.name);
    assert.equal(native.raw.toolLoading, "on-demand");
    await connectors.setServerEnabled(native.id, false, list.revision);
    const disabledView = (await m.action({ action: "list" })).rows.find(
      (r) => r.name === draft.name,
    );
    assert.equal(disabledView.source, "serverRow");
    assert.equal(disabledView.enabled, false);
    assert.equal(disabledView.transport, "streamable-http");
    assert.equal(disabledView.address, new URL(draft.url).origin);
    await assert.rejects(m.action({ action: "add", name: draft.name }));
    list = await connectorList();
    await connectors.saveServer(
      {
        ...draft,
        url: base + "/protected",
        auth: "oauth",
        clientId: "fixture-client",
      },
      list.revision,
      native.id,
    );
    await connectors.setServerEnabled(
      native.id,
      true,
      (await connectorList()).revision,
    );
    await ctx.mcpManager.whenSettled(AbortSignal.timeout(5000));
    const attempt = await ctx.mcpManager.startAuthorization(draft.name);
    for await (const rows of ctx.mcpManager.watch(AbortSignal.timeout(5000))) {
      const view = rows.find((r) => r.name === draft.name)?.authorization;
      if (view?.phase === "failed")
        assert.fail("native login failed: " + view.lastError);
      if (view?.phase !== "waiting-browser") continue;
      const url = new URL(view.authorizationUrl);
      const callback = new URL(url.searchParams.get("redirect_uri"));
      callback.searchParams.set("code", "fixture-code");
      callback.searchParams.set("state", url.searchParams.get("state"));
      const paste = {
        action: "finishLogin",
        name: draft.name,
        attemptId: attempt.id,
        callbackUrl: callback.href,
      };
      await assert.rejects(m.action({ ...paste, attemptId: "expired" }));
      await assert.rejects(
        m.action({
          ...paste,
          callbackUrl: base + "/wrong?" + callback.searchParams,
        }),
      );
      assert.deepEqual(await m.action(paste), { saved: true });
      await assert.rejects(m.action(paste));
      break;
    }
    assert.equal(
      ctx.mcpManager.list().find((r) => r.name === draft.name)?.authorization
        ?.phase,
      "authorized",
    );
    assert.equal(
      (await m.action({ action: "probe", name: draft.name })).tools.length,
      33,
    );
    const authedRow = (await m.action({ action: "list" })).rows.find(
      (r) => r.name === draft.name,
    );
    assert.equal(authedRow.nativeOAuth, true);
    assert.equal(authedRow.canSignOut, true);
    assert.deepEqual(await m.action({ action: "signOut", name: draft.name }), {
      signedOut: true,
    });
    list = await connectorList();
    await connectors.removeServer(native.id, list.revision);
    assert.ok(!(await connectorList()).servers.some((r) => r.id === native.id));
    const row = (await m.action({ action: "list" })).rows.find(
      (r) => r.name === "legacy",
    );
    assert.equal(row.state, "unknown");
    const legacy = (action) =>
      m.action({ name: "legacy", rowRevision: row.rowRevision, action });
    assert.deepEqual((await legacy("probe")).tools, ["query_0"]);
    holdLegacyProbe = Promise.withResolvers();
    const entered = holdLegacyProbe.promise;
    const cancelled = assert.rejects(legacy("probe"), /探测/);
    await entered;
    await legacy("restart");
    await cancelled;
    assert.deepEqual((await legacy("probe")).tools, ["query_0"]);
    assert.equal(
      (await m.action({ action: "probe", name: alpha })).tools.length,
      33,
    );
    const { sessionId, agentPreset } = await ctx.sessionController.create({
      cwd: process.cwd(),
      agentPreset: "standard",
    });
    assert.equal(agentPreset, "standard");
    const agent = ctx.agents.get(sessionId);
    const interact = async (text) => {
      agent.followup({
        role: "user",
        content: [{ type: "text", text }],
        source: { kind: "user" },
      });
      do {
        await agent.whenIdle();
      } while (
        (await ctx.subagents.waitForTreeWork(agent)) ||
        agent.status !== "idle"
      );
      if (failure) throw failure;
    };
    await interact("PARENT_LOOKUP");
    assert.deepEqual(calls, [
      [alpha, "query_0"],
      [beta, "query_1"],
    ]);
    assert.ok(seen.parent.length >= 5 && seen.child.length >= 3);
    restarted = true;
    await m.action({ action: "restart", name: alpha });
    assert.deepEqual(
      await ctx.mcpManager.whenSettled(AbortSignal.timeout(10000)),
      [],
    );
    assert.equal(
      ctx.mcpManager.list().find((r) => r.name === alpha).status.state,
      "connected",
    );
    await interact("AFTER_RESTART");
    assert.ok(seen.restarted.length > 0 && seen.resumedChild.length >= 3);
    assert.deepEqual(calls.slice(2), [[beta, "query_1"]]);
    const oldCalls = calls.length;
    await exercisePluginImport(ctx, m, base);
    if (failure) throw failure;
    assert.equal(codeSteps, 4);
    assert.deepEqual(calls.slice(oldCalls), [[codeServer, "query_code"]]);
    const migPreview = await m.action({ action: "previewMigration" });
    assert.equal(migPreview.canMigrate, true);
    assert.ok(migPreview.items.some((item) => item.name === alpha));
    const migRes = await m.action({
      action: "applyMigration",
      revision: migPreview.revision,
    });
    assert.deepEqual(migRes.failed, []);
    assert.ok(migRes.migrated.includes(alpha));
    assert.equal((await m.action({ action: "list" })).legacyCount, 0);
    const afterMig = (await connectorList()).servers;
    assert.ok(afterMig.some((r) => r.name === alpha));
    const migratedOffline = afterMig.find((r) => r.name === "offline");
    assert.equal(migratedOffline.state, "off");
    assert.equal(migratedOffline.raw.toolLoading, "eager");
    console.log("wire " + JSON.stringify(seen));
  } finally {
    m.dispose();
  }
} catch (e) {
  console.error(failure ?? e);
  process.exitCode = 1;
} finally {
  http.closeAllConnections();
  http.close();
  await shutdown.shutdown(process.exitCode || 0);
}
