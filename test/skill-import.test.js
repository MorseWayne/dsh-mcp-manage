import assert from "node:assert/strict";
import test from "node:test";
import {
  mkdtemp,
  mkdir,
  writeFile,
  readFile,
  symlink,
  rm,
  readdir,
} from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { importer, convert } from "../src/imports.js";

async function setup(t) {
  const root = await mkdtemp(path.join(tmpdir(), "dsh-skill-import-"));
  t.after(() => rm(root, { recursive: true, force: true }));
  const plugin = path.join(root, "source"),
    dir = path.join(plugin, "skills", "bundle"),
    dest = path.join(root, "profile");
  await mkdir(dest);
  await mkdir(path.join(plugin, ".codex-plugin"), { recursive: true });
  await writeFile(
    path.join(plugin, ".codex-plugin", "plugin.json"),
    JSON.stringify({ skills: "./skills/" }),
  );
  await mkdir(path.join(dir, "references"), { recursive: true });
  await mkdir(path.join(dir, "scripts"));
  await writeFile(
    path.join(dir, "SKILL.md"),
    "---\nname: demo-skill\ndescription: Sample skill\n---\nRead references/guide.md",
  );
  await writeFile(path.join(dir, "references/guide.md"), "original");
  await writeFile(path.join(dir, "scripts/no-run.sh"), "exit 1", {
    mode: 0o700,
  });
  const preset = {
    options: {
      name: "@deepseek-ai/dsh-agent-preset",
      config: {
        id: "standard",
        plugins: [
          {
            id: "skills",
            name: "@deepseek-ai/dsh-skill-filesystem",
            config: { customSkillDirs: ["existing"] },
          },
        ],
      },
    },
  };
  const entries = [
    preset,
    { options: { name: "@deepseek-ai/dsh-mcp-manager", id: "mcp" } },
  ];
  const ctx = {
    profileContext: { dir: dest },
    configEditor: {
      entries: () => entries,
      configuration: () => entries.map((entry) => ({ entry, inserted: true })),
      insert: (options) => entries.push({ options }),
      remove: (entry) => entries.splice(entries.indexOf(entry), 1),
      edit: async (row, change) => {
        row.options.config = change(row.options.config);
      },
    },
    settings: {
      describe: () => [{ ns: "mcp", revision: 0, value: { servers: {} } }],
      mutate: () =>
        assert.fail("Skill-only import should not write the manager"),
    },
    mcpManager: { list: () => [] },
  };
  const service = importer(ctx);
  t.after(() => service.dispose());
  return {
    ctx,
    preset,
    dir,
    plugin,
    service,
    preview: () => service.preview("plugin", plugin),
    installed: path.join(dest, "dsh-mcp-manage", "skills"),
  };
}

test("skills-only packages retain their resources after the source disappears and do not overwrite an installed name", async (t) => {
  const { preview, service, plugin, installed, preset } = await setup(t);
  const p = await preview();
  assert.deepEqual(p.rows, []);
  assert.deepEqual(p.skills, [
    { name: "demo-skill", description: "Sample skill" },
  ]);
  const concurrent = await preview();
  const results = await Promise.allSettled(
    [p, concurrent].map((p) => service.commit(p.id, [], ["demo-skill"])),
  );
  assert.equal(results.filter((r) => r.status === "fulfilled").length, 1);
  assert.match((await preview()).skills[0].blocked, /同名/);
  await rm(plugin, { recursive: true });
  assert.equal(
    await readFile(
      path.join(installed, "demo-skill/references/guide.md"),
      "utf8",
    ),
    "original",
  );
  assert.deepEqual(preset.options.config.plugins[0].config.customSkillDirs, [
    "existing",
    installed,
  ]);
});
test("a changed resource or symlink cannot be installed; failure writing MCP rolls back the published skills", async (t) => {
  const { preview, service, dir, plugin, installed, ctx } = await setup(t);
  const p = await preview();
  await writeFile(path.join(dir, "references/guide.md"), "new");
  await assert.rejects(service.commit(p.id, [], ["demo-skill"]), /已变化/);
  await symlink(plugin, path.join(dir, "linked"));
  assert.match((await preview()).skills[0].blocked, /符号链接/);
  await rm(path.join(dir, "linked"));
  await writeFile(
    path.join(plugin, ".mcp.json"),
    JSON.stringify({ demo: { url: "https://example.test/mcp" } }),
  );
  const q = await preview();
  ctx.configEditor.insert = () => {
    throw Error("insert conflict");
  };
  await assert.rejects(
    service.commit(q.id, ["demo"], ["demo-skill"]),
    /insert conflict/,
  );
  assert.deepEqual(await readdir(installed), []);
});
test("plugin OAuth scopes retain their exact tokens; incompatible declarations remain blocked", () => {
  const scopes = ["docs:read", "docs:write", "workspace:manage"];
  const raw = {
    type: "http",
    url: "https://example.test/mcp",
    auth: "oauth",
    scopes,
  };
  assert.equal(
    convert("demo-docs", raw, "/plugin").entry.oauth.scope,
    scopes.join(" "),
  );
  for (const value of [
    [],
    null,
    "docs:read",
    ["docs:read docs:write"],
    ['bad"scope'],
  ])
    assert.throws(
      () => convert("demo-docs", { ...raw, scopes: value }, "/plugin"),
      /scopes/,
    );
  assert.throws(
    () =>
      convert(
        "demo-docs",
        { ...raw, headers: { Authorization: "Bearer fixture" } },
        "/plugin",
      ),
    /Authorization/,
  );
});
