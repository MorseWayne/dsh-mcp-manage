import test from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { finishNativeLogin } from "../src/native-oauth.js";

const key = "mcp-client/test";
const origin = "https://host.test";
const callback =
  origin +
  "/mcp/oauth/callback/" +
  createHash("sha256").update(key).digest("hex");
function relay(t) {
  const auth = new URL("https://provider.test/authorize");
  auth.searchParams.set("state", "pending");
  auth.searchParams.set("redirect_uri", callback);
  const attempt = { id: "current", authorizationUrl: auth.href };
  const state = { phase: "authorized", id: "current", status: 200 };
  const fetch = t.mock.method(globalThis, "fetch", async (url, options) => {
    assert.equal(options.redirect, "error");
    assert.equal(options.signal.aborted, false);
    assert.equal(url.href, callback + "?state=pending&code=value&iss=provider");
    return new Response(null, { status: state.status });
  });
  const ctx = {
    webServer: { getOrigin: () => origin },
    mcpManager: {
      async *watch() {
        if (state.phase) yield [{ name: "test", authorization: state }];
      },
    },
  };
  const run = (raw, credentialKey = key) =>
    finishNativeLogin(
      ctx,
      "test",
      credentialKey,
      attempt,
      raw,
      new AbortController().signal,
    );
  return { run, fetch, state, attempt, auth };
}
const valid = callback + "?code=value&state=pending&iss=provider&extra=ignored";
test("relay uses only current host callback parameters and waits for the same authorized attempt", async (t) => {
  const { run, state } = relay(t);
  assert.deepEqual(await run(valid), { saved: true });
  assert.deepEqual(await run(valid, null), { saved: true });
  for (const phase of ["failed", "cancelled", null]) {
    state.phase = phase;
    await assert.rejects(run(valid), /授权/);
  }
  state.phase = "authorized";
  state.id = "replacement";
  await assert.rejects(run(valid), /授权未完成/);
  state.status = 400;
  await assert.rejects(run(valid), /未接受回调/);
});
test("invalid origin, path, state, code or issuer never reach fetch", async (t) => {
  const { run, fetch, auth, attempt } = relay(t);
  for (const raw of [
    null,
    valid.replace("host.test", "other.test"),
    valid.replace("/callback", "/wrong"),
    valid + "#x",
    valid + " ",
    valid + "&error=denied",
    valid + "&iss=second",
    valid + "&code=again",
    valid + "&state=pending",
    valid.replace("pending", "stale"),
    valid.replace("code=value", "code="),
    valid.replace("state=pending", ""),
    valid + "x".repeat(17000),
  ])
    await assert.rejects(run(raw));
  for (const redirect of [
    callback.replace("host.test", "other.test"),
    origin + "/wrong",
    callback + "?query",
  ]) {
    auth.searchParams.set("redirect_uri", redirect);
    attempt.authorizationUrl = auth.href;
    await assert.rejects(run(valid, null));
  }
  assert.equal(fetch.mock.callCount(), 0);
});
