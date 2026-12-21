import { isDeepStrictEqual } from "node:util";
import {
  check,
  optionalSnapshot,
  own,
  plain,
  put,
  serverName,
  snapshot,
  UserError,
} from "./common.js";
import {
  findServerRow,
  insertServerRow,
  listServerRows,
  oauthCredentialKey,
  rowIdFor,
  sanitizeRowConfig,
  serverRow,
} from "./server-rows.js";

function hasExpression(value) {
  return (
    (plain(value) || Array.isArray(value)) &&
    (own(value, "__jsExpr") || Object.values(value).some(hasExpression))
  );
}

function oldAuthorization(entry) {
  for (const [header, value] of Object.entries(entry?.headers ?? {})) {
    if (header.toLowerCase() !== "authorization" || typeof value !== "string")
      continue;
    const match =
      /^Bearer \$\{credential:(DSH_MCP_OAUTH_([0-9a-f]{32}))\}$/.exec(value);
    if (match) return { header, ref: match[1], hash: match[2] };
  }
}

function itemsFor(ctx, f) {
  if (!f) return [];
  const editor = ctx.configEditor;
  const ids = new Set(
    [
      ...editor.entries(),
      ...(editor.configuration?.() ?? []).map(({ entry }) => entry),
    ].map((entry) => entry.options.id),
  );
  const names = new Set(listServerRows(ctx).map((row) => row.name));
  return Object.keys(f.servers)
    .filter(f.canRemove)
    .map((name) => {
      const raw = f.rawServers?.[name];
      let blocked = null;
      if (!serverName(name)) blocked = "无效的服务名称。";
      else if (!plain(raw) || hasExpression(raw))
        blocked = "无法迁移缺失或含动态表达式的原始配置。";
      else if (names.has(name) || ids.has(rowIdFor(name)))
        blocked = "目标配置行名称或 ID 已存在。";
      return {
        name,
        transport: f.servers[name]?.transport ?? raw?.transport ?? null,
        enabled: raw?.enabled !== false,
        mode: oldAuthorization(raw) ? "convert-oauth" : "direct",
        blocked,
      };
    });
}

export function previewMigration(ctx) {
  const f = optionalSnapshot(ctx);
  const items = itemsFor(ctx, f);
  return {
    revision: f?.revision ?? null,
    canMigrate: items.some((item) => !item.blocked),
    items,
  };
}

async function migrateItem(ctx, ns, name, raw) {
  const f = snapshot(ctx);
  check(
    f.ns === ns &&
      f.canRemove(name) &&
      isDeepStrictEqual(raw, structuredClone(f.rawServers?.[name])) &&
      !findServerRow(ctx, name),
    "配置已变化，请重新预览。",
  );
  const config = sanitizeRowConfig(name, raw);
  const old = oldAuthorization(raw);
  if (old) {
    config.headers = { ...raw.headers };
    delete config.headers[old.header];
    config.oauth = { credentialKey: oauthCredentialKey(name) };
  }
  const path = ["servers", name];
  await ctx.settings.mutate(ns, [{ op: "unset", path }], f.revision);
  try {
    await insertServerRow(ctx, {
      name,
      config,
      disabled: raw.enabled === false,
    });
  } catch (error) {
    check(
      !findServerRow(ctx, name) &&
        !ctx.configEditor
          .entries()
          .some(
            ({ options }) =>
              options.name === serverRow && options.config?.serverName === name,
          ),
      "独立配置行仍然存在，未恢复旧配置，请检查启停状态。",
    );
    try {
      const current = snapshot(ctx);
      check(current.ns === ns && !own(current.servers, name), "旧配置已变化。");
      await ctx.settings.mutate(ns, [put(path, raw)], current.revision);
    } catch {
      throw new UserError("迁移失败且旧配置未能恢复，请检查宿主配置。");
    }
    throw error;
  }
  if (old) {
    await Promise.allSettled([
      (async () => ctx.credentials.unset(old.ref))(),
      (async () =>
        ctx.credentials.deleteRecord?.("dsh-mcp-manage/oauth-" + old.hash))(),
    ]);
  }
}

export async function applyMigration(ctx, revision) {
  const f = snapshot(ctx);
  check(f.revision === revision, "配置已变化，请重新预览。");
  const eligible = itemsFor(ctx, f)
    .filter((item) => !item.blocked)
    .map((item) => ({
      ...item,
      raw: structuredClone(f.rawServers[item.name]),
    }));
  const result = { migrated: [], failed: [], reauthRequired: [] };
  for (const { name, mode, raw } of eligible) {
    try {
      await migrateItem(ctx, f.ns, name, raw);
      result.migrated.push(name);
      if (mode === "convert-oauth") result.reauthRequired.push(name);
    } catch (error) {
      result.failed.push({
        name,
        reason:
          error instanceof UserError
            ? error.message
            : "迁移失败，请检查宿主配置。",
      });
    }
  }
  return result;
}
