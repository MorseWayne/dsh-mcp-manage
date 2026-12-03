import assert from "node:assert/strict";
import path from "node:path";
import {
  cp,
  mkdir,
  mkdtemp,
  readFile,
  writeFile,
  rename,
  rm,
} from "node:fs/promises";
import { setTimeout as delay } from "node:timers/promises";

export const server = "demo-server-tools",
  client = "demo-client-tools",
  docs = "demo-docs";
export const scopes = ["docs:read", "docs:write", "workspace:manage"];

async function plugin(name, names, base) {
  const dir = await mkdtemp(path.join(process.cwd(), name + "-"));
  await mkdir(path.join(dir, ".codex-plugin"));
  await writeFile(
    path.join(dir, ".codex-plugin/plugin.json"),
    JSON.stringify({ name, skills: "./skills", mcpServers: "./.mcp.json" }),
  );
  const config = {
    mcpServers: Object.fromEntries(
      names.map((n) => [
        n,
        {
          type: "http",
          auth: "oauth",
          ...(name === docs ? { scopes } : {}),
        },
      ]),
    ),
  };
  for (const n of names) {
    const skill = path.join(dir, "skills", n);
    await mkdir(path.join(skill, "references"), { recursive: true });
    await writeFile(
      path.join(skill, "SKILL.md"),
      `---\nname: ${n}\ndescription: Load for ${n} questions.\n---\n\n# ${n}\nUse the ${n} MCP server for this code domain.\n`,
    );
    await writeFile(
      path.join(skill, "references", "usage.md"),
      "Fixture reference",
    );
  }
  for (const n of names) (config.mcpServers ?? config)[n].url = base + "/" + n;
  await writeFile(path.join(dir, ".mcp.json"), JSON.stringify(config), {
    flag: "wx",
  });
  return dir;
}

export async function exercisePluginImport(ctx, m, base) {
  const list = () => m.action({ action: "list" });
  const preset = () =>
    ctx.configEditor.entries().find((r) => r.options.config?.id === "standard");
  const roots = () =>
    preset().options.config.plugins.find((p) => p.id === "skill-filesystem")
      .config.customSkillDirs;
  const beforeRoots = structuredClone(roots());
  for (const [pkg, names] of [
    ["demo-code-tools", [client, server]],
    [docs, [docs]],
  ]) {
    const cache = path.join(
      process.cwd(),
      ".codex",
      "plugins",
      "cache",
      "fixture-market",
      pkg,
    );
    const dir = path.join(cache, pkg === docs ? "0.2.0" : "1.0.2");
    await mkdir(cache, { recursive: true });
    await rename(await plugin(pkg, names, base), dir);
    const preview = await m.action({
      action: "preview",
      kind: "plugin",
      location: dir,
    });
    const skills = pkg === docs ? [] : names;
    assert.deepEqual(preview.rows.map((r) => r.name).sort(), [...names].sort());
    for (const skill of skills)
      assert.ok(preview.skills.some((s) => s.name === skill && !s.blocked));
    const saved = await m.action({
      action: "import",
      id: preview.id,
      names,
      skills,
    });
    assert.equal(saved.count, names.length);
    if (skills.length) {
      assert.equal(saved.skillCount, 2);
      assert.deepEqual(roots().slice(0, -1), beforeRoots);
      for (const n of skills) {
        const installed = await readFile(
          path.join(roots().at(-1), n, "SKILL.md"),
          "utf8",
        );
        assert.equal(
          installed,
          await readFile(path.join(dir, "skills", n, "SKILL.md"), "utf8"),
        );
      }
    }
    if (pkg !== docs) {
      const newer = path.join(cache, "1.0.3");
      await cp(dir, newer, { recursive: true });
      const file = path.join(newer, ".mcp.json"),
        defs = JSON.parse(await readFile(file, "utf8"));
      (defs.mcpServers ?? defs)[server].tool_timeout_sec = 3610;
      await writeFile(file, JSON.stringify(defs));
      const doc = path.join(newer, "skills", server, "SKILL.md");
      await writeFile(
        doc,
        (await readFile(doc, "utf8")) + "\nUpdated fixture instructions.\n",
      );
    }
    await rm(dir, { recursive: true });
    for (const n of names) {
      const f = await list();
      assert.equal(f.rows.find((r) => r.name === n).enabled, false);
      await m.action({
        action: "enable",
        name: n,
        enabled: true,
        revision: f.revision,
      });
      await ctx.mcpManager.whenSettled(AbortSignal.timeout(5000));
      const login = await m.action({
        action: "login",
        name: n,
        revision: (await list()).revision,
      });
      const url = new URL(login.url);
      if (n === docs)
        assert.deepEqual(url.searchParams.get("scope")?.split(" "), scopes);
      const cb = new URL(url.searchParams.get("redirect_uri"));
      cb.searchParams.set("state", url.searchParams.get("state"));
      cb.searchParams.set("code", "fixture-code");
      const waiting = await list();
      const attemptId = waiting.rows.find((r) => r.name === n).attemptId;
      await m.action({
        action: "finishLogin",
        name: n,
        callbackUrl: cb.href,
        attemptId,
        revision: waiting.revision,
      });
    }
  }
  const tracked = (await m.action({ action: "codexPlugins" })).plugins.find(
    (r) => r.name === "demo-code-tools",
  );
  assert.equal(tracked.version, "1.0.2");
  assert.equal(tracked.candidate, "1.0.3");
  const req = { mode: "update", id: tracked.id };
  const plan = await m.action({ action: "previewPluginChange", ...req });
  assert.equal(plan.canApply, true, JSON.stringify(plan.rows));
  assert.deepEqual(
    plan.rows
      .filter((r) => r.status === "update")
      .map((r) => r.key)
      .sort(),
    ["mcp:" + server, "skill:" + server],
  );
  await m.action({
    action: "applyPluginChange",
    ...req,
    revision: plan.revision,
    components: [],
  });
  assert.match(
    await readFile(path.join(roots().at(-1), server, "SKILL.md"), "utf8"),
    /Updated fixture instructions/,
  );
  assert.ok((await list()).rows.find((r) => r.name === server).enabled);
  const { sessionId } = await ctx.sessionController.create({
    cwd: process.cwd(),
    agentPreset: "standard",
  });
  const agent = ctx.agents.get(sessionId);
  const until = Date.now() + 8000;
  while (
    !ctx.mcpManager
      .list()
      .filter((r) => [server, client, docs].includes(r.name))
      .every((r) => r.status.state === "connected")
  ) {
    assert.ok(
      Date.now() < until,
      "imported MCP servers should reconnect after sign-in",
    );
    await delay(30);
  }
  agent.followup({
    role: "user",
    content: [
      {
        type: "text",
        text: "SERVER_DOMAIN_QUESTION Please inspect the server configuration loading flow.",
      },
    ],
    source: { kind: "user" },
  });
  await agent.whenIdle();
}
