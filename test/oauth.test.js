import test from "node:test";
import assert from "node:assert/strict";
import { createServer } from "node:http";
import { createHash } from "node:crypto";
import { mkdtemp, rm } from "node:fs/promises";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { authorizations } from "../src/oauth.js";

async function exerciseAuthorization(t, hashPrefix) {
  let base,
    challenge,
    listed,
    starts = 0,
    exchanges = 0;
  const http = createServer(async (req, res) => {
    let body = "";
    for await (const chunk of req) body += chunk;
    const send = (o, status = 200, headers = {}) => {
      res.writeHead(status, { "content-type": "application/json", ...headers });
      res.end(JSON.stringify(o));
    };
    const path = new URL(req.url, base).pathname;
    if (path === "/mcp") {
      if (req.headers.authorization !== "Bearer example-access")
        return send({}, 401, {
          "www-authenticate": `Bearer resource_metadata="${base}/resource"`,
        });
      if (req.method !== "POST") return send({}, 405);
      const rpc = JSON.parse(body);
      if (rpc.method === "server/discover")
        return send({
          jsonrpc: "2.0",
          id: rpc.id,
          error: { code: -32601, message: "method not found" },
        });
      if (rpc.method === "initialize")
        return send({
          jsonrpc: "2.0",
          id: rpc.id,
          result: {
            protocolVersion: "2025-03-26",
            capabilities: { tools: {} },
            serverInfo: { name: "fixture", version: "1" },
          },
        });
      if (rpc.id === undefined) {
        res.writeHead(202);
        return res.end();
      }
      return send({
        jsonrpc: "2.0",
        id: rpc.id,
        result: {
          tools: [{ name: "sample", inputSchema: { type: "object" } }],
        },
      });
    }
    if (path === "/resource")
      return send({ resource: base + "/mcp", authorization_servers: [base] });
    if (path.includes("well-known"))
      return send({
        issuer: base,
        authorization_endpoint: base + "/authorize",
        token_endpoint: base + "/token",
        registration_endpoint: base + "/register",
        response_types_supported: ["code"],
        code_challenge_methods_supported: ["S256"],
      });
    if (path === "/register")
      return send({ client_id: "public-test", ...JSON.parse(body) }, 201);
    if (path === "/token") {
      exchanges++;
      const p = new URLSearchParams(body);
      if (p.get("grant_type") === "refresh_token") {
        if (p.get("refresh_token") !== "example-refresh")
          return send({ error: "invalid_grant" }, 400);
        return send({
          access_token: "example-access",
          token_type: "Bearer",
          refresh_token: "example-rotated-refresh",
        });
      }
      if (
        createHash("sha256")
          .update(p.get("code_verifier"))
          .digest("base64url") !== challenge
      )
        return send({ error: "invalid_grant" }, 400);
      return send({
        access_token: "example-access",
        token_type: "Bearer",
        refresh_token: "example-refresh",
      });
    }
    return send({}, 404);
  });
  await new Promise((ok, fail) =>
    http.once("error", fail).listen(0, "127.0.0.1", ok),
  );
  t.after(() => {
    http.closeAllConnections();
    return new Promise((ok) => http.close(ok));
  });
  base = `http://127.0.0.1:${http.address().port}`;
  const url = base + "/mcp";
  const candidates = Array.from({ length: 64 }, (_, i) => {
    const name = `demo-${i}`;
    const hash = createHash("sha256")
      .update(JSON.stringify([name, url]))
      .digest("hex")
      .slice(0, 32);
    return { name, hash };
  });
  const { name, hash } = candidates.find(({ hash }) => hashPrefix.test(hash));
  const recordKey = `dsh-mcp-manage/oauth-${hash}`;
  const ref = `DSH_MCP_OAUTH_${hash}`;
  const entry = {
      transport: "streamable-http",
      url,
      headers: {},
    },
    form = { ns: "mcp", value: { servers: { [name]: entry } }, revision: 1 },
    secrets = new Map(),
    records = new Map();
  const ctx = {
    configEditor: {
      entries: () => [
        { options: { name: "@deepseek-ai/dsh-mcp-manager", id: "mcp" } },
      ],
    },
    settings: {
      describe: () => [form],
      mutate: async (ns, [op], rev) => {
        assert.equal(rev, form.revision++);
        entry.headers = op.value;
      },
    },
    credentials: {
      readRecord: (k) => records.get(k),
      modifyRecord: (k, fn) => records.set(k, fn()),
      set: (k, v) => secrets.set(k, v),
    },
    mcpManager: {
      restart: async (server) => {
        starts++;
        assert.equal(server, name);
        const token = secrets.get(
          entry.headers.Authorization.match(/credential:(\w+)/)[1],
        );
        listed = await (
          await fetch(entry.url, {
            method: "POST",
            headers: { authorization: `Bearer ${token}` },
            body: JSON.stringify({
              jsonrpc: "2.0",
              id: 1,
              method: "tools/list",
            }),
          })
        ).json();
      },
    },
  };
  const a = authorizations(ctx, () => base + "/callback");
  t.after(() => a.dispose());
  const begin = async () => {
    const u = new URL((await a.start(name)).url);
    assert.equal(u.searchParams.get("code_challenge_method"), "S256");
    challenge = u.searchParams.get("code_challenge");
    return new URLSearchParams({
      state: u.searchParams.get("state"),
      code: "example-code",
    });
  };
  const stale = await begin();
  form.revision++;
  await assert.rejects(a.finish(stale), /配置已变化/);
  assert.equal(exchanges, 0);
  const p = await begin();
  await assert.rejects(a.finish(new URLSearchParams({ state: "wrong" })));
  await a.finish(p);
  await assert.rejects(a.finish(p));
  assert.equal(exchanges, 1);
  assert.equal(starts, 1);
  assert.equal(listed.result.tools[0].name, "sample");
  assert.ok(!JSON.stringify(form).includes("example-access"));
  assert.deepEqual([...records.keys()], [recordKey]);
  assert.equal(entry.headers.Authorization, `Bearer \${credential:${ref}}`);
  await t.test(
    "manual completion is bound to the row and exact callback, and races safely with automatic completion",
    async () => {
      const params = await begin(),
        cb = `${base}/callback?${params}`;
      assert.equal(a.waiting(name), true);
      for (const [row, raw] of [
        ["other", cb],
        [name, cb.replace("/callback?", "/other?")],
        [name, cb.replace(base, "https://example.invalid")],
        [name, cb + "#fragment"],
        [name, cb + "&code=second"],
        [name, cb + "&state=duplicate"],
        [name, cb.replace(params.get("state"), "incorrect")],
        [name, "example-code"],
      ]) {
        await assert.rejects(
          a.finishManual(row, raw),
          (e) => !e.message.includes("example-code"),
        );
        assert.equal(a.waiting(name), true);
      }
      const outcomes = await Promise.allSettled([
        a.finishManual(name, cb),
        a.finish(params),
      ]);
      assert.deepEqual(
        outcomes.map((o) => o.status),
        ["fulfilled", "rejected"],
      );
      await assert.rejects(a.finishManual(name, cb));
      assert.equal(exchanges, 2);
      assert.equal(starts, 2);
      assert.equal(a.waiting(name), false);
      assert.equal(listed.result.tools[0].name, "sample");
      assert.ok(
        !JSON.stringify([...records.values()]).includes("example-code"),
      );
      const cancelled = await begin();
      a.cancel(name);
      await assert.rejects(
        a.finishManual(name, `${base}/callback?${cancelled}`),
      );
      assert.equal(exchanges, 2);
    },
  );
  await t.test(
    "installed DSH reopens the OAuth grant for tool discovery and refresh",
    { skip: !process.env.DSH_INSTALL_DIR },
    async () => {
      const require = createRequire(
        process.env.DSH_INSTALL_DIR + "/package.json",
      );
      const [{ Context }, { LocalCredentialProvider }, { McpClientHost }] =
        await Promise.all(
          ["cordis", "dsh-credentials-local", "dsh-mcp-client"].map(
            (pkg) => import(require.resolve(`@deepseek-ai/${pkg}`)),
          ),
        );
      const dir = await mkdtemp(join(tmpdir(), "dsh-mcp-oauth-"));
      t.after(() => rm(dir, { recursive: true, force: true }));
      const config = { path: join(dir, "credentials.yaml"), watch: false };
      const open = async () => {
        const context = new Context();
        const fiber = context.plugin(LocalCredentialProvider, config);
        t.after(() => fiber.dispose());
        await fiber;
        return context;
      };
      const writer = (await open()).get("credentials");
      for (const [key, record] of records) {
        await writer.modifyRecord(key, async () => record);
      }
      for (const [key, value] of secrets) {
        await writer.set(key, value);
      }
      const context = await open();
      const reopened = context.get("credentials");
      assert.deepEqual(
        await reopened.readRecord(recordKey),
        records.get(recordKey),
      );
      const host = context.plugin(McpClientHost);
      t.after(() => host.dispose());
      await host;
      const client = context.get("mcpClientHost");
      const configToProbe = client.validate(
        {
          ...entry,
          serverName: name,
          expandTemplates: true,
          closeTimeoutMs: 2000,
        },
        [name],
      );
      const p = await client.probe(configToProbe, { timeoutMs: 5000 });
      assert.equal(p.ok, true, p.message);
      assert.equal(p.closeConfirmed, true);
      assert.deepEqual(p.toolNames, ["sample"]);
      ctx.credentials = reopened;
      assert.deepEqual(await a.start(name, true), { saved: true });
      assert.equal(
        (await reopened.readRecord(recordKey)).payload.tokens.refresh_token,
        "example-rotated-refresh",
      );
    },
  );
}

test("OAuth persists a grant for a digit-first hash", (t) =>
  exerciseAuthorization(t, /^[0-9]/));
test("OAuth persists a grant for a letter-first hash", (t) =>
  exerciseAuthorization(t, /^[a-f]/));

test("OAuth re-registers DCR client when challenge scope expands beyond cached registration", async (t) => {
  let base,
    codeChallenge,
    advertisedScope = "pages:read",
    registrations = 0;
  const http = createServer(async (req, res) => {
    let body = "";
    for await (const chunk of req) body += chunk;
    const send = (o, status = 200, headers = {}) => {
      res.writeHead(status, { "content-type": "application/json", ...headers });
      res.end(JSON.stringify(o));
    };
    const path = new URL(req.url, base).pathname;
    if (path === "/mcp") {
      return send({}, 401, {
        "www-authenticate": `Bearer resource_metadata="${base}/resource", scope="${advertisedScope}"`,
      });
    }
    if (path === "/resource") {
      return send({ resource: base + "/mcp", authorization_servers: [base] });
    }
    if (path.includes("well-known")) {
      return send({
        issuer: base,
        authorization_endpoint: base + "/authorize",
        token_endpoint: base + "/token",
        registration_endpoint: base + "/register",
        response_types_supported: ["code"],
        code_challenge_methods_supported: ["S256"],
      });
    }
    if (path === "/register") {
      registrations++;
      return send(
        { client_id: `dcr-${registrations}`, ...JSON.parse(body) },
        201,
      );
    }
    if (path === "/token") {
      const p = new URLSearchParams(body);
      assert.equal(
        createHash("sha256").update(p.get("code_verifier")).digest("base64url"),
        codeChallenge,
      );
      return send({
        access_token: `access-${registrations}`,
        token_type: "Bearer",
        refresh_token: `refresh-${registrations}`,
        scope: advertisedScope,
      });
    }
    return send({}, 404);
  });
  await new Promise((ok, fail) =>
    http.once("error", fail).listen(0, "127.0.0.1", ok),
  );
  t.after(() => {
    http.closeAllConnections();
    return new Promise((ok) => http.close(ok));
  });
  base = `http://127.0.0.1:${http.address().port}`;
  const entry = {
      transport: "streamable-http",
      url: base + "/mcp",
      headers: {},
    },
    form = { ns: "mcp", value: { servers: { pages: entry } }, revision: 1 },
    records = new Map(),
    secrets = new Map();
  const ctx = {
    configEditor: {
      entries: () => [
        { options: { name: "@deepseek-ai/dsh-mcp-manager", id: "mcp" } },
      ],
    },
    settings: {
      describe: () => [form],
      mutate: async (_ns, [op], rev) => {
        assert.equal(rev, form.revision++);
        entry.headers = op.value;
      },
    },
    credentials: {
      readRecord: (k) => records.get(k),
      modifyRecord: (k, fn) => records.set(k, fn()),
      set: (k, v) => secrets.set(k, v),
    },
    mcpManager: { restart: async () => {} },
  };
  const a = authorizations(ctx, () => base + "/callback");
  t.after(() => a.dispose());

  // Initial login registers dcr-1 with pages:read.
  const first = new URL((await a.start("pages")).url);
  assert.equal(registrations, 1);
  assert.equal(first.searchParams.get("client_id"), "dcr-1");
  assert.equal(first.searchParams.get("scope"), "pages:read");
  codeChallenge = first.searchParams.get("code_challenge");
  await a.finish(
    new URLSearchParams({
      state: first.searchParams.get("state"),
      code: "code-1",
    }),
  );

  // Re-authorizing with the same scope reuses dcr-1.
  const reused = new URL((await a.start("pages")).url);
  assert.equal(registrations, 1);
  assert.equal(reused.searchParams.get("client_id"), "dcr-1");

  // Once the server asks for broader scopes, drop dcr-1 and register dcr-2 (including on refresh).
  advertisedScope = "pages:read pages:write projects:manage";
  const expanded = new URL((await a.start("pages", true)).url);
  assert.equal(registrations, 2);
  assert.equal(expanded.searchParams.get("client_id"), "dcr-2");
  assert.equal(expanded.searchParams.get("scope"), advertisedScope);
});
