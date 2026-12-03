import test from "node:test";
import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

async function runIsolated(t, file, ...args) {
  const dir = await mkdtemp(join(tmpdir(), "dsh-standard-"));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const script = fileURLToPath(new URL("./fixtures/" + file, import.meta.url));
  const { stdout } = await promisify(execFile)(
    process.execPath,
    [script, ...args],
    {
      cwd: dir,
      timeout: 90_000,
      killSignal: "SIGKILL",
      env: {
        PATH: process.env.PATH,
        TMPDIR: tmpdir(),
        HOME: dir,
        DSH_HOME: dir,
        DSH_INSTALL_DIR: process.env.DSH_INSTALL_DIR,
        DSH_TELEMETRY_DISABLED: "1",
        FIXTURE_MODEL_KEY: "local-test-only",
      },
    },
  );
  return stdout;
}

test(
  "Standard Web profile isolates five on-demand MCP catalogs across parent, child and restart",
  {
    skip: !process.env.DSH_INSTALL_DIR,
  },
  async (t) => {
    const stdout = await runIsolated(t, "standard-host.js");
    const report = stdout.split("\n").find((line) => line.startsWith("wire "));
    assert.ok(report, "isolated host exited before completing the fixture");
    t.diagnostic(report);
  },
);

for (const order of ["both", "official-first", "enhanced-first"]) {
  test(
    "Connectors bundle conflict: " + order,
    { skip: !process.env.DSH_INSTALL_DIR },
    async (t) => {
      const output = await runIsolated(t, "bundle-conflict.js", order);
      assert.ok(output.includes("verified " + order));
    },
  );
}
