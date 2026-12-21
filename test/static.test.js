import test from "node:test";
import assert from "node:assert/strict";
import { management } from "../index.js";

test("static diagnostics probe 512 names in row scope and restart the current fiber", async (t) => {
  const config = { serverName: "old", transport: "stdio", command: "echo" };
  let disposed = false,
    restarted = false;
  const scope = {
    plugin: () => ({
      ctx: { effect() {} },
      dispose() {
        disposed = true;
      },
    }),
    get: () => ({
      probe(raw, options) {
        assert.equal(raw, config);
        assert.equal(options.maxToolNames, 512);
        return Promise.resolve({
          ok: true,
          closeConfirmed: true,
          toolNames: ["tool"],
          truncated: false,
        });
      },
    }),
  };
  const row = {
    id: "profile:old",
    options: { id: "old", name: "@deepseek-ai/dsh-mcp-client", config },
    moduleNamespace: {},
    fiber: {
      ctx: { isolate: () => scope },
      restart() {
        restarted = true;
      },
    },
  };
  const entries = [row];
  const service = management({
    configEditor: { entries: () => entries },
    mcpManager: { list: () => [] },
  });
  t.after(() => service.dispose());
  const {
    rows: [s],
  } = await service.action({ action: "list" });
  assert.equal(s.source, "static");
  assert.equal(s.toggleable, true);
  const action = (action) =>
    service.action({ action, name: "old", rowRevision: s.rowRevision });
  assert.deepEqual(await action("probe"), {
    tools: ["tool"],
    truncated: false,
  });
  assert.equal(disposed, true);
  await action("restart");
  assert.equal(restarted, true);
  entries.push({ ...row, id: "other" });
  assert.equal(
    (await service.action({ action: "list" })).rows[0].toggleable,
    false,
  );
  await assert.rejects(action("restart"), /重名/);
});
