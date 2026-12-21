import test from "node:test";
import assert from "node:assert/strict";
import {
  mkdtemp,
  mkdir,
  writeFile,
  symlink,
  rm,
  realpath,
} from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { serverBaseline } from "../src/plugin-receipts.js";
import { serverRow } from "../src/server-rows.js";
import { convert, loadSource, importer } from "../src/imports.js";
async function fixture(t) {
  const root = await mkdtemp(path.join(tmpdir(), "mcp-desk-test-"));
  t.after(async () => {
    assert.equal(await realpath(root), root);
    assert.equal(path.dirname(root), tmpdir());
    await rm(root, { recursive: true });
  });
  return root;
}
const ctx = () => {
  const servers = {},
    f = { revision: 10, ns: "mcp", value: { servers } };
  const values = new Map();
  const entries = [
    { options: { name: "@deepseek-ai/dsh-mcp-manager", id: "mcp" } },
  ];
  return {
    entries,
    configEditor: {
      entries: () => entries,
      insert(options) {
        assert.equal(options.name, serverRow);
        assert.equal(options.id, "mcp-server-" + options.config.serverName);
        entries.push({ options });
      },
      remove(entry) {
        assert.ok(entries.includes(entry));
        entries.splice(entries.indexOf(entry), 1);
      },
    },
    pluginManager: {
      setPluginEnabled(id, enabled) {
        entries.find((entry) => entry.options.id === id).disabled = !enabled;
      },
    },
    settings: { describe: () => [f] },
    credentials: {
      set: (k, v) => values.set(k, v),
      unset: (k) => values.delete(k),
    },
    mcpManager: { list: () => [{ name: "reserved" }] },
    servers,
    values,
    f,
  };
};
test("literal credentials use official refs and migrated receipt source hashes stay stable", () => {
  const r = convert("my-app", {
    url: "https://example.test",
    http_headers: { Authorization: "Bearer secret", "X-Key": "value" },
  });
  assert.deepEqual(r.secrets, [
    ["MCP_MY_APP_TOKEN", "secret"],
    ["MCP_MY_APP_HEADER_X_KEY", "value"],
  ]);
  assert.equal(
    r.entry.headers.Authorization,
    "Bearer ${credential:MCP_MY_APP_TOKEN}",
  );
  const old = {
    entry: {
      ...r.entry,
      enabled: false,
      headers: { ...r.entry.headers, Authorization: "${credential:OLD}" },
    },
    secrets: [["OLD", "Bearer secret"], r.secrets[1]],
  };
  delete old.entry.serverName;
  assert.deepEqual(serverBaseline(r).source, serverBaseline(old).source);
  assert.equal(
    convert("s", { command: "x", env: { KEY: "value" } }).entry.env.KEY,
    "${credential:MCP_S_ENV_KEY}",
  );
  assert.throws(
    () => convert("s", { command: "x", env: { KEY: "one", key: "two" } }),
    /重复/,
  );
  assert.throws(
    () =>
      convert("s", {
        url: "https://example.test",
        http_headers: { "X-A": "a", X_A: "b" },
      }),
    /重复/,
  );
});

test("TOML → redacted preview, skip occupied names, preserve siblings and save disabled as row state", async (t) => {
  const dir = await fixture(t),
    file = path.join(dir, "config.toml");
  await writeFile(
    file,
    `model='ignore'\n[mcp_servers.x]\nenabled=false\nurl='https://example.test/mcp'\nbearer_token_env_var='AUTH'\nstartup_timeout_sec=0.5\n[mcp_servers.x.http_headers]\nX-Test='private-marker'\n[mcp_servers.x.env_http_headers]\nX-Env='ANOTHER_KEY'\n[mcp_servers.reserved]\ncommand='unused'\n[mcp_servers.bad]\ncommand='unused'\ndisabled_tools=['delete']\n`,
  );
  const c = ctx();
  c.servers.old = { command: "already-here" };
  const i = importer(c);
  t.after(() => i.dispose());
  const p = await i.preview("toml", file);
  assert.equal(c.values.size, 0);
  assert.ok(!JSON.stringify(p).includes("private-marker"));
  assert.match(p.rows[1].blocked, /同名/);
  assert.match(p.rows[2].blocked, /disabled_tools/);
  assert.equal(p.rows[0].refs.length, 2);
  await assert.rejects(i.commit(p.id, ["bad"]));
  await i.commit(p.id, ["x"]);
  const row = c.entries.at(-1);
  assert.equal(row.disabled, true);
  const config = row.options.config;
  assert.equal(config.serverName, "x");
  assert.equal(config.toolLoading, "on-demand");
  assert.ok(!Object.hasOwn(config, "enabled"));
  assert.equal(config.startupTimeoutMs, 500);
  assert.equal(config.headers.Authorization, "Bearer ${credential:AUTH}");
  assert.deepEqual([...c.values.values()], ["private-marker"]);
  assert.ok(!JSON.stringify(config).includes("private-marker"));
  assert.deepEqual(c.servers.old, { command: "already-here" });
  await assert.rejects(i.commit(p.id, ["x"]));
});
test("plugin inline, relative file and default; ignores hooks; blocks escaping references", async (t) => {
  const dir = await fixture(t),
    root = path.join(dir, "plugin");
  await mkdir(path.join(root, ".codex-plugin"), { recursive: true });
  const manifest = path.join(root, ".codex-plugin/plugin.json"),
    entry = {
      local: {
        type: "stdio",
        command: "node",
        args: ["service.js"],
        cwd: "lib",
        env_vars: ["KEY"],
      },
    };
  const m = (decl) =>
    writeFile(
      manifest,
      JSON.stringify({ name: "sample", hooks: "do-not-run", mcpServers: decl }),
    );
  await m(entry);
  const load = async () => {
    const raw = await loadSource("plugin", root);
    return convert("local", raw.servers.local, raw.root).entry;
  };
  assert.equal((await load()).cwd, path.join(root, "lib"));
  await writeFile(
    path.join(root, "conf.json"),
    JSON.stringify({ mcpServers: entry }),
  );
  await m("./conf.json");
  assert.equal((await load()).env.KEY, "${credential:KEY}");
  await m(undefined);
  await writeFile(path.join(root, ".mcp.json"), JSON.stringify(entry));
  assert.equal((await load()).serverName, "local");
  await m("../secret.json");
  await assert.rejects(load);
  await writeFile(path.join(dir, "else.json"), "{}");
  await symlink(path.join(dir, "else.json"), path.join(root, "external.json"));
  await m("external.json");
  await assert.rejects(load, /目录外/);
});
test("invalid transport/policy/template/credential data is not silently dropped", () => {
  for (const row of [
    { command: "x", url: "https://a" },
    { command: "x", tools: {} },
    { url: "https://a", auth: "chatgpt" },
    { url: "https://a", bearer_token: "literal" },
    { command: "${credential:X}" },
    { command: "x", env_vars: [{ name: "KEY", source: "remote" }] },
    {
      url: "https://a",
      http_headers: { authorization: "a" },
      bearer_token_env_var: "K",
    },
    { command: "x", startup_timeout_sec: -1 },
  ])
    assert.throws(() => convert("server", row));
  assert.throws(() => convert("__proto__", { command: "x" }));
});
test("stale legacy and row revisions block import; a later insert failure rolls back the batch", async (t) => {
  const dir = await fixture(t),
    file = path.join(dir, "c.toml");
  await writeFile(
    file,
    `[mcp_servers.x]\ncommand='echo'\n[mcp_servers.x.env]\nKEY='marker'\n[mcp_servers.y]\ncommand='echo'\n[mcp_servers.y.env]\nKEY='marker2'\n`,
  );
  const c = ctx(),
    i = importer(c);
  t.after(() => i.dispose());
  const p = await i.preview("toml", file);
  c.f.revision++;
  await assert.rejects(i.commit(p.id, ["x"]), /变化/);
  const q = await i.preview("toml", file);
  const other = {
    options: { id: "other", name: serverRow, config: { serverName: "other" } },
  };
  c.entries.push(other);
  await assert.rejects(i.commit(q.id, ["x"]), /变化/);
  c.entries.pop();
  const insert = c.configEditor.insert;
  c.configEditor.insert = (options) => {
    if (options.config.serverName === "y") throw Error("insert failure");
    insert(options);
  };
  const fresh = await i.preview("toml", file);
  await assert.rejects(i.commit(fresh.id, ["x", "y"]), /insert failure/);
  assert.equal(c.values.size, 0);
  assert.equal(c.entries.length, 1);
});

test("OAuth from TOML and plugins imports without a legacy manager", async (t) => {
  const root = await fixture(t);
  await mkdir(path.join(root, ".codex-plugin"));
  await writeFile(
    path.join(root, ".codex-plugin/plugin.json"),
    JSON.stringify({
      mcpServers: { plugin: { auth: "oauth", url: "https://example.test" } },
    }),
  );
  const file = path.join(root, "config.toml");
  await writeFile(
    file,
    '[mcp_servers.toml]\nurl="https://example.test"\nscopes=["read","write"]',
  );
  const c = ctx();
  c.profileContext = { dir: root };
  c.entries.pop();
  const i = importer(c);
  t.after(() => i.dispose());
  for (const [kind, location] of [
    ["toml", file],
    ["plugin", root],
  ]) {
    const p = await i.preview(kind, location);
    await i.commit(p.id, [kind]);
    const config = c.entries.at(-1).options.config;
    assert.equal(config.oauth.credentialKey, "mcp-client/" + kind);
    assert.equal(
      config.oauth.scope,
      kind === "toml" ? "read write" : undefined,
    );
    assert.ok(!Object.hasOwn(config, "enabled"));
  }
});

test("failed disable removes the just-inserted row and restores an existing credential", async (t) => {
  const c = ctx();
  c.credentials.resolve = (ref) => ({ value: c.values.get(ref) });
  c.values.set("MCP_X_ENV_KEY", "previous");
  c.pluginManager.setPluginEnabled = () => ({ application: "overridden" });
  const file = path.join(await fixture(t), "config.toml");
  await writeFile(
    file,
    '[mcp_servers.x]\ncommand="echo"\nenabled=false\n[mcp_servers.x.env]\nKEY="new"',
  );
  const i = importer(c);
  t.after(() => i.dispose());
  const p = await i.preview("toml", file);
  await assert.rejects(i.commit(p.id, ["x"]), /覆盖/);
  assert.equal(c.entries.length, 1);
  assert.deepEqual([...c.values], [["MCP_X_ENV_KEY", "previous"]]);
});
