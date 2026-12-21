import {
  listManagedPlugins,
  pluginChange,
  unlinkPlugin,
} from "./src/plugin-updates.js";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import {
  connectorEditor,
  migrateConnectorRows,
  conflictMessage,
  officialConnectors,
} from "./src/connectors.js";
import { findServerRow, listServerRows } from "./src/server-rows.js";
import { previewMigration, applyMigration } from "./src/migration.js";
import { finishNativeLogin } from "./src/native-oauth.js";
import {
  detectCodexConfig,
  detectCodexPlugins,
  importer,
} from "./src/imports.js";
import { statics, staticEntry, probeStatic } from "./src/static.js";
import {
  check,
  endpoint,
  migrateToolLoading,
  own,
  optionalSnapshot,
  UserError,
} from "./src/common.js";

export const name = "dsh-mcp-manage";
export const inject = [
  "connection",
  "webServer",
  "settings",
  "configEditor",
  "profileContext",
  "mcpManager",
  "pluginManager",
  "credentials",
];
export const API = "/api/dsh-mcp-manage";
function summary(e) {
  e ??= {};
  let address = "";
  try {
    address = new URL(e.url).origin;
  } catch {}
  return {
    transport: e.transport ?? null,
    address:
      e.transport === "stdio"
        ? typeof e.command === "string"
          ? e.command
          : ""
        : address,
    keys: Object.keys(
      e.transport === "stdio" ? (e.env ?? {}) : (e.headers ?? {}),
    ),
  };
}
function diagnosis(s) {
  const msg = s.lastError ?? "";
  if (s.state === "waiting-authorization") {
    switch (s.reason) {
      case "initial":
      case "missing":
      case "unauthenticated":
        return "尚未授权，请在连接器或下方发起 OAuth 登录。";
      case "expired":
        return "OAuth 令牌已过期，请重新授权。";
      case "revoked":
        return "OAuth 授权已被撤销，请重新授权。";
      case "scope":
        return "OAuth 权限范围不足，请重新授权或在连接器中调整 scope。";
      case "binding":
      case "config-changed":
        return "OAuth 配置已变更，请重新授权。";
      default:
        return "等待 OAuth 授权。";
    }
  }
  if (s.state === "waiting-credentials") return "缺少配置引用的凭据。";
  if (/\b401\b|unauthorized/i.test(msg)) return "HTTP 401：服务需要有效凭据。";
  if (/\b403\b|forbidden/i.test(msg))
    return "HTTP 403：服务拒绝访问，请检查权限。";
  if (/timed? ?out|timeout/i.test(msg)) return "连接或工具发现超时。";
  if (/ENOTFOUND|ECONNREFUSED|fetch failed/i.test(msg))
    return "无法连接端点，请检查地址和网络。";
  if (s.reason === "cleanup" || s.reason === "unclosed-generation")
    return "旧连接未确认关闭，可能需要重启宿主。";
  return msg ? "连接失败，请检查服务配置或查看原生 MCP 诊断。" : "";
}
function isEnabled(row, legacy, status, staticRow) {
  if (staticRow) return !staticRow.disabled;
  if (status?.state === "disabled") return false;
  return row ? !row.disabled : legacy?.enabled !== false;
}

function diagnosticRow(
  ctx,
  name,
  { live, row, legacy, staticRow, toggleable },
) {
  const config = row?.config ?? legacy ?? staticRow?.config;
  const status = live?.status ?? staticRow?.status ?? { state: "disabled" };
  const enabled = isEnabled(row, legacy, status, staticRow);
  const authorization = live?.authorization;
  const nativeOAuth = Boolean(
    row?.config.oauth || legacy?.oauth || authorization,
  );
  const waitingForCallback = authorization?.phase === "waiting-browser";
  return {
    name,
    ...summary(config),
    enabled,
    source: row
      ? "serverRow"
      : staticRow
        ? "static"
        : legacy
          ? "legacyDict"
          : "connector",
    state: status.state,
    count: status.toolCount ?? 0,
    reason: diagnosis(status),
    nativeOAuth,
    canSignOut:
      nativeOAuth && enabled && typeof ctx.mcpManager.signOut === "function",
    waitingForCallback,
    ...(waitingForCallback ? { attemptId: authorization.id } : {}),
    note: authorization?.phase === "failed" ? "宿主授权失败，请重新授权。" : "",
    ...(staticRow ? { static: true, rowRevision: staticRow.revision } : {}),
    toggleable: Boolean(row?.pluginId || toggleable),
  };
}

export function management(ctx) {
  const imports = importer(ctx),
    lifetime = new AbortController();
  return {
    dispose() {
      lifetime.abort();
      imports.dispose();
    },
    async action(b) {
      check(b && typeof b.action === "string", "无效操作。");
      if (b.action === "unlinkCodexPlugin")
        return unlinkPlugin(ctx, b.id, b.revision);
      if (b.action === "codexPlugins")
        return { plugins: await listManagedPlugins(ctx) };
      if (
        b.action === "previewPluginChange" ||
        b.action === "applyPluginChange"
      )
        return pluginChange(ctx, b, b.action === "applyPluginChange");
      if (b.action === "detectCodexConfig") return detectCodexConfig();
      if (b.action === "detectCodexPlugins") return detectCodexPlugins();
      if (b.action === "preview") return imports.preview(b.kind, b.location);
      if (b.action === "import") return imports.commit(b.id, b.names, b.skills);
      if (b.action === "previewMigration") return previewMigration(ctx);
      if (b.action === "applyMigration") return applyMigration(ctx, b.revision);
      const f = optionalSnapshot(ctx);
      const legacy = (n) => (own(f?.servers, n) ? f.servers[n] : null);
      const live = ctx.mcpManager.list();
      if (b.action === "list") {
        const names = new Set(live.map((r) => r.name));
        const rows = live.map((r) =>
          diagnosticRow(ctx, r.name, {
            live: r,
            row: findServerRow(ctx, r.name),
            legacy: legacy(r.name),
          }),
        );
        for (const row of listServerRows(ctx)) {
          if (row.disabled && !names.has(row.name))
            rows.push(diagnosticRow(ctx, row.name, { row }));
        }
        const staticRows = statics(ctx);
        for (const s of staticRows) {
          if (!names.has(s.name))
            rows.push(
              diagnosticRow(ctx, s.name, {
                staticRow: s,
                toggleable:
                  s.row.id &&
                  staticRows.filter((other) => other.name === s.name).length ===
                    1,
              }),
            );
        }
        return {
          rows,
          revision: f?.revision ?? null,
          legacyCount: f
            ? Object.keys(f.servers).filter(f.canRemove).length
            : 0,
        };
      }
      const n = b.name;
      const current = live.find((r) => r.name === n);
      const row = findServerRow(ctx, n);
      const s =
        !current && (!row || b.rowRevision !== undefined)
          ? staticEntry(ctx, n)
          : null;
      check(
        s ? s.revision === b.rowRevision : b.rowRevision === undefined,
        "静态条目已变化，请刷新。",
      );
      check(current || s || row, "找不到该服务。");
      const old = legacy(n);
      const enabled = isEnabled(row, old, current?.status, s);
      if (b.action === "enable") {
        check(typeof b.enabled === "boolean", "无效的启停状态。");
        const id = s ? s.row.id : row?.pluginId;
        check(id, "无法定位可启停的配置行。");
        const result = await ctx.pluginManager.setPluginEnabled(id, b.enabled);
        check(
          result?.application !== "overridden",
          "此条目的启停状态被更高优先级配置覆盖。",
        );
        check(
          result == null ||
            ["applied", "restart-required"].includes(result.application),
          "宿主未能更改启停状态。",
        );
        return { restartRequired: result?.application === "restart-required" };
      }
      check(enabled, "请先启用服务。");
      check(!s || s.row.fiber, "静态条目尚未启动。");
      const native =
        !s && (row?.config.oauth || old?.oauth || current?.authorization);
      if (native && (b.action === "cancel" || b.action === "finishLogin")) {
        const attempt = current?.authorization;
        check(
          attempt?.phase === "waiting-browser" && attempt.id === b.attemptId,
          "请先在连接器中发起授权。",
        );
        if (b.action === "finishLogin")
          return finishNativeLogin(
            ctx,
            n,
            native.credentialKey,
            attempt,
            b.callbackUrl,
            lifetime.signal,
          );
        await ctx.mcpManager.cancelAuthorization(n, attempt.id);
        return {};
      }
      if (b.action === "probe") {
        const p = s
          ? await probeStatic(s, lifetime.signal)
          : await ctx.mcpManager.probe(n, {
              maxToolNames: 512,
              signal: lifetime.signal,
            });
        check(
          p.closeConfirmed && p.cleanupError === undefined,
          "探测连接未完成清理，请检查原生 MCP 诊断。",
        );
        check(p.ok, "探测未完成；请检查服务状态。");
        return { tools: p.toolNames, truncated: p.truncated };
      }
      if (b.action === "restart") {
        check(current || s, "服务尚未启动。");
        // Restart the same static fiber. Its supervisor checks the previous
        // generation's closure before acquiring the next transport.
        if (s) await s.row.fiber.restart();
        else await ctx.mcpManager.restart(n);
        return {};
      }
      if (native && b.action === "signOut") {
        check(
          typeof ctx.mcpManager.signOut === "function",
          "宿主不支持退出登录。",
        );
        await ctx.mcpManager.signOut(n);
        return { signedOut: true };
      }
      if (native && b.action === "login") {
        const started = await ctx.mcpManager.startAuthorization(n);
        const signal = AbortSignal.any([
          lifetime.signal,
          AbortSignal.timeout(45000),
        ]);
        for await (const rows of ctx.mcpManager.watch(signal)) {
          const a = rows.find((r) => r.name === n)?.authorization;
          check(
            a?.id === started.id && !["cancelled", "failed"].includes(a.phase),
            "宿主授权未完成。",
          );
          if (a.phase === "waiting-browser")
            return { url: endpoint(a.authorizationUrl).href };
          if (a.phase === "authorized") return { saved: true };
        }
        check(false, "等待授权超时。");
      }
      throw new UserError("未知操作。");
    },
  };
}
export function apply(ctx) {
  // The manifest is the selected bundle set even during startup and HMR;
  // startedBundles only reflects the original launch.
  const conflicts = () => {
    const manifest = JSON.parse(
      readFileSync(join(ctx.profileContext.dir, "package.json"), "utf8"),
    );
    return (
      manifest.dsh?.profile?.bundles?.includes(officialConnectors) ||
      ctx.configEditor
        .entries()
        .some(
          (row) =>
            row.options.name === officialConnectors &&
            row.options.id !== "mcp-desk-connectors" &&
            !row.disabled,
        )
    );
  };
  if (conflicts()) {
    // The host may persist a rejected enablement. Once the official bundle
    // is switched off, activate the waiting extension using the new selection.
    let resuming = false;
    const resume = () => {
      if (resuming || conflicts()) return;
      resuming = true;
      void ctx.fiber.restart().catch((error) => ctx.logger.warn(error));
    };
    ctx.on("app-boot/config-reload", resume);
    ctx.on("plugin-manager/changed", resume);
    ctx.logger.warn(conflictMessage);
    ctx.connection.fetch.register({
      path: API,
      methods: ["POST"],
      requestBody: "buffered",
      fetch: () => Response.json({ error: conflictMessage }, { status: 409 }),
    });
    return;
  }
  ctx.provide("mcpDeskConnectorEditor", connectorEditor(ctx));
  const service = management(ctx);
  ctx.effect(() => () => service.dispose());
  // A settings write reconciles the profile and waits for its fibers. Run
  // after activation. Keep panel actions available if a profile rejects writes.
  const migration = ctx.fiber
    .await()
    .then(() => migrateToolLoading(ctx))
    .then(() => migrateConnectorRows(ctx.configEditor))
    .catch((error) =>
      ctx.logger.warn("MCP toolLoading migration failed", error),
    );
  ctx.connection.fetch.register({
    path: API,
    methods: ["POST"],
    requestBody: "buffered",
    async fetch(req) {
      const headers = {
        "cache-control": "no-store",
        "x-content-type-options": "nosniff",
      };
      try {
        check(
          (req.headers.get("content-type") ?? "").split(";")[0] ===
            "application/json",
          "仅接受 JSON 请求。",
        );
        const body = await req.text();
        check(Buffer.byteLength(body) <= 65536, "请求过大。");
        await migration;
        const value = await service.action(JSON.parse(body));
        return Response.json(value, { headers });
      } catch (e) {
        return Response.json(
          {
            error:
              e instanceof UserError
                ? e.message
                : "操作失败：请检查配置、权限或服务端 OAuth 注册支持，刷新后重试。",
          },
          { status: 400, headers },
        );
      }
    },
  });
}
