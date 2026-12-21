import test from "node:test";
import assert from "node:assert/strict";
import { management } from "../index.js";
import { serverRow } from "../src/server-rows.js";

test("diagnostics resolve row ownership and enablement and route operations by host identity", async (t) => {
  const entries = ["official", "off"].map((name) => ({
    id: "profile:" + name,
    disabled: name === "off",
    options: {
      id: name,
      name: serverRow,
      config: {
        serverName: name,
        transport: "stdio",
        command: "echo",
        oauth: { credentialKey: "custom" },
      },
    },
  }));
  entries.push({
    options: { name: "@deepseek-ai/dsh-mcp-manager", id: "manager" },
  });
  const legacy = {
    old: {
      url: "https://old.test/private",
      transport: "streamable-http",
      headers: { Key: "secret" },
    },
    official: { url: "https://shadow.test" },
  };
  const status = { state: "connected", toolCount: 1 };
  const live = ["old", "official", "connector"].map((name) => ({
    name,
    status,
  }));
  const attempt = {
    id: "attempt",
    phase: "waiting-browser",
    authorizationUrl: "https://login.test/",
  };
  live[2].authorization = attempt;
  const calls = [];
  const ctx = {
    configEditor: { entries: () => entries },
    settings: {
      describe: () => [
        {
          ns: "manager",
          revision: 3,
          base: {},
          user: { servers: legacy },
          value: { servers: legacy },
        },
      ],
    },
    pluginManager: {
      setPluginEnabled: (id, on) => {
        calls.push([id, on]);
        return { application: "restart-required" };
      },
    },
    mcpManager: {
      list: () => live,
      signOut: (n) => calls.push(n),
      cancelAuthorization: (...args) => calls.push(args),
      startAuthorization: () => attempt,
      async *watch() {
        yield live;
      },
      restart: (n) => calls.push(n),
      probe(n, { maxToolNames, signal }) {
        assert.equal(maxToolNames, 512);
        assert.equal(signal.aborted, false);
        return {
          closeConfirmed: true,
          ok: true,
          toolNames: [n],
          truncated: false,
        };
      },
    },
  };
  const m = management(ctx, () => assert.fail("custom callback used"));
  t.after(() => m.dispose());
  const action = (action, name, b = {}) => m.action({ action, name, ...b });
  const list = await action("list");
  assert.equal(list.revision, 3);
  assert.equal(list.legacyCount, 2);
  assert.deepEqual(
    list.rows.map((r) => [
      r.name,
      r.source,
      r.enabled,
      r.canSignOut,
      r.toggleable,
    ]),
    [
      ["old", "legacyDict", true, false, false],
      ["official", "serverRow", true, true, true],
      ["connector", "connector", true, true, false],
      ["off", "serverRow", false, false, true],
    ],
  );
  assert.equal(list.rows[3].state, "disabled");
  assert.equal(list.rows[0].address, "https://old.test");
  assert.deepEqual(list.rows[0].keys, ["Key"]);
  assert.equal(list.rows[1].address, "echo");
  assert.ok(!JSON.stringify(list).includes("secret"));
  assert.equal(list.rows[2].attemptId, attempt.id);
  for (const n of ["old", "official", "connector"])
    assert.deepEqual((await action("probe", n)).tools, [n]);
  await assert.rejects(action("probe", "off"));
  await assert.rejects(action("signOut", "off"));
  await assert.rejects(action("signOut", "old"));
  await assert.rejects(action("enable", "connector", { enabled: false }));
  assert.deepEqual(await action("enable", "off", { enabled: true }), {
    restartRequired: true,
  });
  await action("restart", "connector");
  entries.pop();
  assert.equal((await action("list")).revision, null);
  assert.deepEqual(await action("previewMigration"), {
    revision: null,
    items: [],
    canMigrate: false,
  });
  assert.deepEqual(await action("login", "connector"), {
    url: attempt.authorizationUrl,
  });
  await assert.rejects(action("cancel", "connector", { attemptId: "stale" }));
  await action("cancel", "connector", { attemptId: attempt.id });
  assert.deepEqual(await action("signOut", "connector"), { signedOut: true });
  assert.deepEqual(calls, [
    ["profile:off", true],
    "connector",
    ["connector", attempt.id],
    "connector",
  ]);
  for (const op of [
    "add",
    "editView",
    "update",
    "remove",
    "missing",
    "fill",
    "credential",
  ])
    await assert.rejects(action(op, "official"), /未知操作/);
});

test("authorization reasons take precedence over generic HTTP errors", async (t) => {
  const cases = {
    initial: /尚未授权/,
    missing: /尚未授权/,
    unauthenticated: /尚未授权/,
    expired: /过期/,
    revoked: /撤销/,
    scope: /权限范围/,
    binding: /配置已变更/,
    "config-changed": /配置已变更/,
    other: /等待 OAuth 授权/,
  };
  const m = management({
    configEditor: { entries: () => [] },
    mcpManager: {
      list: () =>
        Object.keys(cases).map((reason) => ({
          name: reason,
          status: {
            state: "waiting-authorization",
            reason,
            lastError: "401 private",
          },
        })),
    },
  });
  t.after(() => m.dispose());
  for (const row of (await m.action({ action: "list" })).rows)
    assert.match(row.reason, cases[row.name]);
});
