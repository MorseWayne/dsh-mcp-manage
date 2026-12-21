import { createHash } from "node:crypto";
import { isDeepStrictEqual } from "node:util";
import { check, plain, serverName } from "./common.js";
import { statics } from "./static.js";

export const serverRow = "@deepseek-ai/dsh-mcp-manager/server";
export const rowIdFor = (name) => `mcp-server-${name}`;
export const officialCredentialRef = (server, field) =>
  `MCP_${server}_${field}`.toUpperCase().replace(/[^A-Z0-9_]/g, "_");
const sha256 = (text) => createHash("sha256").update(text).digest("hex");
export const oauthCredentialKey = (name) =>
  "mcp-client/" +
  (/^[a-z][a-z0-9-]*$/.test(name) ? name : "codex-" + sha256(name));

export function extractCredentialRefs(value) {
  const refs = new Set();
  function visit(item) {
    if (typeof item === "string") {
      for (const [, ref] of item.matchAll(
        /\$\{credential:([A-Za-z_][A-Za-z0-9_]*)\}/g,
      ))
        refs.add(ref);
    } else if (Array.isArray(item) || plain(item)) {
      Object.values(item).forEach(visit);
    }
  }
  visit(value);
  return refs;
}

function ownedRefs(name, value) {
  const prefix = officialCredentialRef(name, "");
  return [...extractCredentialRefs(value)].filter((ref) =>
    ref.startsWith(prefix),
  );
}

function configuration(editor) {
  return editor.configuration
    ? editor.configuration()
    : editor.entries().map((entry) => ({ entry, inserted: true }));
}

export function listServerRows(ctx) {
  return configuration(ctx.configEditor)
    .filter(
      ({ entry: { options } }) =>
        options.name === serverRow && serverName(options.config?.serverName),
    )
    .map(({ entry, inserted }) => {
      const { id, config } = entry.options;
      const disabled = Boolean(entry.disabled ?? entry.options.disabled);
      return {
        entry,
        id,
        pluginId: entry.id ?? id,
        name: config.serverName,
        config,
        effectiveConfig: entry.fiber?.effectiveConfig ?? config,
        disabled,
        inserted: Boolean(inserted),
        revision: sha256(JSON.stringify([id, disabled, config])),
      };
    });
}

export function findServerRow(ctx, name) {
  const matches = listServerRows(ctx).filter((row) => row.name === name);
  check(matches.length <= 1, "独立配置行重名，无法定位唯一条目。");
  return matches[0];
}

export const rowsRevision = (rows) =>
  sha256(
    JSON.stringify(rows.map((r) => [r.id, r.config, r.disabled, r.inserted])),
  );

export function foreignRefs(rows, excludeName) {
  return extractCredentialRefs(
    rows.filter((row) => row.name !== excludeName).map((row) => row.config),
  );
}

export function occupiedNames(ctx, legacySnapshot) {
  return new Set([
    ...Object.keys(legacySnapshot?.servers ?? {}),
    ...(ctx.mcpManager?.list?.() ?? []).map((r) => r.name),
    ...statics(ctx).map((r) => r.name),
    ...listServerRows(ctx).map((r) => r.name),
  ]);
}

export function sanitizeRowConfig(name, config) {
  check(serverName(name) && plain(config), "无效的 MCP 服务名或配置。");
  const result = {
    ...config,
    serverName: name,
    toolLoading: config.toolLoading ?? "on-demand",
  };
  delete result.enabled;
  return result;
}

async function writeRow(ctx, secrets, refs, foreign, write) {
  check(Array.isArray(secrets), "无效的凭据列表。");
  const seen = new Set();
  for (const pair of secrets) {
    check(Array.isArray(pair) && pair.length === 2, "无效的凭据。");
    const [ref, value] = pair;
    check(
      typeof ref === "string" &&
        /^[A-Za-z_][A-Za-z0-9_]*$/.test(ref) &&
        typeof value === "string",
      "无效的凭据。",
    );
    check(!seen.has(ref), "凭据引用重复。");
    seen.add(ref);
  }
  for (const ref of [...refs, ...seen])
    check(!foreign.has(ref), "凭据引用已被其他独立配置行使用。");

  const stored = [];
  try {
    for (const [ref, value] of secrets) {
      const previous = await ctx.credentials.resolve?.(ref);
      await ctx.credentials.set(ref, value);
      stored.push([ref, previous?.value]);
    }
    await write();
  } catch (error) {
    await Promise.allSettled(
      stored.map(async ([ref, previous]) =>
        previous == null
          ? ctx.credentials.unset(ref)
          : ctx.credentials.set(ref, previous),
      ),
    );
    throw error;
  }
}

export async function insertServerRow(
  ctx,
  { name, config, secrets = [], disabled = false },
) {
  const rowConfig = sanitizeRowConfig(name, config);
  check(typeof disabled === "boolean", "无效的启停状态。");
  const id = rowIdFor(name);
  const editor = ctx.configEditor;
  check(
    !configuration(editor).some(({ entry }) => entry.options.id === id) &&
      !editor.entries?.().some((entry) => entry.options.id === id),
    "配置行 ID 已存在。",
  );
  const rows = listServerRows(ctx);
  check(!rows.some((row) => row.name === name), "同名 MCP 服务已存在。");
  await writeRow(
    ctx,
    secrets,
    ownedRefs(name, rowConfig),
    foreignRefs(rows, name),
    async () => {
      await editor.insert({ id, name: serverRow, config: rowConfig });
      if (!disabled) return;
      let inserted;
      try {
        inserted = listServerRows(ctx).find(
          (row) => row.id === id && row.name === name,
        );
        check(inserted?.pluginId, "无法定位新增的独立配置行。");
        const result = await ctx.pluginManager.setPluginEnabled(
          inserted.pluginId,
          false,
        );
        if (result != null) {
          check(
            result.application !== "overridden",
            "此条目的启停状态被更高优先级配置覆盖。",
          );
          check(result.application === "applied", "宿主未能禁用此条目。");
        }
      } catch (error) {
        try {
          const entry =
            inserted?.entry ??
            editor
              .entries?.()
              .find(
                ({ options }) =>
                  options.id === id &&
                  options.name === serverRow &&
                  options.config?.serverName === name,
              );
          if (entry) await editor.remove?.(entry);
        } catch {
          // Preserve the disable error while writeRow rolls back the credentials.
        }
        throw error;
      }
    },
  );
  return { id, name, disabled };
}

export async function updateServerRow(ctx, row, nextConfig, secrets = []) {
  const rowConfig = sanitizeRowConfig(row.name, nextConfig);
  const newRefs = new Set(ownedRefs(row.name, rowConfig));
  for (const ref of extractCredentialRefs(row.config)) newRefs.delete(ref);
  await writeRow(
    ctx,
    secrets,
    newRefs,
    foreignRefs(listServerRows(ctx), row.name),
    () =>
      ctx.configEditor.editRow(row.entry, (current) => {
        check(
          isDeepStrictEqual(current, row.config),
          "配置已变化，请刷新后重试。",
        );
        return rowConfig;
      }),
  );
}
