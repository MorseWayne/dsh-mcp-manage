import test from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, mkdir, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { defaultCodexPath, loadSource } from "../src/imports.js";
import { management } from "../index.js";
import { rm } from "node:fs/promises";

test("opening the importer locates only default file metadata, leaving parsing to preview", async (t) => {
  const root = await mkdtemp(path.join(tmpdir(), "dsh-detect-"));
  const previous = process.env.CODEX_HOME;
  process.env.CODEX_HOME = root;
  t.after(async () => {
    if (previous === undefined) delete process.env.CODEX_HOME;
    else process.env.CODEX_HOME = previous;
    assert.equal(path.dirname(root), tmpdir());
    assert.ok(path.basename(root).startsWith("dsh-detect-"));
    await rm(root, { recursive: true });
  });
  const file = path.join(root, "config.toml");
  assert.equal(
    defaultCodexPath("", root),
    path.join(root, ".codex", "config.toml"),
  );
  const service = management({}, () => {
    throw Error("Unexpected OAuth operation");
  });
  t.after(() => service.dispose());
  const detect = () => service.action({ action: "detectCodexConfig" });
  assert.deepEqual(await detect(), { path: file, status: "missing" });
  await writeFile(file, "not a TOML file [secret marker");
  assert.deepEqual(await detect(), { path: file, status: "found" });
  await assert.rejects(loadSource("toml"));
  await writeFile(file, '[mcp_servers.fixture]\ncommand = "echo"');
  assert.equal((await loadSource("toml")).source, file);
  const manual = path.join(root, "other.toml");
  await writeFile(manual, '[mcp_servers.manual]\ncommand="echo"');
  assert.equal(
    (await loadSource("toml", manual)).servers.manual.command,
    "echo",
  );
  const nested = path.join(root, "nested");
  await mkdir(path.join(nested, "config.toml"), { recursive: true });
  process.env.CODEX_HOME = nested;
  assert.deepEqual(await detect(), {
    path: path.join(nested, "config.toml"),
    status: "unavailable",
  });
});

test("plugin discovery lists version roots from CODEX_HOME without importing, and distinguishes duplicate installations", async (t) => {
  const root = await mkdtemp(path.join(tmpdir(), "dsh-plugin-detect-"));
  const previous = process.env.CODEX_HOME;
  process.env.CODEX_HOME = root;
  const service = management({}, () => {});
  t.after(async () => {
    service.dispose();
    if (previous === undefined) delete process.env.CODEX_HOME;
    else process.env.CODEX_HOME = previous;
    await rm(root, { recursive: true, force: true });
  });
  const detect = () => service.action({ action: "detectCodexPlugins" });
  const cache = path.join(root, "plugins", "cache");
  assert.deepEqual(await detect(), {
    status: "missing",
    path: cache,
    plugins: [],
  });
  await mkdir(cache, { recursive: true });
  assert.equal((await detect()).status, "empty");
  const installs = [
    ["a", "example", "1.0.0"],
    ["a", "example", "2.0.0"],
    ["b", "example", "local"],
  ];
  for (const parts of installs) {
    const manifest = path.join(cache, ...parts, ".codex-plugin");
    await mkdir(manifest, { recursive: true });
    await writeFile(
      path.join(manifest, "plugin.json"),
      "invalid until preview",
    );
  }
  await mkdir(path.join(cache, ".staging", "partial", "0", ".codex-plugin"), {
    recursive: true,
  });
  await mkdir(path.join(cache, "a", "uninstalled", "1"), { recursive: true });
  const data = await detect();
  assert.equal(data.status, "found");
  assert.deepEqual(
    data.plugins,
    installs.map(([marketplace, name, version]) => ({
      marketplace,
      name,
      version,
      path: path.join(cache, marketplace, name, version),
    })),
  );
  await assert.rejects(loadSource("plugin", data.plugins[0].path), /解析/);
});
