import test from "node:test";
import assert from "node:assert/strict";
import { cp, mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { management } from "../index.js";
import { readReceipts } from "../src/plugin-receipts.js";

async function fixture(t) {
  const root = await mkdtemp(path.join(tmpdir(), "dsh-managed-plugin-")),
    home = path.join(root, "codex"),
    profile = path.join(root, "profile");
  const original = process.env.CODEX_HOME;
  process.env.CODEX_HOME = home;
  await mkdir(profile);
  t.after(async () => {
    if (original === undefined) delete process.env.CODEX_HOME;
    else process.env.CODEX_HOME = original;
    await rm(root, { recursive: true, force: true });
  });
  const servers = {},
    form = {
      ns: "mcp",
      revision: 2,
      base: { servers: {} },
      user: { servers },
      value: { servers },
    };
  const manager = {
    options: {
      name: "@deepseek-ai/dsh-mcp-manager",
      id: "mcp",
      config: { servers },
    },
  };
  const preset = {
    options: {
      name: "@deepseek-ai/dsh-agent-preset",
      config: {
        id: "standard",
        plugins: [{ name: "@deepseek-ai/dsh-skill-filesystem" }],
      },
    },
  };
  const vault = new Map();
  const ctx = {
    profileContext: { dir: profile },
    configEditor: {
      entries: () => [preset, manager],
      edit: async (r, fn) => {
        r.options.config = fn(r.options.config);
      },
    },
    settings: {
      describe: () => [form],
      mutate: async (ns, ops, rev) => {
        assert.equal(rev, form.revision);
        form.revision++;
        for (const op of ops) {
          const [, n, k] = op.path;
          if (!k) servers[n] = op.value;
          else if (op.op === "set") servers[n][k] = op.value;
          else delete servers[n][k];
        }
      },
    },
    mcpManager: {
      list: () =>
        Object.keys(servers).map((name) => ({
          name,
          status: { state: "disabled" },
        })),
    },
    credentials: {
      set: (k, v) => vault.set(k, v),
      unset: (k) => vault.delete(k),
      resolve: (k) => ({ value: vault.get(k) }),
    },
  };
  const m = management(ctx, () => {});
  t.after(() => m.dispose());
  const action = (action, input) => m.action({ action, ...input });
  const base = path.join(home, "plugins", "cache", "market", "demo"),
    old = path.join(base, "1.2.0"),
    newer = path.join(base, "1.10.0");
  const data = {
    svc: {
      type: "http",
      url: "https://fixture.test",
      http_headers: { "X-Literal": "fixture-secret" },
      tool_timeout_sec: 10,
    },
  };
  const write = async (dir, v, body, decl = data) => {
    await mkdir(path.join(dir, ".codex-plugin"), { recursive: true });
    await mkdir(path.join(dir, "skills", "how"), { recursive: true });
    await writeFile(
      path.join(dir, ".codex-plugin", "plugin.json"),
      JSON.stringify({ name: "demo", version: v, skills: "./skills" }),
    );
    await writeFile(path.join(dir, ".mcp.json"), JSON.stringify(decl));
    await writeFile(
      path.join(dir, "skills/how/SKILL.md"),
      "---\nname: how\ndescription: instructions\n---\n" + body,
    );
  };
  await write(old, "1.2.0", "original");
  const p = await action("preview", { kind: "plugin", location: old });
  await action("import", { id: p.id, names: ["svc"], skills: ["how"] });
  const [record] = (await action("codexPlugins")).plugins;
  const update = { mode: "update", id: record.id };
  const preview = () => action("previewPluginChange", update);
  const apply = (p, components = []) =>
    action("applyPluginChange", {
      ...update,
      revision: p.revision,
      components,
    });
  return {
    ctx,
    action,
    servers,
    record,
    old,
    newer,
    write,
    data,
    preview,
    apply,
    profile,
    vault,
    installed: path.join(profile, "dsh-mcp-manage", "skills/how/SKILL.md"),
  };
}
test("cache upgrade refreshes the imported subset and resources in place, preserving local state and unchanged secret references", async (t) => {
  const f = await fixture(t);
  const { servers } = f;
  servers.svc.enabled = true;
  servers.svc.toolLoading = "eager";
  servers.svc.reconnect = { enabled: false };
  const ref = servers.svc.headers["X-Literal"];
  const pkg = {
    svc: {
      ...f.data.svc,
      tool_timeout_sec: 30,
      http_headers: { ...f.data.svc.http_headers, "X-New": "fixture-new" },
    },
    extra: { url: "https://extra.test" },
  };
  await f.write(f.newer, "1.10.0", "updated", pkg);
  await cp(f.newer, path.join(path.dirname(f.newer), "1.3.0"), {
    recursive: true,
  });
  const list = (await f.action("codexPlugins")).plugins;
  assert.equal(list[0].candidate, "1.10.0");
  assert.equal(list[0].version, "1.2.0");
  const p = await f.preview();
  assert.equal(p.canApply, true);
  assert.deepEqual(
    p.rows.map((r) => r.status),
    ["update", "available", "update"],
  );
  await f.apply(p);
  assert.equal(servers.svc.enabled, true);
  assert.equal(servers.svc.toolLoading, "eager");
  assert.equal(servers.svc.toolCallTimeoutMs, 30000);
  assert.equal(servers.svc.headers["X-Literal"], ref);
  assert.equal(f.vault.size, 2);
  assert.deepEqual(servers.svc.reconnect, { enabled: false });
  assert.equal(servers.extra, undefined);
  assert.match(await readFile(f.installed, "utf8"), /updated$/);
  assert.equal((await f.preview()).changed, false);
  assert.equal((await f.action("codexPlugins")).plugins[0].version, "1.10.0");
  assert.ok(
    !JSON.stringify(await readReceipts(f.ctx)).includes("fixture-secret"),
  );
  await assert.rejects(f.apply(p), /预览/);
  await f.apply(await f.preview(), ["mcp:extra"]);
  assert.equal(servers.extra.enabled, false);
});
test("same-version refresh refuses stale source, local edits and concurrent writes; failed batch restores skill and receipt", async (t) => {
  const f = await fixture(t);
  await f.write(f.old, "1.2.0", "v2", {
    svc: { ...f.data.svc, tool_timeout_sec: 15 },
  });
  const p = await f.preview();
  await f.write(f.old, "1.2.0", "v3", {
    svc: { ...f.data.svc, tool_timeout_sec: 30 },
  });
  await assert.rejects(f.apply(p), /预览/);
  const file = await readFile(f.installed, "utf8");
  await writeFile(f.installed, "local change");
  assert.equal((await f.preview()).canApply, false);
  await writeFile(f.installed, file);
  const before = await readReceipts(f.ctx);
  const q = await f.preview();
  f.ctx.settings.mutate = () => {
    throw Error("conflict");
  };
  await assert.rejects(f.apply(q), /conflict/);
  assert.deepEqual(await readReceipts(f.ctx), before);
  assert.equal(await readFile(f.installed, "utf8"), file);
  assert.equal(f.servers.svc.toolCallTimeoutMs, 10000);
  f.servers.svc.toolCallTimeoutMs = 34000;
  assert.equal((await f.preview()).canApply, false);
});
test("legacy link compares content, binds only confirmed matches, and refuses to claim components of another marketplace", async (t) => {
  const f = await fixture(t);
  await rm(path.join(f.profile, "dsh-mcp-manage/plugins.sqlite"));
  const link = { mode: "link", location: f.old };
  const p = await f.action("previewPluginChange", link);
  assert.deepEqual(
    p.rows.map((r) => r.status),
    ["match", "match"],
  );
  await f.action("applyPluginChange", {
    ...link,
    revision: p.revision,
    components: ["mcp:svc", "skill:how"],
  });
  const other = path.join(
    path.dirname(path.dirname(path.dirname(f.old))),
    "other",
    "demo",
    "1.2.0",
  );
  await cp(f.old, other, { recursive: true });
  const q = await f.action("previewPluginChange", {
    mode: "link",
    location: other,
  });
  assert.ok(q.rows.every((r) => r.status === "unavailable"));
  await f.write(f.newer, "1.10.0", "next", {});
  const update = await f.preview();
  assert.equal(update.rows.find((r) => r.name === "svc").status, "retained");
  await f.apply(update);
  assert.ok(f.servers.svc);
  assert.deepEqual((await f.action("codexPlugins")).plugins[0].servers, []);
});

test("endpoint drift prevents applying source credentials; unlinking releases only the receipt", async (t) => {
  const f = await fixture(t);
  f.servers.svc.url = "https://changed-locally.test";
  await f.write(f.newer, "1.10.0", "new", {
    svc: { ...f.data.svc, http_headers: { Authorization: "fixture-token" } },
  });
  const p = await f.preview();
  assert.equal(p.canApply, false);
  assert.ok(!JSON.stringify(p).includes("fixture-token"));
  assert.match(p.rows.find((r) => r.kind === "mcp").reason, /url/);
  const [row] = (await f.action("codexPlugins")).plugins;
  await assert.rejects(
    f.action("unlinkCodexPlugin", { id: row.id, revision: "expired" }),
  );
  await f.action("unlinkCodexPlugin", {
    id: row.id,
    revision: row.receiptRevision,
  });
  assert.equal((await f.action("codexPlugins")).plugins.length, 0);
  assert.match(await readFile(f.installed, "utf8"), /original$/);
  assert.ok(f.servers.svc.headers["X-Literal"]);
  assert.equal(f.vault.size, 1);
});
