import test from "node:test";
import assert from "node:assert/strict";
import { management } from "../index.js";

import { migrateToolLoading } from "../src/common.js";

function fixture(t) {
  const inherited = { transport: "stdio", command: "echo", enabled: true };
  const form = {
    ns: "mcp",
    revision: 0,
    base: { servers: { base: inherited } },
    user: { servers: { base: { enabled: false } } },
    value: { servers: { base: { ...inherited, enabled: false } } },
  };
  const entries = [
      { options: { name: "@deepseek-ai/dsh-mcp-manager", id: "mcp" } },
    ],
    stored = new Map(),
    changes = [];
  const ctx = {
    settings: {
      describe: () => [form],
      mutate: async (ns, ops, rev) => {
        assert.equal(ns, "mcp");
        assert.equal(rev, form.revision);
        for (const op of ops) {
          const [servers, n, field] = op.path;
          assert.equal(servers, "servers");
          changes.push(op);
          if (op.op === "unset") {
            assert.equal(field, undefined);
            delete form.user.servers[n];
            delete form.value.servers[n];
          } else if (field) {
            form.user.servers[n] = {
              ...form.user.servers[n],
              [field]: op.value,
            };
            form.value.servers[n] = {
              ...form.value.servers[n],
              [field]: op.value,
            };
          } else {
            form.user.servers[n] = op.value;
            form.value.servers[n] = op.value;
          }
        }
        form.revision++;
      },
    },
    credentials: { set: (k, v) => stored.set(k, v) },
    configEditor: { entries: () => entries },
    mcpManager: {
      list: () => [
        ...Object.keys(form.value.servers).map((name) => ({
          name,
          status: {
            state: form.value.servers[name].enabled ? "connected" : "disabled",
          },
        })),
        { name: "dynamic", status: { state: "connected" } },
      ],
    },
  };
  const service = management(ctx, () => {
    throw Error("unexpected OAuth callback");
  });
  t.after(() => service.dispose());
  const action = (b) => service.action({ revision: form.revision, ...b });
  return {
    ctx,
    form,
    entries,
    stored,
    changes,
    action,
    rows: async () => (await action({ action: "list" })).rows,
  };
}
test("a legacy entry can be disabled and re-enabled without its fiber, never deleting or toggling the bundle", async (t) => {
  const { ctx, entries, action, rows, changes } = fixture(t);
  const legacy = (name) => ({
    id: "include:old-" + name,
    options: {
      id: "old-" + name,
      name: "@deepseek-ai/dsh-mcp-client",
      config: { serverName: name, transport: "stdio", command: "echo" },
    },
    fiber: {},
  });
  const one = legacy("one"),
    two = legacy("two");
  entries.push(one, two);
  let calls = 0;
  ctx.pluginManager = {
    setPluginEnabled: async (id, enabled) => {
      assert.equal(id, one.id);
      calls++;
      one.options.disabled = !enabled;
      one.fiber = enabled ? {} : undefined;
      return { application: "applied" };
    },
  };
  const old = (await rows()).find((r) => r.name === "one");
  assert.equal(old.source, "static");
  assert.equal(old.toggleable, true);
  await assert.rejects(
    action({
      action: "remove",
      confirmed: true,
      name: "one",
      rowRevision: old.rowRevision,
    }),
  );
  const first = {
    action: "enable",
    name: "one",
    enabled: false,
    rowRevision: old.rowRevision,
  };
  await action(first);
  const off = (await rows()).find((r) => r.name === "one");
  assert.equal(off.enabled, false);
  assert.equal(off.state, "disabled");
  assert.equal(off.toggleable, true);
  await assert.rejects(action(first));
  await assert.rejects(
    action({ action: "restart", name: "one", rowRevision: off.rowRevision }),
  );
  await action({ ...first, rowRevision: off.rowRevision, enabled: true });
  assert.equal(calls, 2);
  assert.equal(two.options.disabled, undefined);
  assert.deepEqual(changes, []);
  const current = (await rows()).find((r) => r.name === "one");
  ctx.pluginManager.setPluginEnabled = async () => ({
    application: "overridden",
  });
  await assert.rejects(
    action({ ...first, rowRevision: current.rowRevision }),
    /覆盖/,
  );
});

test("startup migration retries the raw manager revision, preserves explicit choices and is idempotent", async (t) => {
  const { ctx, entries, form, changes } = fixture(t);
  const raw = {
    local: {
      enabled: false,
      command: "echo",
      env: { TOKEN: "${credential:EXISTING}" },
    },
    inherited: { command: "echo", toolLoading: "eager" },
    selected: { url: "https://fixture.test", toolLoading: "on-demand" },
    racing: { command: "echo" },
    removed: { command: "echo" },
    dynamic: { __jsExpr: "ctx.fixture" },
  };
  entries[0].options.config = { servers: raw };
  form.value.servers = Object.fromEntries(
    Object.entries(raw).map(([n, row]) => [
      n,
      { toolLoading: "eager", ...row },
    ]),
  );
  const mutate = ctx.settings.mutate;
  let attempts = 0;
  ctx.settings.mutate = async (ns, ops, revision) => {
    if (++attempts === 1) {
      raw.racing.toolLoading = "eager";
      delete raw.removed;
      form.revision++;
      throw Object.assign(new Error(), { code: "SETTINGS_CONFLICT" });
    }
    await mutate(ns, ops, revision);
    for (const op of ops) raw[op.path[1]][op.path[2]] = op.value;
  };
  await migrateToolLoading(ctx);
  await migrateToolLoading(ctx);
  assert.equal(attempts, 2);
  assert.deepEqual(changes, [
    {
      op: "set",
      path: ["servers", "local", "toolLoading"],
      value: "on-demand",
    },
  ]);
  assert.deepEqual(raw.local, {
    command: "echo",
    enabled: false,
    env: { TOKEN: "${credential:EXISTING}" },
    toolLoading: "on-demand",
  });
});

test("migration previews only user rows, preserves raw config and reports per-row recovery", async (t) => {
  const { ctx, entries, form, changes, action } = fixture(t);
  const hash = "a".repeat(32);
  const ref = "DSH_MCP_OAUTH_" + hash;
  const headers = {
    aUtHoRiZaTiOn: "Bearer ${credential:" + ref + "}",
    X: "keep",
  };
  const raw = {
    direct: {
      transport: "stdio",
      command: "echo",
      toolLoading: "eager",
      enabled: false,
    },
    web: { transport: "streamable-http", headers },
    fail: { command: "other" },
    stranded: { command: "echo", enabled: false },
    expr: { env: { X: { __jsExpr: "dynamic" } } },
    "bad.name": {},
    idTaken: {},
    nameTaken: {},
  };
  Object.assign(form.user.servers, raw);
  Object.assign(form.value.servers, raw);
  entries[0].options.config = { servers: form.user.servers };
  entries.push(
    { options: { id: "mcp-server-idTaken", name: "other" } },
    {
      options: {
        id: "custom",
        name: "@deepseek-ai/dsh-mcp-manager/server",
        config: { serverName: "nameTaken" },
      },
    },
  );
  const cleanup = [];
  ctx.credentials.unset = (key) => {
    cleanup.push(key);
    throw Error("cleanup");
  };
  ctx.credentials.deleteRecord = (key) => cleanup.push(key);
  ctx.configEditor.insert = (options) => {
    if (options.config.serverName === "fail") {
      form.revision++;
      throw Error("insert failed");
    }
    entries.push({ options });
  };
  ctx.pluginManager = {
    setPluginEnabled(id, enabled) {
      if (id === "mcp-server-stranded") throw Error("disable failed");
      assert.equal(id, "mcp-server-direct");
      assert.equal(enabled, false);
      return { application: "applied" };
    },
  };
  ctx.configEditor.remove = () => {
    throw Error("remove failed");
  };
  const plan = await action({ action: "previewMigration" });
  assert.equal(plan.canMigrate, true);
  assert.deepEqual(
    plan.items.filter((i) => i.blocked).map((i) => i.name),
    ["expr", "bad.name", "idTaken", "nameTaken"],
  );
  assert.deepEqual(
    plan.items.find((i) => i.name === "web"),
    {
      name: "web",
      transport: "streamable-http",
      enabled: true,
      mode: "convert-oauth",
      blocked: null,
    },
  );
  assert.ok(!plan.items.some((i) => i.name === "base"));
  await assert.rejects(
    action({ action: "applyMigration", revision: -1 }),
    /配置已变化/,
  );
  assert.equal(changes.length, 0);
  const result = await action({
    action: "applyMigration",
    revision: plan.revision,
  });
  assert.deepEqual(result.migrated, ["direct", "web"]);
  assert.deepEqual(
    result.failed.map((i) => i.name),
    ["fail", "stranded"],
  );
  assert.deepEqual(result.reauthRequired, ["web"]);
  assert.deepEqual(cleanup, [ref, "dsh-mcp-manage/oauth-" + hash]);
  assert.deepEqual(form.user.servers.fail, raw.fail);
  assert.equal(form.user.servers.stranded, undefined);
  assert.equal(form.user.servers.direct, undefined);
  assert.equal(form.user.servers.web, undefined);
  const configs = entries.slice(-3).map((e) => e.options.config);
  assert.deepEqual(configs[0], {
    transport: "stdio",
    command: "echo",
    toolLoading: "eager",
    serverName: "direct",
  });
  assert.deepEqual(configs[1], {
    transport: "streamable-http",
    headers: { X: "keep" },
    oauth: { credentialKey: "mcp-client/web" },
    serverName: "web",
    toolLoading: "on-demand",
  });
});
