export class UserError extends Error {}
export function check(condition, message) {
  if (!condition) throw new UserError(message);
}
export const own = (o, k) => Object.hasOwn(o ?? {}, k);
export const plain = (x) =>
  x !== null &&
  typeof x === "object" &&
  [null, Object.prototype].includes(Object.getPrototypeOf(x));
export const safeKey = (x) =>
  typeof x === "string" &&
  !["__proto__", "constructor", "prototype", "__jsExpr"].includes(x);
export const serverName = (x) => safeKey(x) && /^[A-Za-z0-9_-]{1,32}$/.test(x);
export function endpoint(raw) {
  let u;
  try {
    u = new URL(raw);
  } catch {
    throw new UserError("无效的服务 URL。");
  }
  check(
    !u.username &&
      !u.password &&
      !u.hash &&
      (u.protocol === "https:" ||
        (u.protocol === "http:" &&
          ["127.0.0.1", "localhost", "[::1]"].includes(u.hostname))),
    "需要 HTTPS（仅本机回环地址允许 HTTP），且 URL 不能包含用户信息或片段。",
  );
  return u;
}
export const credential = (ref) => "${credential:" + ref + "}";
function managerSnapshot(ctx, required) {
  const rows = ctx.configEditor
    .entries()
    .filter((e) => e.options.name === "@deepseek-ai/dsh-mcp-manager");
  if (rows.length !== 1) {
    check(!required, "未找到唯一的 DSH MCP 管理器。");
    return null;
  }
  const form = ctx.settings.describe().find((f) => f.ns === rows[0].options.id);
  if (!form?.value?.servers) {
    check(!required, "当前 profile 不支持编辑 MCP 配置。");
    return null;
  }
  return {
    ns: form.ns,
    revision: form.revision,
    servers: form.value.servers,
    rawServers: rows[0].options.config?.servers,
    // Unsetting an inherited field restores its base; only user-only keys are deletions.
    canRemove: (name) =>
      plain(form.base) &&
      plain(form.user) &&
      own(form.value.servers, name) &&
      own(form.user.servers, name) &&
      !own(form.base.servers, name),
  };
}
export const snapshot = (ctx) => managerSnapshot(ctx, true);
export const optionalSnapshot = (ctx) => managerSnapshot(ctx, false);
export const put = (path, value) => ({ op: "set", path, value });

// The manager schema supplies eager even for absent fields. The loader row is
// the composed raw config whose changes invalidate this settings revision.
export async function migrateToolLoading(ctx) {
  for (let attempt = 1; ; attempt++) {
    const f = optionalSnapshot(ctx);
    if (!f) return;
    const ops = Object.entries(f.rawServers ?? {})
      .filter(
        ([name, entry]) =>
          own(f.servers, name) &&
          plain(entry) &&
          !own(entry, "__jsExpr") &&
          !own(entry, "toolLoading"),
      )
      .map(([name]) => put(["servers", name, "toolLoading"], "on-demand"));
    if (!ops.length) return;
    try {
      await ctx.settings.mutate(f.ns, ops, f.revision);
      return;
    } catch (error) {
      if (error.code !== "SETTINGS_CONFLICT" || attempt >= 3) throw error;
    }
  }
}
