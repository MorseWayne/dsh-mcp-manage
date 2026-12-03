import { createHash } from "node:crypto";
import { check } from "./common.js";

// The native manager owns the attempt and token exchange. Relay only a code
// for the pending row to this host's exact registered callback.
export async function finishNativeLogin(ctx, name, key, attempt, raw, signal) {
  const path =
    "/mcp/oauth/callback/" + createHash("sha256").update(key).digest("hex");
  const callback = new URL(path, ctx.webServer.getOrigin());
  const authorization = new URL(attempt.authorizationUrl);
  check(
    typeof raw === "string" &&
      raw.length <= 16384 &&
      !/[\s#\\]/u.test(raw) &&
      raw.startsWith(callback.href + "?") &&
      authorization.searchParams.get("redirect_uri") === callback.href,
    "回调地址不属于此服务的当前授权。",
  );
  const params = new URLSearchParams(raw.slice(callback.href.length + 1));
  check(
    params.getAll("state").length === 1 &&
      params.get("state") &&
      params.get("state") === authorization.searchParams.get("state") &&
      params.getAll("code").length === 1 &&
      params.get("code") &&
      params.getAll("iss").length <= 1 &&
      !params.has("error"),
    "授权已取消或回调参数无效。",
  );
  for (const k of ["state", "code", "iss"]) {
    if (params.has(k)) callback.searchParams.set(k, params.get(k));
  }
  const deadline = AbortSignal.any([signal, AbortSignal.timeout(45000)]);
  const response = await fetch(callback, {
    redirect: "error",
    signal: deadline,
  });
  await response.body?.cancel();
  check(response.status === 200, "宿主未接受回调，请在连接器中重新授权。");
  for await (const rows of ctx.mcpManager.watch(deadline)) {
    const current = rows.find((r) => r.name === name)?.authorization;
    check(
      current?.id === attempt.id &&
        !["cancelled", "failed"].includes(current.phase),
      "授权未完成，请在连接器中查看账号状态。",
    );
    if (current.phase === "authorized") return { saved: true };
  }
  check(false, "等待授权超时，请在连接器中查看账号状态。");
}
