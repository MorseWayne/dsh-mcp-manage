import assert from "node:assert/strict";
import { mkdir, readdir, readFile, symlink, writeFile } from "node:fs/promises";
import { setTimeout as delay } from "node:timers/promises";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { createRequire } from "node:module";
import { officialConnectors } from "../../src/connectors.js";

assert.equal(process.env.DSH_HOME, process.cwd());
assert.equal(process.env.HOME, process.cwd());
assert.deepEqual(await readdir(process.cwd()), []);
const require = createRequire(
  join(process.env.DSH_INSTALL_DIR, "package.json"),
);
const { prepareProfile, runProfile } = await import(
  require.resolve("@deepseek-ai/dsh/profile-boot")
);
const { createLaunchEnvironmentSnapshot } = await import(
  require.resolve("@deepseek-ai/dsh-launch-environment")
);
const own = "@morsewayne/dsh-mcp-manage";
const profile = prepareProfile("web");
const manifestPath = join(profile.dir, "package.json");
const manifest = JSON.parse(await readFile(manifestPath, "utf8"));
const repo = fileURLToPath(new URL("../../", import.meta.url));
await mkdir(join(profile.dir, "node_modules", "@morsewayne"), {
  recursive: true,
});
await symlink(repo, join(profile.dir, "node_modules", own));
manifest.dependencies = { ...manifest.dependencies, [own]: "file:" + repo };
const mode = process.argv[2];
const first = mode === "enhanced-first" ? own : officialConnectors;
const second = first === own ? officialConnectors : own;
manifest.dsh.profile.bundles.push(first);
if (mode === "both") manifest.dsh.profile.bundles.push(second);
await writeFile(manifestPath, JSON.stringify(manifest));
const { ctx, shutdown } = await runProfile({
  profile: "web",
  args: ["--port", "0", "--no-open"],
  patchFiles: [],
  environment: createLaunchEnvironmentSnapshot([
    { source: "process", values: process.env },
  ]),
});
try {
  const rows = () =>
    ctx.configEditor
      .entries()
      .filter((r) => r.options.name === officialConnectors);
  const active = () =>
    rows().filter(
      (r) => r.fiber?.state === 2 /* Cordis const enum FiberState.ACTIVE */,
    );
  assert.equal(active().length, 1);
  if (mode !== "both") {
    const result = await ctx.pluginManager.setBundleEnabled(second, true);
    assert.equal(result.application, "failed");
    assert.equal(active().length, 1);
  } else {
    assert.equal(active()[0].options.id, "client-ui-connectors");
    assert.equal(ctx.get("mcpDeskConnectorEditor"), undefined);
  }
  const ownerId =
    first === own ? "mcp-desk-connectors" : "client-ui-connectors";
  assert.equal(active()[0].options.id, ownerId);
  // Undo the conflicting selection. A pending enhanced bundle resumes as
  // soon as the user switches off the official bundle.
  await ctx.pluginManager.setBundleEnabled(officialConnectors, false);
  const deadline = Date.now() + 7000;
  while (
    !active().some((r) => r.options.id === "mcp-desk-connectors") ||
    !ctx.tools.get("mcp_search")
  ) {
    assert.ok(
      Date.now() < deadline,
      "enhanced bundle should resume after disabling the official bundle",
    );
    await delay(50);
  }
  assert.equal(active().length, 1);
  console.log("verified " + mode);
} catch (err) {
  console.error(err);
  process.exitCode = 1;
} finally {
  await shutdown.shutdown(process.exitCode ?? 0);
}
