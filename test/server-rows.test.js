import test from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import {
  UserError,
  credential,
  migrateToolLoading,
  optionalSnapshot,
  snapshot,
} from "../src/common.js";
import { serverRow as connectorServerRow } from "../src/connectors.js";
import {
  serverRow,
  rowIdFor,
  officialCredentialRef,
  oauthCredentialKey,
  extractCredentialRefs,
  listServerRows,
  findServerRow,
  rowsRevision,
  foreignRefs,
  occupiedNames,
  sanitizeRowConfig,
  insertServerRow,
  updateServerRow,
} from "../src/server-rows.js";

function fixture() {
  const entries = [];
  const vault = new Map();
  const configEditor = {
    entries: () => entries,
    configuration: () =>
      entries.map((entry) => ({ entry, inserted: !entry.inherited })),
    insert(options) {
      entries.push({ id: "profile:" + options.id, options });
    },
    editRow(entry, change) {
      entry.options.config = change(structuredClone(entry.options.config));
    },
  };
  const ctx = {
    configEditor,
    credentials: {
      resolve: (ref) => ({ value: vault.get(ref) }),
      set: (ref, value) => vault.set(ref, value),
      unset: (ref) => vault.delete(ref),
    },
  };
  return { ctx, entries, vault };
}
const hash = (text) => createHash("sha256").update(text).digest("hex");

test("canonical names, OAuth keys and nested credential references", () => {
  assert.equal(serverRow, "@deepseek-ai/dsh-mcp-manager/server");
  assert.equal(connectorServerRow, serverRow);
  assert.equal(rowIdFor("Web-a"), "mcp-server-Web-a");
  assert.equal(
    officialCredentialRef("Web-a", "HEADER_X.Key"),
    "MCP_WEB_A_HEADER_X_KEY",
  );
  assert.equal(oauthCredentialKey("web-2"), "mcp-client/web-2");
  assert.equal(
    oauthCredentialKey("Web_2"),
    "mcp-client/codex-" + hash("Web_2"),
  );
  const token = credential("TOKEN");
  assert.deepEqual(
    extractCredentialRefs([
      token,
      { header: token + " " + credential("Other_2") },
      new Set([credential("IGNORED")]),
      null,
    ]),
    new Set(["TOKEN", "Other_2"]),
  );
});

test("row lookup and revisions use raw configuration, including inherited rows", () => {
  const { ctx, entries } = fixture();
  const config = {
    serverName: "web",
    command: "echo",
    env: { X: credential("WEB") },
  };
  const entry = {
    options: { id: "old-id", name: serverRow, config, disabled: true },
    id: "profile:old-id",
    disabled: false,
    inherited: true,
    fiber: { effectiveConfig: { command: "effective" } },
  };
  entries.push(
    entry,
    { options: { name: serverRow, config: { serverName: "invalid.name" } } },
    {
      options: {
        name: "@deepseek-ai/dsh-mcp-client",
        config: { serverName: "old" },
      },
    },
  );
  const rows = listServerRows(ctx);
  const row = {
    entry,
    id: "old-id",
    pluginId: entry.id,
    name: "web",
    config,
    effectiveConfig: entry.fiber.effectiveConfig,
    disabled: false,
    inserted: false,
    revision: hash(JSON.stringify(["old-id", false, config])),
  };
  assert.deepEqual(rows, [row]);
  assert.deepEqual(findServerRow(ctx, "web"), row);
  assert.equal(findServerRow(ctx, "missing"), undefined);
  assert.equal(
    rowsRevision(rows),
    hash(JSON.stringify([["old-id", config, false, false]])),
  );
  assert.deepEqual(foreignRefs(rows, "web"), new Set());
  assert.deepEqual(foreignRefs(rows, "other"), new Set(["WEB"]));
  ctx.mcpManager = { list: () => [{ name: "live" }] };
  assert.deepEqual(
    occupiedNames(ctx, { servers: { legacy: {} } }),
    new Set(["web", "live", "legacy", "old"]),
  );
  delete ctx.configEditor.configuration;
  delete entry.id;
  delete entry.fiber;
  delete entry.disabled;
  const [fallback] = listServerRows(ctx);
  assert.equal(fallback.inserted, true);
  assert.equal(fallback.disabled, true);
  assert.equal(fallback.pluginId, "old-id");
  assert.equal(fallback.effectiveConfig, config);
  entries.push(entry);
  assert.throws(() => findServerRow(ctx, "web"), /独立配置行重名/);
});

test("insert normalizes a copy and disables the inserted plugin by host identity", async () => {
  const { ctx, entries, vault } = fixture();
  ctx.pluginManager = {
    setPluginEnabled(id, enabled) {
      assert.equal(id, "profile:mcp-server-web");
      assert.equal(enabled, false);
      entries[0].disabled = true;
      return { application: "applied" };
    },
  };
  const config = {
    serverName: "other",
    enabled: true,
    headers: { X: credential("KEY") },
  };
  const result = await insertServerRow(ctx, {
    name: "web",
    config,
    secrets: [["KEY", "value"]],
    disabled: true,
  });
  assert.deepEqual(result, {
    id: "mcp-server-web",
    name: "web",
    disabled: true,
  });
  assert.deepEqual(entries[0].options, {
    id: result.id,
    name: serverRow,
    config: {
      serverName: "web",
      headers: config.headers,
      toolLoading: "on-demand",
    },
  });
  assert.equal(config.enabled, true);
  assert.equal(config.serverName, "other");
  assert.equal(findServerRow(ctx, "web").disabled, true);
  assert.equal(vault.get("KEY"), "value");
  assert.equal(
    sanitizeRowConfig("web", { toolLoading: "eager" }).toolLoading,
    "eager",
  );
});

test("insert rejects invalid inputs, duplicate IDs and foreign references before writing", async () => {
  const { ctx, entries, vault } = fixture();
  const ownRef = officialCredentialRef("two", "HEADER_X");
  await insertServerRow(ctx, {
    name: "one",
    config: { headers: { X: credential("SHARED"), Y: credential(ownRef) } },
  });
  entries.push({ options: { id: rowIdFor("taken"), name: "other-plugin" } });
  for (const patch of [
    { name: "taken" },
    { name: "!" },
    { config: [] },
    { disabled: "yes" },
    { config: { env: { X: credential(ownRef) } } },
    { secrets: [["SHARED", "new"]] },
    {
      secrets: [
        ["A", "1"],
        ["A", "2"],
      ],
    },
  ]) {
    await assert.rejects(
      insertServerRow(ctx, { name: "two", config: {}, ...patch }),
      UserError,
    );
  }
  assert.equal(entries.length, 2);
  assert.equal(vault.size, 0);
  // Shared external environment/credential references (read-only, non-owned prefix) are allowed.
  await insertServerRow(ctx, {
    name: "two",
    config: { headers: { X: credential("SHARED") } },
  });
  assert.equal(entries.length, 3);
});

test("insert rolls back successful credential writes on storage and editor failures", async () => {
  const { ctx, entries, vault } = fixture();
  ctx.configEditor.insert = () => {
    throw Error("insert failed");
  };
  const insert = () =>
    insertServerRow(ctx, {
      name: "web",
      config: {},
      secrets: [
        ["A", "1"],
        ["B", "2"],
      ],
    });
  await assert.rejects(insert(), /insert failed/);
  assert.equal(vault.size, 0);
  ctx.credentials.set = (ref, value) => {
    if (ref === "B") throw Error("store failed");
    vault.set(ref, value);
  };
  await assert.rejects(insert(), /store failed/);
  assert.equal(vault.size, 0);
  assert.equal(entries.length, 0);
});

test("disable failure removes the exact inserted row and restores previous credentials", async () => {
  for (const application of [
    "overridden",
    "failed",
    "restart-required",
    "throw",
  ]) {
    const { ctx, entries, vault } = fixture();
    vault.set("EXISTING", "previous");
    ctx.configEditor.remove = (entry) => {
      assert.equal(entry, entries[0]);
      entries.splice(0, 1);
    };
    ctx.pluginManager = {
      setPluginEnabled: () => {
        if (application === "throw") throw new Error("disable failed");
        return { application };
      },
    };
    await assert.rejects(
      insertServerRow(ctx, {
        name: "one",
        config: {},
        disabled: true,
        secrets: [
          ["KEY", "value"],
          ["EXISTING", "changed"],
        ],
      }),
    );
    assert.equal(entries.length, 0);
    assert.deepEqual([...vault], [["EXISTING", "previous"]]);
  }
});

test("missing post-insert configuration rolls back credentials and the exact editor entry", async () => {
  const { ctx, entries, vault } = fixture();
  ctx.configEditor.configuration = () => [];
  ctx.configEditor.remove = (entry) => {
    assert.equal(entry, entries[0]);
    entries.pop();
  };
  await assert.rejects(
    insertServerRow(ctx, {
      name: "one",
      config: {},
      disabled: true,
      secrets: [["KEY", "value"]],
    }),
    /无法定位/,
  );
  assert.equal(entries.length, 0);
  assert.equal(vault.size, 0);
});

test("update compares raw config at edit time and rolls back credentials after a conflict", async () => {
  const { ctx, vault } = fixture();
  await insertServerRow(ctx, {
    name: "one",
    config: { env: { A: credential("A") } },
    secrets: [["A", "initial"]],
  });
  await insertServerRow(ctx, {
    name: "two",
    config: {
      env: {
        B: credential("B"),
        C: credential(officialCredentialRef("one", "ENV_X")),
      },
    },
  });
  const row = findServerRow(ctx, "one");
  await assert.rejects(
    updateServerRow(ctx, row, {
      env: { X: credential(officialCredentialRef("one", "ENV_X")) },
    }),
    /其他独立配置行/,
  );
  await assert.rejects(
    updateServerRow(ctx, row, {}, [["B", "foreign"]]),
    /其他独立配置行/,
  );
  const next = { ...row.config, command: "echo", enabled: false };
  await updateServerRow(ctx, row, next, [["A", "updated"]]);
  const current = findServerRow(ctx, "one").config;
  assert.deepEqual(current, { ...row.config, command: "echo" });
  await assert.rejects(
    updateServerRow(ctx, row, {}, [
      ["A", "stale"],
      ["FRESH", "stale"],
    ]),
    /配置已变化，请刷新后重试/,
  );
  assert.deepEqual([...vault], [["A", "updated"]]);
  assert.equal(findServerRow(ctx, "one").config, current);
});

test("optional legacy snapshot and migration tolerate missing or ambiguous manager settings", async () => {
  const { ctx, entries } = fixture();
  const manager = {
    options: {
      name: "@deepseek-ai/dsh-mcp-manager",
      id: "manager",
      config: { servers: { raw: {} } },
    },
  };
  const form = {
    ns: "manager",
    revision: 3,
    value: {},
    base: { servers: {} },
    user: { servers: { raw: {} } },
  };
  ctx.settings = { describe: () => [form] };
  for (const [rows, message] of [
    [[], /唯一/],
    [[manager, manager], /唯一/],
    [[manager], /不支持编辑/],
  ]) {
    entries.splice(0, entries.length, ...rows);
    assert.equal(optionalSnapshot(ctx), null);
    assert.throws(() => snapshot(ctx), message);
    await migrateToolLoading(ctx);
  }
  form.value.servers = { raw: { enabled: true } };
  for (const read of [snapshot, optionalSnapshot]) {
    const result = read(ctx);
    assert.equal(result.ns, form.ns);
    assert.equal(result.revision, 3);
    assert.equal(result.servers, form.value.servers);
    assert.equal(result.rawServers, manager.options.config.servers);
    assert.equal(result.canRemove("raw"), true);
  }
});
